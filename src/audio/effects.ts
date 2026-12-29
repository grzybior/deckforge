// Efekty kanału (Echo / Reverb / Flanger). Sygnał suchy przechodzi zawsze; efekt dostaje "send",
// więc po wyłączeniu ogon echa i pogłosu wybrzmiewa naturalnie.
export interface FxState { on: boolean; slots: boolean[]; variant: number[]; amount: number; roll: boolean }
export const FX_NAMES = ['Echo', 'Reverb', 'Flanger'];
export const ROLL_BEATS = [0.25, 0.125, 0.5];
export const ROLL_LABELS = ['1/4', '1/8', '1/2'];
export const FX_VARIANTS = [['3/4', '1/2', '1/4'], ['krótki', 'długi'], ['wolny', 'szybki'], ROLL_LABELS];
export const initialFx = (): FxState => ({ on: true, slots: [false, false, false], variant: [0, 0, 0, 0], amount: 0.6, roll: false });

function impulse(ctx: BaseAudioContext, seconds: number) {
  const n = Math.floor(seconds * ctx.sampleRate);
  const buf = ctx.createBuffer(2, n, ctx.sampleRate);
  for (let c = 0; c < 2; c++) {
    const d = buf.getChannelData(c);
    for (let i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / n, 3);
  }
  return buf;
}

export class FxUnit {
  readonly input: GainNode;
  readonly output: GainNode;
  private sends: GainNode[];
  private delay: DelayNode;
  private verb: ConvolverNode;
  private lfo: OscillatorNode;
  private impulses: AudioBuffer[];
  private verbVariant = -1;

  constructor(private ctx: BaseAudioContext) {
    this.input = new GainNode(ctx);
    this.output = new GainNode(ctx);
    this.input.connect(this.output);
    this.sends = [0, 1, 2].map(() => new GainNode(ctx, { gain: 0 }));
    this.sends.forEach((s) => this.input.connect(s));

    this.delay = new DelayNode(ctx, { maxDelayTime: 2, delayTime: 0.375 });
    const feedback = new GainNode(ctx, { gain: 0.5 });
    this.sends[0].connect(this.delay);
    this.delay.connect(feedback).connect(this.delay);
    this.delay.connect(this.output);

    this.impulses = [impulse(ctx, 1.2), impulse(ctx, 3.5)];
    this.verb = new ConvolverNode(ctx);
    this.sends[1].connect(this.verb).connect(this.output);

    const flange = new DelayNode(ctx, { maxDelayTime: 0.02, delayTime: 0.004 });
    const fb = new GainNode(ctx, { gain: 0.6 });
    const depth = new GainNode(ctx, { gain: 0.003 });
    this.lfo = new OscillatorNode(ctx, { frequency: 0.2 });
    this.lfo.connect(depth).connect(flange.delayTime);
    this.lfo.start();
    this.sends[2].connect(flange);
    flange.connect(fb).connect(flange);
    flange.connect(this.output);
  }

  apply(fx: FxState, bpm: number | null) {
    const t = this.ctx.currentTime;
    fx.slots.forEach((active, i) => this.sends[i].gain.setTargetAtTime(fx.on && active ? fx.amount : 0, t, 0.01));
    const beat = 60 / (bpm || 120);
    this.delay.delayTime.setTargetAtTime(Math.min(2, beat * [0.75, 0.5, 0.25][fx.variant[0]]), t, 0.02);
    if (this.verbVariant !== fx.variant[1]) {
      this.verbVariant = fx.variant[1];
      this.verb.buffer = this.impulses[this.verbVariant];
    }
    this.lfo.frequency.setTargetAtTime([0.2, 1][fx.variant[2]], t, 0.02);
  }
}
