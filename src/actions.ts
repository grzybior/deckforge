// Jedno miejsce, przez które UI, klawiatura i MIDI sterują silnikiem.
import { engine, DECKS, type DeckId, type EqBand } from './audio/AudioEngine';
import { LOOP_SIZES, PAD_LOOPS, PAD_LOOPS_SHIFT, loopId } from './audio/loops';

export type ControlKind = 'button' | 'absolute' | 'relative';
export interface ControlEvent { value: number; pressed: boolean; delta: number; ticksPerRev?: number }

export function controlKind(control: string): ControlKind {
  if (/\.(jog|jogTop|jogBend|jogSeek|scroll)$/.test(control)) return 'relative';
  if (/\.(pitch|trim|high|mid|low|filter|fader|crossfader|master|cueMix|hpVol|resonance|fxAmount)$/.test(control)) return 'absolute';
  return 'button';
}

type Handler = (e: ControlEvent) => void;
const registry = new Map<string, Handler>();
export const uiHooks = { userLow: (_d: DeckId, _v: number) => {}, userCrossfader: (_v: number) => {}, record: () => {}, automix: () => {}, load: (_d: DeckId) => {}, scroll: (_delta: number) => {}, toggleLibrary: () => {} };

const press = (fn: () => void): Handler => (e) => { if (e.pressed) fn(); };
const scratchTimers: Partial<Record<DeckId, number>> = {};

