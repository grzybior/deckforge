import type { Analysis, Waveform } from './analysis';
import { toMono, type TrackKey } from './KeyAnalyzer';
import { BUILTIN_SAMPLES, makeSample } from './sampler';
import { saveGrid, saveKey, readGrid } from './trackMeta';
import { DEFAULT_OUTPUT } from './outputs';
import { beatOne, firstSound, gainFor, lastSound } from './AudioAnalyzer';
import { MAX_BEATS, MIN_BEATS, loopStart, quantizedJump, snapTime, wrapPosition } from './loops';
import { compressWave, keyLabel, toHotCues } from '../library/track';
import type { AutoCueMode, KeyLockQuality, OutputSettings, SavedLoop, TrackMetadata } from '../../shared/types';
import { FxUnit, FX_VARIANTS, ROLL_BEATS, initialFx, type FxState } from './effects';

export type PadMode = 'hotcue' | 'loop' | 'fx' | 'sampler';
export type DeckId = 'a' | 'b';
export const DECKS: DeckId[] = ['a', 'b'];
export const PITCH_RANGES = [8, 10, 16, 100] as const;
export type EqBand = 'low' | 'mid' | 'high';
export interface Loop { start: number; end: number; beats: number | null }
/** Dane z playlisty, które mają pierwszeństwo przed świeżą analizą. */
export interface LoadedMeta {
  bpm: number | null; originalBpm: number | null; bpmLocked: boolean; beatOffset: number; key: TrackKey | null;
  hotCues: (number | null)[]; savedLoops: SavedLoop[]; wave: Waveform | null; analysed: boolean;
  autoGainDb?: number | null; firstSoundTime?: number; autoCueTime?: number;
}
export interface TrackSource { key: string; title: string; artist: string; data: ArrayBuffer; meta?: LoadedMeta }

export interface DeckState {
  title: string; artist: string; key: string;
  loading: boolean; loaded: boolean; playing: boolean; duration: number;
  bpm: number | null; beatOffset: number; musicalKey: TrackKey | null; keyLock: boolean; bpmLocked: boolean; savedLoops: SavedLoop[]; wave: Waveform | null;
  pitch: number; // -1..1 położenie fadera
  pitchRange: number; // procent
  cuePoint: number; hotCues: (number | null)[]; loop: Loop | null; loopIn: number | null;
  scratchMode: boolean; synced: boolean; padMode: PadMode;
  fx: FxState; samples: string[]; samplePlaying: boolean[];
  autoGainDb: number | null; firstSound: number; soundEnd: number; quantize: boolean;
}

export interface MixState {
  channels: Record<DeckId, { trim: number; low: number; mid: number; high: number; filter: number; fader: number; pfl: boolean; kill: Record<EqBand, boolean> }>;
  crossfader: number; resonance: number; curve: 'smooth' | 'sharp'; master: number; cueMix: number; hpVol: number; split: boolean;
}

const initialDeck = (): DeckState => ({
  title: '', artist: '', key: '', loading: false, loaded: false, playing: false, duration: 0,
  bpm: null, beatOffset: 0, musicalKey: null, wave: null, pitch: 0, pitchRange: 10, keyLock: false, bpmLocked: false, savedLoops: [],
  cuePoint: 0, hotCues: [null, null, null, null], loop: null, loopIn: null,
  scratchMode: true, synced: false, padMode: 'hotcue',
  fx: initialFx(), samples: [...BUILTIN_SAMPLES], samplePlaying: [false, false, false, false],
  autoGainDb: null, firstSound: 0, soundEnd: 0, quantize: true,
});

const initialChannel = () => ({ trim: 0.5, low: 0.5, mid: 0.5, high: 0.5, filter: 0.5, fader: 1, pfl: false, kill: { low: false, mid: false, high: false } });

const clamp = (v: number, lo = 0, hi = 1) => Math.max(lo, Math.min(hi, v));
// Gałka: środek = 0 dB, lewo -26 dB (skraj = cisza), prawo +6 dB
const eqGain = (v: number) => (v <= 0.001 ? 0 : Math.pow(10, (v < 0.5 ? (v - 0.5) * 52 : (v - 0.5) * 12) / 20));
const trimGain = (v: number) => (v <= 0.5 ? (v * 2) ** 2 : Math.pow(10, ((v - 0.5) * 24) / 20));

/** Łańcuch kanału: Auto-Gain -> Trim -> 3-pasmowy izolator LR4 -> HPF -> LPF -> Fader -> Crossfader */
class ChannelStrip {
  readonly autoGain: GainNode;
  readonly trim: GainNode;
  readonly bands: Record<EqBand, GainNode>;
  readonly hpf: BiquadFilterNode;
  readonly lpf: BiquadFilterNode;
  readonly pfl: GainNode;
  readonly fader: GainNode;
  readonly xfade: GainNode;
  readonly analyser: AnalyserNode;
  readonly fx: FxUnit;

  constructor(ctx: BaseAudioContext, master: AudioNode, cue: AudioNode) {
    const gain = (v = 1) => new GainNode(ctx, { gain: v });
    // Dla lowpass/highpass Web Audio podaje Q w dB: -3.01 dB = Butterworth
    const lr4 = (type: 'lowpass' | 'highpass', f: number, src: AudioNode) => {
      const a = new BiquadFilterNode(ctx, { type, frequency: f, Q: -3.0103 });
      const b = new BiquadFilterNode(ctx, { type, frequency: f, Q: -3.0103 });
      src.connect(a).connect(b);
      return b;
    };
    const LOW = 250, HIGH = 4000; // środek pasma Mid = 1 kHz
    this.autoGain = gain();
    this.trim = gain();
    this.autoGain.connect(this.trim);
    this.bands = { low: gain(), mid: gain(), high: gain() };
    const sum = gain();
    // allpass wyrównuje fazę pasma niskiego z drugim podziałem (płaska suma)
    lr4('lowpass', LOW, this.trim)
      .connect(new BiquadFilterNode(ctx, { type: 'allpass', frequency: HIGH, Q: Math.SQRT1_2 }))
      .connect(this.bands.low).connect(sum);
    const rest = lr4('highpass', LOW, this.trim);
    lr4('lowpass', HIGH, rest).connect(this.bands.mid).connect(sum);
    lr4('highpass', HIGH, rest).connect(this.bands.high).connect(sum);

    this.hpf = new BiquadFilterNode(ctx, { type: 'highpass', frequency: 10, Q: -3.0103 });
    this.lpf = new BiquadFilterNode(ctx, { type: 'lowpass', frequency: ctx.sampleRate / 2, Q: -3.0103 });
    this.pfl = gain(0);
    this.fader = gain();
    this.xfade = gain();
    this.analyser = new AnalyserNode(ctx, { fftSize: 1024 });
    sum.connect(this.hpf).connect(this.lpf);
    this.fx = new FxUnit(ctx);
    this.lpf.connect(this.fx.input);
    this.fx.output.connect(this.analyser);
    this.fx.output.connect(this.pfl).connect(cue); // PFL: przed faderem
    this.fx.output.connect(this.fader).connect(this.xfade).connect(master);
  }
}

