// AudioWorklet decka: zmienna (także ujemna) prędkość, pętle, roll ze slipem, scratch i Key Lock (WSOLA).
const HOP = 1024; // połowa ziarna WSOLA (~23 ms)
const SEEK = 512; // zakres szukania najlepszego dopasowania
const XFADE = 0.003; // s - mikro-przejście na szwie pętli

class DeckProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    this.ch = null;
    this.pos = 0;
    this.rate = 1;
    this.playing = false;
    this.loop = null;
    this.roll = null;
    this.scratch = false;
    this.keyLock = false;
    this.target = 0;
    this.env = 0;
    this.seq = 0;
    this.tick = 0;
    this.ola = null;
    this.xf = null;
    this.fade = new Float32Array(HOP);
    for (let i = 0; i < HOP; i++) this.fade[i] = 0.5 - 0.5 * Math.cos((Math.PI * i) / HOP);
    this.port.onmessage = (e) => this.onMessage(e.data);
  }

  onMessage(m) {
    const len = this.ch ? this.ch[0].length : 0;
    const clamp = (v) => Math.max(0, Math.min(len - 1, v));
    switch (m.type) {
      case 'load':
        this.ch = m.channels;
        this.pos = 0;
        this.playing = false;
        this.loop = null;
        this.roll = null;
        this.scratch = false;
        this.env = 0;
        this.ola = null;
        this.xf = null;
        break;
      case 'play': this.playing = true; break;
      case 'pause': this.playing = false; break;
      case 'seek':
        this.pos = clamp(m.pos * sampleRate);
        this.target = this.pos;
        this.seq = m.seq;
        this.env = 0; // krótki fade-in zamiast trzasku
        this.ola = null;
        this.xf = null;
        this.roll = null;
        break;
      case 'rate': this.rate = m.rate; break;
      case 'keyLock': this.keyLock = m.on; this.ola = null; break;
      case 'loop':
        this.loop = m.loop ? { start: m.loop.start * sampleRate, end: m.loop.end * sampleRate } : null;
        if (this.loop && m.wrap && this.pos >= this.loop.end) {
          this.jump(this.loop.start + ((this.pos - this.loop.start) % (this.loop.end - this.loop.start)));
        }
        break;
      case 'roll':
        if (m.length) {
          const length = m.length * sampleRate;
          if (this.roll) this.roll.length = length;
          else this.roll = { start: this.pos, length, shadow: this.pos };
        } else if (this.roll) {
          this.pos = clamp(this.roll.shadow); // slip: wracamy tam, gdzie byłby utwór
          this.roll = null;
          this.env = 0;
        }
        this.ola = null;
        break;
      case 'scratchStart': this.scratch = true; this.target = this.pos; this.ola = null; break;
      case 'scratchMove': this.target = clamp(this.target + m.delta * sampleRate); break;
      case 'scratchEnd': this.scratch = false; break;
    }
  }

  /** Skok na szwie pętli: stary sygnał wybrzmiewa przez 3 ms pod nowym, więc nie ma trzasku. */
  jump(to) {
    this.xf = { pos: this.pos, k: 0 };
    this.pos = to;
    this.ola = null;
  }

  sample(c, pos) {
    const s = this.ch[Math.min(c, this.ch.length - 1)];
    const i1 = Math.floor(pos);
    const t = pos - i1;
    const y0 = s[i1 - 1] || 0, y1 = s[i1] || 0, y2 = s[i1 + 1] || 0, y3 = s[i1 + 2] || 0;
    const a = 1.5 * (y1 - y2) + 0.5 * (y3 - y0);
    const b = y0 - 2.5 * y1 + 2 * y2 - 0.5 * y3;
    const d = 0.5 * (y2 - y0);
    return ((a * t + b) * t + d) * t + y1;
  }

  /** Szuka początku następnego ziarna najbardziej podobnego do naturalnej kontynuacji poprzedniego. */
  bestStart(nominal, tail) {
    const s = this.ch[0];
    let best = nominal, score = -Infinity;
    for (let off = -SEEK; off <= SEEK; off += 4) {
      const c = nominal + off;
      if (c < 0 || c + HOP >= s.length) continue;
      let dot = 0, energy = 1e-9;
      for (let i = 0; i < HOP; i += 4) {
        const v = s[c + i];
        dot += v * (s[tail + i] || 0);
        energy += v * v;
      }
      const r = dot / Math.sqrt(energy);
      if (r > score) { score = r; best = c; }
    }
    return best;
  }

  stretched(out, i, gain) {
    const o = this.ola;
    if (o.k >= HOP) {
      o.tail = o.start + HOP;
      o.start = this.bestStart(Math.floor(this.pos), o.tail);
      o.k = 0;
    }
    const w = this.fade[o.k];
    for (let c = 0; c < out.length; c++) {
      const s = this.ch[Math.min(c, this.ch.length - 1)];
      out[c][i] = ((s[o.tail + o.k] || 0) * (1 - w) + (s[o.start + o.k] || 0) * w) * gain;
    }
    o.k++;
  }

  resampled(out, i, gain) {
    for (let c = 0; c < out.length; c++) out[c][i] = this.sample(c, this.pos) * gain;
  }

  crossfade(out, i, gain, step) {
    const x = this.xf;
    const w = ++x.k / (XFADE * sampleRate);
    if (w >= 1) { this.xf = null; return; }
    for (let c = 0; c < out.length; c++) out[c][i] = out[c][i] * w + this.sample(c, x.pos) * gain * (1 - w);
    x.pos += step;
  }

  process(_inputs, outputs) {
    const out = outputs[0];
    const n = out[0].length;
    if (!this.ch) return true;
    const len = this.ch[0].length;
    const ramp = 1 / (0.003 * sampleRate);
    const tau = 0.025 * sampleRate;
    let ended = false;
    for (let i = 0; i < n; i++) {
      let step = 0;
      let level = 1;
      if (this.scratch) {
        step = (this.target - this.pos) / tau;
        level = Math.min(1, Math.abs(step) * 20); // stojąca płyta = cisza, bez DC
        this.env = 1;
      } else {
        if (this.playing) this.env = Math.min(1, this.env + ramp);
        else this.env = Math.max(0, this.env - ramp);
        if (this.env > 0) step = this.rate;
      }
      const gain = this.env * level;
      const lock = this.keyLock && !this.scratch && this.playing && Math.abs(this.rate - 1) > 0.001;
      if (lock && !this.ola) {
        const p = Math.floor(this.pos);
        this.ola = { start: p, tail: p, k: 0 };
      } else if (!lock) this.ola = null;
      if (gain > 0) {
        if (this.ola) this.stretched(out, i, gain);
        else this.resampled(out, i, gain);
        if (this.xf) this.crossfade(out, i, gain, step);
      }
      const prev = this.pos;
      this.pos += step;
      const r = this.roll;
      if (r && !this.scratch) {
        r.shadow += step;
        if (this.pos >= r.start + r.length) this.jump(r.start + ((this.pos - r.start) % r.length));
      }
      const l = this.loop;
      if (!r && l && !this.scratch && step > 0 && prev < l.end && this.pos >= l.end) {
        this.jump(l.start + ((this.pos - l.end) % (l.end - l.start)));
      }
      if (this.pos >= len - 1) {
        this.pos = len - 1;
        if (this.playing) { this.playing = false; ended = true; }
      }
      if (this.pos < 0) this.pos = 0;
    }
    this.tick += n;
    if (ended || this.tick >= 1024) {
      this.tick = 0;
      this.port.postMessage({ pos: this.pos / sampleRate, time: (currentFrame + n) / sampleRate, seq: this.seq, ended });
    }
    return true;
  }
}
registerProcessor('deck-processor', DeckProcessor);
