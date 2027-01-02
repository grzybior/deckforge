// Kolejka skanowania: dostępność -> audio -> analiza w Web Workerze. Limit równoległości i odstęp dla YouTube.
import type { Analysis } from '../audio/analysis';
import { toMono } from '../audio/KeyAnalyzer';
import { gainFor } from '../audio/AudioAnalyzer';
import { compressWave, keyLabel, videoId } from './track';
import type { Availability, DjApi, TrackMetadata } from '../../shared/types';

export interface Analysed { duration: number; analysis: Analysis }
export type Analyse = (data: ArrayBuffer, signal: AbortSignal) => Promise<Analysed>;
export interface ScanProgress { done: number; total: number; active: string[]; running: boolean; message: string }

/** Domyślna analiza: dekodowanie poza kontekstem grającym + osobny Worker na utwór. */
export const analyseInWorker: Analyse = async (data, signal) => {
  const ctx = new OfflineAudioContext(2, 1, 44100);
  const buffer = await ctx.decodeAudioData(data).catch(() => { throw new Error('Uszkodzony lub nieobsługiwany plik'); });
  if (signal.aborted) throw new DOMException('stop', 'AbortError');
  const mono = toMono(buffer);
  const worker = new Worker(new URL('../audio/analysis.worker.ts', import.meta.url), { type: 'module' });
  const stop = () => worker.terminate();
  try {
    const analysis = await new Promise<Analysis>((resolve, reject) => {
      signal.addEventListener('abort', () => reject(new DOMException('stop', 'AbortError')), { once: true });
      worker.onmessage = (e) => resolve(e.data);
      worker.onerror = () => reject(new Error('Analiza nie powiodła się'));
      worker.postMessage({ mono, sampleRate: buffer.sampleRate }, [mono.buffer]);
    });
    return { duration: buffer.duration, analysis };
  } finally {
    stop();
  }
};

/** Scala wynik analizy z wpisem; ręcznie poprawione BPM i siatka zostają (chyba że force). */
export function applyAnalysis(t: TrackMetadata, { duration, analysis }: Analysed, force: boolean): TrackMetadata {
  const locked = t.bpmLocked && !force;
  return {
    ...t,
    duration,
    status: 'available',
    errorReason: undefined,
    originalBpm: analysis.bpm,
    bpm: locked ? t.bpm : analysis.bpm,
    bpmLocked: locked,
    beatGridOffset: locked ? t.beatGridOffset : analysis.beatOffset,
    key: analysis.key ? keyLabel(analysis.key) : null,
    camelot: analysis.key?.camelot ?? null,
    waveformPeaks: compressWave(analysis.wave),
    analyzedAt: Date.now(),
    loudnessDb: analysis.loudnessDb ?? null,
    autoGainDb: gainFor(analysis.loudnessDb ?? null, analysis.peakDb ?? null),
    firstSoundTime: analysis.firstSoundTime,
    autoCueTime: analysis.autoCueTime,
  };
}

interface Options {
  api: Pick<DjApi, 'fileExists' | 'readFile' | 'ytCheck' | 'ytDownload' | 'ytRead' | 'ytCancel'>;
  analyse?: Analyse;
  concurrency?: number;
  youtubeDelayMs?: number;
  onTrack: (id: string, patch: (t: TrackMetadata) => TrackMetadata) => void;
  onProgress: (p: ScanProgress) => void;
}

export class PlaylistScanner {
  private controller: AbortController | null = null;
  private downloading = new Set<string>();
  private nextYoutube = 0;

  constructor(private o: Options) {}

  get running() {
    return !!this.controller;
  }

  stop() {
    this.controller?.abort();
    this.downloading.forEach((id) => void this.o.api.ytCancel(id));
  }

  async scan(tracks: TrackMetadata[], force = false) {
    if (this.controller) return;
    const controller = (this.controller = new AbortController());
    const { signal } = controller;
    // gotowe utwory: tylko weryfikacja dostępności, bez ponownej analizy
    const queue = [...tracks];
    const active = new Map<string, string>();
    let done = 0;
    let message = '';
    let youtubeBlocked = false;
    const report = (running = true) => this.o.onProgress({ done, total: tracks.length, active: [...active.keys()], running, message });
    report();

    const worker = async () => {
      while (!signal.aborted) {
        const t = queue.shift();
        if (!t) return;
        if (t.sourceType === 'youtube' && youtubeBlocked) { done++; report(); continue; }
        active.set(t.id, t.title);
        report();
        try {
          await this.process(t, force, signal);
        } catch (e) {
          if (signal.aborted) return;
          const err = e as Error & { rateLimited?: boolean; transient?: boolean };
          if (/NEEDS_TOOLS/.test(err.message)) {
            // brak yt-dlp to nie wada utworu - zostawiamy jego status i pomijamy resztę z sieci
            youtubeBlocked = true;
            message = 'Utwory z sieci pominięte: skonfiguruj Ustawienia → Źródła zewnętrzne.';
            done++;
            continue;
          }
          if (err.rateLimited) { youtubeBlocked = true; message = err.message; }
          const reason = err.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '').slice(0, 200);
          this.o.onTrack(t.id, (x) => ({ ...x, status: err.transient ? 'pending' : 'unavailable', errorReason: reason }));
        } finally {
          active.delete(t.id);
        }
        done++;
        report();
      }
    };
    try {
      await Promise.all(Array.from({ length: Math.max(1, Math.min(3, this.o.concurrency ?? 2)) }, worker));
    } finally {
      this.controller = null;
      if (signal.aborted) message = 'Skanowanie zatrzymane';
      report(false);
    }
  }

  private async process(t: TrackMetadata, force: boolean, signal: AbortSignal) {
    const { api } = this.o;
    const youtube = t.sourceType === 'youtube';
    const analysed = !!t.analyzedAt && !!t.waveformPeaks && t.loudnessDb !== undefined && !force;
    if (youtube) {
      // odstęp między zapytaniami, żeby nie prowokować limitów YouTube
      const wait = Math.max(0, this.nextYoutube - Date.now());
      this.nextYoutube = Date.now() + wait + (this.o.youtubeDelayMs ?? 1500);
      await new Promise((r) => setTimeout(r, wait));
      if (signal.aborted) return;
      const a: Availability = await api.ytCheck(videoId(t));
      if (a.status === 'unknown') throw Object.assign(new Error(a.reason ?? 'Błąd sieci'), { transient: true, rateLimited: a.rateLimited });
      if (a.status === 'unavailable') throw new Error(a.reason ?? 'Niedostępny');
      if (analysed) return this.o.onTrack(t.id, (x) => ({ ...x, status: 'available', errorReason: undefined, duration: x.duration ?? a.duration }));
    } else {
      if (!(await api.fileExists(t.pathOrUrl))) throw new Error('Brak pliku na dysku');
      if (analysed) return this.o.onTrack(t.id, (x) => ({ ...x, status: 'available', errorReason: undefined }));
    }
    let data: ArrayBuffer;
    if (youtube) {
      const id = videoId(t);
      this.downloading.add(id);
      try {
        await api.ytDownload(id);
        data = await api.ytRead(id);
      } catch (e) {
        throw Object.assign(e as Error, { transient: true });
      } finally {
        this.downloading.delete(id);
      }
    } else data = await api.readFile(t.pathOrUrl);
    if (signal.aborted) return;
    const result = await (this.o.analyse ?? analyseInWorker)(data, signal);
    this.o.onTrack(t.id, (x) => applyAnalysis(x, result, force));
  }
}