for (const d of DECKS) {
  const add = (name: string, h: Handler) => registry.set(`${d}.${name}`, h);
  add('play', press(() => engine.togglePlay(d)));
  add('cue', (e) => engine.cue(d, e.pressed));
  add('sync', press(() => engine.sync(d)));
  add('quantize', press(() => engine.toggleQuantize(d)));
  add('beatJumpBack', press(() => engine.beatJump(d, -4)));
  add('beatJumpFwd', press(() => engine.beatJump(d, 4)));
  add('pitch', (e) => engine.setPitch(d, e.value * 2 - 1));
  add('pitchRange', press(() => engine.cyclePitchRange(d)));
  add('bendDown', (e) => engine.bend(d, e.pressed ? -0.04 : 0));
  add('bendUp', (e) => engine.bend(d, e.pressed ? 0.04 : 0));
  add('tap', press(() => engine.tap(d)));
  add('scratchMode', press(() => engine.patchDeck(d, { scratchMode: !engine.decks[d].scratchMode })));
  add('jog', (e) => {
    const st = engine.decks[d];
    if (st.scratchMode) {
      engine.scratchStart(d);
      engine.scratchMove(d, (e.delta / (e.ticksPerRev ?? 340)) * 1.8); // 33⅓ rpm: 1 obrót = 1,8 s
      clearTimeout(scratchTimers[d]);
      scratchTimers[d] = window.setTimeout(() => engine.scratchEnd(d), 60);
    } else if (st.playing) engine.nudge(d, e.delta * 0.02);
    else engine.seek(d, engine.position(d) + e.delta * 0.01);
  });
  // jogi czułe na dotyk (np. Hercules Starlight)
  const seconds = (e: ControlEvent) => (e.delta / (e.ticksPerRev ?? 248)) * 1.8;
  const bend = (e: ControlEvent) => {
    if (engine.decks[d].playing) engine.nudge(d, e.delta * 0.04);
    else engine.seek(d, engine.position(d) + seconds(e));
  };
  add('jogTouch', (e) => {
    if (!e.pressed) engine.scratchEnd(d);
    else if (engine.decks[d].scratchMode || !engine.decks[d].playing) engine.scratchStart(d);
  });
  add('jogTouchShift', () => engine.scratchEnd(d)); // puszczenie talerza po wciśnięciu SHIFT
  add('jogTop', (e) => {
    if (engine.decks[d].scratchMode || !engine.decks[d].playing) { engine.scratchStart(d); engine.scratchMove(d, seconds(e)); }
    else bend(e);
  });
  add('jogBend', bend);
  add('jogSeek', (e) => engine.seek(d, engine.position(d) + seconds(e) * 4));
  add('playStutter', press(() => engine.playStutter(d)));
  add('toStart', press(() => engine.toStart(d)));
  add('fxOn', press(() => engine.toggleFxUnit(d)));
  add('keyLock', press(() => engine.toggleKeyLock(d)));
  add('gridLeft', press(() => engine.nudgeGrid(d, -0.01)));
  add('gridRight', press(() => engine.nudgeGrid(d, 0.01)));
  add('beatOne', press(() => engine.beatOneHere(d)));
  add('saveLoop', press(() => engine.saveLoop(d)));
  add('bpmHalf', press(() => engine.scaleBpm(d, 0.5)));
  add('bpmDouble', press(() => engine.scaleBpm(d, 2)));
  add('fxAmount', (e) => engine.setFxAmount(d, e.value));
  for (let i = 0; i < 4; i++) {
    if (i < 3) add(`fx${i + 1}`, press(() => engine.toggleFx(d, i)));
    else add('fx4', (e) => engine.roll(d, e.pressed));
    add(`fxSelect${i + 1}`, press(() => engine.cycleFx(d, i)));
    add(`sampler${i + 1}`, press(() => engine.playSample(d, i)));
    add(`hotcueClear${i + 1}`, press(() => engine.hotCue(d, i, true)));
    add(`hotcue${i + 1}`, press(() => engine.hotCue(d, i)));
    // pady uniwersalne (kontrolery bez osobnych nut dla trybów) działają wg trybu wybranego w programie
    add(`pad${i + 1}`, (e) => {
      const mode = engine.decks[d].padMode;
      if (mode === 'fx' && i === 3) return engine.roll(d, e.pressed);
      if (!e.pressed) return;
      if (mode === 'loop') engine.autoLoop(d, PAD_LOOPS[i]);
      else if (mode === 'fx') engine.toggleFx(d, i);
      else if (mode === 'sampler') engine.playSample(d, i);
      else engine.hotCue(d, i);
    });
  }
  add('padModeHotcue', press(() => engine.patchDeck(d, { padMode: 'hotcue' })));
  add('padModeLoop', press(() => engine.patchDeck(d, { padMode: 'loop' })));
  add('padModeFx', press(() => engine.patchDeck(d, { padMode: 'fx' })));
  add('padModeSampler', press(() => engine.patchDeck(d, { padMode: 'sampler' })));
  for (const n of LOOP_SIZES) add(loopId(n), press(() => engine.autoLoop(d, n)));
  add('loopHalve', press(() => engine.scaleLoop(d, 0.5)));
  add('loopDouble', press(() => engine.scaleLoop(d, 2)));
  // pady Loop kontrolera: 1/2 1 2 4, z SHIFT 1/4 1/8 8 16
  for (let i = 0; i < 4; i++) {
    add(`loopPad${i + 1}`, press(() => engine.autoLoop(d, (engine.shift ? PAD_LOOPS_SHIFT : PAD_LOOPS)[i])));
    add(`loopPadShift${i + 1}`, press(() => engine.autoLoop(d, PAD_LOOPS_SHIFT[i])));
  }
  add('loopIn', press(() => engine.loopIn(d)));
  add('loopOut', press(() => engine.loopOut(d)));
  add('loopExit', press(() => engine.exitLoop(d)));
  add('load', press(() => uiHooks.load(d)));

  const ch = (name: string, h: Handler) => registry.set(`mixer.${d}.${name}`, h);
  for (const k of ['trim', 'high', 'mid', 'low', 'filter', 'fader'] as const) {
    ch(k, (e) => {
      if (k === 'low') uiHooks.userLow(d, e.value);
      engine.tweakMix((m) => { m.channels[d][k] = e.value; });
    });
  }
  ch('pfl', press(() => engine.updateMix((m) => { m.channels[d].pfl = !m.channels[d].pfl; })));
  for (const b of ['low', 'mid', 'high'] as EqBand[]) {
    ch(`kill_${b}`, press(() => engine.updateMix((m) => { m.channels[d].kill[b] = !m.channels[d].kill[b]; })));
  }
}
for (const k of ['master', 'cueMix', 'hpVol', 'resonance'] as const) {
  registry.set(`mixer.${k}`, (e) => engine.tweakMix((m) => { m[k] = e.value; }));
}
registry.set('mixer.crossfader', (e) => {
  uiHooks.userCrossfader(e.value); // przed zmianą: Automix porównuje ze swoją pozycją
  engine.tweakMix((m) => { m.crossfader = e.value; });
});
registry.set('mixer.record', press(() => uiHooks.record()));
registry.set('mixer.automix', press(() => uiHooks.automix()));
registry.set('mixer.shift', (e) => engine.setShift(e.pressed));
registry.set('mixer.vinyl', press(() => {
  const on = !engine.decks.a.scratchMode;
  DECKS.forEach((d) => engine.patchDeck(d, { scratchMode: on }));
}));
registry.set('mixer.cueMaster', press(() => engine.updateMix((m) => { m.cueMix = m.cueMix > 0 ? 0 : 1; })));
registry.set('mixer.headSplit', press(() => engine.updateMix((m) => { m.split = !m.split; })));
registry.set('library.scroll', (e) => uiHooks.scroll(e.delta));
registry.set('view.library', press(() => uiHooks.toggleLibrary()));

export function dispatch(control: string, e: Partial<ControlEvent>) {
  registry.get(control)?.({ value: 0, pressed: true, delta: 0, ...e });
}
export const isControl = (c: string) => registry.has(c);
