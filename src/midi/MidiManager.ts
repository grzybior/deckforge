import { controlKind, dispatch, isControl, uiHooks } from '../actions';
import { engine } from '../audio/AudioEngine';
import { onFrame } from '../ui/frame';
import { PAD_LOOPS, PAD_LOOPS_SHIFT } from '../audio/loops';
import type { MidiBinding, MidiMapping } from '../../shared/types';

interface Msg { type: MidiBinding['type']; channel: number; number: number; value: number; pressed: boolean }

export function parseMessage(data: Uint8Array): Msg | null {
  const [status, d1 = 0, d2 = 0] = data;
  const kind = status & 0xf0, channel = status & 0x0f;
  if (kind === 0x90 || kind === 0x80) return { type: 'note', channel, number: d1, value: d2 / 127, pressed: kind === 0x90 && d2 > 0 };
  if (kind === 0xb0) return { type: 'cc', channel, number: d1, value: d2, pressed: d2 > 0 };
  if (kind === 0xe0) return { type: 'pitchbend', channel, number: 0, value: ((d2 << 7) | d1) / 16383, pressed: true };
  return null;
}

export const relativeDelta = (raw: number, mode: MidiBinding['mode']) =>
  mode === 'relative-64' ? raw - 64 : raw < 64 ? raw : raw - 128;

/** Zgaduje typ wiązania na podstawie pierwszego komunikatu (MIDI Learn). */
export function learnBinding(control: string, m: Msg): MidiBinding | null {
  const kind = controlKind(control);
  const base = { type: m.type, channel: m.channel, number: m.number, control };
  if (kind === 'button') return m.type !== 'pitchbend' && m.pressed ? { ...base, mode: 'button' } : null;
  if (m.type === 'note') return null; // np. dotyk joga lub puszczony przycisk
  if (kind === 'absolute') return { ...base, mode: 'absolute' };
  if (m.type !== 'cc') return null;
  return { ...base, mode: m.value >= 44 && m.value <= 84 ? 'relative-64' : 'relative-2c' };
}

/** Aktualna wartość (0..1) kontrolki w programie - potrzebna do soft takeover. */
export function controlValue(control: string): number {
  const [a, b, c] = control.split('.');
  if (b === 'crossfader') return engine.mix.crossfader;
  if (a === 'mixer') return engine.mix.channels[b as 'a' | 'b'][c as 'low' | 'filter'];
  return (engine.decks[a as 'a' | 'b'].pitch + 1) / 2;
}

/** Kontroler (np. Starlight) przełącza tryb padów sprzętowo - ekran idzie za nim. */
function followPads(control: string) {
  const m = /^([ab])\.(hotcue|hotcueClear|loopPad|loopPadShift|fx|fxSelect|sampler)\d$/.exec(control);
  if (!m) return;
  const deck = m[1] as 'a' | 'b';
  const mode = m[2].startsWith('hotcue') ? 'hotcue' : m[2].startsWith('loop') ? 'loop' : m[2].startsWith('fx') ? 'fx' : 'sampler';
  if (engine.decks[deck].padMode !== mode) engine.patchDeck(deck, { padMode: mode });
}

export function ledState(control: string): boolean {
  const [a, b, c] = control.split('.');
  if (a === 'mixer') {
    const id = b as 'a' | 'b';
    if (c !== 'pfl') return false;
    // z wciśniętym SHIFT diody CUE pokazują Cue Master (A) i Split (B)
    if (engine.shift) return id === 'a' ? engine.mix.cueMix > 0 : engine.mix.split;
    return engine.mix.channels[id].pfl;
  }
  const st = engine.decks[a as 'a' | 'b'];
  const n = Number(b.slice(-1)) - 1;
  if (b === 'play') return st.playing;
  if (b === 'cue') return st.loaded && !st.playing;
  if (b === 'sync') return st.synced;
  if (b === 'scratchMode') return st.scratchMode;
  if (/^hotcue(Clear)?\d$/.test(b)) return st.hotCues[n] !== null;
  if (/^loop\d+(_\d)?$/.test(b)) {
    const [whole, part] = b.slice(4).split('_').map(Number);
    return st.loop?.beats === (part ? whole / part : whole);
  }
  if (/^loopPad\d$/.test(b)) return st.loop?.beats === (engine.shift ? PAD_LOOPS_SHIFT : PAD_LOOPS)[n];
  if (/^fx\d$/.test(b)) return n === 3 ? st.fx.roll : st.fx.slots[n];
  if (/^sampler\d$/.test(b)) return true;
  if (/^pad\d$/.test(b)) return st.padMode === 'hotcue' ? st.hotCues[n] !== null : st.loop?.beats === PAD_LOOPS[n];
  return false;
}

