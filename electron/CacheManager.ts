// Limit rozmiaru cache audio z usuwaniem najdawniej używanych (LRU po czasie modyfikacji).
import { readdir, rm, stat, utimes } from 'node:fs/promises';
import path from 'node:path';
import type { CacheInfo, CachePolicy } from '../shared/types';

interface Item { id: string; files: string[]; bytes: number; used: number; audio: boolean }

export class CacheManager {
  private policy: CachePolicy = { limitBytes: 0, protect: [] }; // do czasu ustawienia przez UI nic nie usuwamy

  constructor(private dir: string, private busy: () => string[] = () => []) {}

  /** Wszystko o tym samym ID (audio, metadane, pliki częściowe) to jedna pozycja. */
  private async items(): Promise<Item[]> {
    const map = new Map<string, Item>();
    for (const name of await readdir(this.dir).catch(() => [] as string[])) {
      const file = path.join(this.dir, name);
      const s = await stat(file).catch(() => null);
      if (!s?.isFile()) continue;
      const id = name.split('.')[0];
      const item = map.get(id) ?? { id, files: [], bytes: 0, used: 0, audio: false };
      map.set(id, item);
      item.files.push(file);
      item.bytes += s.size;
      if (/\.(m4a|webm|opus|mp3|ogg)$/.test(name)) { item.audio = true; item.used = s.mtimeMs; }
    }
    return [...map.values()];
  }

  async info(): Promise<CacheInfo> {
    const items = await this.items();
    return { files: items.filter((i) => i.audio).length, bytes: items.reduce((s, i) => s + i.bytes, 0) };
  }

  /** Oznacza utwór jako właśnie użyty. */
  async touch(id: string) {
    const now = new Date();
    for (const item of await this.items()) {
      if (item.id === id) for (const f of item.files) await utimes(f, now, now).catch(() => {});
    }
  }

  private async remove(item: Item) {
    for (const f of item.files) await rm(f, { force: true }).catch(() => {}); // plik w użyciu zostaje
  }

  setPolicy(policy: CachePolicy) {
    this.policy = {
      limitBytes: Number.isFinite(policy.limitBytes) && policy.limitBytes > 0 ? policy.limitBytes : 0,
      protect: Array.isArray(policy.protect) ? policy.protect.map(String).slice(0, 20000) : [],
    };
    return this.enforce();
  }

  async enforce(extra: string[] = []): Promise<CacheInfo> {
    const items = await this.items();
    let total = items.reduce((s, i) => s + i.bytes, 0);
    const { limitBytes } = this.policy;
    if (limitBytes && total > limitBytes) {
      const safe = new Set([...this.policy.protect, ...this.busy(), ...extra]);
      for (const item of items.filter((i) => i.audio && !safe.has(i.id)).sort((a, b) => a.used - b.used)) {
        if (total <= limitBytes) break;
        await this.remove(item);
        total -= item.bytes;
      }
    }
    return this.info();
  }

  async clearUnused(protect: string[]): Promise<CacheInfo> {
    const safe = new Set([...protect, ...this.busy()]);
    for (const item of await this.items()) if (!safe.has(item.id)) await this.remove(item);
    return this.info();
  }
}
