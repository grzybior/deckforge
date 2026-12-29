// Czyste funkcje na TrackMetadata (używane przez silnik, skaner i tabelę).
import { toTrackKey, type TrackKey } from '../audio/KeyAnalyzer';
import type { Waveform } from '../audio/analysis';
import type { HotCue, TrackMetadata, WaveformPeaks } from '../../shared/types';

export const CUE_COLORS = ['#f43f5e', '#22c55e', '#eab308', '#a855f7'];
export const PEAK_POINTS = 3000;
const NAMES = ['C', 'C#', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'Ab', 'A', 'Bb', 'B'];

export const videoId = (t: TrackMetadata) => (t.sourceType === 'youtube' ? t.pathOrUrl.slice(-11) : '');
/** Ten sam klucz dla decka i playlisty - po nim zapisywane są zmiany. */
export const trackKey = (t: Pick<TrackMetadata, 'sourceType' | 'pathOrUrl'>) =>
  t.sourceType === 'youtube' ? `yt:${t.pathOrUrl.slice(-11)}` : `path:${t.pathOrUrl}`;

export function newTrack(init: Pick<TrackMetadata, 'sourceType' | 'pathOrUrl' | 'title' | 'artist'> & { duration?: number | null }): TrackMetadata {
  return {
    id: crypto.randomUUID(), duration: null, status: 'pending', bpm: null, originalBpm: null, bpmLocked: false,
    beatGridOffset: 0, key: null, camelot: null, waveformPeaks: null, hotCues: [], savedLoops: [], analyzedAt: null, ...init,
  };
}

export const keyLabel = (k: TrackKey) => `${k.name.replace(/m$/, '')} ${k.letter === 'A' ? 'minor' : 'major'}`;

export function parseKey(key: string | null): TrackKey | null {
  if (!key) return null;
  const [note, mode] = key.split(' ');
  const tonic = NAMES.indexOf(note);
  return tonic < 0 ? null : toTrackKey(tonic, mode === 'minor');
}

export const cueTimes = (cues: HotCue[]) => [0, 1, 2, 3].map((i) => cues.find((c) => c.index === i)?.time ?? null);
export const toHotCues = (times: (number | null)[]): HotCue[] =>
  times.flatMap((time, index) => (time === null ? [] : [{ index, time, label: `Cue ${index + 1}`, color: CUE_COLORS[index] }]));

const encode = (a: Uint8Array) => btoa(String.fromCharCode(...a));
const decode = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

export function compressWave(w: Waveform, points = PEAK_POINTS): WaveformPeaks {
  const n = Math.min(points, w.peak.length);
  const shrink = (a: Uint8Array) => {
    const out = new Uint8Array(n);
    for (let i = 0; i < a.length; i++) {
      const j = Math.floor((i * n) / a.length);
      if (a[i] > out[j]) out[j] = a[i];
    }
    return encode(out);
  };
  return { points: n, peak: shrink(w.peak), low: shrink(w.low), mid: shrink(w.mid), high: shrink(w.high) };
}

export function expandWave(p: WaveformPeaks, duration: number): Waveform {
  return { binsPerSec: p.points / duration, peak: decode(p.peak), low: decode(p.low), mid: decode(p.mid), high: decode(p.high) };
}

export type Light = 'green' | 'yellow' | 'red';
export const light = (t: TrackMetadata): Light =>
  t.status === 'unavailable' ? 'red' : t.status === 'available' && t.analyzedAt ? 'green' : 'yellow';

/** ÷2 / ×2 / ręczna wartość: blokuje BPM przed nadpisaniem przez skaner. */
export function withBpm(t: TrackMetadata, bpm: number): TrackMetadata {
  if (!(bpm >= 40 && bpm <= 300)) return t;
  return { ...t, bpm: Math.round(bpm * 100) / 100, bpmLocked: true };
}
