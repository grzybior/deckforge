import { analyse } from './analysis';

self.onmessage = (e: MessageEvent<{ mono: Float32Array; sampleRate: number }>) => {
  const r = analyse(e.data.mono, e.data.sampleRate);
  (self as unknown as Worker).postMessage(r, [r.wave.peak.buffer, r.wave.low.buffer, r.wave.mid.buffer, r.wave.high.buffer]);
};
