// Auto-DJ: wybiera następny utwór, ładuje go na wolny deck i płynnie przesuwa crossfader.
// Nie zna Reacta ani Web Audio - wszystko robi przez AutomixHost, więc da się testować w Node.
import type { AutomixSettings } from '../../shared/types';

export type Side = 'a' | 'b';
export interface AutomixDeck {
  loadId: number; loaded: boolean; playing: boolean; key: string;
  position: number; duration: number; soundEnd: number; rate: number; bpm: number | null;
}
export interface Candidate { id: string; key: string; ready: boolean }
export interface AutomixHost {
  deck(d: Side): AutomixDeck;
  crossfader(): number;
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
const EASE = 8; // s powrotu do oryginalnego tempa po przejściu

export class AutomixController {
  enabled = false;
  version = 0;
  private listeners = new Set<() => void>();
  private generation = 0;
  private expected!: Record<Side, { loadId: number; playing: boolean }>;
  private loading: Side | null = null;
  private next: Side | null = null;
  private fade: { from: Side; to: Side; start: number; began: number; length: number; restore: () => void } | null = null;
  private ease: { deck: Side; pitch: number; began: number } | null = null;
  private used = new Set<string>(); // wybrane w tym okrążeniu listy
  private failed = new Set<string>();
  private allowPlayed = false;
  private lastUserFader: number | null = null;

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
    this.fade?.restore();
    this.fade = this.ease = null;
    this.loading = this.next = null;
    this.used.clear();
    this.failed.clear();
    this.allowPlayed = false;
    this.lastUserFader = null;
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
    this.release('Automix wyłączony – przejąłeś crossfader.');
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
    const fresh = () => list.find((c) => !this.used.has(c.key) && (this.allowPlayed || !this.host.played(c.key)));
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
    if (length > 0 && this.host.settings().autoSync && outgoing.bpm && incoming.bpm) {
      let ratio = outgoing.bpm / incoming.bpm;
      while (ratio > 1.5) ratio /= 2;
      while (ratio < 0.67) ratio *= 2;
      if (Math.abs(ratio - 1) <= 0.08) this.host.sync(to); // większa różnica brzmiałaby źle
    }
    this.fade = { from, to, start: this.host.crossfader(), began: now, length, restore: this.host.equalPower() };
    this.host.play(to);
    this.remember(to);
    this.emit();
    this.stepFade(now);
  }

  private stepFade(now: number) {
    const f = this.fade!;
    const p = f.length > 0 ? Math.min(1, (now - f.began) / f.length) : 1;
    this.host.setCrossfader(f.start + (sideValue(f.to) - f.start) * p);
    if (p < 1) return;
    if (this.host.deck(f.from).playing) this.host.pause(f.from);
    this.remember(f.from);
    f.restore();
    this.fade = null;
    this.lastUserFader = null;
    const pitch = this.host.pitch(f.to);
    if (this.host.settings().autoSync && Math.abs(pitch) > 0.001) this.ease = { deck: f.to, pitch, began: now };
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
