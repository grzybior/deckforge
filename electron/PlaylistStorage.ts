// Jedna playlista = jeden plik w userData/playlists/<id>.json. Eksport/import przez dialogi systemowe.
import { readdir, readFile, rm, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { readJson, writeJson } from './jsonStore';
import type { PlaylistFile, PlaylistSummary, TrackMetadata, WaveformPeaks } from '../shared/types';

export const MAX_PLAYLIST_BYTES = 200 * 1024 * 1024;
const MAX_BYTES = MAX_PLAYLIST_BYTES;
const ID_RE = /^[\w-]{1,80}$/;
export const AUDIO_RE = /\.(mp3|wav|flac|m4a|aac|ogg|opus)$/i;
const YT_RE = /^https:\/\/www\.youtube\.com\/watch\?v=[\w-]{11}$/;

const str = (v: unknown, max = 300) => String(v ?? '').slice(0, max);
const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);

function peaks(v: unknown): WaveformPeaks | null {
  const w = v as WaveformPeaks | null;
  if (!w || !Number.isInteger(w.points) || w.points < 1 || w.points > 4000) return null;
  return [w.peak, w.low, w.mid, w.high].every((s) => typeof s === 'string' && s.length < 6000)
    ? { points: w.points, peak: w.peak, low: w.low, mid: w.mid, high: w.high } : null;
}

/** Sprawdza i czyści dane z dysku lub z renderera. Zwraca null dla nieprawidłowego wpisu. */
export function sanitizeTrack(v: unknown): TrackMetadata | null {
  const t = v as TrackMetadata;
  if (!t || !ID_RE.test(t.id)) return null;
  const local = t.sourceType === 'local';
  if (local ? !(AUDIO_RE.test(t.pathOrUrl) && path.isAbsolute(t.pathOrUrl)) : !(t.sourceType === 'youtube' && YT_RE.test(t.pathOrUrl))) return null;
  return {
    id: t.id, sourceType: t.sourceType, pathOrUrl: t.pathOrUrl, title: str(t.title), artist: str(t.artist),
    duration: num(t.duration),
    status: t.status === 'available' || t.status === 'unavailable' ? t.status : 'pending',
    ...(t.errorReason ? { errorReason: str(t.errorReason) } : {}),
    bpm: num(t.bpm), originalBpm: num(t.originalBpm), bpmLocked: t.bpmLocked === true,
    beatGridOffset: num(t.beatGridOffset) ?? 0,
    key: t.key ? str(t.key, 20) : null, camelot: /^(1[0-2]|[1-9])[AB]$/.test(t.camelot ?? '') ? t.camelot : null,
    waveformPeaks: peaks(t.waveformPeaks),
    hotCues: (Array.isArray(t.hotCues) ? t.hotCues : [])
      .filter((c) => c && c.index >= 0 && c.index < 4 && num(c.time) !== null)
      .map((c) => ({ index: c.index, time: c.time, label: str(c.label, 30), color: str(c.color, 20) })),
    savedLoops: (Array.isArray(t.savedLoops) ? t.savedLoops : [])
      .filter((l) => l && num(l.start) !== null && num(l.end) !== null && l.end > l.start)
      .slice(0, 8).map((l) => ({ start: l.start, end: l.end, beats: num(l.beats) })),
    analyzedAt: num(t.analyzedAt),
    ...(t.loudnessDb !== undefined ? { loudnessDb: num(t.loudnessDb), autoGainDb: num(t.autoGainDb) ?? 0 } : {}),
    ...(num(t.firstSoundTime) !== null ? { firstSoundTime: t.firstSoundTime } : {}),
    ...(num(t.autoCueTime) !== null ? { autoCueTime: t.autoCueTime } : {}),
  };
}

export function sanitizePlaylist(v: unknown): PlaylistFile {
  const p = v as PlaylistFile;
  if (!p || p.version !== 1 || !ID_RE.test(p.id) || !Array.isArray(p.tracks)) throw new Error('To nie jest plik playlisty deckYT.');
  return {
    version: 1, id: p.id, name: str(p.name, 200) || 'Playlista',
    createdAt: num(p.createdAt) ?? Date.now(), updatedAt: num(p.updatedAt) ?? Date.now(),
    tracks: p.tracks.slice(0, 10_000).map(sanitizeTrack).filter((t): t is TrackMetadata => !!t),
  };
}

export class PlaylistStorage {
  constructor(private dir: string) {}

  private file(id: string) {
    if (!ID_RE.test(id)) throw new Error('Błędny identyfikator playlisty');
    return path.join(this.dir, `${id}.json`);
  }

  async list(): Promise<PlaylistSummary[]> {
    const names = (await readdir(this.dir).catch(() => [] as string[])).filter((n) => n.endsWith('.json'));
    const all = await Promise.all(names.map((n) => this.load(n.slice(0, -5)).catch(() => null)));
    return all.filter((p): p is PlaylistFile => !!p)
      .map((p) => ({ id: p.id, name: p.name, count: p.tracks.length, updatedAt: p.updatedAt }))
      .sort((a, b) => b.updatedAt - a.updatedAt);
  }

  async load(id: string): Promise<PlaylistFile> {
    const data = await readJson<unknown>(this.file(id));
    if (!data) throw new Error('Nie można odczytać playlisty.');
    return sanitizePlaylist(data);
  }

  save(p: PlaylistFile) {
    const clean = sanitizePlaylist(p);
    return writeJson(this.file(clean.id), clean, MAX_BYTES);
  }

  remove(id: string) {
    return rm(this.file(id), { force: true });
  }

  async exportTo(p: PlaylistFile, target: string) {
    await writeFile(target, JSON.stringify(sanitizePlaylist(p), null, 2));
  }

  async importFrom(source: string): Promise<PlaylistFile> {
    if ((await stat(source)).size > MAX_BYTES) throw new Error('Plik jest za duży.');
    const p = sanitizePlaylist(JSON.parse(await readFile(source, 'utf8')));
    // import nie może nadpisać istniejącej playlisty o tym samym ID
    if (await stat(this.file(p.id)).catch(() => null)) p.id = `${p.id.slice(0, 60)}-${Date.now().toString(36)}`;
    await this.save(p);
    return p;
  }

  /** Jednorazowa migracja ze starego userData/playlists.json (wersja 1.0). */
  async migrate(oldFile: string) {
    const old = await readFile(oldFile, 'utf8').then((s) => JSON.parse(s)).catch(() => null);
    if (!Array.isArray(old)) return;
    for (const p of old) {
      if (!ID_RE.test(p?.id) || (await stat(this.file(p.id)).catch(() => null))) continue;
      await this.save({
        version: 1, id: p.id, name: p.title, createdAt: Date.now(), updatedAt: Date.now(),
        tracks: (p.tracks ?? []).map((t: { id: string; title: string; uploader: string; duration: number | null }) => ({
          id: `yt-${t.id}`, sourceType: 'youtube', pathOrUrl: `https://www.youtube.com/watch?v=${t.id}`,
          title: t.title, artist: t.uploader, duration: t.duration, status: 'pending', bpm: null, originalBpm: null,
          bpmLocked: false, beatGridOffset: 0, key: null, camelot: null, waveformPeaks: null, hotCues: [], savedLoops: [], analyzedAt: null,
        })),
      });
    }
  }
}