class Deck {
  node!: AudioWorkletNode;
  pos = 0;
  posTime = 0;
  seq = 0;
  bend = 0;
  nudge = 0;
  scratching = false;
  loadToken = 0;
  cueHeld = false;
  nudgeTimer = 0;
  taps: number[] = [];
}

/** Load Lock: grający deck odrzuca nowy utwór. */
export class DeckLocked extends Error {
  constructor(readonly deck: DeckId) {
    super(`Deck ${deck.toUpperCase()} gra – zatrzymaj utwór lub wyłącz Load Lock, aby załadować kolejny`);
  }
}

export class AudioEngine {
  loadLock = true;
  isLocked(id: DeckId) {
    return this.loadLock && this.decks[id].playing;
  }
  readonly ctx = new AudioContext({ latencyHint: 'interactive' });
  readonly decks: Record<DeckId, DeckState> = { a: initialDeck(), b: initialDeck() };
  readonly mix: MixState = { channels: { a: initialChannel(), b: initialChannel() }, crossfader: 0.5, resonance: 0.25, curve: 'smooth', master: 0.8, cueMix: 0, hpVol: 0.8, split: false };
  output: OutputSettings = { ...DEFAULT_OUTPUT };
  /** Stan faktycznie uruchomiony (do pokazania w panelu). */
  routing = { cue: 'off' as 'off' | 'multichannel' | 'device', cueChannels: '' };
  onTrackEdit: (key: string, patch: Partial<TrackMetadata>) => void = () => {};
  private outMaster!: GainNode;
  private outCue!: GainNode;
  private routingQueue: Promise<void> = Promise.resolve();
  onError: (msg: string) => void = () => {};

  private d: Record<DeckId, Deck> = { a: new Deck(), b: new Deck() };
  private strips!: Record<DeckId, ChannelStrip>;
  private masterBus!: GainNode;
  private masterGain!: GainNode;
  private masterAnalyser!: AnalyserNode;
  private cueBus!: GainNode;
  private cueDry!: GainNode;
  private cueWet!: GainNode;
  private hpNormal!: GainNode;
  private hpSplit!: GainNode;
  private masterMono!: GainNode;
  private sampleBuffers: Record<DeckId, (AudioBuffer | null)[]> = { a: [null, null, null, null], b: [null, null, null, null] };
  private sampleSources: Record<DeckId, (AudioBufferSourceNode | null)[]> = { a: [null, null, null, null], b: [null, null, null, null] };
  shift = false;
  loadId(id: DeckId) {
    return this.d[id].loadToken;
  }
  private hp!: GainNode;
  private outNodes: AudioNode[] = [];
  private cueCtx: AudioContext | null = null;
  private listeners = new Set<() => void>();
  private meterBuf = new Float32Array(1024);
  version = 0;

  subscribe = (fn: () => void) => {
    this.listeners.add(fn);
    return () => void this.listeners.delete(fn);
  };
  getVersion = () => this.version;
  private emit() {
    if (this.strips) for (const id of DECKS) this.strips[id].fx.apply(this.decks[id].fx, this.currentBpm(id));
    this.version++;
    this.listeners.forEach((l) => l());
  }

  private ready: Promise<void> | null = null;
  init() {
    return (this.ready ??= this.setup());
  }

  private async setup() {
    const ctx = this.ctx;
    await ctx.audioWorklet.addModule(new URL('deck-processor.js', document.baseURI).href);
    await ctx.audioWorklet.addModule(new URL('recorder-processor.js', document.baseURI).href);
    this.masterBus = new GainNode(ctx);
    this.masterGain = new GainNode(ctx);
    const limiter = new DynamicsCompressorNode(ctx, { threshold: -1, knee: 0, ratio: 20, attack: 0.002, release: 0.1 });
    this.masterAnalyser = new AnalyserNode(ctx, { fftSize: 1024 });
    this.masterBus.connect(this.masterGain).connect(limiter).connect(this.masterAnalyser);
    this.outMaster = new GainNode(ctx);
    this.outCue = new GainNode(ctx);
    this.masterAnalyser.connect(this.outMaster);
    this.cueBus = new GainNode(ctx);
    this.cueDry = new GainNode(ctx);
    this.cueWet = new GainNode(ctx, { gain: 0 });
    this.hp = new GainNode(ctx);
    this.hpNormal = new GainNode(ctx);
    this.hpSplit = new GainNode(ctx, { gain: 0 });
    this.cueBus.connect(this.cueDry).connect(this.hpNormal).connect(this.hp);
    this.masterAnalyser.connect(this.cueWet).connect(this.hpNormal);
    // split: lewe ucho = Cue, prawe = Master (oba w mono)
    const mono = () => new GainNode(ctx, { channelCount: 1, channelCountMode: 'explicit' });
    const cueMono = mono();
    this.masterMono = mono();
    const splitMerger = new ChannelMergerNode(ctx, { numberOfInputs: 2 });
    this.cueBus.connect(cueMono).connect(splitMerger, 0, 0);
    this.masterAnalyser.connect(this.masterMono).connect(splitMerger, 0, 1);
    splitMerger.connect(this.hpSplit).connect(this.hp);
    this.hp.connect(this.outCue);

    this.strips = { a: new ChannelStrip(ctx, this.masterBus, this.cueBus), b: new ChannelStrip(ctx, this.masterBus, this.cueBus) };
    for (const id of DECKS) {
      const node = new AudioWorkletNode(ctx, 'deck-processor', { numberOfInputs: 0, outputChannelCount: [2] });
      node.port.onmessage = (e) => this.onPosition(id, e.data);
      node.connect(this.strips[id].autoGain);
      this.d[id].node = node;
      node.port.postMessage({ type: 'quality', value: this.keyLockQuality });
    }
    await this.startMeters();
    for (const id of DECKS) this.sampleBuffers[id] = BUILTIN_SAMPLES.map((_, i) => makeSample(ctx, i));
    this.applyMix();
    await this.routeOutputs(this.output);
  }

