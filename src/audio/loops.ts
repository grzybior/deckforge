// Długości pętli w beatach i czysta matematyka ich granic (w czasie utworu, więc pitch skaluje je sam).
export const LOOP_SIZES = [0.25, 0.5, 1, 2, 4, 8, 16] as const;
export const MIN_BEATS = 0.125;
export const MAX_BEATS = 16;
/** Pady 1-4 w trybie Loop oraz drugi zestaw z wciśniętym SHIFT. */
export const PAD_LOOPS = [0.5, 1, 2, 4] as const;
export const PAD_LOOPS_SHIFT = [0.25, 0.125, 8, 16] as const;

export const loopId = (beats: number) => (beats < 1 ? `loop1_${1 / beats}` : `loop${beats}`);
export const loopLabel = (beats: number) => (beats < 1 ? `1/${1 / beats}` : String(beats));

/** Początek nowej pętli: krótkie łapią siatkę swojej długości, dłuższe - ostatni beat. */
export function loopStart(position: number, beatOffset: number, bpm: number, beats: number) {
  const unit = (60 / bpm) * Math.min(1, beats);
  return Math.max(0, beatOffset + Math.floor((position - beatOffset) / unit + 1e-6) * unit);
}

export function wrapPosition(p: number, start: number, end: number) {
  return p < end || end <= start ? p : start + ((p - start) % (end - start));
}
