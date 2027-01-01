// Zbiera Master jako stereo 16-bit i oddaje paczkami co ~1 s.
class RecorderProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    this.buffer = new Int16Array(Math.round(sampleRate) * 2);
    this.n = 0;
    this.stopped = false;
    this.port.onmessage = () => { this.stopped = true; this.flush(); this.port.postMessage({ done: true }); };
  }
  flush() {
    if (!this.n) return;
    const pcm = this.buffer.slice(0, this.n);
    this.port.postMessage({ pcm }, [pcm.buffer]);
    this.n = 0;
  }
  process(inputs) {
    if (this.stopped) return false;
    const left = inputs[0][0], right = inputs[0][1] || left;
    const frames = left ? left.length : 128; // brak sygnału = cisza, czas nagrania musi się zgadzać
    for (let i = 0; i < frames; i++) {
      for (const s of [left ? left[i] : 0, right ? right[i] : 0]) {
        this.buffer[this.n++] = Math.max(-32768, Math.min(32767, Math.round(s * 32767)));
      }
      if (this.n >= this.buffer.length) this.flush();
    }
    return true;
  }
}
registerProcessor('recorder-processor', RecorderProcessor);