  // ---------- nagrywanie ----------
  /** Odczep za limiterem Mastera: to samo co w głośnikach, bez sygnału Cue/PFL. */
  async createRecorderTap() {
    await this.init();
    const node = new AudioWorkletNode(this.ctx, 'recorder-processor', { numberOfInputs: 1, numberOfOutputs: 0, channelCount: 2, channelCountMode: 'explicit' });
    this.masterAnalyser.connect(node);
    return node;
  }
  releaseRecorderTap(node: AudioWorkletNode) {
    try { this.masterAnalyser.disconnect(node); } catch { /* już odłączony */ }
  }

  // ---------- wyjścia ----------
  /** Zmiany są kolejkowane: hot-plug i kliknięcia nie mogą przebudowywać grafu równocześnie. */
  routeOutputs(o: OutputSettings): Promise<void> {
    return (this.routingQueue = this.routingQueue.then(() => this.applyRouting(o)).catch((e) => this.onError(`Audio: ${e.message}`)));
  }

  private async applyRouting(o: OutputSettings) {
    this.output = { ...o };
    const ctx = this.ctx as AudioContext & { setSinkId?: (id: string) => Promise<void> };
    this.outMaster.disconnect();
    this.outCue.disconnect();
    this.outNodes.forEach((n) => n.disconnect());
    this.outNodes = [];
    await this.cueCtx?.close();
    this.cueCtx = null;
    this.routing = { cue: 'off', cueChannels: '' };
    try {
      await ctx.setSinkId?.(o.masterSink);
    } catch {
      await ctx.setSinkId?.('').catch(() => {});
      this.onError('Nie można użyć wybranego wyjścia Master - używam domyślnego.');
    }
    const dest = ctx.destination;
    const wantCue = o.cueSink !== 'off';
    const sameDevice = wantCue && o.cueSink === o.masterSink;

    if (sameDevice && dest.maxChannelCount >= 4 && o.cueChannels !== '1-2') {
      // jedna karta 4-kanałowa: 1/2 = Master, 3/4 = słuchawki (jeden zegar, zero dryfu)
      this.quad(ctx, dest, this.outMaster, this.outCue);
      this.routing = { cue: 'multichannel', cueChannels: '3-4' };
    } else {
      dest.channelCount = Math.min(2, dest.maxChannelCount);
      dest.channelInterpretation = 'speakers';
      this.outMaster.connect(dest);
      if (sameDevice) this.onError('To urządzenie ma tylko 2 kanały - Master i słuchawki nie mogą być na nim rozdzielone.');
      else if (wantCue) await this.openCueDevice(o);
    }
    this.emit();
  }

  private quad(ctx: AudioContext, dest: AudioDestinationNode, front: AudioNode | null, rear: AudioNode) {
    dest.channelCount = 4;
    dest.channelInterpretation = 'discrete';
    const merger = new ChannelMergerNode(ctx, { numberOfInputs: 4 });
    const nodes: AudioNode[] = [merger];
    const stereo = (source: AudioNode, first: number) => {
      const split = new ChannelSplitterNode(ctx, { numberOfOutputs: 2 });
      source.connect(split);
      split.connect(merger, 0, first);
      split.connect(merger, 1, first + 1);
      nodes.push(split);
    };
    if (front) stereo(front, 0);
    stereo(rear, 2);
    merger.connect(dest);
    if (ctx === this.ctx) this.outNodes.push(...nodes);
  }

  /** Słuchawki na innej karcie: drugi AudioContext karmiony strumieniem z głównego. */
  private async openCueDevice(o: OutputSettings) {
    const stream = new MediaStreamAudioDestinationNode(this.ctx);
    this.outCue.connect(stream);
    this.outNodes.push(stream);
    const cueCtx = new AudioContext({ latencyHint: 'interactive', sampleRate: this.ctx.sampleRate }) as AudioContext & { setSinkId: (id: string) => Promise<void> };
    try {
      await cueCtx.setSinkId(o.cueSink);
      const source = cueCtx.createMediaStreamSource(stream.stream);
      const dest = cueCtx.destination;
      // Starlight: wyjście słuchawkowe to kanały 3/4 tej samej karty
      const rear = dest.maxChannelCount >= 4 && o.cueChannels !== '1-2';
      if (rear) this.quad(cueCtx, dest, null, source);
      else source.connect(dest);
      await cueCtx.resume();
      this.cueCtx = cueCtx;
      this.routing = { cue: 'device', cueChannels: rear ? '3-4' : '1-2' };
      if (o.cueChannels === '3-4' && !rear) this.onError('Urządzenie słuchawkowe nie ma kanałów 3/4 - gram na 1/2.');
    } catch {
      await cueCtx.close();
      this.onError('Nie można otworzyć urządzenia słuchawkowego.');
    }
  }

  /** Krótki sygnał tylko na wybrane wyjście: Master = 1 ton, Cue = 2 wyższe. */
  async testOutput(target: 'master' | 'cue') {
    await this.init();
    await this.routingQueue;
    await this.ctx.resume();
    await this.cueCtx?.resume();
    if (target === 'cue' && this.routing.cue === 'off') return this.onError('Najpierw wybierz urządzenie słuchawkowe.');
    const t = this.ctx.currentTime + 0.05;
    const gain = new GainNode(this.ctx, { gain: 0 });
    const osc = new OscillatorNode(this.ctx, { frequency: target === 'master' ? 440 : 880 });
    const beeps = target === 'master' ? [[0, 0.6]] : [[0, 0.25], [0.35, 0.6]];
    for (const [from, to] of beeps) {
      gain.gain.setValueAtTime(0, t + from);
      gain.gain.linearRampToValueAtTime(0.15, t + from + 0.02);
      gain.gain.setValueAtTime(0.15, t + to - 0.02);
      gain.gain.linearRampToValueAtTime(0, t + to);
    }
    osc.connect(gain).connect(target === 'master' ? this.outMaster : this.outCue);
    osc.onended = () => gain.disconnect();
    osc.start(t);
    osc.stop(t + 0.65);
  }

