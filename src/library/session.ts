// Historia bieżącej sesji (tylko w pamięci): utwór jest "zagrany" po 15 s odtwarzania na decku.
import type { SessionTrackEntry } from '../../shared/types';
export const PLAYED_AFTER = 15;
/** Krótkie utwory / jingle: wystarczy połowa długości. */
export const playedThreshold = (duration: number) => Math.min(PLAYED_AFTER, duration > 0 ? duration * 0.5 : PLAYED_AFTER);

const two = (n: number) => String(n).padStart(2, '0');
export const clockTime = (d: Date) => `${two(d.getHours())}:${two(d.getMinutes())}:${two(d.getSeconds())}`;
export const elapsed = (ms: number) => {
  const s = Math.max(0, Math.floor(ms / 1000));
  return `${two(Math.floor(s / 3600))}:${two(Math.floor(s / 60) % 60)}:${two(s % 60)}`;
};

export type TrackInfo = Pick<SessionTrackEntry, 'title' | 'artist' | 'bpm' | 'camelot'>;
const sourceFromKey = (key: string): Pick<SessionTrackEntry, 'sourceType' | 'pathOrUrl'> =>
  key.startsWith('yt:')
    ? { sourceType: 'youtube', pathOrUrl: `https://www.youtube.com/watch?v=${key.slice(3)}` }
    : { sourceType: 'local', pathOrUrl: key.replace(/^path:/, '') };

export class PlayedTracker {
  history: SessionTrackEntry[] = [];
  onEntry: (sessionStart: number, entry: SessionTrackEntry) => void = () => {};
  private startedAt: number;
  constructor(private now: () => number = Date.now) {
    this.startedAt = now();
  }
  playedTrackIds: ReadonlySet<string> = new Set(); // klucze utworów (path:… / yt:…)
  version = 0;
  private decks = new Map<string, { key: string; load: number; seconds: number; entered: number; logged: boolean }>();
  private listeners = new Set<() => void>();

  subscribe = (fn: () => void) => {
    this.listeners.add(fn);
    return () => void this.listeners.delete(fn);
  };
  getVersion = () => this.version;

  private set(next: Set<string>) {
    this.playedTrackIds = next;
    this.version++;
    this.listeners.forEach((l) => l());
  }

  /** info() wywoływane tylko raz, gdy utwór przekroczy próg; load = numer załadowania decka. */
  tick(deck: string, key: string, playing: boolean, duration: number, dt: number, load = 0, info?: () => TrackInfo) {
    let s = this.decks.get(deck);
    if (s?.key !== key || s.load !== load) this.decks.set(deck, (s = { key, load, seconds: 0, entered: 0, logged: false }));
    if (!playing || !key) return;
    s.entered ||= this.now();
    s.seconds += dt;
    if (s.seconds < playedThreshold(duration)) return;
    let changed = false;
    if (!s.logged && info) {
      s.logged = changed = true;
      const entry: SessionTrackEntry = {
        playedAt: clockTime(new Date(s.entered)), offsetFromSessionStart: elapsed(s.entered - this.startedAt),
        deck: deck.toUpperCase() as 'A' | 'B', ...info(), ...sourceFromKey(key),
      };
      this.history.push(entry);
      this.onEntry(this.startedAt, entry);
      // próg mógł paść w innej kolejności niż wejścia utworów
      this.history.sort((a, b) => a.offsetFromSessionStart.localeCompare(b.offsetFromSessionStart));
    }
    if (!this.playedTrackIds.has(key)) this.set(new Set(this.playedTrackIds).add(key));
    else if (changed) this.set(new Set(this.playedTrackIds));
  }

  /** Nowa sesja: czyści znaczniki i historię, zegar setu liczy się od teraz. */
  clear() {
    this.decks.clear();
    this.history = [];
    this.startedAt = this.now();
    this.set(new Set());
  }
}

export const session = new PlayedTracker();
