import { spawn, type ChildProcess } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdir, readdir, readFile, rm, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import type { Availability, CacheInfo, SearchSource, YtPlaylist, YtResult, YtTrack } from '../shared/types';
import type { YtDlpManager } from './YtDlpManager';

const ID_RE = /^[\w-]{11}$/;
const AUDIO_EXT = ['.m4a', '.webm', '.opus', '.mp3', '.ogg'];

/** Przyjmuje ID lub link YouTube / YT Music i zwraca samo ID. Inne hosty są odrzucane. */
export function parseVideoId(input: string): string {
  const s = input.trim();
  if (ID_RE.test(s)) return s;
  const url = new URL(s);
  const host = url.hostname.replace(/^(www|m|music)\./, '');
  let id: string | null = null;
  if (host === 'youtu.be') id = url.pathname.split('/')[1];
  else if (host === 'youtube.com') {
    id = url.searchParams.get('v') ?? url.pathname.match(/^\/(?:shorts|embed|live)\/([\w-]{11})/)?.[1] ?? null;
  }
  if (!id || !ID_RE.test(id)) throw new Error('To nie jest link do pojedynczego filmu YouTube.');
  return id;
}

/** Zwraca ID playlisty z linku YouTube / YT Music albo null. */
export function parsePlaylistId(input: string): string | null {
  let url: URL;
  try { url = new URL(input.trim()); } catch { return null; }
  const host = url.hostname.replace(/^(www|m|music)\./, '');
  const list = url.searchParams.get('list');
  return (host === 'youtube.com' || host === 'youtu.be') && list && /^[\w-]{2,64}$/.test(list) ? list : null;
}

interface RunOptions { timeoutMs: number; onLine?: (l: string) => void; onSpawn?: (c: ChildProcess) => void }

/** Zamienia błąd yt-dlp na status utworu. "unknown" = problem przejściowy, nie oznaczamy utworu jako martwy. */
export function classifyError(message: string): Availability {
  const gone = (reason: string): Availability => ({ status: 'unavailable', duration: null, reason });
  if (/private video|video is private/i.test(message)) return gone('Film prywatny');
  if (/confirm your age|age.restricted|inappropriate for some users/i.test(message)) return gone('Ograniczenie wiekowe (wymaga logowania)');
  if (/not (made this video )?available in your country|geo.?restrict|blocked it in your country/i.test(message)) return gone('Zablokowany w Twoim regionie');
  if (/members.only|join this channel/i.test(message)) return gone('Tylko dla członków kanału');
  if (/not a bot|HTTP Error 429|too many requests|rate.?limit/i.test(message)) {
    return { status: 'unknown', duration: null, reason: 'YouTube ogranicza zapytania - spróbuj później', rateLimited: true };
  }
  if (/video unavailable|has been removed|no longer available|does not exist|terminated/i.test(message)) return gone('Film usunięty lub niedostępny');
  return { status: 'unknown', duration: null, reason: message.replace(/^ERROR:\s*/, '').slice(0, 160) };
}

export class YtDlp {
  private jobs = new Map<string, { child?: ChildProcess; promise: Promise<YtTrack> }>();

  /** denoPath: runtime JS dla YouTube (może go nie być); manager: yt-dlp i blokada aktualizacji. */
  constructor(private denoPath: () => string | null, private cacheDir: string, private manager: YtDlpManager, private onWait: () => void = () => {}) {}

  private baseArgs(): string[] {
    const deno = this.denoPath();
    const args = ['--ignore-config', '--no-warnings', '--encoding', 'utf-8'];
    if (deno) args.push('--js-runtimes', `deno:${deno}`);
    return args;
  }

  /** Uruchamia yt-dlp bez powłoki (brak wstrzyknięć poleceń). */
  private run(args: string[], opts: RunOptions) {
    return this.manager.use((exe) => this.spawnRun(exe, args, opts), this.onWait);
  }