  // ---------- mikser ----------
  private targets = new WeakMap<AudioParam, number>();
  /** Płynna zmiana (stała czasowa 15 ms). Powtórzona wartość nie dokłada automatyzacji na wątku audio. */
  private set(p: AudioParam, v: number, tau = 0.015) {
    if (this.targets.get(p) === v) return;
    this.targets.set(p, v);
    p.setTargetAtTime(v, this.ctx.currentTime, tau);
  }

  // ---------- Auto-Gain ----------
  autoGain = true;
  autoCue: AutoCueMode = 'silence';

  private applyAutoGain(id: DeckId, tau = 0.03) {
    if (!this.strips) return;
    const db = this.autoGain ? (this.decks[id].autoGainDb ?? 0) : 0;
    this.set(this.strips[id].autoGain.gain, Math.pow(10, db / 20), tau);
  }

  setAutoGain(on: boolean) {
    this.autoGain = on;
    for (const id of DECKS) this.applyAutoGain(id);
    this.emit();
  }

  /** Miejsce Auto-Cue dla bieżącego trybu (null = wyłączony). */
  private cueFor(id: DeckId, strong: number | undefined): number | null {
    const st = this.decks[id];
    if (this.autoCue === 'off') return null;
    if (this.autoCue === 'silence') return st.firstSound;
    // ręcznie poprawiona siatka ma pierwszeństwo
    if (st.bpmLocked && st.bpm) return beatOne(st.firstSound, st.bpm, st.beatOffset);
    return strong ?? st.firstSound;
  }

  private moveCue(id: DeckId, time: number) {
    this.decks[id].cuePoint = time;
    this.seek(id, time);
  }

  private applyMix() {
    if (!this.strips) return;
    const m = this.mix;
    const x = m.crossfader;
    const curve = (pos: number) => (m.curve === 'smooth' ? Math.cos((pos * Math.PI) / 2) : clamp((1 - pos) / 0.05));
    for (const id of DECKS) {
      const c = m.channels[id], s = this.strips[id];
      this.set(s.trim.gain, trimGain(c.trim));
      (['low', 'mid', 'high'] as EqBand[]).forEach((b) => this.set(s.bands[b].gain, c.kill[b] ? 0 : eqGain(c[b])));
      // filtr bipolarny: lewo = LPF, prawo = HPF, środek = przelot
      const f = c.filter - 0.5;
      const lp = f < -0.02 ? (-f - 0.02) / 0.48 : 0;
      const hp = f > 0.02 ? (f - 0.02) / 0.48 : 0;
      const top = this.ctx.sampleRate / 2;
      this.set(s.lpf.frequency, lp ? 20000 * Math.pow(80 / 20000, lp) : top);
      this.set(s.hpf.frequency, hp ? 20 * Math.pow(8000 / 20, hp) : 10);
      this.set(s.lpf.Q, lp ? -3 + m.resonance * 18 : -3.01);
      this.set(s.hpf.Q, hp ? -3 + m.resonance * 18 : -3.01);
      this.set(s.fader.gain, c.fader ** 2);
      this.set(s.xfade.gain, curve(id === 'a' ? x : 1 - x));
      this.set(s.pfl.gain, c.pfl ? 1 : 0);
    }
    this.set(this.hpNormal.gain, m.split ? 0 : 1);
    this.set(this.hpSplit.gain, m.split ? 1 : 0);
    this.set(this.masterGain.gain, m.master ** 2 * 1.5);
    this.set(this.cueDry.gain, Math.cos((m.cueMix * Math.PI) / 2));
    this.set(this.cueWet.gain, Math.sin((m.cueMix * Math.PI) / 2));
    this.set(this.hp.gain, m.hpVol ** 2 * 1.5);
  }

  /** Ciągły ruch (gałka, fader): tylko dźwięk. Widok odczytuje wartość w pętli klatek, React się nie przerysowuje. */
  tweakMix(fn: (m: MixState) => void) {
    fn(this.mix);
    this.applyMix();
  }

  /** Zmiana dyskretna (przycisk): dźwięk + powiadomienie UI i diod. */
  updateMix(fn: (m: MixState) => void) {
    this.tweakMix(fn);
    this.emit();
  }

  /** channel: 0 = lewy, 1 = prawy; bez niego głośniejszy z obu. */
  level(which: DeckId | 'master', channel?: 0 | 1): number {
    if (!this.strips) return 0;
    let peak = 0;
    const n = which === 'a' ? 0 : which === 'b' ? 1 : 2;
    if (this.meters) peak = channel === undefined || !this.metersLR ? this.meters[n] : this.metersLR[n * 2 + channel];
    else { // zapas, gdyby worklet mierników się nie załadował
      const an = which === 'master' ? this.masterAnalyser : this.strips[which].analyser;
      an.getFloatTimeDomainData(this.meterBuf);
      for (const v of this.meterBuf) peak = Math.max(peak, Math.abs(v));
    }
    return clamp((20 * Math.log10(peak + 1e-6) + 48) / 48);
  }

  private meters: number[] | null = null;
  private metersLR: number[] | null = null;
  private async startMeters() {
    try {
      await this.ctx.audioWorklet.addModule(new URL('deckyt-dsp-processor.js', document.baseURI).href);
      const node = new AudioWorkletNode(this.ctx, 'deckyt-dsp-processor', { numberOfInputs: 3, numberOfOutputs: 0 });
      this.strips.a.fx.output.connect(node, 0, 0);
      this.strips.b.fx.output.connect(node, 0, 1);
      this.masterAnalyser.connect(node, 0, 2);
      node.port.onmessage = (e) => { this.meters = e.data.peak; this.metersLR = e.data.lr; };
    } catch (e) {
      console.warn('Mierniki: zapasowy AnalyserNode', e);
    }
  }

