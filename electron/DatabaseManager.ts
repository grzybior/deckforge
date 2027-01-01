// Biblioteka w SQLite (wbudowany node:sqlite - bez natywnych modułów). WAL + synchronous=FULL:
// nagłe wyłączenie prądu nie uszkadza bazy ani nie gubi zatwierdzonego zapisu.
import { DatabaseSync, type StatementSync } from 'node:sqlite';
import { existsSync, renameSync } from 'node:fs';
import { readdir, readFile, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { deflateSync, inflateSync } from 'node:zlib';
import { sanitizePlaylist, MAX_PLAYLIST_BYTES } from './PlaylistStorage';
import type { PlaylistFile, PlaylistSummary, SessionTrackEntry, TrackMetadata } from '../shared/types';

const SCHEMA = `
CREATE TABLE IF NOT EXISTS playlists (id TEXT PRIMARY KEY, name TEXT NOT NULL, created_at REAL, updated_at REAL);
CREATE TABLE IF NOT EXISTS tracks (
  playlist_id TEXT NOT NULL REFERENCES playlists(id) ON DELETE CASCADE, id TEXT NOT NULL,
  source_type TEXT NOT NULL, path_or_url TEXT NOT NULL, title TEXT, artist TEXT, duration REAL, status TEXT, error_reason TEXT,
  bpm REAL, original_bpm REAL, bpm_locked INTEGER, beat_grid_offset REAL, key TEXT, camelot TEXT,
  has_loudness INTEGER, loudness_db REAL, auto_gain_db REAL, first_sound_time REAL, auto_cue_time REAL,
  hot_cues TEXT, saved_loops TEXT, analyzed_at REAL, waveform_peaks BLOB,
  PRIMARY KEY (playlist_id, id)
);
CREATE TABLE IF NOT EXISTS playlist_items (
  playlist_id TEXT NOT NULL REFERENCES playlists(id) ON DELETE CASCADE, position INTEGER NOT NULL, track_id TEXT NOT NULL,
  PRIMARY KEY (playlist_id, position)
);
CREATE TABLE IF NOT EXISTS session_history (id INTEGER PRIMARY KEY, session_start REAL NOT NULL, entry TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT);
`;

const COLUMNS = ['playlist_id', 'id', 'source_type', 'path_or_url', 'title', 'artist', 'duration', 'status', 'error_reason', 'bpm', 'original_bpm',
  'bpm_locked', 'beat_grid_offset', 'key', 'camelot', 'has_loudness', 'loudness_db', 'auto_gain_db', 'first_sound_time', 'auto_cue_time',
  'hot_cues', 'saved_loops', 'analyzed_at', 'waveform_peaks'];

type Row = Record<string, string | number | Uint8Array | null>;

const values = (playlist: string, t: TrackMetadata) => [
  playlist, t.id, t.sourceType, t.pathOrUrl, t.title, t.artist, t.duration, t.status, t.errorReason ?? null, t.bpm, t.originalBpm,
  t.bpmLocked ? 1 : 0, t.beatGridOffset, t.key, t.camelot, t.loudnessDb !== undefined ? 1 : 0, t.loudnessDb ?? null, t.autoGainDb ?? null,
  t.firstSoundTime ?? null, t.autoCueTime ?? null, JSON.stringify(t.hotCues), JSON.stringify(t.savedLoops), t.analyzedAt,
  t.waveformPeaks ? deflateSync(JSON.stringify(t.waveformPeaks)) : null,
];

const track = (r: Row) => ({
  id: r.id, sourceType: r.source_type, pathOrUrl: r.path_or_url, title: r.title, artist: r.artist, duration: r.duration, status: r.status,
  errorReason: r.error_reason ?? undefined, bpm: r.bpm, originalBpm: r.original_bpm, bpmLocked: r.bpm_locked === 1,
  beatGridOffset: r.beat_grid_offset, key: r.key, camelot: r.camelot,
  loudnessDb: r.has_loudness ? r.loudness_db : undefined, autoGainDb: r.auto_gain_db ?? undefined,
  firstSoundTime: r.first_sound_time ?? undefined, autoCueTime: r.auto_cue_time ?? undefined,
  hotCues: JSON.parse(String(r.hot_cues)), savedLoops: JSON.parse(String(r.saved_loops)), analyzedAt: r.analyzed_at,
  waveformPeaks: r.waveform_peaks ? JSON.parse(inflateSync(r.waveform_peaks as Uint8Array).toString()) : null,
});

export class DatabaseManager {
  private db: DatabaseSync;
  private upsert: StatementSync;
  private upsertKeep: StatementSync;
  /** Ostatnio zapisana postać utworów (bez waveformu) - zapisujemy tylko zmiany. */
  private known = new Map<string, Map<string, string>>();

  constructor(file: string) {
    this.db = DatabaseManager.open(file);
    const insert = `INSERT INTO tracks (${COLUMNS.join()}) VALUES (${COLUMNS.map(() => '?').join()}) ON CONFLICT (playlist_id, id) DO UPDATE SET `;
    const update = (cols: string[]) => this.db.prepare(insert + cols.slice(2).map((c) => `${c} = excluded.${c}`).join());
    this.upsert = update(COLUMNS);
    this.upsertKeep = update(COLUMNS.filter((c) => c !== 'waveform_peaks'));
  }

  /** Uszkodzoną bazę odkładamy na bok i zakładamy nową (playlisty wrócą z plików JSON). */
  private static open(file: string): DatabaseSync {
    const create = () => {
      const db = new DatabaseSync(file);
      try {
        db.exec('PRAGMA journal_mode = WAL; PRAGMA synchronous = FULL; PRAGMA foreign_keys = ON;');
        db.exec(SCHEMA);
        const check = db.prepare('PRAGMA quick_check').get() as { quick_check: string };
        if (check.quick_check !== 'ok') throw new Error(check.quick_check);
        return db;
      } catch (e) {
        db.close();
        throw e;
      }
    };
    try {
      return create();
    } catch (e) {
      if (!existsSync(file) || !/malformed|not a database|corrupt|\*\*\*/i.test((e as Error).message)) throw e;
      for (const suffix of ['', '-wal', '-shm']) if (existsSync(file + suffix)) renameSync(file + suffix, `${file}.corrupt-${Date.now()}${suffix}`);
      return create();
    }
  }

  private transaction<T>(fn: () => T): T {
    this.db.exec('BEGIN IMMEDIATE');
    try {
      const result = fn();
      this.db.exec('COMMIT');
      return result;
    } catch (e) {
      this.db.exec('ROLLBACK');
      this.known.clear();
      throw e;
    }
  }

  private exists(id: string) {
    return !!this.db.prepare('SELECT 1 FROM playlists WHERE id = ?').get(id);
  }

  async list(): Promise<PlaylistSummary[]> {
    return (this.db.prepare(`SELECT p.id, p.name, p.updated_at AS updatedAt,
      (SELECT COUNT(*) FROM playlist_items i WHERE i.playlist_id = p.id) AS count FROM playlists p ORDER BY p.updated_at DESC`).all()) as unknown as PlaylistSummary[];
  }

  async load(id: string): Promise<PlaylistFile> {
    const p = this.db.prepare('SELECT * FROM playlists WHERE id = ?').get(id) as Row | undefined;
    if (!p) throw new Error('Nie można odczytać playlisty.');
    const rows = this.db.prepare(`SELECT t.* FROM playlist_items i JOIN tracks t ON t.playlist_id = i.playlist_id AND t.id = i.track_id
      WHERE i.playlist_id = ? ORDER BY i.position`).all(id) as Row[];
    return sanitizePlaylist({ version: 1, id, name: p.name, createdAt: p.created_at, updatedAt: p.updated_at, tracks: rows.map(track) });
  }

  /** keep: utwory, których waveform już jest w bazie i nie został przesłany. */
  async save(p: PlaylistFile, keep: ReadonlySet<string> = new Set()) {
    const clean = sanitizePlaylist(p);
    const known = this.known.get(clean.id) ?? new Map<string, string>();
    const unique = [...new Map(clean.tracks.map((t) => [t.id, t])).values()];
    this.transaction(() => {
      this.db.prepare(`INSERT INTO playlists (id, name, created_at, updated_at) VALUES (?, ?, ?, ?)
        ON CONFLICT (id) DO UPDATE SET name = excluded.name, updated_at = excluded.updated_at`).run(clean.id, clean.name, clean.createdAt, clean.updatedAt);
      for (const t of unique) {
        const kept = keep.has(t.id);
        const signature = JSON.stringify({ ...t, waveformPeaks: null });
        if (known.get(t.id) === signature && (kept || !t.waveformPeaks)) continue;
        (kept ? this.upsertKeep : this.upsert).run(...values(clean.id, t));
        known.set(t.id, signature);
      }
      const ids = new Set(unique.map((t) => t.id));
      const remove = this.db.prepare('DELETE FROM tracks WHERE playlist_id = ? AND id = ?');
      for (const r of this.db.prepare('SELECT id FROM tracks WHERE playlist_id = ?').all(clean.id) as { id: string }[]) {
        if (!ids.has(r.id)) { remove.run(clean.id, r.id); known.delete(r.id); }
      }
      this.db.prepare('DELETE FROM playlist_items WHERE playlist_id = ?').run(clean.id);
      const item = this.db.prepare('INSERT INTO playlist_items VALUES (?, ?, ?)');
      unique.forEach((t, i) => item.run(clean.id, i, t.id));
    });
    this.known.set(clean.id, known);
  }

  async remove(id: string) {
    this.db.prepare('DELETE FROM playlists WHERE id = ?').run(id);
    this.known.delete(id);
  }

  async exportTo(p: PlaylistFile, target: string) {
    await writeFile(target, JSON.stringify(sanitizePlaylist(p), null, 2));
  }

  private async readPlaylist(source: string) {
    if ((await stat(source)).size > MAX_PLAYLIST_BYTES) throw new Error('Plik jest za duży.');
    return sanitizePlaylist(JSON.parse(await readFile(source, 'utf8')));
  }

  async importFrom(source: string): Promise<PlaylistFile> {
    const p = await this.readPlaylist(source);
    if (this.exists(p.id)) p.id = `${p.id.slice(0, 60)}-${Date.now().toString(36)}`; // nie nadpisujemy istniejącej
    await this.save(p);
    return p;
  }

  /** Jednorazowy import userData/playlists/*.json (pliki zostają jako kopia). Zwraca liczbę zaimportowanych. */
  async importLegacy(dir: string): Promise<number> {
    if (this.db.prepare("SELECT 1 FROM settings WHERE key = 'json_imported'").get()) return 0;
    let count = 0;
    for (const name of await readdir(dir).catch(() => [] as string[])) {
      if (!name.endsWith('.json')) continue;
      try {
        const p = await this.readPlaylist(path.join(dir, name));
        if (this.exists(p.id)) continue;
        await this.save(p);
        count++;
      } catch (e) {
        console.warn(`Pominięto uszkodzoną playlistę ${name}: ${(e as Error).message}`);
      }
    }
    this.db.prepare("INSERT INTO settings VALUES ('json_imported', ?)").run(new Date().toISOString());
    return count;
  }

  addHistory(sessionStart: number, entry: SessionTrackEntry) {
    this.db.prepare('INSERT INTO session_history (session_start, entry) VALUES (?, ?)').run(sessionStart, JSON.stringify(entry));
  }

  history(sessionStart: number): SessionTrackEntry[] {
    return (this.db.prepare('SELECT entry FROM session_history WHERE session_start = ? ORDER BY id').all(sessionStart) as { entry: string }[])
      .map((r) => JSON.parse(r.entry));
  }

  close() {
    this.db.close();
  }
}
