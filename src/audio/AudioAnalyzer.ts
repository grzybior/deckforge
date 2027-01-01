// Głośność (uproszczone LUFS wg BS.1770) i punkty startowe. Czyste funkcje: Worker, silnik i testy.

export const TARGET_LUFS = -14;
export const GAIN_MIN_DB = -12;
export const GAIN_MAX_DB = 9;
const SILENCE = Math.pow(10, -42 / 20);

export interface Levels { loudnessDb: number | null; peakDb: number | null; firstSoundTime: number; autoCueTime: number }

/** Filtr K: podbicie góry + górnoprzepustowy (współczynniki przeliczone na dowolną częstotliwość). */
function kFilter(sr: number) {
  const make = (f0: number, q: number) => {
    const K = Math.tan((Math.PI * f0) / sr), a0 = 1 + K / q + K * K;
    return { K, a0, a1: (2 * (K * K - 1)) / a0, a2: (1 - K / q + K * K) / a0 };
  };
  const s = make(1681.974450955533, 0.7071752369554196), h = make(38.13547087602444, 0.5003270373238773);
  const Vh = Math.pow(10, 3.999843853973347 / 20), Vb = Math.pow(Vh, 0.4996667741545416), Q = 0.7071752369554196;
  const b0 = (Vh + (Vb * s.K) / Q + s.K * s.K) / s.a0, b1 = (2 * (s.K * s.K - Vh)) / s.a0, b2 = (Vh - (Vb * s.K) / Q + s.K * s.K) / s.a0;
  let x1 = 0, x2 = 0, y1 = 0, y2 = 0, z1 = 0, z2 = 0;
  return (x: number) => {
    const y = b0 * x + b1 * x1 + b2 * x2 - s.a1 * y1 - s.a2 * y2;
    const z = y - 2 * y1 + y2 - h.a1 * z1 - h.a2 * z2;
    x2 = x1; x1 = x; y2 = y1; y1 = y; z2 = z1; z1 = z;
    return z;
  };
}

/** Średnia głośność bloków 400 ms z bramką: cisza i ciche intro/outro nie zaniżają wyniku. */
export function loudness(mono: Float32Array, sr: number): number | null {
  const block = Math.max(1, Math.round(sr * 0.4));
  const filter = kFilter(sr);
  const powers: number[] = [];
  let sum = 0, n = 0;
  for (let i = 0; i < mono.length; i++) {
    const v = filter(mono[i]);
    sum += v * v;
    if (++n === block || (i === mono.length - 1 && !powers.length)) {
      powers.push((2 * sum) / n); // 2x: przybliżenie sumy kanałów stereo z sygnału mono
      sum = 0; n = 0;
    }
  }
  const db = (p: number) => -0.691 + 10 * Math.log10(p);
  const mean = (a: number[]) => a.reduce((s, v) => s + v, 0) / a.length;
  const audible = powers.filter((p) => db(p) > -70);
  if (!audible.length) return null;
  const gate = db(mean(audible)) - 10;
  return Math.round(db(mean(audible.filter((p) => db(p) > gate))) * 100) / 100;
}

export function peakDb(mono: Float32Array): number | null {
  let peak = 0;
  for (let i = 0; i < mono.length; i++) peak = Math.max(peak, Math.abs(mono[i]));
  return peak > 0 ? Math.round(2000 * Math.log10(peak)) / 100 : null;
}

/** Korekcja do -14 LUFS, w granicach -12..+9 dB; podbicie nie wypycha szczytów ponad 0 dBFS. */
export function gainFor(loudnessDb: number | null, peak: number | null = null): number {
  if (loudnessDb === null || !Number.isFinite(loudnessDb)) return 0;
  let db = Math.max(GAIN_MIN_DB, Math.min(GAIN_MAX_DB, TARGET_LUFS - loudnessDb));
  if (peak !== null && db > 0) db = Math.min(db, Math.max(0, -peak));
  return Math.round(db * 100) / 100;
}

/** Pierwsza próbka głośniejsza niż -42 dBFS (z zapasem 5 ms, żeby nie uciąć ataku). */
export function firstSound(mono: Float32Array, sr: number): number {
  for (let i = 0; i < mono.length; i++) if (Math.abs(mono[i]) > SILENCE) return Math.max(0, i / sr - 0.005);
  return 0;
}

/** Ostatnia słyszalna próbka (koniec dźwięku dla Automixu). */
export function lastSound(mono: Float32Array, sr: number): number {
  for (let i = mono.length - 1; i >= 0; i--) if (Math.abs(mono[i]) > SILENCE) return (i + 1) / sr;
  return mono.length / sr;
}

/** Pierwszy punkt siatki beatów nie wcześniejszy niż koniec ciszy. */
export function beatOne(sound: number, bpm: number, offset: number): number {
  const beat = 60 / bpm;
  return Math.max(0, offset + Math.ceil((sound - 0.05 - offset) / beat) * beat);
}

/** Pierwsze mocne uderzenie: beat z siatki, na którym szczyt sięga 40% typowego szczytu utworu. */
export function firstStrongBeat(mono: Float32Array, sr: number, sound: number, bpm: number | null, offset: number): number {
  const win = Math.round(sr * 0.02);
  const peaks: number[] = [];
  for (let i = 0; i < mono.length; i += win) {
    let p = 0;
    for (let j = i; j < Math.min(mono.length, i + win); j++) p = Math.max(p, Math.abs(mono[j]));
    peaks.push(p);
  }
  const strong = 0.4 * ([...peaks].sort((a, b) => a - b)[Math.floor(peaks.length * 0.95)] ?? 0);
  if (!(strong > 0)) return sound;
  const hit = (t: number) => peaks.slice(Math.max(0, Math.floor((t - 0.03) / 0.02)), Math.ceil((t + 0.05) / 0.02)).some((p) => p >= strong);
  if (!bpm) {
    const i = peaks.findIndex((p, n) => n * 0.02 >= sound - 0.02 && p >= strong);
    return i < 0 ? sound : Math.max(sound, i * 0.02);
  }
  const start = beatOne(sound, bpm, offset);
  for (let t = start; t < mono.length / sr && t < sound + 90; t += 60 / bpm) if (hit(t)) return t;
  return start;
}

export function levels(mono: Float32Array, sr: number, bpm: number | null, offset: number): Levels {
  const sound = firstSound(mono, sr);
  return { loudnessDb: loudness(mono, sr), peakDb: peakDb(mono), firstSoundTime: sound, autoCueTime: firstStrongBeat(mono, sr, sound, bpm, offset) };
}
