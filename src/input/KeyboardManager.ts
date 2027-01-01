// Konfigurowalne skróty: fizyczne klawisze (e.code) + modyfikatory, zapis w userData przez IPC.
import { dispatch } from '../actions';
import { engine } from '../audio/AudioEngine';
import type { KeyboardConfig } from '../../shared/types';
import { ACTIONS, DEFAULT_BINDINGS, comboOf, type ActionDef } from './bindings';
export { ACTIONS, DEFAULT_BINDINGS, comboOf, comboLabel, type ActionDef } from './bindings';

/** Czy fokus jest w polu, w którym użytkownik pisze? */
export function isTyping(el: Element | null): boolean {
  if (!el) return false;
  if ((el as HTMLElement).isContentEditable) return true;
  if (el.tagName === 'TEXTAREA' || el.tagName === 'SELECT') return true;
  return el.tagName === 'INPUT' && !['checkbox', 'radio', 'button'].includes((el as HTMLInputElement).type);
}

const clamp = (v: number) => Math.max(0, Math.min(1, v));

export function runAction(id: string, pressed: boolean, step: number) {
  const [group, name] = id.split('.');
  const eq = name.match(/^eq(High|Mid|Low)(Up|Down)$/);
  if (eq) {
    if (!pressed) return;
    const band = eq[1].toLowerCase() as 'high' | 'mid' | 'low';
    const value = engine.mix.channels[group as 'a' | 'b'][band] + (eq[2] === 'Up' ? step : -step);
    return dispatch(`mixer.${group}.${band}`, { value: clamp(Math.round(value * 1000) / 1000) });
  }
  if (name === 'record' || name === 'automix') return dispatch(id, { pressed });
  if (group === 'mixer') {
    return pressed ? dispatch('mixer.crossfader', { value: clamp(engine.mix.crossfader + (name === 'left' ? -step : step)) }) : undefined;
  }
  if (group === 'view') return dispatch(id, { pressed });
  if (name === 'loadA' || name === 'loadB') return dispatch(`${name.slice(-1).toLowerCase()}.load`, { pressed });
  if (group === 'library') return pressed ? dispatch('library.scroll', { delta: name === 'up' ? -1 : 1 }) : undefined;
  dispatch(name === 'pfl' ? `mixer.${group}.pfl` : id, { pressed });
}

/** Akcje dodane w nowszych wersjach: dopisz domyślny skrót, jeśli akcji nigdy nie zapisano i klawisz jest wolny. */
export function addNewDefaults(bindings: Record<string, string>) {
  if (!Object.keys(bindings).length) return;
  for (const id of ['view.library', 'library.loadA', 'library.loadB', 'mixer.record', 'mixer.automix']) {
    if (!(id in bindings) && !Object.values(bindings).includes(DEFAULT_BINDINGS[id])) bindings[id] = DEFAULT_BINDINGS[id];
  }
}

export class KeyboardManager {
  config: KeyboardConfig = { version: 1, step: 0.05, bindings: { ...DEFAULT_BINDINGS } };
  /** Ustawiane przez panel w trybie Key Learn - przejmuje następny klawisz. */
  capture: ((combo: string | null) => void) | null = null;
  version = 0;
  private held = new Map<string, string>(); // e.code -> akcja
  private listeners = new Set<() => void>();

  subscribe = (fn: () => void) => {
    this.listeners.add(fn);
    return () => void this.listeners.delete(fn);
  };
  getVersion = () => this.version;
  private emit() {
    this.version++;
    this.listeners.forEach((l) => l());
  }

  async load() {
    const saved = await window.dj.loadKeyboard();
    if (saved?.version === 1) {
      const bindings = { ...(saved.bindings ?? {}) };
      addNewDefaults(bindings);
      this.config = { version: 1, step: saved.step || 0.05, bindings };
      this.emit();
    }
  }

  private save() {
    this.emit();
    void window.dj.saveKeyboard(this.config);
  }

  conflict(combo: string, exceptAction: string): ActionDef | undefined {
    return ACTIONS.find((a) => a.id !== exceptAction && this.config.bindings[a.id] === combo);
  }
  assign(action: string, combo: string) {
    const bindings = { ...this.config.bindings };
    for (const [k, v] of Object.entries(bindings)) if (v === combo) bindings[k] = '';
    bindings[action] = combo;
    this.config = { ...this.config, bindings };
    this.save();
  }
  clear(action: string) {
    const bindings = { ...this.config.bindings };
    bindings[action] = '';
    this.config = { ...this.config, bindings };
    this.save();
  }
  clearAll() {
    this.config = { ...this.config, bindings: Object.fromEntries(ACTIONS.map((a) => [a.id, ''])) };
    this.save();
  }
  reset() {
    this.config = { version: 1, step: 0.05, bindings: { ...DEFAULT_BINDINGS } };
    this.save();
  }
  setStep(step: number) {
    this.config = { ...this.config, step: Math.max(0.01, Math.min(0.2, step)) };
    this.save();
  }

  private actionFor(combo: string) {
    return ACTIONS.find((a) => this.config.bindings[a.id] === combo);
  }

  keydown = (e: KeyboardEvent) => {
    if (this.capture) {
      e.preventDefault();
      e.stopPropagation();
      const combo = comboOf(e);
      if (combo) this.capture(e.code === 'Escape' ? null : combo);
      return;
    }
    if (isTyping(document.activeElement)) return;
    const combo = comboOf(e);
    const action = combo ? this.actionFor(combo) : undefined;
    if (!action) return;
    e.preventDefault(); // np. Spacja nie przewija i nie "klika" przycisku z fokusem
    e.stopPropagation();
    if (e.repeat && !action.repeat) return;
    if (action.momentary) this.held.set(e.code, action.id);
    runAction(action.id, true, this.config.step);
  };

  keyup = (e: KeyboardEvent) => {
    const held = this.held.get(e.code);
    if (held) {
      this.held.delete(e.code);
      runAction(held, false, this.config.step);
    }
    const combo = comboOf(e);
    if (!isTyping(document.activeElement) && combo && this.actionFor(combo)) e.preventDefault();
  };

  releaseAll = () => {
    this.held.forEach((id) => runAction(id, false, this.config.step));
    this.held.clear();
  };

  attach() {
    window.addEventListener('keydown', this.keydown, true);
    window.addEventListener('keyup', this.keyup, true);
    window.addEventListener('blur', this.releaseAll);
    return () => {
      window.removeEventListener('keydown', this.keydown, true);
      window.removeEventListener('keyup', this.keyup, true);
      window.removeEventListener('blur', this.releaseAll);
      this.releaseAll();
    };
  }
}

export const keyboard = new KeyboardManager();
