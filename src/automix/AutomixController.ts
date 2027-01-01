// Auto-DJ: wybiera następny utwór, ładuje go na wolny deck i płynnie przesuwa crossfader.
// Nie zna Reacta ani Web Audio - wszystko robi przez AutomixHost, więc da się testować w Node.
import type { AutomixSettings } from '../../shared/types';
import { pickHarmonic } from './harmony';

export type Side = 'a' | 'b';
export interface AutomixDeck {
  loadId: number; loaded: boolean; playing: boolean; key: string;
  position: number; duration: number; soundEnd: number; rate: number; bpm: number | null; camelot?: string | null;
}
export interface Candidate { id: string; key: string; ready: boolean; bpm?: number | null; camelot?: string | null }
export interface AutomixHost {
  deck(d: Side): AutomixDeck;
  crossfader(): number;
  low(d: Side): number;
  setLow(d: Side, v: number): void;
  setCrossfader(v: number): void;
  /** Na czas przejścia krzywa equal power; zwraca funkcję przywracającą poprzednią. */
  equalPower(): () => void;
  play(d: Side): void;
  pause(d: Side): void;
  load(d: Side, c: Candidate): Promise<boolean>;
  sync(d: Side): void;
  pitch(d: Side): number;
  setPitch(d: Side, v: number): void;
  candidates(): Candidate[];
  played(key: string): boolean;
  settings(): AutomixSettings;
  notify(message: string): void;
}

const other = (d: Side): Side => (d === 'a' ? 'b' : 'a');
const sideValue = (d: Side) => (d === 'a' ? 0 : 1);
const PRELOAD = 20; // s zapasu na pobranie następnego utworu
const EASE = 6; // s powrotu do oryginalnego tempa po przejściu
const NEUTRAL = 0.5; // EQ Low 0 dB
const CUT = 0.5 - 18 / 52; // EQ Low -18 dB
const smooth = (x: number) => { const t = Math.max(0, Math.min(1, x)); return t * t * (3 - 2 * t); };

interface Fade {
  from: Side; to: Side; start: number; began: number; length: number; restore: () => void;
  bass: { from: number; to: number } | null; // wartości startowe EQ Low obu decków
  manual: { crossfader: boolean; a: boolean; b: boolean }; // co przejął użytkownik
}

export class AutomixController {
  enabled = false;
  version = 0;
  private listeners = new Set<() => void>();
  private generation = 0;
  private expected!: Record<Side, { loadId: number; playing: boolean }>;
  private loading: Side | null = null;
  private next: Side | null = null;
  private fade: Fade | null = null;
  private ease: { deck: Side; pitch: number; began: number } | null = null;
  private used = new Set<string>(); // wybrane w tym okrążeniu listy
  private failed = new Set<string>();
  private allowPlayed = false;
  private lastUserFader: number | null = null;
  private lastUserLow: Partial<Record<Side, number>> = {};

  constructor(private host: AutomixHost) {}

  subscribe = (fn: () => void) => {
    this.listeners.add(fn);
    return () => void this.listeners.delete(fn);
  };
  getVersion = () => this.version;
  private emit() {
    this.version++;
    this.listeners.forEach((l) => l());
  }

  get fading() {
    return !!this.fade;
  }

  setEnabled(on: boolean) {
    if (on === this.enabled) return;
    this.enabled = on;
    this.generation++;
    const f = this.fade;
    if (f) {
      f.restore();
      if (f.bass) for (const d of [f.from, f.to]) if (!f.manual[d]) this.host.setLow(d, NEUTRAL);
    }
    this.fade = this.ease = null;
    this.loading = this.next = null;
    this.used.clear();
    this.failed.clear();
    this.allowPlayed = false;
    this.lastUserFader = null;
    this.lastUserLow = {};
    if (on) this.remember();
    this.emit();
  }

