// Lista akcji i domyślne skróty (czyste dane, bez zależności od silnika audio).
export interface ActionDef { id: string; label: string; group: 'Deck A' | 'Deck B' | 'Mikser'; momentary?: boolean; repeat?: boolean }

const DECK_ACTIONS: [string, string, Partial<ActionDef>?][] = [
  ['play', 'Play / Pause'], ['cue', 'Cue', { momentary: true }], ['sync', 'Sync'],
  ['bendDown', 'Pitch Bend −', { momentary: true }], ['bendUp', 'Pitch Bend +', { momentary: true }],
  ['eqHighUp', 'EQ High +', { repeat: true }], ['eqHighDown', 'EQ High −', { repeat: true }],
  ['eqMidUp', 'EQ Mid +', { repeat: true }], ['eqMidDown', 'EQ Mid −', { repeat: true }],
  ['eqLowUp', 'EQ Low +', { repeat: true }], ['eqLowDown', 'EQ Low −', { repeat: true }],
  ['hotcue1', 'Hot Cue 1'], ['hotcue2', 'Hot Cue 2'], ['hotcue3', 'Hot Cue 3'], ['hotcue4', 'Hot Cue 4'],
  ['hotcueClear1', 'Usuń Hot Cue 1'], ['hotcueClear2', 'Usuń Hot Cue 2'], ['hotcueClear3', 'Usuń Hot Cue 3'], ['hotcueClear4', 'Usuń Hot Cue 4'],
  ['tap', 'Tap BPM'], ['loop4', 'Auto Loop 4'], ['loopExit', 'Wyjście z pętli'], ['pfl', 'Słuchawki (PFL)'], ['keyLock', 'Key Lock'],
];

export const ACTIONS: ActionDef[] = [
  ...(['a', 'b'] as const).flatMap((d) => DECK_ACTIONS.map(([name, label, extra]): ActionDef =>
    ({ id: `${d}.${name}`, label, group: d === 'a' ? 'Deck A' : 'Deck B', ...extra }))),
  { id: 'mixer.left', label: 'Crossfader w lewo', group: 'Mikser', repeat: true },
  { id: 'mixer.right', label: 'Crossfader w prawo', group: 'Mikser', repeat: true },
  { id: 'library.up', label: 'Lista w górę', group: 'Mikser', repeat: true },
  { id: 'library.down', label: 'Lista w dół', group: 'Mikser', repeat: true },
  { id: 'mixer.record', label: 'REC start/stop', group: 'Mikser' },
  { id: 'mixer.automix', label: 'Automix wł./wył.', group: 'Mikser' },
  { id: 'library.loadA', label: 'Załaduj zaznaczony → A', group: 'Mikser' },
  { id: 'library.loadB', label: 'Załaduj zaznaczony → B', group: 'Mikser' },
  { id: 'view.library', label: 'Powiększ playlistę / pokaż decki', group: 'Mikser' },
];

const deck = (p: string, keys: string[]) =>
  Object.fromEntries(DECK_ACTIONS.map(([name], i) => [`${p}.${name}`, keys[i]]));

/** Lewa strona klawiatury = Deck A, prawa = Deck B. Kolejność jak w DECK_ACTIONS. */
export const DEFAULT_BINDINGS: Record<string, string> = {
  ...deck('a', ['KeyZ', 'KeyX', 'KeyC', 'KeyR', 'KeyT', 'KeyQ', 'KeyA', 'KeyW', 'KeyS', 'KeyE', 'KeyD',
    'Digit1', 'Digit2', 'Digit3', 'Digit4', 'Shift+Digit1', 'Shift+Digit2', 'Shift+Digit3', 'Shift+Digit4',
    'KeyV', 'KeyB', 'Shift+KeyB', 'KeyF', 'KeyG']),
  ...deck('b', ['Slash', 'Period', 'Comma', 'KeyY', 'KeyU', 'KeyI', 'KeyK', 'KeyO', 'KeyL', 'KeyP', 'Semicolon',
    'Digit7', 'Digit8', 'Digit9', 'Digit0', 'Shift+Digit7', 'Shift+Digit8', 'Shift+Digit9', 'Shift+Digit0',
    'KeyM', 'KeyN', 'Shift+KeyN', 'KeyJ', 'KeyH']),
  'mixer.left': 'ArrowLeft', 'mixer.right': 'ArrowRight', 'library.up': 'ArrowUp', 'library.down': 'ArrowDown', 'view.library': 'Tab', 'mixer.record': 'Ctrl+KeyR', 'mixer.automix': 'Ctrl+KeyM', 'library.loadA': 'Ctrl+ArrowLeft', 'library.loadB': 'Ctrl+ArrowRight',
};

const MODIFIER_CODES = /^(Control|Shift|Alt|Meta)(Left|Right)$/;
interface KeyLike { code: string; ctrlKey: boolean; shiftKey: boolean; altKey: boolean; metaKey: boolean }

export function comboOf(e: KeyLike): string | null {
  if (!e.code || MODIFIER_CODES.test(e.code) || e.metaKey) return null;
  return `${e.ctrlKey ? 'Ctrl+' : ''}${e.altKey ? 'Alt+' : ''}${e.shiftKey ? 'Shift+' : ''}${e.code}`;
}

export const comboLabel = (c: string | undefined) =>
  c ? c.replace(/Key|Digit/g, '').replace('Arrow', '→ ').replace('Semicolon', ';').replace('Comma', ',').replace('Period', '.').replace('Slash', '/') : '—';

