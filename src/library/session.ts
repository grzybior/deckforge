// Historia bieżącej sesji (tylko w pamięci): utwór jest "zagrany" po 15 s odtwarzania na decku.
export const PLAYED_AFTER = 15;
/** Krótkie utwory / jingle: wystarczy połowa długości. */
export const playedThreshold = (duration: number) => Math.min(PLAYED_AFTER, duration > 0 ? duration * 0.5 : PLAYED_AFTER);

export class PlayedTracker {
  playedTrackIds: ReadonlySet<string> = new Set(); // klucze utworów (path:… / yt:…)
  version = 0;
  private decks = new Map<string, { key: string; seconds: number }>();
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

  tick(deck: string, key: string, playing: boolean, duration: number, dt: number) {
    let s = this.decks.get(deck);
    if (s?.key !== key) this.decks.set(deck, (s = { key, seconds: 0 }));
    if (!playing || !key) return;
    s.seconds += dt;
    if (s.seconds >= playedThreshold(duration) && !this.playedTrackIds.has(key)) this.set(new Set(this.playedTrackIds).add(key));
  }

  clear() {
    this.decks.clear();
    this.set(new Set());
  }
}

export const session = new PlayedTracker();
