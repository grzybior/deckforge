// Zewnętrzne narzędzia (yt-dlp, deno, ffmpeg): nie ma ich w instalatorze, dodaje je użytkownik.
// Szukane najpierw w userData/bin, potem w systemowym PATH. Ich brak nie jest błędem.
import { execFile } from 'node:child_process';
import { existsSync } from 'node:fs';
import { chmod, copyFile, mkdir, readFile, rename, rm, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { extractOne } from './zip';
import { readJson, writeJson } from './jsonStore';
import { TOOL_NAMES, type ToolName, type ToolStatus, type ToolsStatus } from '../shared/types';

const WIN = process.platform === 'win32';
export const exeName = (tool: ToolName) => (WIN ? `${tool}.exe` : tool);

const PROBES: Record<ToolName, { args: string[]; version: RegExp }> = {
  'yt-dlp': { args: ['--version'], version: /^(\d{4}\.\d{1,2}\.\d{1,2}\S*)/ },
  deno: { args: ['--version'], version: /^deno (\S+)/ },
  ffmpeg: { args: ['-version'], version: /^ffmpeg version (\S+)/ },
};
// pierwsze uruchomienie yt-dlp.exe na Windows (rozpakowanie + antywirus) bywa wolne
const TIMEOUT = 20_000;
const MAX_EXE = 400 * 1024 * 1024;

/** Wersja, jeśli plik naprawdę jest tym narzędziem; inaczej null. */
export function probe(file: string, tool: ToolName): Promise<string | null> {
  return new Promise((resolve) => {
    try {
      execFile(file, PROBES[tool].args, { timeout: TIMEOUT, windowsHide: true }, (err, stdout) =>
        resolve(err ? null : PROBES[tool].version.exec(String(stdout).trim())?.[1] ?? null));
    } catch {
      resolve(null); // np. "plik nie jest aplikacją systemu Windows"
    }
  });
}

export class ExternalToolsManager {
  private cache: Partial<Record<ToolName, ToolStatus>> = {};
  private scanning: Promise<ToolsStatus> | null = null;
  private online = true;
  private readonly config: string;

  constructor(readonly binDir: string, private configDir: string, private check = probe, private pathEnv = () => process.env.PATH ?? '') {
    this.config = path.join(configDir, 'tools.json');
  }

  async init() {
    this.online = (await readJson<{ online: boolean }>(this.config))?.online !== false;
    return this.scan();
  }

  private candidates(tool: ToolName) {
    const name = exeName(tool);
    const own = path.join(this.binDir, name);
    const system = this.pathEnv().split(path.delimiter).filter(Boolean).map((d) => path.join(d, name));
    return [...(existsSync(own) ? [{ file: own, source: 'app' as const }] : []), ...system.filter((f) => existsSync(f)).slice(0, 3).map((file) => ({ file, source: 'system' as const }))];
  }

  private async detect(tool: ToolName): Promise<ToolStatus> {
    let broken: string | null = null;
    for (const c of this.candidates(tool)) {
      const version = await this.check(c.file, tool);
      if (version) return { state: 'ready', version, path: c.file, source: c.source };
      if (c.source === 'app') broken = c.file;
    }
    return broken ? { state: 'invalid', version: null, path: broken, source: 'app' } : { state: 'missing', version: null, path: null, source: null };
  }

  /** Ponowne wykrywanie ("Sprawdź ponownie"). */
  scan(): Promise<ToolsStatus> {
    return (this.scanning ??= (async () => {
      for (const tool of TOOL_NAMES) this.cache[tool] = await this.detect(tool);
      return this.status();
    })().finally(() => (this.scanning = null)));
  }

  status(): ToolsStatus {
    const none: ToolStatus = { state: 'missing', version: null, path: null, source: null };
    return { online: this.online, tools: { 'yt-dlp': this.cache['yt-dlp'] ?? none, deno: this.cache.deno ?? none, ffmpeg: this.cache.ffmpeg ?? none } };
  }

  /** Czeka na trwające wykrywanie (start aplikacji). */
  async ready() {
    await this.scanning;
  }

  /** Ścieżka działającego narzędzia albo null. */
  path(tool: ToolName): string | null {
    const s = this.cache[tool];
    return s?.state === 'ready' ? s.path : null;
  }

  get onlineEnabled() {
    return this.online;
  }

  async setOnline(online: boolean) {
    this.online = online;
    await mkdir(this.configDir, { recursive: true });
    await writeJson(this.config, { online });
    return this.status();
  }

  /** Kopiuje (albo wypakowuje z .zip) do userData/bin. Działającej wersji nie rusza, dopóki nowa nie przejdzie testu. */
  async install(tool: ToolName, source: string): Promise<ToolsStatus> {
    if (!TOOL_NAMES.includes(tool)) throw new Error('Nieznane narzędzie.');
    const info = await stat(source).catch(() => null);
    if (!info?.isFile()) throw new Error('Nie można odczytać tego pliku.');
    const zipped = /\.zip$/i.test(source);
    if (zipped && tool === 'yt-dlp') throw new Error(`Dla yt-dlp wybierz sam plik ${exeName(tool)}, nie archiwum.`);
    if (info.size > MAX_EXE) throw new Error('Plik jest za duży.');
    await mkdir(this.binDir, { recursive: true });
    const target = path.join(this.binDir, exeName(tool));
    const tmp = path.join(this.binDir, WIN ? `${tool}.new.exe` : `${tool}.new`);
    try {
      if (zipped) {
        const data = extractOne(await readFile(source), (n) => path.posix.basename(n).toLowerCase() === exeName(tool), MAX_EXE);
        if (!data) throw new Error(`W archiwum nie ma pliku ${exeName(tool)}.`);
        await writeFile(tmp, data);
      } else await copyFile(source, tmp);
      if (!WIN) await chmod(tmp, 0o755);
      if (!(await this.check(tmp, tool))) {
        throw new Error(`To nie jest działający ${tool}: plik nie odpowiada jak ${tool}. Sprawdź, czy wrzucasz właściwy plik (dla FFmpeg: paczka "essentials", nie "shared").`);
      }
      await rename(tmp, target).catch(() => { throw new Error(`Nie można podmienić ${exeName(tool)} - jest teraz używany. Spróbuj za chwilę.`); });
    } finally {
      await rm(tmp, { force: true }).catch(() => {});
    }
    await this.scanning;
    return this.scan();
  }

  /** Usuwa wyłącznie kopię z userData/bin. */
  async remove(tool: ToolName): Promise<ToolsStatus> {
    if (!TOOL_NAMES.includes(tool)) throw new Error('Nieznane narzędzie.');
    await rm(path.join(this.binDir, exeName(tool)), { force: true }).catch(() => { throw new Error('Plik jest teraz używany. Spróbuj za chwilę.'); });
    await this.scanning;
    return this.scan();
  }

  /** Komunikat dla interfejsu, gdy nie można sięgnąć po źródła sieciowe. */
  requireOnline(): string {
    if (!this.online) throw new Error('NEEDS_TOOLS: Obsługa zewnętrznych linków jest wyłączona.');
    const exe = this.path('yt-dlp');
    if (!exe) throw new Error('NEEDS_TOOLS: Do utworów z sieci potrzebne jest narzędzie yt-dlp.');
    return exe;
  }
}
