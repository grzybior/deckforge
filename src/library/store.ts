// Aktualnie otwarta playlista: stan, autozapis (z opóźnieniem), skanowanie i synchronizacja z deckami.
import { engine, DECKS, type LoadedMeta, type TrackSource } from '../audio/AudioEngine';
import { PlaylistScanner, type ScanProgress } from './PlaylistScanner';
import { cueTimes, expandWave, newTrack, parseKey, trackKey, videoId, withBpm } from './track';
import type { PlaylistFile, PlaylistSummary, TrackMetadata, YtPlaylist } from '../../shared/types';

export function metaOf(t: TrackMetadata): LoadedMeta {
  return {
    bpm: t.bpm, originalBpm: t.originalBpm, bpmLocked: t.bpmLocked, beatOffset: t.beatGridOffset,
    key: parseKey(t.key), hotCues: cueTimes(t.hotCues), savedLoops: t.savedLoops,
    wave: t.waveformPeaks && t.duration ? expandWave(t.waveformPeaks, t.duration) : null,
    analysed: !!t.analyzedAt,
    autoGainDb: t.loudnessDb === undefined ? null : (t.autoGainDb ?? 0),
    firstSoundTime: t.firstSoundTime, autoCueTime: t.autoCueTime,
  };
}

export async function sourceOf(t: TrackMetadata): Promise<TrackSource> {
  const base = { key: trackKey(t), title: t.title, artist: t.artist, meta: metaOf(t) };
  if (t.sourceType === 'local') return { ...base, data: await window.dj.readFile(t.pathOrUrl) };
  await window.dj.ytDownload(videoId(t));
  return { ...base, data: await window.dj.ytRead(videoId(t)) };
}

class LibraryStore {
  summaries: PlaylistSummary[] = [];
  current: PlaylistFile | null = null;
  progress: ScanProgress = { done: 0, total: 0, active: [], running: false, message: '' };
  onError: (m: string) => void = () => {};
  version = 0;
  private listeners = new Set<() => void>();
  frozen = false; // trwa przywracanie kopii - nic nie zapisujemy
  private timer = 0;
  /** Waveformy już zapisane w bazie (obiekt -> id playlisty): nie przesyłamy ich ponownie przy każdej zmianie. */
  private persisted = new WeakMap<object, string>();
  private markPersisted(id: string, tracks: TrackMetadata[]) {
    for (const t of tracks) if (t.waveformPeaks) this.persisted.set(t.waveformPeaks, id);
  }
  private dirty = new Set<PlaylistFile>();
  private scanTarget: PlaylistFile | null = null;
  private scanner: PlaylistScanner | null = null;

  subscribe = (fn: () => void) => {
    this.listeners.add(fn);
    return () => void this.listeners.delete(fn);
  };
  getVersion = () => this.version;
  private emit() {
    this.version++;
    this.listeners.forEach((l) => l());
  }

  async init() {
    this.summaries = await window.dj.playlists();
    engine.onTrackEdit = (key, patch) => {
      // hot cue, pętle, BPM i siatka z decka trafiają do otwartej playlisty
      this.patchWhere((t) => trackKey(t) === key, (t) => ({ ...t, ...patch }));
    };
    window.addEventListener('beforeunload', () => void this.flush());
    this.emit();
  }

  private schedule(p: PlaylistFile) {
    if (this.frozen) return;
    p.updatedAt = Date.now();
    this.dirty.add(p);
    clearTimeout(this.timer);
    this.timer = window.setTimeout(() => void this.flush(), 400);
  }

  async flush() {
    clearTimeout(this.timer);
    const all = [...this.dirty];
    this.dirty.clear();
    for (const p of all) {
      const sent = p.tracks;
      const light = sent.map((t) => (t.waveformPeaks && this.persisted.get(t.waveformPeaks) === p.id ? { ...t, waveformPeaks: null, keepPeaks: true } : t));
      await window.dj.savePlaylist({ ...p, tracks: light })
        .then(() => this.markPersisted(p.id, sent))
        .catch((e) => this.onError(`Nie zapisano playlisty: ${e.message}`));
    }
    if (all.length) { this.summaries = await window.dj.playlists(); this.emit(); }
  }

