import { useEffect, useState } from 'react';
import { prefs } from '../library/prefs';
import { protectedIds } from '../library/cachePolicy';
import { usePrefs } from './hooks';
import type { CacheInfo, Preferences } from '../../shared/types';

const gb = (bytes: number) => (bytes / 1024 ** 3).toFixed(2);

export function CacheSettingsPanel() {
  const { cacheLimitGb, cacheProtectPlaylist } = usePrefs();
  const [info, setInfo] = useState<CacheInfo | null>(null);
  // chwila po zmianie limitu proces główny zdąży posprzątać
  useEffect(() => {
    void window.dj.cacheInfo().then(setInfo);
    const t = setTimeout(() => void window.dj.cacheInfo().then(setInfo), 1500);
    return () => clearTimeout(t);
  }, [cacheLimitGb, cacheProtectPlaylist]);
  return (
    <div className="space-y-3 text-xs">
      <p className="font-mono text-sm tabular-nums">
        {info ? `${gb(info.bytes)} GB / ${cacheLimitGb ? `${cacheLimitGb.toFixed(2)} GB` : 'bez limitu'} · ${info.files} plików` : '…'}
      </p>
      <label className="flex items-center gap-2">Limit cache audio z YouTube
        <select className="btn" value={cacheLimitGb} onChange={(e) => prefs.set({ cacheLimitGb: Number(e.target.value) as Preferences['cacheLimitGb'] })}>
          <option value={2}>2 GB</option>
          <option value={5}>5 GB</option>
          <option value={10}>10 GB</option>
          <option value={0}>Bez limitu</option>
        </select>
      </label>
      <label className="flex items-center gap-2"><input type="checkbox" checked={cacheProtectPlaylist} onChange={(e) => prefs.set({ cacheProtectPlaylist: e.target.checked })} />
        Chroń aktywną playlistę</label>
      <p className="text-zinc-400">Po przekroczeniu limitu znikają najdawniej używane utwory. Utwory z decków i pobierane są zawsze chronione.</p>
      <button className="btn" onClick={() => void window.dj.clearUnusedCache(protectedIds()).then(setInfo)}>Wyczyść nieużywany cache</button>
    </div>
  );
}
