// Czyste funkcje DSP (uruchamiane w Web Workerze, testowane w Node).
import { analyzeKey, type TrackKey } from './KeyAnalyzer';
import { levels, type Levels } from './AudioAnalyzer';
export const BINS_PER_SEC = 150;

export interface Waveform { binsPerSec: number; peak: Uint8Array; low: Uint8Array; mid: Uint8Array; high: Uint8Array }
export interface Analysis extends Partial<Levels> { wave: Waveform; bpm: number | null; beatOffset: number; key: TrackKey | null }

export function waveform(x: Float32Array, sr: number): Waveform {
  const n = Math.ceil((x.length / sr) * BINS_PER_SEC);
  const w = { binsPerSec: BINS_PER_SEC, peak: new Uint8Array(n), low: new Uint8Array(n), mid: new Uint8Array(n), high: new Uint8Array(n) };
  const aL = 1 - Math.exp((-2 * Math.PI * 200) / sr);
  const aH = 1 - Math.exp((-2 * Math.PI * 2500) / sr);
  let lp = 0, lp2 = 0;
  for (let b = 0; b < n; b++) {
    const from = Math.floor((b * sr) / BINS_PER_SEC);
    const to = Math.min(x.length, Math.floor(((b + 1) * sr) / BINS_PER_SEC));
    let p = 0, l = 0, m = 0, h = 0;
    for (let i = from; i < to; i++) {
      const s = x[i];
      lp += aL * (s - lp);
      lp2 += aH * (s - lp2);
      p = Math.max(p, Math.abs(s));
      l = Math.max(l, Math.abs(lp));
      m = Math.max(m, Math.abs(lp2 - lp));
      h = Math.max(h, Math.abs(s - lp2));
    }
    const q = (v: number) => Math.min(255, Math.round(v * 255));
    w.peak[b] = q(p); w.low[b] = q(l); w.mid[b] = q(m); w.high[b] = q(h);
  }
  return w;
}

/** Obwiednia onsetów + autokorelacja + dopasowanie "grzebienia" beatów. */
export function detectBpm(x: Float32Array, sr: number): { bpm: number | null; offset: number } {
  const hop = 512;
  const n = Math.floor(x.length / hop);
  const fps = sr / hop;
  if (n < fps * 8) return { bpm: null, offset: 0 };
  const env = new Float32Array(n);
  const a = 1 - Math.exp((-2 * Math.PI * 150) / sr);
  let lp = 0, prevL = 0, prevF = 0;
  for (let f = 0; f < n; f++) {
    let el = 0, ef = 0;
    for (let i = f * hop; i < (f + 1) * hop; i++) {
      lp += a * (x[i] - lp);
      el += lp * lp;
      ef += x[i] * x[i];
    }
    const L = Math.log1p((100 * el) / hop), F = Math.log1p((100 * ef) / hop);
    env[f] = Math.max(0, L - prevL) + 0.5 * Math.max(0, F - prevF);
    prevL = L; prevF = F;
  }
  const mean = env.reduce((s, v) => s + v, 0) / n;
  if (mean < 1e-5) return { bpm: null, offset: 0 };
  const c = env.map((v) => v - mean);
  let bestLag = 0, best = -Infinity;
  for (let lag = Math.floor((fps * 60) / 200); lag <= Math.ceil((fps * 60) / 70); lag++) {
    let s = 0;
    for (let i = 0; i + lag + 1 < n; i++) s += c[i] * (c[i + lag] + 0.5 * (c[i + lag - 1] + c[i + lag + 1]));
    s /= n - lag;
    const w = Math.exp(-0.5 * (Math.log2((fps * 60) / lag / 125) / 0.9) ** 2);
    if (s * w > best) { best = s * w; bestLag = lag; }
  }
  const coarse = (fps * 60) / bestLag;
  const BINS = 64;
  let bpm = coarse, offset = 0, score = -1;
  for (let cand = coarse * 0.975; cand <= coarse * 1.025; cand += 0.02) {
    const period = (fps * 60) / cand;
    const hist = new Float32Array(BINS);
    for (let i = 0; i < n; i++) if (env[i] > mean) hist[Math.floor((((i % period) / period) * BINS)) % BINS] += env[i];
    for (let b = 0; b < BINS; b++) {
      const s = hist[b] + 0.5 * (hist[(b + 1) % BINS] + hist[(b + BINS - 1) % BINS]);
      if (s > score) { score = s; bpm = cand; offset = ((b + 0.5) / BINS) * (60 / cand); }
    }
  }
  if (Math.abs(bpm - Math.round(bpm)) < 0.08) bpm = Math.round(bpm);
  return { bpm: Math.round(bpm * 100) / 100, offset };
}

/** Wybiera, który z czterech uderzeń jest "raz": ten z najmocniejszym przyrostem basu. */
export function findDownbeat(wave: Waveform, bpm: number, offset: number): number {
  const beat = 60 / bpm;
  // faza tuż przed pełnym beatem oznacza uderzenie na samym początku pliku
  offset %= beat;
  if (offset > beat * 0.9) offset -= beat;
  const score = [0, 0, 0, 0];
  const count = [0, 0, 0, 0];
  for (let n = 0; ; n++) {
    const bin = Math.round((offset + n * beat) * wave.binsPerSec);
    if (bin >= wave.low.length) break;
    let after = 0, before = 0;
    // okno z marginesem na zaokrąglenie pozycji beatu
    for (let i = -2; i < 10; i++) after = Math.max(after, wave.low[bin + i] ?? 0);
    for (let i = 0; i < 8; i++) before += (wave.low[bin - 5 - i] ?? 0) / 8;
    if (after < 8) continue; // cisza (np. outro) nie zaniża średniej fazy
    score[n % 4] += Math.max(0, after - before) + 0.25 * after;
    count[n % 4]++;
  }
  const mean = score.map((v, i) => v / (count[i] || 1));
  const top = Math.max(...mean);
  // przy remisie (równa stopa 4/4) zostaje pierwsze wykryte uderzenie
  const phase = mean.findIndex((v) => v >= top * 0.92);
  return offset + phase * beat;
}

export function analyse(x: Float32Array, sr: number): Analysis {
  const { bpm, offset } = detectBpm(x, sr);
  const wave = waveform(x, sr);
  const beatOffset = bpm ? findDownbeat(wave, bpm, offset) : offset;
  return { wave, bpm, beatOffset, key: analyzeKey(x, sr), ...levels(x, sr, bpm, beatOffset) };
}
