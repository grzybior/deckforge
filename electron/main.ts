import { app, BrowserWindow, dialog, ipcMain, Menu, net, protocol, session, shell, type IpcMainInvokeEvent } from 'electron';
import { existsSync } from 'node:fs';
import { mkdir, readdir, readFile, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { YtDlp } from './ytdlp';
import { YtDlpManager } from './YtDlpManager';
import { Updater } from './Updater';
import { AUDIO_RE, PlaylistStorage } from './PlaylistStorage';
import { readJson, writeJson } from './jsonStore';
import { migrateLegacyUserData } from './migrate';
import { formatSetlist, sanitizeEntries, type SetlistFormat } from './SetlistExporter';
import { guardClose, registerRecorderIpc } from './recorderIpc';
import { sanitizePreferences } from './preferences';
import { DatabaseManager } from './DatabaseManager';
import { CacheManager } from './CacheManager';
import { ExternalToolsManager } from './ExternalToolsManager';
import { APP_ID, APP_NAME, LEGACY_DATA_NAMES } from '../src/config/appInfo';
import { createBackup, readBackup, restoreBackup } from './BackupManager';
import { TOOL_NAMES, type ToolName } from '../shared/types';
import type { CachePolicy, KeyboardConfig, LocalFile, MidiMapping, OutputSettings, PlaylistFile, Preferences, SearchSource, UpdateSettings } from '../shared/types';

const DEV_URL = app.isPackaged ? undefined : process.env.VITE_DEV_SERVER_URL;
const APP_ORIGIN = 'app://bundle';
const root = path.join(__dirname, '..');
const resources = app.isPackaged ? process.resourcesPath : root;
// renderer może czytać tylko pliki, które użytkownik wskazał (dialog, drop) lub zapisał w playliście
const allowedFiles = new Set<string>();
let win: BrowserWindow | null = null;

protocol.registerSchemesAsPrivileged([
  { scheme: 'app', privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true } },
]);
app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required');

const CSP = [
  "default-src 'self'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: https://i.ytimg.com",
  "media-src 'self' blob: mediastream:",
  "worker-src 'self' blob:",
  "object-src 'none'",
].join('; ');

// jedyne adresy, które aplikacja otworzy w przeglądarce systemowej
const EXTERNAL_LINKS = new Set([
  'https://github.com/yt-dlp/yt-dlp/releases/latest',
  'https://github.com/denoland/deno/releases/latest',
  'https://www.gyan.dev/ffmpeg/builds/',
  'https://ffmpeg.org/download.html',
]);

function isOurUrl(url: string) {
  return url.startsWith(`${APP_ORIGIN}/`) || (!!DEV_URL && url.startsWith(DEV_URL));
}

/** ipcMain.handle z weryfikacją nadawcy. */
function handle<A extends unknown[]>(channel: string, fn: (e: IpcMainInvokeEvent, ...args: A) => unknown) {
  ipcMain.handle(channel, (e, ...args) => {
    if (!e.senderFrame || !isOurUrl(e.senderFrame.url)) throw new Error('Niedozwolony nadawca IPC');
    return fn(e, ...(args as A));
  });
}

function send(channel: string, value: unknown) {
  if (win && !win.isDestroyed()) win.webContents.send(channel, value);
}

function registerProtocol() {
  const dist = path.join(root, 'dist');
  protocol.handle('app', async (req) => {
    const { host, pathname } = new URL(req.url);
    const file = path.join(dist, decodeURIComponent(pathname === '/' ? '/index.html' : pathname));
    const rel = path.relative(dist, file);
    if (host !== 'bundle' || rel.startsWith('..') || path.isAbsolute(rel)) return new Response('Forbidden', { status: 403 });
    const res = await net.fetch(pathToFileURL(file).toString());
    const headers = new Headers(res.headers);
    headers.set('Content-Security-Policy', CSP);
    return new Response(res.body, { status: res.status, headers });
  });
}

function registerPermissions() {
  const allowed = new Set(['midi', 'midiSysex', 'speaker-selection']);
  const ses = session.defaultSession;
  ses.setPermissionRequestHandler((wc, permission, cb) => cb(allowed.has(permission) && isOurUrl(wc.getURL())));
  // 'media' tylko w check: odsłania nazwy urządzeń audio, a getUserMedia nadal jest odrzucane wyżej
  ses.setPermissionCheckHandler((_wc, permission, origin) =>
    (allowed.has(permission) || permission === 'media') && isOurUrl(origin.endsWith('/') ? origin : `${origin}/`));
}

async function fileInfo(p: string): Promise<LocalFile | null> {
  if (!AUDIO_RE.test(p)) return null;
  const s = await stat(p).catch(() => null);
  if (!s?.isFile()) return null;
  allowedFiles.add(p);
  return { path: p, name: path.basename(p), size: s.size };
}

