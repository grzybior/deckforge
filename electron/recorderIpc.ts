// Kanały IPC nagrywania oraz bezpieczne domknięcie pliku przy zamykaniu okna.
import { app, dialog, type BrowserWindow, type IpcMainInvokeEvent } from 'electron';
import path from 'node:path';
import { RecordingFile, toMp3 } from './RecordingFile';
import { readJson, writeJson } from './jsonStore';
import type { RecordFormat } from '../shared/types';

type Handle = <A extends unknown[]>(channel: string, fn: (e: IpcMainInvokeEvent, ...args: A) => unknown) => void;

let recording: RecordingFile | null = null;
let queue: Promise<unknown> = Promise.resolve();
let closing = false;
let wantMp3 = false;
let timer: NodeJS.Timeout | undefined;

const serial = <T>(fn: () => Promise<T>) => {
  const next = queue.then(fn, fn);
  queue = next.catch(() => {});
  return next;
};
const finish = () => serial(async () => {
  const file = recording;
  recording = null;
  await file?.close();
  return file?.path ?? null;
});

export function registerRecorderIpc(handle: Handle, win: () => BrowserWindow | null, data: string, ffmpeg: () => Promise<string | null>) {
  const config = path.join(data, 'recording.json');
  const folder = async () => (await readJson<{ dir: string }>(config))?.dir || path.join(app.getPath('music'), 'deckYT');

  handle('record:dir', folder);
  handle('record:pickDir', async () => {
    const r = await dialog.showOpenDialog(win()!, { title: 'Folder nagrań', defaultPath: await folder(), properties: ['openDirectory', 'createDirectory'] });
    if (!r.canceled) await writeJson(config, { dir: r.filePaths[0] });
    return folder();
  });
  handle('record:start', (_e, format: RecordFormat, rate: number) => serial(async () => {
    if (recording) throw new Error('Nagrywanie już trwa.');
    const hz = Number.isInteger(rate) && rate >= 8000 && rate <= 192000 ? rate : 48000;
    wantMp3 = format === 'mp3';
    recording = await RecordingFile.create(await folder(), 'wav', hz); // zapis na żywo zawsze natywnie
    return recording.path;
  }));
  handle('record:chunk', (_e, bytes: Uint8Array) => serial(async () => {
    if (!(bytes instanceof Uint8Array) || bytes.length > 4_000_000) throw new Error('Błędna paczka nagrania');
    if (!recording) throw new Error('Nagrywanie nie jest aktywne.');
    await recording.append(bytes);
  }));
  handle('record:stop', async () => {
    let saved = await finish();
    // przy zamykaniu okna nie konwertujemy - WAV jest już bezpiecznie na dysku
    const exe = saved && wantMp3 && !closing ? await ffmpeg() : null;
    if (saved && exe) saved = await toMp3(exe, saved);
    if (closing) setImmediate(() => { clearTimeout(timer); win()?.destroy(); });
    return saved;
  });
}

/** Zamknięcie okna w trakcie nagrywania: najpierw renderer kończy plik (maks. 8 s). */
export function guardClose(win: BrowserWindow) {
  win.on('close', (e) => {
    if (!recording) return;
    e.preventDefault();
    if (closing) return;
    closing = true;
    win.webContents.send('record:finalize');
    timer = setTimeout(() => void finish().finally(() => win.destroy()), 8000);
  });
  win.webContents.on('render-process-gone', () => void finish());
}
