import { memo, useEffect, useState, type DragEvent, type FormEvent } from 'react';
import { engine, DECKS, type DeckId, type TrackSource } from '../audio/AudioEngine';
import { compatible } from '../audio/KeyAnalyzer';
import { readKey, saveKey } from '../audio/trackMeta';
import { analyseInWorker } from '../library/PlaylistScanner';
import { library } from '../library/store';
import { newTrack } from '../library/track';
import { uiHooks } from '../actions';
import { KeyBadge } from './KeyBadge';
import { PlaylistTable } from './PlaylistTable';
import { LoadButtons } from './LoadButtons';
import { fmtTime, usePlaying, useSession } from './hooks';
import { dragRow } from '../ui/dragTrack';
import { session } from '../library/session';
import type { CacheInfo, LocalFile, SearchSource, YtResult } from '../../shared/types';

export interface LocalItem { key: string; path: string; name: string; size: number }
export const localItem = (f: LocalFile): LocalItem => ({ ...f, key: `path:${f.path}` });
export const localSource = async (i: LocalItem): Promise<TrackSource> => ({
  key: i.key, title: i.name.replace(/\.[^.]+$/, ''), artist: 'Plik lokalny', data: await window.dj.readFile(i.path),
});
const localTrack = (i: LocalItem) => newTrack({ sourceType: 'local', pathOrUrl: i.path, title: i.name.replace(/\.[^.]+$/, ''), artist: 'Plik lokalny' });

interface Props {
  full: boolean;
  toggleFull: () => void;
  items: LocalItem[];
  addItems: (i: LocalItem[]) => void;
  dropFiles: (files: File[]) => Promise<LocalItem[]>;
  load: (deck: DeckId, make: () => Promise<TrackSource>) => Promise<unknown>;
  notify: (msg: string) => void;
}

const message = (e: unknown) => (e instanceof Error ? e.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '') : String(e));
const isUrl = (s: string) => /^https?:\/\//i.test(s.trim());
type Tab = 'local' | 'yt' | 'playlists';