export class MidiManager {
  devices: string[] = [];
  learning: string | null = null;
  lastMessage = '';
  private access: MIDIAccess | null = null;
  private presets: MidiMapping[] = [];
  private user: Record<string, MidiMapping> = {};
  private ledCache = new Map<string, number>();
  private listeners = new Set<() => void>();
  private unsubscribe?: () => void;
  private msb = new Map<string, number>();
  private pickup = new Map<string, { last: number; applied: number | null }>();
  private lsb = new Map<string, number>();
  private stopVu?: () => void;
  private vuAt = 0;
  /** device -> "typ:kanał:numer" -> wiązanie; bez przeszukiwania list przy każdym komunikacie. */
  private index = new Map<string, Map<string, MidiBinding>>();
  invertTempo = localStorage.getItem('invertTempo') === '1';
  onDevice: (mapping: MidiMapping) => void = () => {};
  version = 0;

  subscribe = (fn: () => void) => {
    this.listeners.add(fn);
    return () => void this.listeners.delete(fn);
  };
  getVersion = () => this.version;
  private emit() {
    this.version++;
    this.listeners.forEach((l) => l());
  }

  async start() {
    if (this.access || !navigator.requestMIDIAccess) return;
    [this.presets, this.user] = await Promise.all([window.dj.midiPresets(), window.dj.midiLoadUser()]);
    try {
      this.access = await navigator.requestMIDIAccess({ sysex: true });
    } catch {
      this.access = await navigator.requestMIDIAccess();
    }
    this.access.onstatechange = () => this.refresh(); // hot-plug USB
    this.unsubscribe = engine.subscribe(() => this.updateLeds());
    // diody VU ze wspólnej pętli klatek, ~20 razy na sekundę
    this.stopVu = onFrame((t) => { if (t - this.vuAt >= 50) { this.vuAt = t; this.updateVu(); } });
    window.addEventListener('beforeunload', this.sayGoodbye);
    this.refresh();
  }

  setInvertTempo(v: boolean) {
    this.invertTempo = v;
    localStorage.setItem('invertTempo', v ? '1' : '0');
    this.emit();
  }

  private send(device: string, msg: number[]) {
    try { this.output(device)?.send(msg); } catch { /* port zamknięty lub brak zgody na SysEx */ }
  }

  private sayGoodbye = () => {
    this.devices.forEach((d) => this.mappingFor(d)?.shutdown?.forEach((m) => this.send(d, m)));
  };

  private updateVu() {
    for (const device of this.devices) {
      for (const v of this.mappingFor(device)?.vu ?? []) {
        const value = Math.round(engine.level(v.deck) * 127);
        const key = `${device}:vu:${v.deck}`;
        if (this.ledCache.get(key) === value) continue;
        this.ledCache.set(key, value);
        this.send(device, [v.status, v.data, value]);
      }
    }
  }

  stop() {
    this.stopVu?.();
    window.removeEventListener('beforeunload', this.sayGoodbye);
    this.sayGoodbye();
    this.access?.inputs.forEach((i) => (i.onmidimessage = null));
    if (this.access) this.access.onstatechange = null;
    this.access = null;
    this.unsubscribe?.();
  }

  private mappingFor(device: string): MidiMapping | undefined {
    const name = device.toLowerCase();
    return this.presets.find((p) => p.match.some((m) => name.includes(m.toLowerCase())));
  }

  /** Wiązania użytkownika mają pierwszeństwo przed presetem. */
  bindings(device: string): MidiBinding[] {
    const own = this.user[device]?.bindings ?? [];
    const preset = (this.mappingFor(device)?.bindings ?? []).filter(
      (p) => !own.some((u) => u.control === p.control || (u.type === p.type && u.channel === p.channel && u.number === p.number)),
    );
    return [...own, ...preset];
  }

  private lookup(device: string, m: Msg): MidiBinding | undefined {
    let map = this.index.get(device);
    if (!map) {
      map = new Map();
      for (const b of this.bindings(device)) {
        for (const n of [b.number, b.lsb]) {
          const key = `${b.type}:${b.channel}:${n}`;
          if (n !== undefined && !map.has(key)) map.set(key, b);
        }
      }
      this.index.set(device, map);
    }
    return map.get(`${m.type}:${m.channel}:${m.number}`);
  }

  describe(device: string) {
    const preset = this.mappingFor(device);
    return `${preset ? preset.name : 'brak presetu'} · własne: ${this.user[device]?.bindings.length ?? 0}`;
  }

  private refresh() {
    if (!this.access) return;
    const inputs = [...this.access.inputs.values()].filter((i) => i.state === 'connected');
    const names = inputs.map((i) => i.name ?? i.id);
    const added = names.filter((n) => !this.devices.includes(n));
    this.devices = names;
    this.index.clear();
    inputs.forEach((input) => {
      input.onmidimessage = (e) => e.data && this.onMessage(input.name ?? input.id, e.data);
    });
    this.ledCache.clear();
    // init dopiero po otwarciu portów, inaczej odpowiedź z pozycjami gałek przepada
    void Promise.all(inputs.map((i) => i.open())).then(() => {
      added.forEach((n) => {
        const mapping = this.mappingFor(n);
        if (!mapping) return;
        mapping.init?.forEach((msg) => this.send(n, msg));
        this.onDevice(mapping);
      });
      this.ledCache.clear();
      this.updateLeds();
    });
    this.emit();
  }

