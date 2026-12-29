import { useEffect, useState } from 'react';
import { engine, DECKS } from '../audio/AudioEngine';
import { installWithWarning, useUpdates } from './updates';

export function ProgressBar({ value, indeterminate }: { value: number; indeterminate?: boolean }) {
  return (
    <div className="h-1.5 overflow-hidden rounded bg-zinc-800">
      <div className={`h-full bg-ok transition-all duration-500 ${indeterminate ? 'indeterminate w-1/3' : ''}`} style={indeterminate ? undefined : { width: `${value}%` }} />
    </div>
  );
}

/** Pływająca karta w rogu: postęp yt-dlp oraz informacja o nowej wersji aplikacji. */
export function YtDlpUpdateBanner() {
  const { ytdlp, app } = useUpdates();
  const [hidden, setHidden] = useState(false);
  const [appDismissed, setAppDismissed] = useState('');
  const running = ['checking', 'downloading', 'verifying'].includes(ytdlp.phase);

  useEffect(() => {
    setHidden(false);
    if (ytdlp.phase === 'updated' || ytdlp.phase === 'up-to-date' || ytdlp.phase === 'error') {
      const t = setTimeout(() => setHidden(true), 4500);
      return () => clearTimeout(t);
    }
  }, [ytdlp.phase]);

  const showApp = ['available', 'downloading', 'downloaded'].includes(app.phase) && appDismissed !== app.phase;
  const color = ytdlp.phase === 'error' ? 'border-deck-b' : ytdlp.phase === 'updated' || ytdlp.phase === 'up-to-date' ? 'border-ok' : 'border-line';

  return (
    <div className="pointer-events-none fixed bottom-4 left-4 z-30 flex w-80 flex-col gap-2 text-xs">
      {ytdlp.phase !== 'idle' && !hidden && (
        <div role="status" className={`pointer-events-auto rounded-lg border ${color} bg-elevated p-2`}>
          <div className="mb-1 flex items-center gap-2">
            <span className="flex-1">{ytdlp.message}</span>
            <button aria-label="Zamknij" onClick={() => setHidden(true)}>✕</button>
          </div>
          {running && <ProgressBar value={ytdlp.progress} indeterminate={ytdlp.indeterminate} />}
        </div>
      )}
      {showApp && (
        <div role="status" className="pointer-events-auto rounded-lg border border-deck-a bg-elevated p-2">
          <div className="mb-1 flex items-center gap-2">
            <span className="flex-1">{app.phase === 'available' ? `Nowa wersja deckYT jest dostępna (${app.version})` : app.message}</span>
            {app.phase === 'available' && <button className="btn" onClick={() => void window.dj.downloadUpdate()}>Pobierz aktualizację</button>}
            {app.phase === 'downloaded' && <button className="btn btn-on" onClick={() => installWithWarning(DECKS.some((d) => engine.decks[d].playing))}>Zainstaluj i uruchom ponownie</button>}
            <button aria-label="Zamknij" onClick={() => setAppDismissed(app.phase)}>✕</button>
          </div>
          {app.phase === 'downloading' && <ProgressBar value={app.progress} />}
        </div>
      )}
    </div>
  );
}