  // ---------- ładowanie ----------
  async load(id: DeckId, src: TrackSource) {
    await this.init();
    const st = this.decks[id], d = this.d[id];
    if (this.isLocked(id)) throw new DeckLocked(id);
    const token = ++d.loadToken;
    st.loading = true;
    this.emit();
    try {
      const buf = await this.ctx.decodeAudioData(src.data);
      if (token !== d.loadToken) return;
      if (this.isLocked(id)) throw new DeckLocked(id); // uruchomiony w trakcie dekodowania
      const channels = Array.from({ length: Math.min(2, buf.numberOfChannels) }, (_, c) => buf.getChannelData(c).slice());
      const mono = toMono(buf);

      const meta = src.meta;
      const hotCues = meta && (meta.analysed || meta.hotCues.some((c) => c !== null)) ? meta.hotCues : this.readCues(src.key);
      // bez Load Lock: stary utwór grał do tej chwili, nowy czeka zatrzymany
      if (st.playing) this.setPlaying(id, false);
      d.cueHeld = false;
      Object.assign(st, initialDeck(), {
        title: src.title, artist: src.artist, key: src.key, loading: false, loaded: true,
        duration: buf.duration, hotCues,
        ...(meta && { wave: meta.wave, bpm: meta.bpm, beatOffset: meta.beatOffset, bpmLocked: meta.bpmLocked, musicalKey: meta.key, savedLoops: meta.savedLoops }), scratchMode: st.scratchMode, pitchRange: st.pitchRange, pitch: st.pitch, padMode: st.padMode,
        fx: st.fx, keyLock: st.keyLock, quantize: st.quantize, samples: st.samples, samplePlaying: st.samplePlaying,
      });
      d.pos = 0; d.bend = 0; d.nudge = 0; d.scratching = false; d.taps = [];
      st.autoGainDb = meta?.autoGainDb ?? null;
      st.firstSound = meta?.firstSoundTime ?? firstSound(mono, buf.sampleRate);
      st.soundEnd = lastSound(mono, buf.sampleRate);
      this.applyAutoGain(id);
      d.node.port.postMessage({ type: 'load', channels }, channels.map((c) => c.buffer));
      const start = this.cueFor(id, meta?.autoCueTime) ?? 0;
      this.moveCue(id, start);
      this.sendRate(id);
      this.emit();

      const worker = new Worker(new URL('./analysis.worker.ts', import.meta.url), { type: 'module' });
      worker.onmessage = (e: MessageEvent<Analysis>) => {
        if (token === d.loadToken) {
          st.wave = e.data.wave; // pełna rozdzielczość zastępuje skompresowaną z playlisty
          const loud = e.data.loudnessDb ?? null;
          const gainDb = gainFor(loud, e.data.peakDb ?? null);
          const levels = { loudnessDb: loud, autoGainDb: gainDb, firstSoundTime: e.data.firstSoundTime, autoCueTime: e.data.autoCueTime };
          if (st.autoGainDb === null) {
            st.autoGainDb = gainDb;
            this.applyAutoGain(id, st.playing ? 0.5 : 0.03); // w trakcie grania - łagodnie
          }
          if (meta?.analysed) this.onTrackEdit(src.key, levels); // wpis sprzed 1.4
          if (!meta?.analysed) {
            // ręcznie poprawiona siatka ma pierwszeństwo przed analizą
            const grid = meta?.bpmLocked ? { bpm: st.bpm!, offset: st.beatOffset } : meta ? null : readGrid(src.key);
            st.bpm = grid?.bpm ?? e.data.bpm;
            st.beatOffset = grid?.offset ?? e.data.beatOffset;
            st.bpmLocked = !!grid;
            st.musicalKey = e.data.key;
            this.onTrackEdit(src.key, {
              status: 'available', duration: st.duration, originalBpm: e.data.bpm, bpm: st.bpm, bpmLocked: st.bpmLocked,
              beatGridOffset: st.beatOffset, key: e.data.key ? keyLabel(e.data.key) : null, camelot: e.data.key?.camelot ?? null,
              waveformPeaks: compressWave(e.data.wave), analyzedAt: Date.now(), ...levels,
            });
          }
          // Beat 1 znany dopiero teraz - przesuń, tylko jeśli nikt jeszcze nie ruszył decka
          if (this.autoCue === 'beat' && meta?.autoCueTime === undefined && !st.playing && st.cuePoint === start && Math.abs(this.position(id) - start) < 0.01) {
            this.moveCue(id, this.cueFor(id, e.data.autoCueTime) ?? start);
          }
          saveKey(src.key, st.musicalKey);
          this.emit();
        }
        worker.terminate();
      };
      worker.onerror = () => { this.onError('Analiza utworu nie powiodła się.'); worker.terminate(); };
      worker.postMessage({ mono, sampleRate: buf.sampleRate }, [mono.buffer]);
    } catch (e) {
      if (token === d.loadToken) { st.loading = false; this.emit(); }
      throw e instanceof DOMException ? new Error('Nieobsługiwany lub uszkodzony plik audio.') : e;
    }
  }

  // ---------- transport ----------
  private onPosition(id: DeckId, m: { pos: number; time: number; seq: number; ended: boolean }) {
    const d = this.d[id];
    if (m.seq !== d.seq) return; // raport sprzed ostatniego seeka
    d.pos = m.pos;
    d.posTime = m.time;
    if (m.ended) { this.decks[id].playing = false; this.emit(); }
  }

  private effectiveRate(id: DeckId) {
    const st = this.decks[id];
    return Math.max(0, 1 + (st.pitch * st.pitchRange) / 100 + this.d[id].bend + this.d[id].nudge);
  }

  position(id: DeckId): number {
    const d = this.d[id], st = this.decks[id];
    if (!st.loaded) return 0;
    let p = d.pos;
    if (st.playing && !d.scratching) p += Math.max(0, this.ctx.currentTime - d.posTime) * this.effectiveRate(id);
    if (st.loop && d.pos < st.loop.end) p = wrapPosition(p, st.loop.start, st.loop.end);
    return clamp(p, 0, st.duration);
  }

  private sendRate(id: DeckId) {
    this.d[id].node?.port.postMessage({ type: 'rate', rate: this.effectiveRate(id) });
  }

