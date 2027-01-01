// Podłączenie AutomixController do silnika, biblioteki i sesji.
import { engine } from '../audio/AudioEngine';
import { library, sourceOf } from '../library/store';
import { light, trackKey } from '../library/track';
import { session } from '../library/session';
import { prefs } from '../library/prefs';
import { uiHooks } from '../actions';
import { AutomixController, type Candidate, type Side } from './AutomixController';
import type { TrackSource } from '../audio/AudioEngine';

export const automixUi = {
  /** Kolejność i filtr z widocznej tabeli playlisty. */
  order: [] as string[],
  load: (async () => false) as (deck: Side, make: () => Promise<TrackSource>) => Promise<boolean>,
  notify: (_m: string) => {},
};

export const automix = new AutomixController({
  deck(d) {
    const st = engine.decks[d];
    return {
      loadId: engine.loadId(d), loaded: st.loaded, playing: st.playing, key: st.key, position: engine.position(d),
      duration: st.duration, soundEnd: st.soundEnd || st.duration, rate: 1 + (st.pitch * st.pitchRange) / 100, bpm: st.bpm, camelot: st.musicalKey?.camelot,
    };
  },
  crossfader: () => engine.mix.crossfader,
  setCrossfader: (v) => engine.tweakMix((m) => { m.crossfader = v; }),
  low: (d) => engine.mix.channels[d].low,
  setLow: (d, v) => engine.tweakMix((m) => { m.channels[d].low = v; }),
  equalPower() {
    const curve = engine.mix.curve;
    engine.updateMix((m) => { m.curve = 'smooth'; });
    return () => engine.updateMix((m) => { m.curve = curve; });
  },
  play: (d) => { if (!engine.decks[d].playing) engine.togglePlay(d); },
  pause: (d) => { if (engine.decks[d].playing) engine.togglePlay(d); },
  load(d, c: Candidate) {
    const t = library.current?.tracks.find((x) => x.id === c.id);
    return t ? automixUi.load(d, () => sourceOf(t)) : Promise.resolve(false);
  },
  sync: (d) => engine.sync(d),
  pitch: (d) => engine.decks[d].pitch,
  setPitch: (d, v) => engine.setPitch(d, v),
  candidates() {
    const tracks = new Map((library.current?.tracks ?? []).map((t) => [t.id, t]));
    const order = automixUi.order.length ? automixUi.order : [...tracks.keys()];
    return order.flatMap((id) => {
      const t = tracks.get(id);
      return t ? [{ id, key: trackKey(t), ready: light(t) === 'green', bpm: t.bpm, camelot: t.camelot }] : [];
    });
  },
  played: (key) => session.playedTrackIds.has(key),
  settings: () => prefs.values.automix,
  notify: (m) => automixUi.notify(m),
});

uiHooks.userCrossfader = (v) => automix.userCrossfader(v);
uiHooks.userLow = (d, v) => automix.userLow(d, v);
// setInterval (nie rAF): działa równo także, gdy okno jest zasłonięte
setInterval(() => automix.tick(performance.now() / 1000), 50);
