// Analiza harmoniczna: chromagram (FFT) + profile Krumhansla-Schmucklera + koło Camelot.
export interface TrackKey {
  name: string; // np. "Am"
  camelot: string; // np. "8A"
  number: number; // 1-12
  letter: 'A' | 'B';
}

const NAMES = ['C', 'C#', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'Ab', 'A', 'Bb', 'B'];
const MAJOR = [6.35, 2.23, 3.48, 2.33, 4.38, 4.09, 2.52, 5.19, 2.39, 3.66, 2.29, 2.88];
const MINOR = [6.33, 2.68, 3.52, 5.38, 2.6, 3.53, 2.54, 4.75, 3.98, 2.69, 3.34, 3.17];
// kolory koła Camelot, indeks = numer - 1
const COLORS = ['#56f1da', '#7df2aa', '#aef589', '#e8daa1', '#ffbfa7', '#fdafb7', '#fdaacc', '#f2abe4', '#ddb4fd', '#becdfd', '#8ee4f9', '#55f0f0'];

export const camelotColor = (k: TrackKey) => COLORS[k.number - 1];

/** tonic: 0 = C ... 11 = B */
export function toTrackKey(tonic: number, minor: boolean): TrackKey {
  const relativeMajor = minor ? (tonic + 3) % 12 : tonic;
  const number = ((relativeMajor * 7 + 7) % 12) + 1;
  const letter = minor ? 'A' : 'B';
  return { name: `${NAMES[tonic]}${minor ? 'm' : ''}`, camelot: `${number}${letter}`, number, letter };
}

/** Zgodne harmonicznie: ta sama tonacja, ±1 na kole (ta sama litera) albo zamiana A<->B. */
export function compatible(a: TrackKey, b: TrackKey): boolean {
  if (a.number === b.number) return true;
  const distance = Math.abs(a.number - b.number);
  return a.letter === b.letter && (distance === 1 || distance === 11);
}

function fft(re: Float32Array, im: Float32Array) {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) { [re[i], re[j]] = [re[j], re[i]]; [im[i], im[j]] = [im[j], im[i]]; }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const ang = (-2 * Math.PI) / len;
    for (let k = 0; k < len / 2; k++) {
      const wr = Math.cos(ang * k), wi = Math.sin(ang * k);
      for (let p = k; p < n; p += len) {
        const q = p + len / 2;
        const tr = re[q] * wr - im[q] * wi, ti = re[q] * wi + im[q] * wr;
        re[q] = re[p] - tr; im[q] = im[p] - ti;
        re[p] += tr; im[p] += ti;
      }
    }
  }
}

export function chromagram(x: Float32Array, sr: number): Float64Array {
  const dec = Math.max(1, Math.floor(sr / 11025));
  const rate = sr / dec;
  const N = 8192;
  const len = Math.floor(x.length / dec);
  const chroma = new Float64Array(12);
  if (len < N) return chroma;
  const step = Math.max(N, Math.floor((len - N) / 150));
  for (let start = 0; start + N <= len; start += step) {
    const re = new Float32Array(N), im = new Float32Array(N);
    for (let i = 0; i < N; i++) {
      let s = 0;
      for (let d = 0; d < dec; d++) s += x[(start + i) * dec + d];
      re[i] = (s / dec) * (0.5 - 0.5 * Math.cos((2 * Math.PI * i) / N));
    }
    fft(re, im);
    for (let k = Math.ceil((55 * N) / rate); k < (2000 * N) / rate; k++) {
      const midi = 69 + 12 * Math.log2((k * rate) / N / 440);
      chroma[((Math.round(midi) % 12) + 12) % 12] += Math.hypot(re[k], im[k]);
    }
  }
  return chroma;
}

function correlation(a: number[], b: number[]) {
  const ma = a.reduce((s, v) => s + v, 0) / 12, mb = b.reduce((s, v) => s + v, 0) / 12;
  let num = 0, da = 0, db = 0;
  for (let i = 0; i < 12; i++) {
    num += (a[i] - ma) * (b[i] - mb);
    da += (a[i] - ma) ** 2;
    db += (b[i] - mb) ** 2;
  }
  return num / Math.sqrt(da * db || 1);
}

export function analyzeKey(mono: Float32Array, sr: number): TrackKey | null {
  const chroma = chromagram(mono, sr);
  if (chroma.every((v) => v < 1e-3)) return null;
  let best = { tonic: 0, minor: false, r: -2 };
  for (let tonic = 0; tonic < 12; tonic++) {
    const rotated = Array.from({ length: 12 }, (_, i) => chroma[(i + tonic) % 12]);
    for (const minor of [false, true]) {
      const r = correlation(rotated, minor ? MINOR : MAJOR);
      if (r > best.r) best = { tonic, minor, r };
    }
  }
  return toTrackKey(best.tonic, best.minor);
}

export function toMono(buffer: AudioBuffer): Float32Array {
  const mono = buffer.getChannelData(0).slice();
  if (buffer.numberOfChannels > 1) {
    const right = buffer.getChannelData(1);
    for (let i = 0; i < mono.length; i++) mono[i] = (mono[i] + right[i]) / 2;
  }
  return mono;
}
