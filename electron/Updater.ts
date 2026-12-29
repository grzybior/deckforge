// electron-updater: GitHub Releases (app-update.yml z build.publish) albo serwer "generic" z ustawień.
import { app, type BrowserWindow } from 'electron';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { autoUpdater } from 'electron-updater';
import type { AppUpdateStatus } from '../shared/types';

export class Updater {
  status: AppUpdateStatus = { phase: 'idle', progress: 0, message: '' };
  private genericUrl = '';

  constructor(private window: () => BrowserWindow | null) {
    autoUpdater.autoDownload = false; // nie pobieraj instalatora bez zgody użytkownika
    autoUpdater.autoInstallOnAppQuit = false;
    autoUpdater.on('checking-for-update', () => this.set('checking', 'Sprawdzanie aktualizacji aplikacji...'));
    autoUpdater.on('update-available', (i) => this.set('available', `Dostępna wersja ${i.version}`, 0, i.version));
    autoUpdater.on('update-not-available', () => this.set('not-available', 'Masz najnowszą wersję'));
    autoUpdater.on('download-progress', (p) => this.set('downloading', 'Pobieranie aktualizacji...', Math.round(p.percent), this.status.version));
    autoUpdater.on('update-downloaded', (i) => this.set('downloaded', `Wersja ${i.version} gotowa do instalacji`, 100, i.version));
    autoUpdater.on('error', (e) => this.set('error', `Błąd aktualizacji: ${e.message.split('\n')[0].slice(0, 160)}`));
  }

  private set(phase: AppUpdateStatus['phase'], message: string, progress = 0, version?: string) {
    this.status = { phase, message, progress, version };
    const win = this.window();
    if (win && !win.isDestroyed()) win.webContents.send('app:status', this.status);
  }

  useGeneric(url: string) {
    this.genericUrl = url;
    if (url) autoUpdater.setFeedURL({ provider: 'generic', url });
  }

  private configured() {
    if (this.genericUrl) return true;
    try {
      return !readFileSync(path.join(process.resourcesPath, 'app-update.yml'), 'utf8').includes('TWOJ-LOGIN');
    } catch {
      return false;
    }
  }

  async check() {
    if (!app.isPackaged) return this.set('unconfigured', 'Aktualizacje działają tylko w zainstalowanej aplikacji');
    if (!this.configured()) return this.set('unconfigured', 'Nie ustawiono źródła aktualizacji (zob. UPDATES.md)');
    await autoUpdater.checkForUpdates().catch(() => {}); // błąd zgłasza zdarzenie "error"
  }

  async download() {
    if (this.status.phase === 'available') await autoUpdater.downloadUpdate().catch(() => {});
  }

  install() {
    if (this.status.phase === 'downloaded') autoUpdater.quitAndInstall();
  }
}
