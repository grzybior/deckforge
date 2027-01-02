import { contextBridge, ipcRenderer, webUtils, type IpcRendererEvent } from 'electron';
import type { DjApi } from '../shared/types';

// Renderer dostaje wyłącznie wąskie, typowane funkcje - nigdy ipcRenderer.
const invoke = (channel: string, ...args: unknown[]) => ipcRenderer.invoke(channel, ...args);
function subscribe<T>(channel: string, cb: (v: T) => void) {
  const listener = (_e: IpcRendererEvent, v: T) => cb(v);
  ipcRenderer.on(channel, listener);
  return () => void ipcRenderer.removeListener(channel, listener);
}

const api: DjApi = {
  pickFiles: () => invoke('library:pick'),
  // ścieżkę można uzyskać tylko z prawdziwego obiektu File (przeciągnięcie / wybór przez użytkownika)
  registerDropped: async (file) => {
    const p = webUtils.getPathForFile(file);
    return p ? invoke('library:register', p) : null;
  },
  readFile: (p) => invoke('library:read', p),
  fileExists: (p) => invoke('library:exists', p),

  ytSearch: (q, source) => invoke('yt:search', q, source),
  ytDownload: (urlOrId) => invoke('yt:download', urlOrId),
  ytRead: (id) => invoke('yt:read', id),
  ytCancel: (id) => invoke('yt:cancel', id),
  ytCheck: (id) => invoke('yt:check', id),
  ytPlaylist: (url) => invoke('yt:playlist', url),
  onYtProgress: (cb) => subscribe('yt:progress', cb),
  cacheInfo: () => invoke('cache:info'),
  clearCache: () => invoke('cache:clear'),

  playlists: () => invoke('playlists:list'),
  loadPlaylist: (id) => invoke('playlists:load', id),
  savePlaylist: (p) => invoke('playlists:save', p),
  removePlaylist: (id) => invoke('playlists:remove', id),
  exportPlaylist: (p) => invoke('playlists:export', p),
  importPlaylist: () => invoke('playlists:import'),

  checkForUpdates: () => invoke('app:checkForUpdates'),
  downloadUpdate: () => invoke('app:downloadUpdate'),
  installUpdateAndRestart: () => invoke('app:installUpdate'),
  getAppVersion: () => invoke('app:version'),
  updateYtDlp: () => invoke('ytdlp:update'),
  getYtDlpVersion: () => invoke('ytdlp:version'),
  updateState: () => invoke('updates:state'),
  onYtDlpUpdateStatus: (cb) => subscribe('ytdlp:status', cb),
  onAppUpdateStatus: (cb) => subscribe('app:status', cb),
  updateSettings: () => invoke('updates:settings'),
  setUpdateSettings: (patch) => invoke('updates:setSettings', patch),

  loadPreferences: () => invoke('prefs:load'),
  savePreferences: (p) => invoke('prefs:save', p),
  exportSetlist: (entries) => invoke('setlist:export', entries),
  backupCreate: (storage) => invoke('backup:create', storage),
  backupRestore: () => invoke('backup:restore'),
  relaunch: () => invoke('app:relaunch'),
  recordDir: () => invoke('record:dir'),
  pickRecordDir: () => invoke('record:pickDir'),
  recordStart: (format, rate) => invoke('record:start', format, rate),
  recordChunk: (bytes) => invoke('record:chunk', bytes),
  recordStop: () => invoke('record:stop'),
  onRecordFinalize: (cb) => subscribe('record:finalize', cb),
  cachePolicy: (policy) => invoke('cache:policy', policy),
  clearUnusedCache: (protect) => invoke('cache:clearUnused', protect),
  addHistory: (start, entry) => invoke('history:add', start, entry),
  loadKeyboard: () => invoke('keyboard:load'),
  saveKeyboard: (c) => invoke('keyboard:save', c),
  loadOutput: () => invoke('output:load'),
  saveOutput: (o) => invoke('output:save', o),

  toolsStatus: (rescan) => invoke('tools:getStatus', rescan),
  // ścieżka tylko z prawdziwego obiektu File - interfejs nie może wskazać dowolnego programu do uruchomienia
  toolsInstallDropped: (tool, file) => invoke('tools:installFromPath', tool, webUtils.getPathForFile(file)),
  toolsPickFile: (tool) => invoke('tools:pickFile', tool),
  toolsOpenBinFolder: () => invoke('tools:openBinFolder'),
  toolsRemove: (tool) => invoke('tools:remove', tool),
  toolsSetOnline: (online) => invoke('tools:setOnline', online),
  openExternalUrl: (url) => invoke('tools:openExternalUrl', url),

  midiPresets: () => invoke('midi:presets'),
  midiLoadUser: () => invoke('midi:load'),
  midiSaveUser: (all) => invoke('midi:save', all),
};

contextBridge.exposeInMainWorld('dj', api);