  private output(name: string) {
    return [...(this.access?.outputs.values() ?? [])].find((o) => o.name === name);
  }

  private updateLeds() {
    for (const device of this.devices) {
      for (const led of this.mappingFor(device)?.leds ?? []) {
        const on = ledState(led.control);
        const value = on ? led.on : led.off;
        const key = `${device}:${led.channel}:${led.note}`;
        if (this.ledCache.get(key) === value) continue;
        this.ledCache.set(key, value);
        this.output(device)?.send([0x90 | led.channel, led.note, value]);
      }
    }
  }

  learn(control: string | null) {
    this.learning = control && isControl(control) ? control : null;
    this.emit();
  }

  async clearUser() {
    this.user = {};
    this.index.clear();
    await window.dj.midiSaveUser(this.user);
    this.emit();
  }

  private async saveLearned(device: string, b: MidiBinding) {
    const map = (this.user[device] ??= { name: device, match: [device], bindings: [] });
    map.bindings = map.bindings.filter(
      (x) => x.control !== b.control && !(x.type === b.type && x.channel === b.channel && x.number === b.number),
    );
    map.bindings.push(b);
    this.index.clear();
    await window.dj.midiSaveUser(this.user);
  }

  /**
   * Soft takeover: wartość przechodzi dopiero, gdy fizyczna kontrolka dojdzie do (lub przeskoczy) wartość w programie.
   * Dzięki temu po Sync, zmianie zakresu czy przełączeniu trybu Bass/Filter nic nie skacze.
   */
  private takeover(control: string, v: number): boolean {
    const current = controlValue(control);
    const s = this.pickup.get(control);
    const holds = s?.applied != null && Math.abs(current - s.applied) < 0.002;
    const reached = Math.abs(v - current) < 0.03 || (!!s && (s.last - current) * (v - current) <= 0);
    const pass = holds || reached;
    this.pickup.set(control, { last: v, applied: pass ? v : null });
    return pass;
  }

  /** Położenie fizycznej kontrolki, która czeka na "przejęcie" (soft takeover); null = zsynchronizowana. */
  waiting(control: string): number | null {
    const s = this.pickup.get(control);
    return s && s.applied === null ? s.last : null;
  }

  /** Który z dwóch trybów pokrętła (Bass/Filter na Starlight) był ostatnio używany. */
  knobMode: Partial<Record<'a' | 'b', 'low' | 'filter'>> = {};

  private absolute(b: MidiBinding, v: number) {
    const knob = /^mixer\.([ab])\.(low|filter)$/.exec(b.control);
    if (knob) this.knobMode[knob[1] as 'a' | 'b'] = knob[2] as 'low' | 'filter';

    // ruch fizycznego crossfadera liczy się, nawet gdy soft takeover go jeszcze nie przepuszcza
    if (b.takeover && !this.takeover(b.control, v)) {
      if (b.control === 'mixer.crossfader') uiHooks.userCrossfader(v);
      const low = /^mixer\.([ab])\.low$/.exec(b.control);
      if (low) uiHooks.userLow(low[1] as 'a' | 'b', v);
      return;
    }
    dispatch(b.control, { value: v });
  }

  onMessage(device: string, data: Uint8Array) {
    const m = parseMessage(data);
    if (!m) return;
    this.lastMessage = `${m.type.toUpperCase()} ch${m.channel + 1} #${m.number} = ${data[2] ?? 0}`;
    if (this.learning) {
      const b = learnBinding(this.learning, m);
      if (b) {
        this.learning = null;
        void this.saveLearned(device, b).then(() => this.emit());
        this.emit();
      }
      return;
    }
    const b = this.lookup(device, m);
    if (!b) return;
    if (b.lsb !== undefined) {
      // 14 bitów: składamy MSB i LSB
      const key = `${device}:${b.channel}:${b.number}`;
      (m.number === b.lsb ? this.lsb : this.msb).set(key, m.value);
      const msb = this.msb.get(key);
      if (msb === undefined) return;
      const v = ((msb << 7) | (this.lsb.get(key) ?? 0)) / 16383;
      this.absolute(b, !!b.invert !== (this.invertTempo && b.control.endsWith('.pitch')) ? 1 - v : v);
      return;
    }
    const ticksPerRev = this.mappingFor(device)?.jogTicksPerRev;
    if (b.mode === 'button' && m.pressed) followPads(b.control);
    if (b.mode === 'button') dispatch(b.control, { pressed: m.pressed });
    else if (b.mode === 'absolute') {
      const v = m.type === 'cc' ? m.value / 127 : m.value;
      this.absolute(b, b.invert ? 1 - v : v);
    } else {
      const delta = relativeDelta(m.value, b.mode);
      dispatch(b.control, { delta: b.invert ? -delta : delta, ticksPerRev });
    }
  }
}

export const midi = new MidiManager();
