// Kopia zapasowa i przywracanie danych z userData. Cache audio i bin/ celowo nie są pakowane.
import { mkdir, readdir, readFile, rename, rm, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { unzip, zip, type ZipEntry } from './zip';
import { sanitizePlaylist } from './PlaylistStorage';
import type { BackupSummary } from '../shared/types';

const SETTINGS = ['preferences.json', 'keyboard-bindings.json', 'midi-mappings.json', 'audio-output.json', 'update-settings.json', 'recording.json'];
const MANIFEST = 'deckyt-backup.json';
const STORAGE = 'local-storage.json'; // hot cue, siatki i tonacje zapisane przez interfejs
const PLAYLIST_RE = /^playlists\/[\w-]{1,80}\.json$/;

export interface Backup { files: ZipEntry[]; localStorage: Record<string, string>; summary: BackupSummary }

async function collect(dir: string): Promise<ZipEntry[]> {
  const playlists = (await readdir(path.join(dir, 'playlists')).catch(() => [] as string[]))
    .map((n) => `playlists/${n}`).filter((n) => PLAYLIST_RE.test(n));
  const out: ZipEntry[] = [];
  for (const name of [...SETTINGS, ...playlists]) {
    const data = await readFile(path.join(dir, name)).catch(() => null);
    if (data) out.push({ name, data });
  }
  return out;
}

export async function createBackup(dir: string, target: string, localStorage: Record<string, string>, appVersion: string) {
  const files = await collect(dir);
  const json = (name: string, v: unknown) => ({ name, data: Buffer.from(JSON.stringify(v)) });
  const manifest = json(MANIFEST, { app: 'deckYT', format: 1, appVersion, createdAt: new Date().toISOString() });
  const archive = zip([manifest, json(STORAGE, localStorage), ...files]);
  await writeFile(`${target}.tmp`, archive);
  await rename(`${target}.tmp`, target);
}

/** Weryfikacja przed czymkolwiek: manifest, tylko znane nazwy, każdy plik to poprawny JSON. */
export async function readBackup(source: string): Promise<Backup> {
  if ((await stat(source)).size > 200 * 1024 * 1024) throw new Error('Archiwum jest za duże.');
  const entries = unzip(await readFile(source));
  const parse = (e: ZipEntry) => {
    try { return JSON.parse(e.data.toString('utf8')); } catch { throw new Error(`Uszkodzony plik w kopii: ${e.name}`); }
  };
  const manifest = entries.find((e) => e.name === MANIFEST);
  const info = manifest && parse(manifest);
  if (info?.app !== 'deckYT' || info.format !== 1) throw new Error('To nie jest kopia zapasowa deckYT.');
  const files = entries.filter((e) => SETTINGS.includes(e.name) || PLAYLIST_RE.test(e.name));
  let tracks = 0, playlists = 0;
  for (const e of files) {
    const value = parse(e);
    if (PLAYLIST_RE.test(e.name)) {
      const p = sanitizePlaylist(value);
      if (e.name !== `playlists/${p.id}.json`) throw new Error(`Błędna nazwa playlisty w kopii: ${e.name}`);
      playlists++;
      tracks += p.tracks.length;
    }
  }
  const stored = entries.find((e) => e.name === STORAGE);
  const localStorage = Object.fromEntries(Object.entries((stored ? parse(stored) : {}) as Record<string, unknown>)
    .filter((kv): kv is [string, string] => typeof kv[1] === 'string'));
  return {
    files, localStorage,
    summary: {
      createdAt: String(info.createdAt ?? ''), playlists, tracks,
      settings: files.filter((f) => SETTINGS.includes(f.name)).map((f) => f.name),
    },
  };
}

async function put(dir: string, e: ZipEntry) {
  const file = path.join(dir, e.name);
  let data = e.data;
  if (e.name === 'update-settings.json') {
    // źródło aktualizacji (skąd pochodzi uruchamiany kod) nigdy nie przychodzi z archiwum
    const current = await readFile(file, 'utf8').then(JSON.parse).catch(() => ({}));
    data = Buffer.from(JSON.stringify({ ...JSON.parse(data.toString('utf8')), genericUrl: current.genericUrl ?? '' }));
  }
  await mkdir(path.dirname(file), { recursive: true });
  await writeFile(`${file}.tmp`, data);
  await rename(`${file}.tmp`, file);
}

/** Nadpisuje pliki z kopii (pozostałe playlisty zostają). Przy błędzie wraca do stanu sprzed. */
export async function restoreBackup(dir: string, backup: Backup) {
  const before = await collect(dir);
  await writeFile(path.join(dir, 'backup-before-restore.zip'),
    zip([{ name: MANIFEST, data: Buffer.from('{"app":"deckYT","format":1}') }, ...before]));
  try {
    for (const e of backup.files) await put(dir, e);
  } catch (error) {
    for (const e of backup.files) {
      const old = before.find((b) => b.name === e.name);
      if (old) await writeFile(path.join(dir, e.name), old.data).catch(() => {});
      else await rm(path.join(dir, e.name), { force: true }).catch(() => {});
    }
    throw error;
  }
}