  private patchWhere(match: (t: TrackMetadata) => boolean, change: (t: TrackMetadata) => TrackMetadata, playlist = this.current) {
    if (!playlist) return;
    let hit = false;
    playlist.tracks = playlist.tracks.map((t) => (match(t) ? ((hit = true), change(t)) : t));
    if (hit) { this.schedule(playlist); this.emit(); }
  }

  async open(id: string) {
    await this.flush();
    if (!id) this.current = null;
    else if (this.scanTarget?.id === id) this.current = this.scanTarget;
    else {
      this.current = await window.dj.loadPlaylist(id);
      this.markPersisted(id, this.current.tracks);
    }
    this.emit();
  }

  async create(name: string, tracks: TrackMetadata[] = []) {
    await this.flush();
    this.current = { version: 1, id: crypto.randomUUID(), name, createdAt: Date.now(), updatedAt: Date.now(), tracks };
    this.schedule(this.current);
    await this.flush();
  }

  async fromYoutube(p: YtPlaylist) {
    await this.create(p.title, p.tracks.map((t) => newTrack({
      sourceType: 'youtube', pathOrUrl: `https://www.youtube.com/watch?v=${t.id}`, title: t.title, artist: t.uploader, duration: t.duration,
    })));
  }

  async add(tracks: TrackMetadata[]) {
    if (!this.current) return this.create('Nowa playlista', tracks);
    const have = new Set(this.current.tracks.map(trackKey));
    this.current.tracks = [...this.current.tracks, ...tracks.filter((t) => !have.has(trackKey(t)))];
    this.schedule(this.current);
    this.emit();
  }

  rename(name: string) {
    if (!this.current) return;
    this.current.name = name;
    this.schedule(this.current);
    this.emit();
  }

  /** Zapisuje kolejność z widoku (tylko na życzenie użytkownika). */
  reorder(tracks: TrackMetadata[]) {
    if (!this.current || this.scanner?.running || tracks.length !== this.current.tracks.length) return;
    this.current.tracks = [...tracks];
    this.schedule(this.current);
    this.emit();
  }

  removeTrack(id: string) {
    if (!this.current) return;
    this.current.tracks = this.current.tracks.filter((t) => t.id !== id);
    this.schedule(this.current);
    this.emit();
  }

  /** Podmiana martwego linku / pliku: nowe źródło, analiza od zera. */
  replace(id: string, source: Pick<TrackMetadata, 'sourceType' | 'pathOrUrl' | 'title' | 'artist'>) {
    this.patchWhere((t) => t.id === id, () => ({ ...newTrack(source), id }));
  }

  async deleteCurrent() {
    if (!this.current || this.scanner?.running) return;
    const { id } = this.current;
    clearTimeout(this.timer);
    this.dirty.delete(this.current);
    this.current = null;
    await window.dj.removePlaylist(id);
    this.summaries = await window.dj.playlists();
    this.emit();
  }

  async importFile() {
    const p = await window.dj.importPlaylist();
    if (!p) return;
    this.current = p;
    this.markPersisted(p.id, p.tracks);
    this.summaries = await window.dj.playlists();
    this.emit();
  }

  /** ÷2 / ×2 w tabeli; jeśli utwór jest na decku, siatka przelicza się od razu. */
  setBpm(id: string, factor: number) {
    const t = this.current?.tracks.find((x) => x.id === id);
    if (!t?.bpm) return;
    const next = withBpm(t, t.bpm * factor);
    this.patchWhere((x) => x.id === id, () => next);
    for (const d of DECKS) if (engine.decks[d].key === trackKey(t)) engine.setBpm(d, next.bpm!);
  }

  async scan(force: boolean) {
    const target = this.current;
    if (!target || this.scanner?.running) return;
    this.scanTarget = target;
    this.scanner = new PlaylistScanner({
      api: window.dj,
      onTrack: (id, change) => this.patchWhere((t) => t.id === id, change, target),
      onProgress: (p) => { this.progress = p; this.emit(); },
    });
    await this.scanner.scan(target.tracks, force);
    this.scanTarget = null;
    await this.flush();
  }

  stopScan() {
    this.scanner?.stop();
  }
}

export const library = new LibraryStore();