  private rebase(id: DeckId) {
    const d = this.d[id];
    d.pos = this.position(id);
    d.posTime = this.ctx.currentTime;
  }

  seek(id: DeckId, seconds: number) {
    const d = this.d[id], st = this.decks[id];
    if (!st.loaded) return;
    d.pos = clamp(seconds, 0, st.duration);
    d.posTime = this.ctx.currentTime;
    d.node.port.postMessage({ type: 'seek', pos: d.pos, seq: ++d.seq });
  }

  private setPlaying(id: DeckId, on: boolean) {
    const st = this.decks[id];
    this.rebase(id);
    st.playing = on;
    this.d[id].node.port.postMessage({ type: on ? 'play' : 'pause' });
    this.emit();
  }

  togglePlay(id: DeckId) {
    const st = this.decks[id], d = this.d[id];
    if (!st.loaded) return;
    void this.ctx.resume();
    if (d.cueHeld) { d.cueHeld = false; return; } // "zatrzaśnięcie" podglądu CUE
    this.setPlaying(id, !st.playing);
  }

  /** Zachowanie jak w CDJ: gra->wróć i stop; stop poza CUE->ustaw; stop na CUE->graj dopóki trzymasz. */
  cue(id: DeckId, down: boolean) {
    const st = this.decks[id], d = this.d[id];
    if (!st.loaded) return;
    if (!down) {
      if (d.cueHeld) { d.cueHeld = false; this.setPlaying(id, false); this.seek(id, st.cuePoint); }
      return;
    }
    void this.ctx.resume();
    if (st.playing) { this.setPlaying(id, false); this.seek(id, st.cuePoint); }
    else if (Math.abs(this.position(id) - st.cuePoint) > 0.03) { st.cuePoint = this.position(id); this.emit(); }
    else { d.cueHeld = true; this.setPlaying(id, true); }
  }

  setPitch(id: DeckId, pitch: number) {
    this.rebase(id);
    const st = this.decks[id];
    const wasSynced = st.synced;
    st.pitch = clamp(pitch, -1, 1);
    st.synced = false;
    this.sendRate(id);
    this.strips?.[id].fx.apply(st.fx, this.currentBpm(id)); // echo w tempie
    if (wasSynced) this.emit();
  }

  cyclePitchRange(id: DeckId) {
    const st = this.decks[id];
    this.rebase(id);
    const next = PITCH_RANGES[(PITCH_RANGES.indexOf(st.pitchRange as 8) + 1) % PITCH_RANGES.length];
    st.pitch = clamp((st.pitch * st.pitchRange) / next, -1, 1); // zachowaj tempo
    st.pitchRange = next;
    this.sendRate(id);
    this.emit();
  }

  bend(id: DeckId, amount: number) {
    this.rebase(id);
    this.d[id].bend = amount;
    this.sendRate(id);
  }

  /** Impuls z joga (tryb bez scratcha): chwilowa zmiana tempa. */
  nudge(id: DeckId, amount: number) {
    const d = this.d[id];
    this.rebase(id);
    d.nudge = clamp(amount, -0.3, 0.3);
    this.sendRate(id);
    clearTimeout(d.nudgeTimer);
    d.nudgeTimer = window.setTimeout(() => { this.rebase(id); d.nudge = 0; this.sendRate(id); }, 80);
  }

  scratchStart(id: DeckId) {
    const d = this.d[id];
    if (!this.decks[id].loaded || d.scratching) return;
    void this.ctx.resume();
    this.rebase(id);
    d.scratching = true;
    d.node.port.postMessage({ type: 'scratchStart' });
  }
  scratchMove(id: DeckId, seconds: number) {
    if (this.d[id].scratching) this.d[id].node.port.postMessage({ type: 'scratchMove', delta: seconds });
  }
  scratchEnd(id: DeckId) {
    const d = this.d[id];
    if (!d.scratching) return;
    d.scratching = false;
    d.posTime = this.ctx.currentTime;
    d.node.port.postMessage({ type: 'scratchEnd' });
  }

  // ---------- BPM / Sync ----------
  currentBpm(id: DeckId): number | null {
    const st = this.decks[id];
    return st.bpm ? st.bpm * (1 + (st.pitch * st.pitchRange) / 100) : null;
  }

  tap(id: DeckId) {
    const st = this.decks[id], d = this.d[id];
    if (!st.loaded) return;
    const now = performance.now();
    if (d.taps.length && now - d.taps[d.taps.length - 1] > 2000) d.taps = [];
    d.taps.push(now);
    d.taps = d.taps.slice(-8);
    if (d.taps.length >= 4) {
      const avg = (d.taps[d.taps.length - 1] - d.taps[0]) / (d.taps.length - 1);
      const bpm = Math.round((60000 / avg / (1 + (st.pitch * st.pitchRange) / 100)) * 10) / 10;
      this.setGrid(id, bpm, this.barOffset(bpm, this.position(id)));
    }
  }

  sync(id: DeckId) {
    const other: DeckId = id === 'a' ? 'b' : 'a';
    const st = this.decks[id], ot = this.decks[other];
    const target = this.currentBpm(other);
    if (!st.bpm || !target || !ot.bpm) return this.onError('Sync wymaga BPM na obu deckach (użyj TAP).');
    let ratio = target / st.bpm;
    while (ratio > 1.5) ratio /= 2; // half/double time
    while (ratio < 0.67) ratio *= 2;
    const percent = (ratio - 1) * 100;
    const range = PITCH_RANGES.find((r) => r >= st.pitchRange && r >= Math.abs(percent)) ?? 100;
    this.rebase(id);
    st.pitchRange = range;
    st.pitch = clamp(percent / range, -1, 1);
    st.synced = true;
    this.sendRate(id);
    if (st.playing && ot.playing) {
      // wyrównanie fazy do siatki drugiego decka
      const beat = 60 / st.bpm, otherBeat = 60 / ot.bpm;
      const phase = (((this.position(other) - ot.beatOffset) / otherBeat) % 1 + 1) % 1;
      const pos = this.position(id);
      let diff = phase - ((((pos - st.beatOffset) / beat) % 1 + 1) % 1);
      if (diff > 0.5) diff -= 1;
      if (diff < -0.5) diff += 1;
      this.seek(id, pos + diff * beat);
    }
    this.emit();
  }

