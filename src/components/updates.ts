import { useEffect, useState } from 'react';
import type { AppUpdateStatus, YtDlpUpdateStatus } from '../../shared/types';

export function useUpdates() {
  const [ytdlp, setYtdlp] = useState<YtDlpUpdateStatus>({ phase: 'idle', progress: 0, message: '' });
  const [app, setApp] = useState<AppUpdateStatus>({ phase: 'idle', progress: 0, message: '' });
  useEffect(() => {
    const offYt = window.dj.onYtDlpUpdateStatus(setYtdlp);
    const offApp = window.dj.onAppUpdateStatus(setApp);
    void window.dj.updateState().then((s) => { setYtdlp(s.ytdlp); setApp(s.app); });
    return () => { offYt(); offApp(); };
  }, []);
  return { ytdlp, app };
}

export function installWithWarning(playing: boolean) {
  if (playing && !window.confirm('Któryś deck właśnie gra. Instalacja zamknie aplikację. Kontynuować?')) return;
  void window.dj.installUpdateAndRestart();
}
