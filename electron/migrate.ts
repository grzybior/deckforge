// Jednorazowe przeniesienie danych po zmianie nazwy DeckForge -> deckYT. Tylko KOPIUJE, starego folderu nie rusza.
import { cpSync, existsSync, mkdirSync, readdirSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';

export const MARKER = '.migrated-from-legacy';
const PENDING = '.migration-pending';
// "Local Storage" = hot cue, siatki BPM i tonacje zapisane przez interfejs
const FOLDERS = ['playlists', 'bin', 'audio-cache', 'cache-audio', 'Local Storage'];

const isData = (name: string) => FOLDERS.includes(name) || name.endsWith('.json') || /^deckyt\.db(-wal|-shm)?$/.test(name);

export function migrateLegacyUserData(target: string, legacyDirs: string[]): 'migrated' | 'skipped' | 'failed' {
  if (existsSync(path.join(target, MARKER))) return 'skipped';
  const source = legacyDirs.find((d) => path.resolve(d).toLowerCase() !== path.resolve(target).toLowerCase() && existsSync(d) && readdirSync(d).some(isData));
  if (!source) return 'skipped';
  try {
    mkdirSync(target, { recursive: true });
    const pending = existsSync(path.join(target, PENDING));
    // nowy katalog ma już własne dane - nie mieszamy ich ze starymi
    if (!pending && readdirSync(target).some(isData)) return 'skipped';
    writeFileSync(path.join(target, PENDING), source);
    for (const name of readdirSync(source).filter(isData)) {
      const to = path.join(target, name);
      if (existsSync(to)) continue;
      // najpierw kopia tymczasowa, potem rename - przerwana migracja nie zostawi połówek
      const tmp = `${to}.migrating`;
      rmSync(tmp, { recursive: true, force: true });
      cpSync(path.join(source, name), tmp, { recursive: true, filter: (f) => !/[\\/](LOCK|lockfile)$/.test(f) });
      renameSync(tmp, to);
    }
    writeFileSync(path.join(target, MARKER), `${source}\n${new Date().toISOString()}\n`);
    rmSync(path.join(target, PENDING), { force: true });
    return 'migrated';
  } catch (e) {
    console.error('Migracja danych nieudana:', e);
    return 'failed';
  }
}
