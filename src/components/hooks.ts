import { useEffect, useRef, useSyncExternalStore } from 'react';
import { engine } from '../audio/AudioEngine';
import { midi } from '../midi/MidiManager';
import { library } from '../library/store';
import { keyboard } from '../input/KeyboardManager';

export const useEngine = () => useSyncExternalStore(engine.subscribe, engine.getVersion);
export const useLibrary = () => useSyncExternalStore(library.subscribe, library.getVersion);
export const useKeyboard = () => useSyncExternalStore(keyboard.subscribe, keyboard.getVersion);
export const useMidi = () => useSyncExternalStore(midi.subscribe, midi.getVersion);

export function useRaf(fn: () => void) {
  const ref = useRef(fn);
  ref.current = fn;
  useEffect(() => {
    let id = 0;
    const loop = () => { ref.current(); id = requestAnimationFrame(loop); };
    id = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(id);
  }, []);
}

export const fmtTime = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
