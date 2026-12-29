import { useEffect, useState, type DragEvent, type FormEvent } from 'react';
import { engine, DECKS, type DeckId, type TrackSource } from '../audio/AudioEngine';
import { compatible } from '../audio/KeyAnalyzer';
import { readKey, saveKey } from '../audio/trackMeta';
import { analyseInWorker } from '../library/PlaylistScanner';
import { library } from '../library/store';
import { newTrack } from '../library/track';
import { uiHooks } from '../actions';
import { KeyBadge } from './KeyBadge';
import { PlaylistTable } from './PlaylistTable';
import { fmtTime, useEngine } from './hooks';
import type { CacheInfo, LocalFile, SearchSource, YtResult } from '../../shared/types';

export interface LocalItem { key: string; path: string; name: string; size: number }
export const localItem = (f: LocalFile): LocalItem => ({ ...f, key: `path:${f.path}` });
export const localSource = async (i: LocalItem): Promise<TrackSource> => ({
  key: i.key, title: i.name.replace(/\.[^.]+$/, ''), artist: 'Plik lokalny', data: await window.dj.readFile(i.path),
});
const localTrack = (i: LocalItem) => newTrack({ sourceType: 'local', pathOrUrl: i.path, title: i.name.replace(/\.[^.]+$/, ''), artist: 'Plik lokalny' });

interface Props {
  items: LocalItem[];
  addItems: (i: LocalItem[]) => void;
  dropFiles: (files: File[]) => Promise<LocalItem[]>;
  load: (deck: DeckId, make: () => Promise<TrackSource>) => Promise<void>;
  notify: (msg: string) => void;
}

const message = (e: unknown) => (e instanceof Error ? e.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '') : String(e));
const isUrl = (s: string) => /^https?:\/\//i.test(s.trim());
type Tab = 'local' | 'yt' | 'playlists';