  private remember(...sides: Side[]) {
    this.expected ??= { a: { loadId: 0, playing: false }, b: { loadId: 0, playing: false } };
    for (const d of sides.length ? sides : (['a', 'b'] as Side[])) {
      const s = this.host.deck(d);
      this.expected[d] = { loadId: s.loadId, playing: s.playing };
    }
  }

  private release(reason: string) {
    this.setEnabled(false);
    this.host.notify(reason);
  }

  /** Crossfader ruszony ręcznie (kontroler, mysz, klawiatura). Drobny szum potencjometru ignorujemy. */
  userCrossfader(value: number) {
    if (!this.enabled) return;
    const previous = this.lastUserFader ?? this.host.crossfader();
    if (Math.abs(value - previous) < 0.015) return void (this.lastUserFader ??= value);
    // w trakcie przejścia oddajemy tylko crossfader, reszta przejścia trwa
    if (this.fade) { this.fade.manual.crossfader = true; return; }
    this.release('Automix wyłączony – przejąłeś crossfader.');
  }

  /** Pokrętło Low ruszone ręcznie w trakcie przejścia: Automix przestaje nim sterować. */
  userLow(deck: Side, value: number) {
    if (!this.fade) return;
    const previous = this.lastUserLow[deck] ?? this.host.low(deck);
    if (Math.abs(value - previous) < 0.015) return void (this.lastUserLow[deck] ??= value);
    this.fade.manual[deck] = true;
  }

  tick(now: number) {
    if (!this.enabled) return;
    for (const d of ['a', 'b'] as Side[]) {
      if (d === this.loading) continue;
      const s = this.host.deck(d), e = this.expected[d];
      if (s.loadId === e.loadId && s.playing === e.playing) continue;
      const ended = s.loadId === e.loadId && !s.playing && s.position >= s.duration - 0.3;
      if (!ended) return this.release('Automix wyłączony – przejąłeś sterowanie.');
      e.playing = false;
    }
    if (this.fade) return this.stepFade(now);
    this.stepEase(now);
    if (this.loading) return;

    const playing = (['a', 'b'] as Side[]).filter((d) => this.host.deck(d).playing);
    if (playing.length === 2) return; // miksujesz ręcznie - czekamy
    const current = playing[0];
    if (!current) {
      // nic nie gra: start Automixu albo utwór skończył się, zanim następny był gotowy
      if (this.next) return this.begin(now, other(this.next), this.next, 0);
      return void this.prepare('a');
    }
    const s = this.host.deck(current);
    const remaining = (Math.min(s.soundEnd, s.duration) - s.position) / Math.max(0.1, s.rate);
    const lead = Math.max(this.host.settings().lead, this.host.settings().duration);
    if (this.next === current) this.next = null;
    if (!this.next && remaining <= lead + PRELOAD) return void this.prepare(other(current));
    if (this.next && remaining <= lead) this.begin(now, current, this.next, Math.min(this.host.settings().duration, Math.max(1, remaining)));
  }

  private pick(): Candidate | null {
    const onDecks = [this.host.deck('a').key, this.host.deck('b').key];
    const list = this.host.candidates().filter((c) => c.ready && !this.failed.has(c.id) && !onDecks.includes(c.key));
    const { order, bpmTolerance } = this.host.settings();
    const reference = (['a', 'b'] as Side[]).map((d) => this.host.deck(d)).find((d) => d.playing);
    const fresh = () => {
      const open = list.filter((c) => !this.used.has(c.key) && (this.allowPlayed || !this.host.played(c.key)));
      return order === 'harmonic' && reference ? pickHarmonic(reference, open, bpmTolerance / 100) : open[0];
    };
    let c = fresh();
    if (!c && this.host.settings().loopList && list.length) {
      this.used.clear();
      this.allowPlayed = true;
      c = fresh();
    }
    return c ?? null;
  }