  private spawnRun(exe: string, args: string[], opts: RunOptions) {
    return new Promise<string>((resolve, reject) => {
      const child = spawn(exe, [...this.baseArgs(), ...args], { windowsHide: true });
      opts.onSpawn?.(child);
      let out = '';
      let err = '';
      let pending = '';
      const timer = setTimeout(() => child.kill(), opts.timeoutMs);
      child.stdout.setEncoding('utf8').on('data', (d: string) => {
        out += d;
        pending += d;
        const lines = pending.split(/\r?\n|\r/);
        pending = lines.pop() ?? '';
        lines.forEach((l) => opts.onLine?.(l));
      });
      child.stderr.setEncoding('utf8').on('data', (d: string) => {
        err = (err + d).slice(-4000);
        d.split(/\r?\n|\r/).forEach((l) => opts.onLine?.(l));
      });
      child.on('error', (e) => {
        clearTimeout(timer);
        reject(new Error(`Nie można uruchomić yt-dlp (${e.message}). Dodaj je w Ustawieniach → Źródła zewnętrzne.`));
      });
      child.on('close', (code) => {
        clearTimeout(timer);
        if (code === 0) resolve(out);
        else reject(new Error(err.split('\n').filter((l) => l.startsWith('ERROR')).pop() ?? `yt-dlp przerwany (kod ${code})`));
      });
    });
  }

  async check(id: string): Promise<Availability> {
    if (!ID_RE.test(id)) return { status: 'unavailable', duration: null, reason: 'Błędny link' };
    void this.manager.exe; // brak narzędzia to nie jest "film niedostępny"
    try {
      const out = await this.run(
        ['--simulate', '--no-download', '--no-playlist', '--print', '%(id)s|%(duration)s|%(availability)s', '--', `https://www.youtube.com/watch?v=${id}`],
        { timeoutMs: 45_000 },
      );
      const [, duration, availability] = out.trim().split('\n').pop()!.split('|');
      if (['private', 'premium_only', 'subscriber_only', 'needs_auth'].includes(availability)) {
        return { status: 'unavailable', duration: null, reason: 'Wymaga logowania lub subskrypcji' };
      }
      return { status: 'available', duration: Number(duration) || null };
    } catch (e) {
      return classifyError((e as Error).message);
    }
  }

  async search(query: string, source: SearchSource): Promise<YtResult[]> {
    const q = query.trim().slice(0, 200);
    if (!q) return [];
    const target =
      source === 'ytmusic'
        ? `https://music.youtube.com/search?q=${encodeURIComponent(q)}#songs`
        : `ytsearch20:${q}`;
    const out = await this.run(['--flat-playlist', '--playlist-end', '20', '-J', '--', target], { timeoutMs: 45000 });
    const data = JSON.parse(out) as { entries?: Array<Record<string, unknown>> };
    const cached = await this.cachedIds();
    return (data.entries ?? [])
      .filter((e) => typeof e.id === 'string' && ID_RE.test(e.id as string))
      .map((e) => ({
        id: e.id as string,
        title: String(e.title ?? e.id),
        uploader: String(e.uploader ?? e.channel ?? ''),
        duration: typeof e.duration === 'number' ? e.duration : null,
        cached: cached.has(e.id as string),
      }));
  }

  /** Same metadane (bez pobierania audio): jedna linia JSON na utwór. */
  async playlist(input: string): Promise<YtPlaylist> {
    const id = parsePlaylistId(input);
    if (!id) throw new Error('To nie jest link do playlisty YouTube.');
    const out = await this.run(
      ['--flat-playlist', '--dump-json', '--playlist-end', '500', '--', `https://www.youtube.com/playlist?list=${id}`],
      { timeoutMs: 120_000 },
    );
    const rows = out.split('\n').filter((l) => l.startsWith('{')).map((l) => JSON.parse(l) as Record<string, unknown>);
    const tracks = rows
      // usunięte i prywatne filmy nie mają czasu trwania ani tytułu
      .filter((e) => ID_RE.test(String(e.id)) && !/^\[(Private|Deleted) video\]$/.test(String(e.title)))
      .map((e) => ({
        id: String(e.id),
        title: String(e.title ?? e.id),
        uploader: String(e.uploader ?? e.channel ?? ''),
        duration: typeof e.duration === 'number' ? e.duration : null,
      }));
    if (!tracks.length) throw new Error('Pusta lub prywatna playlista (aplikacja nie loguje się na konto).');
    return { id, title: String(rows[0]?.playlist_title ?? id), tracks };
  }