export const Browser = memo(function Browser({ full, toggleFull, items, addItems, dropFiles, load, notify }: Props) {
  const [tab, setTab] = useState<Tab>('playlists');
  const [selected, setSelected] = useState(0);
  const [query, setQuery] = useState('');
  const [source, setSource] = useState<SearchSource>('youtube');
  const [results, setResults] = useState<YtResult[]>([]);
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState<Record<string, number>>({});
  const [cache, setCache] = useState<CacheInfo>({ files: 0, bytes: 0 });
  const [analysing, setAnalysing] = useState('');
  usePlaying();
  useSession();
  const played = (key: string) => session.playedTrackIds.has(key);
  const playedMark = (key: string) => played(key) && <span className="text-xs text-ok">✓ Zagrany</span>;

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
    uiHooks.scroll = (d) => {
      const next = Math.max(0, Math.min(count - 1, selected + Math.sign(d)));
      setSelected(next);
      document.querySelector(`[data-row="${next}"]`)?.scrollIntoView({ block: 'nearest' });
    };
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
      setTab('yt');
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
    if (!e.dataTransfer.files.length) return; // np. przeciągnięty wiersz z listy
    void dropFiles([...e.dataTransfer.files]).then((added) => {
      if (tab === 'playlists') void library.add(added.map(localTrack));
      else setTab('local');
    });
  };

  const row = (i: number, match: boolean) => `flex items-center gap-2 border-b border-subtle px-2 py-1 ${i === selected ? 'ring-1 ring-zinc-300/70 ring-inset' : ''} ${match ? 'bg-ok/10' : i === selected ? 'bg-elevated' : i % 2 ? 'bg-white/[0.02] hover:bg-elevated' : 'hover:bg-elevated'}`;
  const loadButtons = (fn: (d: DeckId) => void) => <LoadButtons onLoad={fn} />;
  const tabButton = (t: Tab, label: string) => (
    <button className={`btn ${tab === t ? 'btn-on' : ''}`} onClick={() => { setTab(t); setSelected(0); }}>{label}</button>
  );

  return (
    <section className="panel flex min-h-0 min-w-0 flex-col overflow-hidden text-sm" onDragOver={(e) => e.preventDefault()} onDrop={drop}>
      <div className="flex items-center gap-2 border-b border-subtle p-1.5">
        {tabButton('playlists', 'Playlisty')}
        {tabButton('yt', 'YouTube / YT Music')}
        {tabButton('local', 'Pliki lokalne')}
        {tab === 'local' && (
          <>
            <button className="btn" onClick={() => void window.dj.pickFiles().then((f) => addItems(f.map(localItem)))}>+ Dodaj pliki…</button>
            <button className="btn" disabled={!!analysing} onClick={() => void analyseKeys()}>{analysing ? `Analiza ${analysing}` : 'Analizuj tonacje'}</button>
          </>
        )}
        <form onSubmit={search} className="ml-auto flex min-w-0 max-w-[44rem] flex-1 justify-end gap-1">
          <input value={query} onChange={(e) => setQuery(e.target.value)} aria-label="Szukaj w YouTube lub wklej link"
            placeholder="Szukaj w YouTube albo wklej link do utworu / playlisty…" className="field min-w-0 flex-1 px-2.5 py-1 text-xs select-text" />
          <select value={source} onChange={(e) => { e.currentTarget.blur(); setSource(e.target.value as SearchSource); }} className="btn">
            <option value="youtube">YouTube</option>
            <option value="ytmusic">YT Music</option>
          </select>
          {isUrl(query) && !/[?&]list=/.test(query) ? loadButtons((d) => void loadYt(d, query.trim()))
            : <button className="btn" disabled={busy}>{busy ? 'Pobieram…' : isUrl(query) ? 'Importuj playlistę' : 'Szukaj'}</button>}
        </form>
        <span className="text-xs whitespace-nowrap text-zinc-500" title="Pamięć audio z YouTube (Ustawienia → Pamięć i Cache)">Cache {(cache.bytes / 1048576).toFixed(0)} MB</span>
        <button className={`btn whitespace-nowrap ${full ? 'btn-on' : ''}`} title="Skrót: Tab" aria-pressed={full} onClick={(e) => { e.currentTarget.blur(); toggleFull(); }}>{full ? '⤡ Pokaż decki' : '⤢ Powiększ bibliotekę'}</button>
      </div>
      {tab === 'playlists' ? <PlaylistTable load={load} notify={notify} /> : (
        <div className="min-h-0 flex-1 overflow-y-auto">
          {tab === 'yt' && !results.length && <p className="p-4 text-center text-zinc-500">Wpisz frazę u góry albo wklej link z YouTube / YT Music.</p>}
          {tab === 'local' && !items.length && (
            <div className="flex h-full min-h-0 flex-col items-center justify-center gap-2 p-2 text-zinc-500">
              <img src="./assets/empty-rings.jpg" alt="" className="h-32 min-h-0 shrink rounded-full object-cover" />
              <p>Przeciągnij tu MP3 / WAV / FLAC / M4A albo użyj „Dodaj pliki”.</p>
            </div>
          )}
          {tab === 'local' && items.map((it, i) => (
            <div key={it.key} data-row={i} {...dragRow((d) => void load(d, () => localSource(it)))} className={row(i, matches(it.key))} onClick={() => setSelected(i)}>
              <KeyBadge value={readKey(it.key)} />
              <span className={`flex-1 truncate ${played(it.key) ? 'opacity-50' : ''}`}>{it.name}</span>
              {playedMark(it.key)}
              <span className="w-20 text-right text-xs text-zinc-500">{(it.size / 1048576).toFixed(1)} MB</span>
              <button className="btn" title="Dodaj do otwartej playlisty" onClick={() => void library.add([localTrack(it)])}>+ Playlista</button>
              {loadButtons((d) => void load(d, () => localSource(it)))}
            </div>
          ))}
          {tab === 'yt' && results.map((r, i) => (
            <div key={`${r.id}-${i}`} data-row={i} {...dragRow((d) => void loadYt(d, r.id))} className={row(i, matches(`yt:${r.id}`))} onClick={() => setSelected(i)}>
              <KeyBadge value={readKey(`yt:${r.id}`)} />
              <img src={`https://i.ytimg.com/vi/${r.id}/default.jpg`} alt="" className="h-8 w-11 rounded object-cover" />
              <span className={`flex-1 truncate ${played(`yt:${r.id}`) ? 'opacity-50' : ''}`}>{r.title} <span className="text-zinc-500">{r.uploader}</span></span>
              {playedMark(`yt:${r.id}`)}
              {r.cached && <span className="text-xs text-ok">w cache</span>}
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
});