function allow(p: PlaylistFile) {
  p.tracks.forEach((t) => t.sourceType === 'local' && allowedFiles.add(t.pathOrUrl));
  return p;
}

async function registerIpc() {
  // wszystkie dane użytkownika leżą w userData - aktualizacja aplikacji ich nie dotyka
  const data = app.getPath('userData');
  const file = (name: string) => path.join(data, name);
  const audioFilters = [{ name: 'Audio', extensions: ['mp3', 'wav', 'flac', 'm4a', 'aac', 'ogg', 'opus'] }];

  const tools = new ExternalToolsManager(file('bin'), data);
  const scanned = tools.init(); // w tle: wolne narzędzie nie może opóźnić okna
  const manager = new YtDlpManager(() => tools.requireOnline(), (s) => send('ytdlp:status', s));
  const yt = new YtDlp(() => tools.path('deno'), file('audio-cache'), manager, () =>
    send('ytdlp:status', { ...manager.status, message: 'Oczekiwanie na zakończenie aktualizacji yt-dlp...' }));
  /** -U tylko dla kopii dodanej do aplikacji; instalacji systemowych nie ruszamy. */
  const canUpdate = () => tools.onlineEnabled && tools.status().tools['yt-dlp'].source === 'app' && !!tools.path('yt-dlp');

  const updater = new Updater(() => win);
  await new PlaylistStorage(file('playlists')).migrate(file('playlists.json')).catch(() => {}); // format z 1.0
  const storage = new DatabaseManager(file('deckyt.db'));
  await storage.importLegacy(file('playlists'));
  app.on('will-quit', () => storage.close());
  const cache = new CacheManager(file('audio-cache'), () => yt.activeIds());

  const defaults: UpdateSettings = { autoUpdateYtDlp: true, genericUrl: '' };
  const settings: UpdateSettings = { ...defaults, ...(await readJson<UpdateSettings>(file('update-settings.json'))) };
  updater.useGeneric(settings.genericUrl);

  handle('library:pick', async (): Promise<LocalFile[]> => {
    const r = await dialog.showOpenDialog(win!, { title: 'Dodaj utwory', properties: ['openFile', 'multiSelections'], filters: audioFilters });
    return (await Promise.all(r.filePaths.map(fileInfo))).filter((f): f is LocalFile => !!f);
  });
  handle('library:register', (_e, p: string) => fileInfo(String(p)));
  handle('library:read', async (_e, p: string) => {
    if (!allowedFiles.has(p)) throw new Error('Plik niedostępny');
    const b = await readFile(p);
    return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength);
  });
  handle('library:exists', (_e, p: string) => allowedFiles.has(p) && existsSync(p));

  handle('tools:getStatus', async (_e, rescan?: boolean) => {
    await scanned;
    return rescan ? tools.scan() : tools.status();
  });
  handle('tools:installFromPath', (_e, tool: ToolName, source: string) => tools.install(tool, String(source)));
  handle('tools:pickFile', async (_e, tool: ToolName) => {
    if (!TOOL_NAMES.includes(tool)) throw new Error('Nieznane narzędzie.');
    const r = await dialog.showOpenDialog(win!, {
      title: `Wybierz plik ${tool}`, properties: ['openFile'],
      filters: [{ name: tool, extensions: tool === 'yt-dlp' ? ['exe'] : ['exe', 'zip'] }],
    });
    return r.canceled ? null : tools.install(tool, r.filePaths[0]);
  });
  handle('tools:openBinFolder', async () => {
    await mkdir(tools.binDir, { recursive: true });
    const error = await shell.openPath(tools.binDir);
    if (error) throw new Error(error);
  });
  handle('tools:remove', (_e, tool: ToolName) => tools.remove(tool));
  handle('tools:setOnline', (_e, online: boolean) => tools.setOnline(online === true));
  handle('tools:openExternalUrl', async (_e, url: string) => {
    if (!EXTERNAL_LINKS.has(url)) throw new Error('Niedozwolony adres.');
    await shell.openExternal(url);
  });

  handle('yt:search', async (_e, q: string, source: SearchSource) => { await scanned; return yt.search(String(q), source); });
  handle('yt:download', async (e, input: string) => {
    await scanned;
    const track = await yt.download(String(input), (id, percent) => {
      if (!e.sender.isDestroyed()) e.sender.send('yt:progress', { id, percent });
    });
    await cache.touch(track.id);
    await cache.enforce([track.id]);
    return track;
  });
  handle('yt:read', async (_e, id: string) => {
    const data = await yt.read(String(id));
    await cache.touch(String(id));
    return data;
  });
  handle('cache:policy', (_e, p: CachePolicy) => cache.setPolicy(p));
  handle('cache:clearUnused', (_e, protect: string[]) => cache.clearUnused(Array.isArray(protect) ? protect.map(String) : []));
  handle('history:add', (_e, start: number, entry: unknown) => storage.addHistory(Number(start), sanitizeEntries([entry])[0]));
  handle('yt:cancel', (_e, id: string) => yt.cancel(String(id)));
  handle('yt:check', async (_e, id: string) => { await scanned; return yt.check(String(id)); });
  handle('yt:playlist', async (_e, url: string) => { await scanned; return yt.playlist(String(url)); });
  handle('cache:info', () => yt.cacheInfo());
  handle('cache:clear', () => yt.clearCache());

  handle('playlists:list', () => storage.list());
  handle('playlists:load', async (_e, id: string) => allow(await storage.load(String(id))));
  handle('playlists:save', (_e, p: PlaylistFile) => {
    // renderer nie może dopisać dowolnej ścieżki, żeby potem ją odczytać
    const tracks = p.tracks.filter((t) => t.sourceType !== 'local' || allowedFiles.has(t.pathOrUrl));
    return storage.save({ ...p, tracks }, new Set(tracks.filter((t) => t.keepPeaks).map((t) => t.id)));
  });
  handle('playlists:remove', (_e, id: string) => storage.remove(String(id)));
  handle('playlists:export', async (_e, p: PlaylistFile) => {
    const r = await dialog.showSaveDialog(win!, {
      title: 'Eksportuj playlistę',
      defaultPath: `${String(p.name).replace(/[<>:"/\\|?*]/g, '_')}.json`,
      filters: [{ name: 'Playlista deckYT', extensions: ['json'] }],
    });
    if (r.canceled || !r.filePath) return null;
    await storage.exportTo(p, r.filePath);
    return r.filePath;
  });
  handle('playlists:import', async () => {
    const r = await dialog.showOpenDialog(win!, { title: 'Wczytaj playlistę', properties: ['openFile'], filters: [{ name: 'Playlista deckYT', extensions: ['json'] }] });
    return r.canceled ? null : allow(await storage.importFrom(r.filePaths[0]));
  });

  handle('app:checkForUpdates', () => updater.check());
  handle('app:downloadUpdate', () => updater.download());
  handle('app:installUpdate', () => updater.install());
  handle('app:version', () => app.getVersion());
  handle('ytdlp:update', () => { if (!canUpdate()) throw new Error('Aktualizować można tylko yt-dlp dodany do aplikacji.'); return manager.update(); });
  handle('ytdlp:version', async () => { await scanned; return tools.status().tools['yt-dlp'].version; });
  handle('updates:state', () => ({ ytdlp: manager.status, app: updater.status }));
  handle('updates:settings', () => settings);
  handle('updates:setSettings', async (_e, patch: Partial<UpdateSettings>) => {
    if (typeof patch.autoUpdateYtDlp === 'boolean') settings.autoUpdateYtDlp = patch.autoUpdateYtDlp;
    if (typeof patch.genericUrl === 'string' && patch.genericUrl !== settings.genericUrl) {
      const url = patch.genericUrl.trim();
      if (url && !/^https?:\/\/[^\s]+$/.test(url)) throw new Error('Adres musi zaczynać się od http:// lub https://');
      // zmiana źródła aktualizacji = zmiana tego, skąd pochodzi uruchamiany kod: wymaga potwierdzenia
      const answer = await dialog.showMessageBox(win!, {
        type: 'warning', buttons: ['Anuluj', 'Zmień źródło'], defaultId: 0, cancelId: 0,
        message: 'Zmienić źródło aktualizacji?', detail: url || 'Powrót do GitHub Releases z konfiguracji aplikacji (po restarcie).',
      });
      if (answer.response === 1) { settings.genericUrl = url; updater.useGeneric(url); }
    }
    await writeJson(file('update-settings.json'), settings);
    return settings;
  });

  handle('prefs:load', () => readJson<Preferences>(file('preferences.json')));
  handle('prefs:save', (_e, p: Preferences) => writeJson(file('preferences.json'), sanitizePreferences(p), 2_000));
  registerRecorderIpc(handle, () => win, data, async () => { await scanned; return tools.path('ffmpeg'); });

  const today = () => new Date().toLocaleDateString('sv-SE'); // RRRR-MM-DD w czasie lokalnym
  handle('setlist:export', async (_e, raw: unknown) => {
    const entries = sanitizeEntries(raw);
    const r = await dialog.showSaveDialog(win!, {
      title: 'Eksportuj setlistę', defaultPath: `setlista-${today()}.txt`,
      filters: [
        { name: 'Tracklista (.txt)', extensions: ['txt'] },
        { name: 'Excel (.csv)', extensions: ['csv'] },
        { name: 'Dane sesji (.json)', extensions: ['json'] },
      ],
    });
    if (r.canceled || !r.filePath) return null;
    const format = (/\.(csv|json)$/i.exec(r.filePath)?.[1].toLowerCase() ?? 'txt') as SetlistFormat;
    await writeFile(r.filePath, formatSetlist(entries, format), 'utf8');
    return r.filePath;
  });

  const zipFilters = [{ name: 'Kopia deckYT', extensions: ['zip'] }];
  handle('backup:create', async (_e, local: Record<string, string>) => {
    const r = await dialog.showSaveDialog(win!, { title: 'Utwórz kopię zapasową', defaultPath: `deckYT-kopia-${today()}.zip`, filters: zipFilters });
    if (r.canceled || !r.filePath) return null;
    await createBackup(data, r.filePath, local, app.getVersion(), storage);
    return r.filePath;
  });
  handle('backup:restore', async () => {
    const r = await dialog.showOpenDialog(win!, { title: 'Przywróć z kopii zapasowej', properties: ['openFile'], filters: zipFilters });
    if (r.canceled) return null;
    const backup = await readBackup(r.filePaths[0]);
    const s = backup.summary;
    const answer = await dialog.showMessageBox(win!, {
      type: 'warning', buttons: ['Anuluj', 'Przywróć i uruchom ponownie'], defaultId: 0, cancelId: 0,
      message: 'Przywrócić dane z kopii?',
      detail: [
        `Kopia z: ${s.createdAt ? new Date(s.createdAt).toLocaleString('pl-PL') : '?'}`,
        `Playlisty: ${s.playlists} (utworów: ${s.tracks})`,
        `Ustawienia: ${s.settings.join(', ') || 'brak'}`,
        `Hot cue i siatki: ${Object.keys(backup.localStorage).length}`,
        '',
        'Pliki o tych samych nazwach zostaną nadpisane, pozostałe playlisty zostaną. Odtwarzanie zostanie przerwane.',
      ].join('\n'),
    });
    if (answer.response !== 1) return null;
    await restoreBackup(data, backup, storage);
    return { localStorage: backup.localStorage };
  });
  handle('app:relaunch', () => {
    session.defaultSession.flushStorageData();
    app.relaunch();
    setTimeout(() => app.quit(), 300);
  });
  handle('keyboard:load', () => readJson<KeyboardConfig>(file('keyboard-bindings.json')));
  handle('keyboard:save', (_e, c: KeyboardConfig) => writeJson(file('keyboard-bindings.json'), c, 100_000));
  handle('output:load', () => readJson<OutputSettings>(file('audio-output.json')));
  handle('output:save', (_e, o: OutputSettings) => writeJson(file('audio-output.json'), o, 10_000));

  handle('midi:presets', async (): Promise<MidiMapping[]> => {
    const dir = path.join(resources, 'mappings');
    const names = (await readdir(dir).catch(() => [] as string[])).filter((n) => n.endsWith('.json'));
    return Promise.all(names.map(async (n) => JSON.parse(await readFile(path.join(dir, n), 'utf8'))));
  });
  handle('midi:load', async () => (await readJson(file('midi-mappings.json'))) ?? {});
  handle('midi:save', (_e, all: Record<string, MidiMapping>) => writeJson(file('midi-mappings.json'), all, 1_000_000));

  app.on('before-quit', () => yt.cancelAll());

  // po wyrenderowaniu okna, w tle - nie opóźnia startu
  const startupChecks = () => setTimeout(() => {
    void scanned.then(() => { if (settings.autoUpdateYtDlp && canUpdate()) void manager.update(); });
    if (app.isPackaged) void updater.check();
  }, 1500);
  return startupChecks;
}

