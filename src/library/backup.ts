// Strona interfejsu kopii zapasowej: localStorage (hot cue, siatki) i zamrożenie zapisu przy przywracaniu.
import { library } from './store';
import { recorder } from '../recording/RecorderManager';

export async function makeBackup() {
  await library.flush();
  return window.dj.backupCreate(Object.fromEntries(Object.entries(localStorage)));
}

export async function restoreFromBackup() {
  if (library.progress.running) throw new Error('Najpierw zatrzymaj skanowanie playlisty.');
  if (recorder.state !== 'idle') throw new Error('Najpierw zakończ nagrywanie.');
  await library.flush();
  const result = await window.dj.backupRestore();
  if (!result) return;
  library.frozen = true; // stan w pamięci nie może nadpisać przywróconych plików
  for (const [k, v] of Object.entries(result.localStorage)) {
    try { localStorage.setItem(k, v); } catch { /* brak miejsca */ }
  }
  await window.dj.relaunch();
}
