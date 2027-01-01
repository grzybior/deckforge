// Dobór harmoniczny: koło Camelot + tempo (także w połowie / podwójnie).
export interface Mixable { bpm?: number | null; camelot?: string | null }

/** 0 = ta sama tonacja, 1 = sąsiad na kole lub zamiana A/B, null = nie pasuje. */
export function keyDistance(a?: string | null, b?: string | null): 0 | 1 | null {
  const x = /^(\d{1,2})([AB])$/.exec(a ?? ''), y = /^(\d{1,2})([AB])$/.exec(b ?? '');
  if (!x || !y) return null;
  const step = Math.min((+x[1] - +y[1] + 12) % 12, (+y[1] - +x[1] + 12) % 12);
  if (step === 0) return x[2] === y[2] ? 0 : 1;
  return step === 1 && x[2] === y[2] ? 1 : null;
}

/** Względna różnica tempa (0.04 = 4%), z uwzględnieniem ×2 i ÷2. */
export function tempoDistance(current?: number | null, next?: number | null): number {
  if (!current || !next) return Infinity;
  return Math.min(...[0.5, 1, 2].map((f) => Math.abs((next * f) / current - 1)));
}

/** Kolejność preferencji: pasująca tonacja w tolerancji tempa → najbliższe tempo → kolejność listy. */
export function pickHarmonic<T extends Mixable>(current: Mixable, list: T[], tolerance: number): T | null {
  const scored = list.map((c, index) => ({ c, index, key: keyDistance(current.camelot, c.camelot), tempo: tempoDistance(current.bpm, c.bpm) }));
  const inRange = scored.filter((s) => s.tempo <= tolerance + 1e-9);
  const harmonic = inRange.filter((s) => s.key !== null).sort((a, b) => a.key! - b.key! || a.tempo - b.tempo || a.index - b.index);
  const byTempo = inRange.sort((a, b) => a.tempo - b.tempo || a.index - b.index);
  return (harmonic[0] ?? byTempo[0] ?? scored[0])?.c ?? null;
}