async function createWindow(onReady: () => void) {
  win = new BrowserWindow({
    width: 1600,
    height: 900,
    minWidth: 1280,
    minHeight: 720,
    title: APP_NAME,
    backgroundColor: '#09090b',
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      backgroundThrottling: false, // MIDI i timery działają także w tle
    },
  });
  guardClose(win);
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('will-navigate', (e) => e.preventDefault());
  win.webContents.once('did-finish-load', onReady);
  win.maximize();
  await win.loadURL(DEV_URL ?? `${APP_ORIGIN}/index.html`);
}

app.setAppUserModelId(APP_ID);

if (!app.requestSingleInstanceLock()) app.quit();
else {
  // przed startem Chromium i przed utworzeniem PlaylistStorage / YtDlpManager
  migrateLegacyUserData(app.getPath('userData'), LEGACY_DATA_NAMES.map((n) => path.join(app.getPath('appData'), n)));
  app.on('second-instance', () => win?.focus());
  app.whenReady().then(async () => {
    // domyślne menu ma Ctrl+R / Ctrl+W: przeładowanie lub zamknięcie w środku setu
    if (app.isPackaged) Menu.setApplicationMenu(null);
    registerProtocol();
    registerPermissions();
    await createWindow(await registerIpc());
  });
  app.on('window-all-closed', () => app.quit());
}