export function Browser({ items, addItems, dropFiles, load, notify }: Props) {
  const [tab, setTab] = useState<Tab>('local');
  const [selected, setSelected] = useState(0);
  const [query, setQuery] = useState('');
  const [source, setSource] = useState<SearchSource>('youtube');
  const [results, setResults] = useState<YtResult[]>([]);
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState<Record<string, number>>({});
  const [cache, setCache] = useState<CacheInfo>({ files: 0, bytes: 0 });
  const [analysing, setAnalysing] = useState('');
  useEngine();

  const refreshCache = () => window.dj.cacheInfo().then(setCache);
  useEffect(() => {
    void refreshCache();
    return window.dj.onYtProgress((p) => setProgress((s) => ({ ...s, [p.id]: p.percent })));
  }, []);

  const matches = (trackKey: string) => {
    const k = readKey(trackKey);
    return !!k && DECKS.some((d) => {
      const st = engine.decks[d];
      return st.playing && st.key !== trackKey && st.musicalKey && compatible(st.musicalKey, k);
    });
  };

  const loadYt = async (deck: DeckId, urlOrId: string) => {
    setProgress((s) => ({ ...s, [urlOrId]: 0 }));
    let id = urlOrId;
    try {
      await load(deck, async () => {
        const t = await window.dj.ytDownload(urlOrId);
        id = t.id;
        setResults((r) => (r.some((x) => x.id === t.id) ? r.map((x) => (x.id === t.id ? { ...x, cached: true, duration: t.duration } : x)) : [{ ...t, cached: true }, ...r]));
        return { key: `yt:${t.id}`, title: t.title, artist: t.uploader, data: await window.dj.ytRead(t.id) };
      });
    } finally {
      setProgress((s) => { const n = { ...s }; delete n[urlOrId]; delete n[id]; return n; });
      void refreshCache();
    }
  };

  const loadSelected = (deck: DeckId) => {
    if (tab === 'local') {
      const item = items[selected];
      if (item) void load(deck, () => localSource(item));
    } else if (results[selected]) void loadYt(deck, results[selected].id);
  };
  const count = tab === 'local' ? items.length : results.length;
  // zakładka Playlisty rejestruje własną obsługę w PlaylistTable
  if (tab !== 'playlists') {
    uiHooks.load = loadSelected;
    uiHooks.scroll = (d) => setSelected((s) => Math.max(0, Math.min(count - 1, s + Math.sign(d))));
  }

  const search = async (e: FormEvent) => {
    e.preventDefault();
    if (!query.trim()) return;
    setBusy(true);
    try {
      if (isUrl(query)) {
        await library.fromYoutube(await window.dj.ytPlaylist(query));
        setTab('playlists');
        return;
      }
      setResults(await window.dj.ytSearch(query, source));
      setSelected(0);
    } catch (err) {
      notify(message(err));
    } finally {
      setBusy(false);
    }
  };

  const analyseKeys = async () => {
    const todo = items.filter((i) => !readKey(i.key));
    for (let n = 0; n < todo.length; n++) {
      setAnalysing(`${n + 1}/${todo.length}`);
      try {
        const data = await window.dj.readFile(todo[n].path);
        saveKey(todo[n].key, (await analyseInWorker(data, new AbortController().signal)).analysis.key);
      } catch {
        notify(`Nie można przeanalizować: ${todo[n].name}`);
      }
    }
    setAnalysing('');
  };

  const drop = (e: DragEvent) => {
    e.preventDefault();
    void dropFiles([...e.dataTransfer.files]).then((added) => {
      if (tab === 'playlists') void library.add(added.map(localTrack));
      else setTab('local');
    });
  };

  const row = (i: number, match: boolean) => `flex items-center gap-2 border-b border-zinc-900 px-2 py-1 ${match ? 'bg-emerald-950' : i === selected ? 'bg-zinc-800' : 'hover:bg-zinc-900'}`;
  const loadButtons = (fn: (d: DeckId) => void) => (
    <>
      <button className="btn !border-cyan-600" onClick={() => fn('a')}>Load A</button>
      <button className="btn !border-fuchsia-600" onClick={() => fn('b')}>Load B</button>
    </>
  );
  const tabButton = (t: Tab, label: string) => (
    <button className={`btn ${tab === t ? 'btn-on' : ''}`} onClick={() => { setTab(t); setSelected(0); }}>{label}</button>
  );

  return (
    <section className="flex min-h-0 min-w-0 flex-col rounded-lg border border-zinc-800 bg-zinc-950 text-sm" onDragOver={(e) => e.preventDefault()} onDrop={drop}>
      <div className="flex items-center gap-2 border-b border-zinc-800 p-1.5">
        {tabButton('local', 'Pliki lokalne')}
        {tabButton('yt', 'YouTube / YT Music')}
        {tabButton('playlists', 'Playlisty')}
        {tab === 'local' && (
          <>
            <button className="btn" onClick={() => void window.dj.pickFiles().then((f) => addItems(f.map(localItem)))}>+ Dodaj pliki…</button>
            <button className="btn" disabled={!!analysing} onClick={() => void analyseKeys()}>{analysing ? `Analiza ${analysing}` : 'Analizuj tonacje'}</button>
          </>
        )}
        {tab === 'yt' && (
          <form onSubmit={search} className="flex flex-1 gap-2">
            <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Fraza, link do utworu lub playlisty (list=…)"
              className="min-w-0 flex-1 rounded border border-zinc-700 bg-black px-2 py-1 select-text" />
            <select value={source} onChange={(e) => setSource(e.target.value as SearchSource)} className="btn">
              <option value="youtube">YouTube</option>
              <option value="ytmusic">YT Music</option>
            </select>
            {isUrl(query) && !/[?&]list=/.test(query) ? loadButtons((d) => void loadYt(d, query.trim()))
              : <button className="btn" disabled={busy}>{busy ? 'Pobieram…' : isUrl(query) ? 'Importuj playlistę' : 'Szukaj'}</button>}
          </form>
        )}
        <span className="ml-auto text-xs text-zinc-500">Cache: {cache.files} plik(ów), {(cache.bytes / 1048576).toFixed(0)} MB</span>
        <button className="btn" onClick={() => window.dj.clearCache().then(setCache).then(() => setResults((r) => r.map((x) => ({ ...x, cached: false })))).catch((e) => notify(message(e)))}>Wyczyść cache</button>
      </div>
      {tab === 'playlists' ? <PlaylistTable load={load} notify={notify} /> : (
        <div className="min-h-0 flex-1 overflow-y-auto">
          {tab === 'local' && !items.length && <p className="p-4 text-center text-zinc-500">Przeciągnij tu MP3 / WAV / FLAC / M4A albo użyj „Dodaj pliki”.</p>}
          {tab === 'local' && items.map((it, i) => (
            <div key={it.key} className={row(i, matches(it.key))} onClick={() => setSelected(i)}>
              <KeyBadge value={readKey(it.key)} />
              <span className="flex-1 truncate">{it.name}</span>
              <span className="w-20 text-right text-xs text-zinc-500">{(it.size / 1048576).toFixed(1)} MB</span>
              <button className="btn" title="Dodaj do otwartej playlisty" onClick={() => void library.add([localTrack(it)])}>+ Playlista</button>
              {loadButtons((d) => void load(d, () => localSource(it)))}
            </div>
          ))}
          {tab === 'yt' && results.map((r, i) => (
            <div key={`${r.id}-${i}`} className={row(i, matches(`yt:${r.id}`))} onClick={() => setSelected(i)}>
              <KeyBadge value={readKey(`yt:${r.id}`)} />
              <img src={`https://i.ytimg.com/vi/${r.id}/default.jpg`} alt="" className="h-8 w-11 rounded object-cover" />
              <span className="flex-1 truncate">{r.title} <span className="text-zinc-500">{r.uploader}</span></span>
              {r.cached && <span className="text-xs text-emerald-400">w cache</span>}
              <span className="w-12 text-right text-xs tabular-nums">{r.duration ? fmtTime(r.duration) : '—'}</span>
              <button className="btn" title="Dodaj do otwartej playlisty" onClick={() => void library.add([newTrack({ sourceType: 'youtube', pathOrUrl: `https://www.youtube.com/watch?v=${r.id}`, title: r.title, artist: r.uploader, duration: r.duration })])}>+ Playlista</button>
              {r.id in progress
                ? <button className="btn" onClick={() => void window.dj.ytCancel(r.id)}>{progress[r.id].toFixed(0)}% ✕</button>
                : loadButtons((d) => void loadYt(d, r.id))}
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
