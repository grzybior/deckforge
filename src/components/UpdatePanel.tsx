import { useEffect, useState } from 'react';
import { APP_NAME } from '../config/appInfo';
import { engine, DECKS } from '../audio/AudioEngine';
import { ProgressBar } from './YtDlpUpdateBanner';
import { installWithWarning, useUpdates } from './updates';
import { refreshTools, useTools } from '../library/tools';
import type { UpdateSettings } from '../../shared/types';

export function UpdatePanel() {
  const { ytdlp, app } = useUpdates();
  const [version, setVersion] = useState('');
  const [settings, setSettings] = useState<UpdateSettings | null>(null);
  const [url, setUrl] = useState('');
  const [error, setError] = useState('');
  const yt = useTools()?.tools['yt-dlp'];
  const ytVersion = yt?.version;
  const running = ['checking', 'downloading', 'verifying'].includes(ytdlp.phase);

  useEffect(() => { if (!running) void refreshTools(ytdlp.phase === 'updated'); }, [running, ytdlp.phase]);
  useEffect(() => {
    void window.dj.getAppVersion().then(setVersion);
    void window.dj.updateSettings().then((s) => { setSettings(s); setUrl(s.genericUrl); });
  }, []);

  const save = (patch: Partial<UpdateSettings>) =>
    void window.dj.setUpdateSettings(patch).then((s) => { setSettings({ ...s }); setUrl(s.genericUrl); setError(''); })
      .catch((e: Error) => setError(e.message.replace(/^.*Error: /, '')));

  return (
    <div className="space-y-4">
      <section className="space-y-2">
        <h3 className="flex items-center gap-2 font-bold"><img src="./assets/deckyt-logo.png" alt="" className="h-8 w-8" />{APP_NAME} <span className="font-mono font-normal text-zinc-400">v{version}</span></h3>
        <div className="flex flex-wrap gap-2">
          <button className="btn" onClick={() => void window.dj.checkForUpdates()}>Sprawdź aktualizacje</button>
          {app.phase === 'available' && <button className="btn btn-on" onClick={() => void window.dj.downloadUpdate()}>Pobierz aktualizację</button>}
          {app.phase === 'downloaded' && <button className="btn btn-on" onClick={() => installWithWarning(DECKS.some((d) => engine.decks[d].playing))}>Zainstaluj i uruchom ponownie</button>}
        </div>
        {app.message && <p className="text-xs text-zinc-400">{app.message}</p>}
        {app.phase === 'downloading' && <ProgressBar value={app.progress} />}
        <label className="block text-xs">Własny serwer aktualizacji (puste = GitHub Releases)
          <span className="mt-1 flex gap-2">
            <input value={url} onChange={(e) => setUrl(e.target.value)} placeholder="http://192.168.1.10:8080/" className="min-w-0 flex-1 field p-1.5 select-text" />
            <button className="btn" onClick={() => save({ genericUrl: url })}>Zapisz</button>
          </span>
        </label>
      </section>
      <section className="space-y-2">
        <h3 className="font-bold">yt-dlp <span className="font-normal text-zinc-400">{ytVersion ?? 'nie dodano'}</span></h3>
        <button className="btn" disabled={running || yt?.source !== 'app'} onClick={() => void window.dj.updateYtDlp()}>Zaktualizuj yt-dlp</button>
        {ytdlp.phase !== 'idle' && <p className="text-xs text-zinc-400">{ytdlp.message}</p>}
        {running && <ProgressBar value={ytdlp.progress} indeterminate={ytdlp.indeterminate} />}
        <label className="flex items-center gap-2 text-xs">
          <input type="checkbox" checked={settings?.autoUpdateYtDlp ?? true} onChange={(e) => save({ autoUpdateYtDlp: e.target.checked })} />
          Auto-aktualizacja yt-dlp przy starcie
        </label>
      </section>
      {error && <p className="text-xs text-warn">{error}</p>}
    </div>
  );
}