  private async findAudio(id: string): Promise<string | null> {
    const names = await readdir(this.cacheDir).catch(() => [] as string[]);
    const hit = names.find((n) => path.parse(n).name === id && AUDIO_EXT.includes(path.extname(n)));
    return hit ? path.join(this.cacheDir, hit) : null;
  }

  private async cachedIds(): Promise<Set<string>> {
    const names = await readdir(this.cacheDir).catch(() => [] as string[]);
    return new Set(names.filter((n) => AUDIO_EXT.includes(path.extname(n))).map((n) => path.parse(n).name));
  }

  download(input: string, onProgress: (id: string, percent: number) => void): Promise<YtTrack> {
    const id = parseVideoId(input);
    const running = this.jobs.get(id);
    if (running) return running.promise;
    const job = {} as { child?: ChildProcess; promise: Promise<YtTrack> };
    job.promise = this.fetch(id, onProgress, (c) => (job.child = c)).finally(() => this.jobs.delete(id));
    this.jobs.set(id, job);
    return job.promise;
  }

  private async fetch(id: string, onProgress: (id: string, p: number) => void, onSpawn: (c: ChildProcess) => void): Promise<YtTrack> {
    await mkdir(this.cacheDir, { recursive: true });
    const metaPath = path.join(this.cacheDir, `${id}.json`);
    if ((await this.findAudio(id)) && existsSync(metaPath)) {
      return JSON.parse(await readFile(metaPath, 'utf8')) as YtTrack;
    }
    let meta: YtTrack | null = null;
    await this.run(
      [
        '--no-playlist', '--match-filters', '!is_live', '--max-filesize', '500M',
        // m4a i opus Chromium dekoduje natywnie - ffmpeg nie jest potrzebny
        '-f', 'bestaudio[ext=m4a]/bestaudio[acodec^=opus]/bestaudio',
        '-o', path.join(this.cacheDir, '%(id)s.%(ext)s'),
        '--no-simulate', '--progress', '--newline',
        '--progress-template', 'download:PROG %(progress._percent_str)s',
        '--print', 'after_move:META %(.{id,title,uploader,duration})j',
        '--', `https://www.youtube.com/watch?v=${id}`,
      ],
      {
        timeoutMs: 10 * 60_000,
        onSpawn,
        onLine: (line) => {
          const p = line.match(/PROG\s+([\d.]+)%/);
          if (p) onProgress(id, Number(p[1]));
          if (line.startsWith('META ')) {
            const m = JSON.parse(line.slice(5));
            meta = { id, title: m.title ?? id, uploader: m.uploader ?? '', duration: m.duration ?? null };
          }
        },
      },
    );
    if (!meta || !(await this.findAudio(id))) throw new Error('Nie pobrano audio (transmisja na żywo lub plik > 500 MB?).');
    await writeFile(metaPath, JSON.stringify(meta));
    return meta;
  }

  cancel(id: string) {
    this.jobs.get(id)?.child?.kill();
  }

  activeIds() {
    return [...this.jobs.keys()];
  }

  cancelAll() {
    this.jobs.forEach((j) => j.child?.kill());
  }

  async read(id: string): Promise<ArrayBuffer> {
    if (!ID_RE.test(id)) throw new Error('Błędne ID');
    const file = await this.findAudio(id);
    if (!file) throw new Error('Brak pliku w cache - pobierz ponownie.');
    const b = await readFile(file);
    return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer;
  }

  async cacheInfo(): Promise<CacheInfo> {
    const names = await readdir(this.cacheDir).catch(() => [] as string[]);
    let files = 0;
    let bytes = 0;
    for (const n of names) {
      const s = await stat(path.join(this.cacheDir, n)).catch(() => null);
      if (!s?.isFile()) continue;
      bytes += s.size;
      if (AUDIO_EXT.includes(path.extname(n))) files++;
    }
    return { files, bytes };
  }

  async clearCache(): Promise<CacheInfo> {
    if (this.jobs.size) throw new Error('Poczekaj na zakończenie pobierania.');
    await rm(this.cacheDir, { recursive: true, force: true });
    await mkdir(this.cacheDir, { recursive: true });
    return { files: 0, bytes: 0 };
  }
}
