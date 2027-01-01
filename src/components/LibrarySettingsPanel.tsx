import { useState } from 'react';
import { prefs } from '../library/prefs';
import { makeBackup, restoreFromBackup } from '../library/backup';
import { usePrefs } from './hooks';
import type { AutoCueMode, KeyLockQuality } from '../../shared/types';

const message = (e: unknown) => (e as Error).message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '');

export function PlaybackSettingsPanel() {
  const values = usePrefs();
  return (
    <div className="space-y-3 text-xs">
      <label className="flex items-center gap-2"><input type="checkbox" checked={values.autoGain} onChange={(e) => prefs.set({ autoGain: e.target.checked })} />
        Auto-Gain: wyrównuj głośność utworów (cel -14 LUFS)</label>
      <label className="flex items-center gap-2">Auto-Cue po załadowaniu
        <select className="btn" value={values.autoCue} onChange={(e) => prefs.set({ autoCue: e.target.value as AutoCueMode })}>
          <option value="off">Wyłączony</option>
          <option value="silence">Koniec ciszy</option>
          <option value="beat">Beat 1</option>
        </select>
      </label>
      <label className="flex items-center gap-2">Jakość Key Lock
        <select className="btn" value={values.keyLockQuality} onChange={(e) => prefs.set({ keyLockQuality: e.target.value as KeyLockQuality })}>
          <option value="eco">Oszczędna (słabszy laptop)</option>
          <option value="normal">Normalna</option>
          <option value="high">Wysoka</option>
        </select>
      </label>
      <label className="flex items-center gap-2"><input type="checkbox" checked={values.loadLock} onChange={(e) => prefs.set({ loadLock: e.target.checked })} />
        Load Lock: chroń grający deck</label>
    </div>
  );
}

export function LibrarySettingsPanel() {
  const [status, setStatus] = useState('');
  const run = (fn: () => Promise<unknown>) => {
    setStatus('');
    void fn().then((path) => typeof path === 'string' && setStatus(`Zapisano: ${path}`)).catch((e) => setStatus(message(e)));
  };
  return (
    <div className="space-y-2 text-xs">
      <h3 className="font-bold">Kopia zapasowa</h3>
      <p className="text-zinc-400">Playlisty, hot cue, siatki, mapowania MIDI, skróty i ustawienia. Bez pobranego audio i yt-dlp.</p>
      <div className="flex gap-2">
        <button className="btn" onClick={() => run(makeBackup)}>Utwórz kopię zapasową (.zip)…</button>
        <button className="btn" onClick={() => run(restoreFromBackup)}>Przywróć z kopii zapasowej (.zip)…</button>
      </div>
      {status && <p role="status" className="break-all text-deck-b">{status}</p>}
    </div>
  );
}
