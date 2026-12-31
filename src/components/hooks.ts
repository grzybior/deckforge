import { useEffect, useRef, useSyncExternalStore } from 'react';
import { engine, DECKS } from '../audio/AudioEngine';
import { onFrame } from '../ui/frame';
import { session } from '../library/session';
import { prefs } from '../library/prefs';
import { midi } from '../midi/MidiManager';
import { library } from '../library/store';
import { keyboard } from '../input/KeyboardManager';

export const useEngine = () => useSyncExternalStore(engine.subscribe, engine.getVersion);
export const useLibrary = () => useSyncExternalStore(library.subscribe, library.getVersion);
export const useKeyboard = () => useSyncExternalStore(keyboard.subscribe, keyboard.getVersion);
export const useMidi = () => useSyncExternalStore(midi.subscribe, midi.getVersion);

/** Zadanie we wspólnej pętli klatek. */
export function useRaf(fn: () => void) {
  const ref = useRef(fn);
  ref.current = fn;
  useEffect(() => onFrame(() => ref.current()), []);
}

export const useSession = () => useSyncExternalStore(session.subscribe, session.getVersion);
/** Przerysowanie tylko, gdy zmienia się to, co gra (podświetlanie pasujących tonacji). */
export const usePlaying = () => useSyncExternalStore(engine.subscribe, () =>
  DECKS.map((d) => (engine.decks[d].playing ? `${engine.decks[d].key}:${engine.decks[d].musicalKey?.camelot}` : '')).join('|'));

export const fmtTime = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;

export function usePrefs() {
  useSyncExternalStore(prefs.subscribe, prefs.getVersion);
  return prefs.values;
}

/** Czy Load Lock jest włączony. Przerysowuje przy zmianie ustawienia; granie śledzi usePlaying. */
export function useLoadLock() {
  return usePrefs().loadLock;
}
