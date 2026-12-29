// Trwałe metadane utworów (siatka i tonacja) w localStorage.
import type { TrackKey } from './KeyAnalyzer';

export interface Grid { bpm: number; offset: number }

function read<T>(k: string): T | null {
  try { return JSON.parse(localStorage.getItem(k) ?? 'null') as T | null; } catch { return null; }
}
function write(k: string, v: unknown) {
  try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* brak miejsca */ }
}

export const readGrid = (track: string) => read<Grid>(`grid:${track}`);
export const saveGrid = (track: string, g: Grid) => write(`grid:${track}`, g);
export const readKey = (track: string) => read<TrackKey>(`key:${track}`);
export const saveKey = (track: string, k: TrackKey | null) => { if (k) write(`key:${track}`, k); };
