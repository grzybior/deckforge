// Wbudowane sample generowane syntetycznie (bez plików zewnętrznych).
export const BUILTIN_SAMPLES = ['Kick', 'Clap', 'Hat', 'Horn'];

export function makeSample(ctx: BaseAudioContext, index: number): AudioBuffer {
  const sr = ctx.sampleRate;
  const seconds = [0.5, 0.35, 0.12, 0.9][index];
  const buf = ctx.createBuffer(1, Math.floor(sr * seconds), sr);
  const d = buf.getChannelData(0);
  let phase = 0, last = 0;
  for (let i = 0; i < d.length; i++) {
    const t = i / sr;
    const noise = Math.random() * 2 - 1;
    if (index === 0) {
      phase += (2 * Math.PI * (45 + 110 * Math.exp(-t * 30))) / sr;
      d[i] = 0.9 * Math.sin(phase) * Math.exp(-t * 9);
    } else if (index === 1) {
      const burst = t < 0.03 ? Math.exp(-((t % 0.01) * 300)) : Math.exp(-(t - 0.03) * 18);
      d[i] = 0.6 * (noise - last) * 0.5 * burst + 0.2 * noise * burst;
    } else if (index === 2) {
      d[i] = 0.35 * (noise - last) * Math.exp(-t * 40);
    } else {
      const env = Math.min(1, t * 40) * Math.min(1, (seconds - t) * 8);
      let s = 0;
      for (const f of [349, 440, 523]) s += ((t * f) % 1) * 2 - 1;
      d[i] = 0.18 * s * env;
    }
    last = noise;
  }
  return buf;
}
