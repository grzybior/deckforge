// Zapisywalna kopia yt-dlp w userData, "yt-dlp -U" z etapami i blokada kolizji z pobieraniem.
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { chmod, copyFile, mkdir, rename } from 'node:fs/promises';
import path from 'node:path';
import type { YtDlpUpdateStatus } from '../shared/types';

const NAME = process.platform === 'win32' ? 'yt-dlp.exe' : 'yt-dlp';

/** Mapuje linię wyjścia "yt-dlp -U" na etap procesu. Zwraca null dla linii bez znaczenia. */
export function parseUpdateLine(line: string): Partial<YtDlpUpdateStatus> | null {
  let m: RegExpMatchArray | null;
  if (/up to date/i.test(line)) return { phase: 'up-to-date', progress: 100, message: 'yt-dlp jest aktualny', indeterminate: false };
  if ((m = line.match(/Updated yt-dlp to (?:\S+@)?(\S+)/i))) return { phase: 'verifying', progress: 90, message: 'Weryfikacja nowej wersji...', version: m[1], indeterminate: false };
  if (/Updating to/i.test(line)) return { phase: 'downloading', progress: 35, message: 'Pobieranie i aktualizacja silnika yt-dlp...', indeterminate: true };
  if ((m = line.match(/(\d+(?:\.\d+)?)%/))) return { phase: 'downloading', progress: 20 + Math.round(Number(m[1]) * 0.65), message: 'Pobieranie i aktualizacja silnika yt-dlp...', indeterminate: false };
  if (/(Latest|Current) version/i.test(line)) return { phase: 'checking', progress: 10, message: 'Sprawdzanie dostępności nowej wersji yt-dlp...' };
  return null;
}

export class YtDlpManager {
  status: YtDlpUpdateStatus = { phase: 'idle', progress: 0, message: '' };
  private updating: Promise<void> | null = null;
  private active = 0;
  private idleWaiters: (() => void)[] = [];
  private ensured: Promise<void> | null = null;

  constructor(private userBin: string, private bundledBin: string, private emit: (s: YtDlpUpdateStatus) => void) {}

  get isUpdatingYtDlp() {
    return !!this.updating;
  }

  get exe(): string {
    if (process.env.YTDLP_PATH) return process.env.YTDLP_PATH;
    const own = path.join(this.userBin, NAME);
    return existsSync(own) ? own : NAME;
  }

  /** Przy pierwszym uruchomieniu kopiuje binarkę z instalatora do userData (Program Files jest tylko do odczytu). */
  ensureBinary(): Promise<void> {
    return (this.ensured ??= (async () => {
      const own = path.join(this.userBin, NAME);
      const bundled = path.join(this.bundledBin, NAME);
      if (existsSync(own) || !existsSync(bundled)) return;
      await mkdir(this.userBin, { recursive: true });
      await copyFile(bundled, `${own}.tmp`);
      await rename(`${own}.tmp`, own);
      if (process.platform !== 'win32') await chmod(own, 0o755);
    })().catch((e) => { this.ensured = null; throw e; }));
  }

  /** Każde użycie yt-dlp przechodzi tędy: czeka na koniec aktualizacji i blokuje nową na czas pracy. */
  async use<T>(fn: (exe: string) => Promise<T>, onWait?: () => void): Promise<T> {
    await this.ensureBinary();
    while (this.updating) { onWait?.(); await this.updating; }
    this.active++;
    try {
      return await fn(this.exe);
    } finally {
      if (--this.active === 0) this.idleWaiters.splice(0).forEach((r) => r());
    }
  }

  private set(patch: Partial<YtDlpUpdateStatus>) {
    this.status = { ...this.status, ...patch };
    this.emit(this.status);
  }

  update(timeoutMs = 30_000): Promise<void> {
    return (this.updating ??= this.runUpdate(timeoutMs).finally(() => (this.updating = null)));
  }

  private async runUpdate(timeoutMs: number) {
    try {
      await this.ensureBinary();
      this.status = { phase: 'checking', progress: 5, message: 'Sprawdzanie dostępności nowej wersji yt-dlp...', indeterminate: true };
      this.emit(this.status);
      if (this.active) await new Promise<void>((r) => this.idleWaiters.push(r));
      await this.exec(['-U'], timeoutMs, (line) => {
        const p = parseUpdateLine(line);
        if (p) this.set(p);
      });
      const updated = this.status.phase === 'verifying';
      const version = (await this.exec(['--version'], 30_000)).trim();
      this.set(updated
        ? { phase: 'updated', progress: 100, message: `Zaktualizowano yt-dlp do wersji ${version}`, version, indeterminate: false }
        : { phase: 'up-to-date', progress: 100, message: 'yt-dlp jest aktualny', version, indeterminate: false });
    } catch {
      this.set({ phase: 'error', progress: 0, message: 'Offline / Błąd aktualizacji yt-dlp', indeterminate: false });
    }
  }

  private exec(args: string[], timeoutMs: number, onLine?: (l: string) => void) {
    return new Promise<string>((resolve, reject) => {
      const child = spawn(this.exe, ['--ignore-config', ...args], { windowsHide: true });
      let out = '';
      const kill = () => {
        // yt-dlp.exe (PyInstaller) ma proces potomny - na Windows trzeba zabić całe drzewo
        if (process.platform === 'win32' && child.pid) spawn('taskkill', ['/pid', String(child.pid), '/T', '/F'], { windowsHide: true });
        else child.kill();
      };
      let timer = setTimeout(kill, timeoutMs);
      let downloading = false;
      const feed = (d: string) => {
        out += d;
        // 30 s na sprawdzenie; gdy trwa już pobieranie nowej wersji, dajemy 3 minuty
        if (!downloading && /Updating to/i.test(out)) { downloading = true; clearTimeout(timer); timer = setTimeout(kill, 180_000); }
        d.split(/\r?\n|\r/).forEach((l) => l && onLine?.(l));
      };
      child.stdout.setEncoding('utf8').on('data', feed);
      child.stderr.setEncoding('utf8').on('data', feed);
      child.on('error', (e) => { clearTimeout(timer); reject(e); });
      child.on('close', (code) => {
        clearTimeout(timer);
        if (code === 0) resolve(out);
        else reject(new Error(`yt-dlp zakończony kodem ${code}`));
      });
    });
  }

  async version(): Promise<string | null> {
    return this.use(() => this.exec(['--version'], 30_000)).then((s) => s.trim()).catch(() => null);
  }
}