  // ---------- kwantyzacja i skoki ----------
  toggleQuantize(id: DeckId) {
    this.decks[id].quantize = !this.decks[id].quantize;
    this.emit();
  }
  /** Pozycja przyciągnięta do siatki, gdy Q włączone i znamy BPM. */
  private snapped(id: DeckId, time: number, unit = 1) {
    const st = this.decks[id];
    return st.quantize && st.bpm ? clamp(snapTime(time, st.beatOffset, st.bpm, unit), 0, st.duration) : time;
  }
  /** Skok o N beatów; aktywna pętla przesuwa się razem z głowicą. */
  beatJump(id: DeckId, beats: number) {
    const st = this.decks[id];
    if (!st.loaded || !st.bpm) return;
    const shift = (beats * 60) / st.bpm;
    const from = st.playing ? this.position(id) : this.snapped(id, this.position(id));
    const loop = st.loop;
    if (loop && loop.start + shift >= 0 && loop.end + shift <= st.duration) {
      this.setLoop(id, { ...loop, start: loop.start + shift, end: loop.end + shift });
    } else if (loop) this.exitLoop(id);
    this.seek(id, from + shift);
  }

  // ---------- hot cue ----------
  private readCues(key: string): (number | null)[] {
    try {
      const v = JSON.parse(localStorage.getItem(`cues:${key}`) ?? 'null');
      if (Array.isArray(v) && v.length === 4) return v;
    } catch { /* uszkodzony wpis - ignoruj */ }
    return [null, null, null, null];
  }

  hotCue(id: DeckId, i: number, erase = false) {
    const st = this.decks[id];
    if (!st.loaded) return;
    const p = st.hotCues[i];
    if (erase) st.hotCues[i] = null;
    else if (p === null) st.hotCues[i] = this.snapped(id, this.position(id));
    else {
      let target = this.snapped(id, p);
      if (st.quantize && st.bpm && st.playing) target = quantizedJump(p, this.position(id), st.beatOffset, st.bpm);
      if (st.loop && (target < st.loop.start || target >= st.loop.end)) this.exitLoop(id);
      this.seek(id, target);
      if (!st.playing) { void this.ctx.resume(); this.setPlaying(id, true); }
    }
    try { localStorage.setItem(`cues:${st.key}`, JSON.stringify(st.hotCues)); } catch { /* brak miejsca */ }
    this.onTrackEdit(st.key, { hotCues: toHotCues(st.hotCues) });
    this.emit();
  }

  // ---------- pętle ----------
  private setLoop(id: DeckId, loop: Loop | null, wrap = false) {
    this.rebase(id);
    this.decks[id].loop = loop;
    if (loop && wrap) this.d[id].pos = wrapPosition(this.d[id].pos, loop.start, loop.end);
    this.d[id].node.port.postMessage({ type: 'loop', loop, wrap });
    this.emit();
  }

  autoLoop(id: DeckId, beats: number) {
    const st = this.decks[id];
    if (!st.loaded) return;
    if (st.loop?.beats === beats) return this.exitLoop(id);
    if (!st.bpm) return this.onError('Brak BPM - użyj TAP albo Loop In/Out.');
    const beat = 60 / st.bpm;
    // st.bpm to tempo utworu (z ręcznymi poprawkami); pitch skraca pętlę sam, bo zmienia prędkość
    const start = st.loop?.start
      ?? (st.quantize ? loopStart(this.position(id), st.beatOffset, st.bpm, beats) : this.position(id));
    this.setLoop(id, { start, end: Math.min(st.duration, start + beats * beat), beats }, true);
  }

  /** ÷2 / x2 aktywnej pętli (od 1/8 do 16 beatów). Bez pętli nic nie robi. */
  scaleLoop(id: DeckId, factor: 0.5 | 2) {
    const st = this.decks[id], loop = st.loop;
    if (!loop) return;
    const beat = st.bpm ? 60 / st.bpm : null;
    const beats = loop.beats === null ? null : loop.beats * factor;
    if (beats !== null && (beats < MIN_BEATS || beats > MAX_BEATS)) return;
    const length = beats !== null && beat ? beats * beat : (loop.end - loop.start) * factor;
    const min = beat ? beat * MIN_BEATS : 0.05;
    if (length < min - 1e-6) return;
    this.setLoop(id, { start: loop.start, end: Math.min(st.duration, loop.start + length), beats }, true);
  }

  loopIn(id: DeckId) {
    if (!this.decks[id].loaded) return;
    this.decks[id].loopIn = this.snapped(id, this.position(id));
    this.emit();
  }

  loopOut(id: DeckId) {
    const st = this.decks[id];
    if (st.loopIn === null) return;
    let end = this.snapped(id, this.position(id));
    if (st.quantize && st.bpm && end <= st.loopIn) end = st.loopIn + 60 / st.bpm; // oba kliknięcia przy tym samym beacie
    if (end - st.loopIn < 0.05) return;
    this.setLoop(id, { start: st.loopIn, end, beats: null }, true);
  }

  exitLoop(id: DeckId) {
    if (this.decks[id].loop) this.setLoop(id, null);
  }

  // ---------- efekty ----------
  toggleFx(id: DeckId, slot: number) {
    const fx = this.decks[id].fx;
    fx.slots[slot] = !fx.slots[slot];
    this.emit();
  }
  cycleFx(id: DeckId, slot: number) {
    const fx = this.decks[id].fx;
    fx.variant[slot] = (fx.variant[slot] + 1) % FX_VARIANTS[slot].length;
    this.emit();
  }
  private rollLength(id: DeckId) {
    return (60 / (this.decks[id].bpm || 120)) * ROLL_BEATS[this.decks[id].fx.variant[3]];
  }
  /** Beat repeat: działa, dopóki trzymasz pad; po puszczeniu utwór wraca na swoje miejsce. */
  roll(id: DeckId, on: boolean) {
    const st = this.decks[id];
    if (!st.loaded || st.fx.roll === on) return;
    this.rebase(id);
    st.fx.roll = on;
    this.d[id].node.port.postMessage({ type: 'roll', length: on ? this.rollLength(id) : 0 });
    this.emit();
  }
  toggleFxUnit(id: DeckId) {
    this.decks[id].fx.on = !this.decks[id].fx.on;
    this.emit();
  }
  setFxAmount(id: DeckId, v: number) {
    this.decks[id].fx.amount = clamp(v);
    this.strips?.[id].fx.apply(this.decks[id].fx, this.currentBpm(id));
  }

