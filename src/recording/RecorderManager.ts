// Nagrywanie Mastera: worklet -> Worker (MP3/WAV) -> IPC -> plik na dysku, paczka po paczce.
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
  private worker: Worker | null = null;
  private writes: Promise<unknown> = Promise.resolve();
  private stopping: Promise<void> | null = null;
  private frames = 0;
  private rate = 48000;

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
      let format = prefs.values.recordFormat;
      if (format === 'mp3' && this.rate > 48000) { format = 'wav'; this.onNotice(`MP3 nie obsługuje ${this.rate} Hz – nagrywam WAV.`); }
      await window.dj.recordStart(format, this.rate);
      this.frames = 0;
      this.writes = Promise.resolve();
      const worker = (this.worker = new Worker(new URL('./encoder.worker.ts', import.meta.url), { type: 'module' }));
      this.listen();
      worker.postMessage({ format, sampleRate: this.rate });
      const node = (this.node = await engine.createRecorderTap());
      node.port.onmessage = (e) => {
        if (e.data.pcm) {
          this.frames += e.data.pcm.length / 2;
          worker.postMessage({ pcm: e.data.pcm }, [e.data.pcm.buffer]);
        } else if (e.data.done) worker.postMessage({ end: true });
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
    this.worker?.terminate();
    this.node = this.worker = null;
  }

  stop(): Promise<void> {
    if (this.state !== 'recording') return this.stopping ?? Promise.resolve();
    this.setState('stopping');
    return (this.stopping = new Promise<void>((resolve) => {
      const finish = async () => {
        clearTimeout(timer);
        await this.writes;
        this.cleanup();
        const path = await window.dj.recordStop().catch(() => null);
        this.setState('idle');
        if (path) this.onNotice(`Nagranie zapisane: ${path}`);
        resolve();
      };
      const timer = setTimeout(() => void finish(), 5000); // koder nie odpowiada - zamykamy to, co jest
      const worker = this.worker!;
      const chunk = worker.onmessage;
      worker.onmessage = (e) => (e.data.done ? void finish() : chunk?.call(worker, e));
      this.node!.port.postMessage('stop');
    }));
  }

  private write(bytes: Uint8Array) {
    this.writes = this.writes.then(() => window.dj.recordChunk(bytes)).catch((e) => {
      this.onNotice(`Błąd zapisu nagrania: ${(e as Error).message}`);
      void this.stop();
    });
  }

  /** Odbiór zakodowanych bajtów z Workera. */
  private listen() {
    if (this.worker) this.worker.onmessage = (e) => { if (e.data.bytes) this.write(e.data.bytes); };
  }

  toggle() {
    return this.state === 'recording' ? this.stop() : this.start();
  }
}

export const recorder = new Recorder();
