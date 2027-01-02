// Nagrywanie Mastera: worklet -> IPC -> plik WAV na dysku, paczka po paczce. MP3 robi potem ffmpeg (jeśli jest).
import { engine } from '../audio/AudioEngine';
import { prefs } from '../library/prefs';
import { onFrame } from '../ui/frame';
import { elapsed } from '../library/session';

class Recorder {
  state: 'idle' | 'starting' | 'recording' | 'stopping' = 'idle';
  version = 0;
  onNotice: (m: string) => void = () => {};
  private listeners = new Set<() => void>();
  private node: AudioWorkletNode | null = null;
  private writes: Promise<unknown> = Promise.resolve();
  private stopping: Promise<void> | null = null;
  private frames = 0;
  private rate = 48000;
  private wantMp3 = false;
  private done: (() => void) | null = null;

  subscribe = (fn: () => void) => {
    this.listeners.add(fn);
    return () => void this.listeners.delete(fn);
  };
  getVersion = () => this.version;
  private setState(s: Recorder['state']) {
    this.state = s;
    this.version++;
    this.listeners.forEach((l) => l());
  }

  /** Czas faktycznie zapisanego dźwięku. */
  time = () => elapsed((this.frames / this.rate) * 1000);
  /** Aktualizacja licznika prosto do DOM. */
  bind(el: HTMLElement) {
    return onFrame(() => { const t = this.time(); if (el.textContent !== t) el.textContent = t; });
  }

  async start() {
    if (this.state !== 'idle') return;
    this.setState('starting');
    try {
      await engine.init();
      await engine.ctx.resume();
      this.rate = engine.ctx.sampleRate;
      const format = prefs.values.recordFormat;
      await window.dj.recordStart(format, this.rate);
      this.wantMp3 = format === 'mp3';
      this.frames = 0;
      this.writes = Promise.resolve();
      const node = (this.node = await engine.createRecorderTap());
      node.port.onmessage = (e) => {
        if (e.data.pcm) {
          const pcm: Int16Array = e.data.pcm;
          this.frames += pcm.length / 2;
          this.write(new Uint8Array(pcm.buffer, pcm.byteOffset, pcm.byteLength));
        } else if (e.data.done) this.done?.();
      };
      this.setState('recording');
    } catch (e) {
      this.cleanup();
      await window.dj.recordStop().catch(() => {});
      this.setState('idle');
      this.onNotice(`Nie można rozpocząć nagrywania: ${(e as Error).message}`);
    }
  }

  private cleanup() {
    if (this.node) engine.releaseRecorderTap(this.node);
    this.node = null;
    this.done = null;
  }

  stop(): Promise<void> {
    if (this.state !== 'recording') return this.stopping ?? Promise.resolve();
    this.setState('stopping');
    return (this.stopping = new Promise<void>((resolve) => {
      let finished = false;
      const finish = async () => {
        if (finished) return;
        finished = true;
        clearTimeout(timer);
        await this.writes;
        this.cleanup();
        const path = await window.dj.recordStop().catch(() => null);
        this.setState('idle');
        if (path) {
          this.onNotice(this.wantMp3 && path.endsWith('.wav')
            ? `Nagranie zapisane jako WAV: ${path}. Aby dostawać MP3, dodaj FFmpeg w Ustawieniach → Źródła zewnętrzne.`
            : `Nagranie zapisane: ${path}`);
        }
        resolve();
      };
      const timer = setTimeout(() => void finish(), 5000); // worklet nie odpowiada - zamykamy to, co jest
      this.done = () => void finish();
      this.node!.port.postMessage('stop');
    }));
  }

  private write(bytes: Uint8Array) {
    this.writes = this.writes.then(() => window.dj.recordChunk(bytes)).catch((e) => {
      this.onNotice(`Błąd zapisu nagrania: ${(e as Error).message}`);
      void this.stop();
    });
  }

  toggle() {
    return this.state === 'recording' ? this.stop() : this.start();
  }
}

export const recorder = new Recorder();
