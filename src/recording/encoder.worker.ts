import { createEncoder } from './encoder';

let encoder: ReturnType<typeof createEncoder>;
const post = (bytes: Uint8Array) => {
  if (!bytes.length) return;
  const copy = bytes.slice();
  (self as unknown as Worker).postMessage({ bytes: copy }, [copy.buffer]);
};
self.onmessage = (e: MessageEvent) => {
  const m = e.data;
  if (m.format) encoder = createEncoder(m.format, m.sampleRate);
  else if (m.pcm) post(encoder.encode(m.pcm));
  else if (m.end) { post(encoder.finish()); (self as unknown as Worker).postMessage({ done: true }); }
};