  private async prepare(deck: Side) {
    const s = this.host.deck(deck);
    // utwór przygotowany ręcznie i jeszcze niezagrany ma pierwszeństwo
    if (s.loaded && !s.playing && !this.host.played(s.key) && s.duration - s.position > this.host.settings().lead) {
      this.next = deck;
      this.used.add(s.key);
      return;
    }
    const c = this.pick();
    if (!c) {
      return this.release(this.host.candidates().some((x) => !x.ready)
        ? 'Automix: brak gotowych (🟢) utworów – przeskanuj playlistę.'
        : 'Automix: wszystkie utwory z listy zostały zagrane.');
    }
    const generation = this.generation;
    this.loading = deck;
    const ok = await this.host.load(deck, c);
    if (generation !== this.generation) return;
    this.loading = null;
    this.remember(deck);
    this.used.add(c.key);
    if (ok && this.host.deck(deck).key === c.key) this.next = deck;
    else this.failed.add(c.id);
  }

  private begin(now: number, from: Side, to: Side, length: number) {
    const outgoing = this.host.deck(from), incoming = this.host.deck(to);
    this.next = null;
    this.ease = null;
    let synced = false;
    if (length > 0 && this.host.settings().autoSync && outgoing.bpm && incoming.bpm) {
      let ratio = outgoing.bpm / incoming.bpm;
      while (ratio > 1.5) ratio /= 2;
      while (ratio < 0.67) ratio *= 2;
      synced = Math.abs(ratio - 1) <= Math.max(0.08, this.host.settings().bpmTolerance / 100); // większa różnica brzmiałaby źle
      if (synced) this.host.sync(to);
    }
    const bass = length > 0 && this.host.settings().bassSwap ? { from: this.host.low(from), to: this.host.low(to) } : null;
    if (bass) this.host.setLow(to, CUT); // wchodzący startuje bez basu
    this.fade = { from, to, start: this.host.crossfader(), began: now, length, bass, restore: this.host.equalPower(), manual: { crossfader: false, a: false, b: false } };
    this.lastUserFader = null;
    this.lastUserLow = {};
    this.host.play(to);
    if (synced) this.host.sync(to); // oba grają: drugie wywołanie wyrównuje fazę beatów
    this.remember(to);
    this.emit();
    this.stepFade(now);
  }

  private stepFade(now: number) {
    const f = this.fade!;
    const p = f.length > 0 ? Math.min(1, (now - f.began) / f.length) : 1;
    if (!f.manual.crossfader) this.host.setCrossfader(f.start + (sideValue(f.to) - f.start) * p);
    if (f.bass) {
      const swap = smooth((p - 0.35) / 0.3); // zamiana basu w środku przejścia
      const incoming = f.bass.to, outgoing = Math.min(f.bass.from, CUT);
      if (!f.manual[f.to]) this.host.setLow(f.to, CUT + (incoming - CUT) * swap);
      if (!f.manual[f.from]) this.host.setLow(f.from, f.bass.from + (outgoing - f.bass.from) * swap);
    }
    if (p < 1) return;
    // ręcznie ustawiony crossfader wciąż może grać starym deckiem - wtedy go nie zatrzymujemy
    if (f.manual.crossfader && Math.abs(this.host.crossfader() - sideValue(f.to)) > 0.1) {
      return this.release('Automix wyłączony – oba decki zostają pod Twoją kontrolą.');
    }
    if (this.host.deck(f.from).playing) this.host.pause(f.from);
    if (f.bass) this.host.setLow(f.from, NEUTRAL);
    this.remember(f.from);
    f.restore();
    this.fade = null;
    this.lastUserFader = null;
    const pitch = this.host.pitch(f.to);
    const { autoSync, returnLimit } = this.host.settings();
    const percent = Math.abs(1 - this.host.deck(f.to).rate) * 100;
    if (autoSync && Math.abs(pitch) > 0.001 && percent <= returnLimit + 1e-6) this.ease = { deck: f.to, pitch, began: now };
    this.emit();
  }

  private stepEase(now: number) {
    const e = this.ease;
    if (!e) return;
    const p = Math.min(1, (now - e.began) / EASE);
    this.host.setPitch(e.deck, e.pitch * (1 - p));
    if (p === 1) this.ease = null;
  }
}