  // ---------- key lock i siatka ----------
  keyLockQuality: KeyLockQuality = 'normal';
  setKeyLockQuality(q: KeyLockQuality) {
    this.keyLockQuality = q;
    if (this.strips) for (const id of DECKS) this.d[id].node.port.postMessage({ type: 'quality', value: q });
  }
  toggleKeyLock(id: DeckId) {
    const st = this.decks[id];
    st.keyLock = !st.keyLock;
    this.d[id].node?.port.postMessage({ type: 'keyLock', on: st.keyLock });
    this.emit();
  }
  /** Każda ręczna zmiana BPM lub siatki: blokada, zapis, przeliczenie aktywnej auto-pętli. */
  private setGrid(id: DeckId, bpm: number, offset: number) {
    const st = this.decks[id];
    st.bpm = Math.round(bpm * 100) / 100;
    st.beatOffset = offset;
    st.bpmLocked = true;
    saveGrid(st.key, { bpm: st.bpm, offset });
    this.onTrackEdit(st.key, { bpm: st.bpm, beatGridOffset: offset, bpmLocked: true });
    const loop = st.loop;
    if (loop?.beats) this.setLoop(id, { ...loop, end: Math.min(st.duration, loop.start + (loop.beats * 60) / st.bpm) }, true);
    this.emit();
  }
  private barOffset(bpm: number, offset: number) {
    const bar = 240 / bpm;
    const o = ((offset % bar) + bar) % bar;
    return o > bar - 0.05 ? o - bar : o;
  }
  nudgeGrid(id: DeckId, seconds: number) {
    const st = this.decks[id];
    if (st.bpm) this.setGrid(id, st.bpm, this.barOffset(st.bpm, st.beatOffset + seconds));
  }
  beatOneHere(id: DeckId) {
    const st = this.decks[id];
    if (st.loaded && st.bpm) this.setGrid(id, st.bpm, this.barOffset(st.bpm, this.position(id)));
  }
  /** BPM utworu (bez pitcha). Pierwsze uderzenie zostaje w tym samym miejscu. */
  setBpm(id: DeckId, bpm: number) {
    const st = this.decks[id];
    if (st.loaded && bpm >= 40 && bpm <= 300) this.setGrid(id, bpm, st.beatOffset);
  }
  scaleBpm(id: DeckId, factor: number) {
    const st = this.decks[id];
    if (st.bpm) this.setBpm(id, st.bpm * factor);
  }

  // ---------- zapisane pętle ----------
  saveLoop(id: DeckId) {
    const st = this.decks[id];
    const loop = st.loop;
    if (!loop || st.savedLoops.length >= 8 || st.savedLoops.some((l) => Math.abs(l.start - loop.start) < 0.01 && Math.abs(l.end - loop.end) < 0.01)) return;
    st.savedLoops = [...st.savedLoops, { ...loop }];
    this.onTrackEdit(st.key, { savedLoops: st.savedLoops });
    this.emit();
  }
  recallLoop(id: DeckId, index: number) {
    const loop = this.decks[id].savedLoops[index];
    if (!loop) return;
    this.setLoop(id, { ...loop });
    this.seek(id, loop.start);
  }
  removeLoop(id: DeckId, index: number) {
    const st = this.decks[id];
    st.savedLoops = st.savedLoops.filter((_, i) => i !== index);
    this.onTrackEdit(st.key, { savedLoops: st.savedLoops });
    this.emit();
  }

  // ---------- sampler ----------
  async loadSample(id: DeckId, i: number, name: string, data: ArrayBuffer) {
    await this.init();
    const buf = await this.ctx.decodeAudioData(data).catch(() => { throw new Error('Nieobsługiwany plik sampla.'); });
    // limit 30 s - sampler trzyma dane w pamięci
    const length = Math.min(buf.length, Math.floor(30 * buf.sampleRate));
    const cut = this.ctx.createBuffer(buf.numberOfChannels, length, buf.sampleRate);
    for (let c = 0; c < buf.numberOfChannels; c++) cut.copyToChannel(buf.getChannelData(c).subarray(0, length), c);
    this.stopSample(id, i);
    this.sampleBuffers[id][i] = cut;
    this.decks[id].samples[i] = name;
    this.emit();
  }
  playSample(id: DeckId, i: number) {
    const buffer = this.sampleBuffers[id][i];
    if (!buffer) return;
    void this.ctx.resume();
    this.stopSample(id, i);
    const src = new AudioBufferSourceNode(this.ctx, { buffer });
    src.connect(this.masterBus);
    src.onended = () => {
      if (this.sampleSources[id][i] !== src) return;
      this.sampleSources[id][i] = null;
      this.decks[id].samplePlaying[i] = false;
      this.emit();
    };
    this.sampleSources[id][i] = src;
    this.decks[id].samplePlaying[i] = true;
    src.start();
    this.emit();
  }
  stopSample(id: DeckId, i: number) {
    const src = this.sampleSources[id][i];
    this.sampleSources[id][i] = null;
    src?.stop();
    this.decks[id].samplePlaying[i] = false;
  }
  clearSample(id: DeckId, i: number) {
    this.stopSample(id, i);
    this.sampleBuffers[id][i] = makeSample(this.ctx, i);
    this.decks[id].samples[i] = BUILTIN_SAMPLES[i];
    this.emit();
  }

  // ---------- warstwa SHIFT ----------
  setShift(on: boolean) {
    this.shift = on;
    this.emit();
  }
  playStutter(id: DeckId) {
    const st = this.decks[id];
    if (!st.loaded) return;
    void this.ctx.resume();
    this.seek(id, st.cuePoint);
    if (!st.playing) this.setPlaying(id, true);
  }
  toStart(id: DeckId) {
    this.exitLoop(id);
    this.seek(id, 0);
  }

  patchDeck(id: DeckId, patch: Partial<Pick<DeckState, 'scratchMode' | 'padMode'>>) {
    Object.assign(this.decks[id], patch);
    this.emit();
  }
}

export const engine = new AudioEngine();
