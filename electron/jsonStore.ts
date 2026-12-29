// Atomowy zapis JSON w userData (tmp + rename), z kolejką na plik.
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import path from 'node:path';

const queues = new Map<string, Promise<unknown>>();

export async function readJson<T>(file: string): Promise<T | null> {
  try {
    return JSON.parse(await readFile(file, 'utf8')) as T;
  } catch (e) {
    // uszkodzony plik odkładamy na bok zamiast go nadpisać
    if ((e as NodeJS.ErrnoException).code !== 'ENOENT') await rename(file, `${file}.bak`).catch(() => {});
    return null;
  }
}

export function writeJson(file: string, value: unknown, maxBytes = 2_000_000): Promise<void> {
  const json = JSON.stringify(value);
  if (json.length > maxBytes) return Promise.reject(new Error('Dane zbyt duże do zapisania'));
  const next = (queues.get(file) ?? Promise.resolve()).then(async () => {
    await mkdir(path.dirname(file), { recursive: true });
    await writeFile(`${file}.tmp`, json);
    await rename(`${file}.tmp`, file);
  });
  queues.set(file, next.catch(() => {}));
  return next;
}
