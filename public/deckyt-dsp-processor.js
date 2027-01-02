// Mierniki VU w wątku audio: szczyt i RMS trzech wejść (deck A, deck B, Master), wysyłane ok. 45 razy na sekundę.
// Wygładzanie EQ/filtrów robią natywne węzły Web Audio, a roll i pętle - deck-processor.js (też wątek audio).
const INPUTS = 3;

class DeckytDspProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    this.peak = new Float32Array(INPUTS);
    this.sum = new Float64Array(INPUTS);
    this.lr = new Float32Array(INPUTS * 2);
    this.frames = 0;
    this.interval = Math.round(sampleRate / 45);
  }

  process(inputs) {
    let length = 128;
    for (let n = 0; n < INPUTS; n++) {
      const channels = inputs[n] || [];
      for (let c = 0; c < channels.length; c++) {
        const channel = channels[c];
        length = channel.length;
        for (let i = 0; i < channel.length; i++) {
          const v = Math.abs(channel[i]);
          if (v > this.peak[n]) this.peak[n] = v;
          if (c < 2 && v > this.lr[n * 2 + c]) this.lr[n * 2 + c] = v;
          if (channels.length === 1 && v > this.lr[n * 2 + 1]) this.lr[n * 2 + 1] = v; // mono na oba słupki
          this.sum[n] += (v * v) / inputs[n].length;
        }
      }
    }
    this.frames += length;
    if (this.frames >= this.interval) {
      this.port.postMessage({ peak: Array.from(this.peak), lr: Array.from(this.lr), rms: Array.from(this.sum, (s) => Math.sqrt(s / this.frames)) });
      this.peak.fill(0);
      this.lr.fill(0);
      this.sum.fill(0);
      this.frames = 0;
    }
    return true;
  }
}
registerProcessor('deckyt-dsp-processor', DeckytDspProcessor);
