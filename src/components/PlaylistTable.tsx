import { memo, useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import { useVirtualizer } from '@tanstack/react-virtual';
import { engine, DECKS, type DeckId, type TrackSource } from '../audio/AudioEngine';
import { compatible } from '../audio/KeyAnalyzer';
import { library, sourceOf } from '../library/store';
import { light, newTrack, parseKey, trackKey, type Light } from '../library/track';
import { session } from '../library/session';
import { nextSort, sortTracks, type Sort, type SortColumn } from '../library/sort';
import { uiHooks } from '../actions';
import { automixUi } from '../automix/automix';
import { AutomixButton } from './AutomixButton';
import { KeyBadge } from './KeyBadge';
import { LoadButtons } from './LoadButtons';
import { fmtTime, useLibrary, usePlaying, useSession } from './hooks';
import type { TrackMetadata } from '../../shared/types';
import { dragRow } from '../ui/dragTrack';

interface Props { load: (deck: DeckId, make: () => Promise<TrackSource>) => Promise<unknown>; notify: (m: string) => void }
const DOT: Record<Light, string> = { green: '🟢', yellow: '🟡', red: '🔴' };
const LABEL: Record<Light, string> = { green: 'Gotowy', yellow: 'Do analizy', red: 'Niedostępny' };
// stała wysokość wiersza: 36 px przy 1080p, rośnie razem z całym UI (rem) na większych ekranach
const rowHeight = () => Math.max(36, Math.round(parseFloat(getComputedStyle(document.documentElement).fontSize) * 2.25));
const fail = (notify: Props['notify']) => (e: Error) => notify(e.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, ''));

/** Podmiana martwego utworu: nowy plik z dysku albo nowy link YouTube. */
function Replace({ track, close, notify }: { track: TrackMetadata; close: () => void; notify: Props['notify'] }) {
  const [url, setUrl] = useState('');
  const youtube = async () => {
    const id = url.match(/(?:v=|youtu\.be\/|shorts\/)([\w-]{11})/)?.[1];
    if (!id) return notify('Wklej link do pojedynczego filmu YouTube.');
    library.replace(track.id, { sourceType: 'youtube', pathOrUrl: `https://www.youtube.com/watch?v=${id}`, title: track.title, artist: track.artist });
    close();
  };
  const file = async () => {
    const [f] = await window.dj.pickFiles();
    if (!f) return;
    library.replace(track.id, { sourceType: 'local', pathOrUrl: f.path, title: track.title, artist: track.artist });
    close();
  };
  return (
    <div className="flex items-center gap-2 bg-elevated px-2 py-1 text-xs">
      <span className="text-warn">{track.errorReason}</span>
      <input autoFocus value={url} onChange={(e) => setUrl(e.target.value)} placeholder="Nowy link YouTube" className="min-w-0 flex-1 field px-2 py-1 select-text" />
      <button className="btn" onClick={() => void youtube()}>Użyj linku</button>
      <button className="btn" onClick={() => void file()}>Wybierz plik…</button>
      <button className="btn" onClick={close}>✕</button>
    </div>
  );
}

export const PlaylistTable = memo(function PlaylistTable({ load, notify }: Props) {
  useLibrary();
  usePlaying();
  useSession();
  const [filter, setFilter] = useState<'all' | Light>('all');
  const [hideDead, setHideDead] = useState(false);
  const [force, setForce] = useState(false);
  const [selected, setSelected] = useState('');
  const [hidePlayed, setHidePlayed] = useState(false);
  const [sort, setSort] = useState<Sort>(null);
  const [replacing, setReplacing] = useState('');
  const [editingBpm, setEditingBpm] = useState('');
  const playlist = library.current;
  const progress = library.progress;
  const played = session.playedTrackIds;
  const [search, setSearch] = useState('');
  const query = useDeferredValue(search.trim().toLocaleLowerCase('pl'));
  const tracks = playlist?.tracks;
  const sortedTracks = useMemo(() => sortTracks(tracks ?? [], sort, played), [tracks, sort, played]);
  const rows = useMemo(() => sortedTracks.filter((t) => (filter === 'all' || light(t) === filter)
    && !(hideDead && t.status === 'unavailable') && !(hidePlayed && played.has(trackKey(t)))
    && (!query || `${t.title} ${t.artist}`.toLocaleLowerCase('pl').includes(query))), [sortedTracks, filter, hideDead, hidePlayed, played, query]);
  const current = Math.max(0, rows.findIndex((t) => t.id === selected));
  const scroller = useRef<HTMLDivElement>(null);
  const [row, setRow] = useState(rowHeight);
  const virtual = useVirtualizer({ count: rows.length, getScrollElement: () => scroller.current, estimateSize: () => row, overscan: 10, getItemKey: (i) => rows[i].id });

  useEffect(() => {
    const resize = () => setRow(rowHeight());
    window.addEventListener('resize', resize);
    return () => window.removeEventListener('resize', resize);
  }, []);
  useEffect(() => virtual.measure(), [row, virtual]);

  const loadTrack = (deck: DeckId, t: TrackMetadata) => {
    if (t.status === 'unavailable') return notify(`Utwór niedostępny: ${t.errorReason}`);
    void load(deck, () => sourceOf(t));
  };
  automixUi.order = rows.map((t) => t.id);
  uiHooks.load = (deck) => { if (rows[current]) loadTrack(deck, rows[current]); };
  uiHooks.scroll = (d) => {
    let next = current;
    // pomijaj niedostępne przy przewijaniu z kontrolera / klawiatury
    do { next += Math.sign(d); } while (rows[next]?.status === 'unavailable');
    if (rows[next]) {
      setSelected(rows[next].id);
      virtual.scrollToIndex(next, { align: 'auto' });
    }
  };

  const matches = (t: TrackMetadata) => {
    const k = parseKey(t.key);
    return !!k && DECKS.some((d) => engine.decks[d].playing && engine.decks[d].musicalKey && compatible(engine.decks[d].musicalKey!, k));
  };
  /** Pasek w kolorze decka, na którym utwór właśnie gra. */
  const onDeck = (t: TrackMetadata) => {
    const d = DECKS.find((id) => engine.decks[id].playing && engine.decks[id].key === trackKey(t));
    return d === 'a' ? 'border-deck-a' : d === 'b' ? 'border-deck-b' : 'border-transparent';
  };
  const addFiles = async () => {
    const files = await window.dj.pickFiles();
    if (files.length) await library.add(files.map((f) => newTrack({ sourceType: 'local', pathOrUrl: f.path, title: f.name.replace(/\.[^.]+$/, ''), artist: 'Plik lokalny' })));
  };
  const header = (column: SortColumn, label: string, title?: string) => (
    <button type="button" title={title} className={`truncate hover:text-white ${sort?.column === column ? 'font-bold text-deck-a' : ''}`}
      onClick={() => setSort((s) => nextSort(s, column))}>
      {label}{sort?.column === column ? (sort.dir === 1 ? ' ▲' : ' ▼') : ''}
    </button>
  );
  const GRID = 'grid grid-cols-[1.5rem_5.5rem_2.5rem_minmax(0,1fr)_2.5rem_3.5rem_9rem_15rem] items-center gap-2 px-2';
  const percent = progress.total ? (progress.done / progress.total) * 100 : 0;

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex flex-wrap items-center gap-2 border-b border-subtle px-2 py-1">
        <select className="btn max-w-56" value={playlist?.id ?? ''} onChange={(e) => { e.currentTarget.blur(); void library.open(e.target.value).catch(fail(notify)); }}>
          <option value="">Wybierz playlistę…</option>
          {library.summaries.map((p) => <option key={p.id} value={p.id}>{p.name} ({p.count})</option>)}
        </select>
        <button className="btn" onClick={() => void library.create('Nowa playlista')}>Nowa</button>
        <button className="btn" onClick={() => void library.importFile().catch(fail(notify))}>Wczytaj playlistę z pliku…</button>
        {playlist && (
          <>
            <input key={playlist.id} defaultValue={playlist.name} onBlur={(e) => library.rename(e.target.value.trim() || 'Playlista')} aria-label="Nazwa playlisty"
              className="w-44 field px-2 py-1 text-xs select-text" />
            <button className="btn" onClick={() => void window.dj.exportPlaylist(playlist).then((p) => p && notify(`Zapisano: ${p}`)).catch(fail(notify))}>Eksportuj playlistę do pliku…</button>
            <button className="btn" onClick={() => void addFiles()}>+ Pliki</button>
            <button className="btn" disabled={progress.running} onClick={() => { if (window.confirm(`Usunąć playlistę „${playlist.name}”?`)) void library.deleteCurrent(); }}>Usuń</button>
          </>
        )}
      </div>
      {playlist && (
        <div className="flex flex-wrap items-center gap-2 border-b border-subtle px-2 py-1">
          {progress.running
            ? <button className="btn !border-warn" onClick={() => library.stopScan()}>Zatrzymaj</button>
            : <button className="btn btn-on" onClick={() => void library.scan(force).catch(fail(notify))}>Skanuj playlistę</button>}
          <label className="flex items-center gap-1 text-xs" title="Nadpisuje także ręcznie poprawione BPM (🔒)">
            <input type="checkbox" checked={force} onChange={(e) => setForce(e.target.checked)} /> Wymuś ponowną analizę wszystkiego
          </label>
          {(progress.running || progress.message) && (
            <div className="flex min-w-0 flex-1 items-center gap-2 text-xs">
              <div className="h-2 flex-1 overflow-hidden rounded bg-zinc-800"><div className="h-full bg-ok transition-all" style={{ width: `${percent}%` }} /></div>
              <span className="tabular-nums">{progress.done} / {progress.total}</span>
              {progress.message && <span className="truncate text-deck-b">{progress.message}</span>}
            </div>
          )}
          <AutomixButton />
          <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Szukaj w playliście…" aria-label="Szukaj w playliście"
            onKeyDown={(e) => { if (e.key === 'Escape') { setSearch(''); e.currentTarget.blur(); } }} className="field w-44 px-2 py-1 text-xs select-text" />
          <span className="ml-auto" />
          {(['all', 'green', 'yellow', 'red'] as const).map((f) => (
            <button key={f} className={`btn ${filter === f ? 'btn-on' : ''}`} onClick={() => setFilter(f)}>{f === 'all' ? 'Wszystkie' : `${DOT[f]} ${LABEL[f]}`}</button>
          ))}
          <label className="flex items-center gap-1 text-xs"><input type="checkbox" checked={hideDead} onChange={(e) => setHideDead(e.target.checked)} /> Pomijaj 🔴</label>
          <label className="flex items-center gap-1 text-xs"><input type="checkbox" checked={hidePlayed} onChange={(e) => setHidePlayed(e.target.checked)} /> Ukryj zagrane</label>
          <button className="btn" disabled={!played.size} onClick={() => session.clear()}>Wyczyść historię sesji</button>
          <button className="btn" disabled={!session.history.length} title="Zapisz tracklistę tej sesji (.txt, .csv, .json)"
            onClick={() => void window.dj.exportSetlist(session.history).then((p) => p && notify(`Zapisano: ${p}`)).catch(fail(notify))}>Eksportuj setlistę…</button>
          {sort && (
            <button className="btn" disabled={progress.running} onClick={() => {
              if (!window.confirm('Zapisać tę kolejność w playliście? Poprzednia zostanie zastąpiona.')) return;
              library.reorder(sortedTracks);
              setSort(null);
            }}>Zapisz tę kolejność</button>
          )}
        </div>
      )}
      {replacing && rows.some((t) => t.id === replacing) && <Replace track={rows.find((t) => t.id === replacing)!} close={() => setReplacing('')} notify={notify} />}
      {!playlist && <p className="p-4 text-center text-zinc-500">Utwórz playlistę, wczytaj ją z pliku albo wklej link do playlisty w zakładce YouTube.</p>}
      {playlist && (
        <div className={`${GRID} shrink-0 overflow-hidden border-b border-line border-l-2 border-l-transparent bg-surface py-1 text-left text-xs text-zinc-400 [scrollbar-gutter:stable]`}>
          {header('status', '●', 'Status')}
          {header('played', 'Zagrany', 'Zagrany w sesji')}
          {header('key', 'Key', 'Tonacja (koło Camelot)')}
          <span className="flex gap-4">{header('title', 'Tytuł')}{header('artist', 'Artysta')}</span>
          <span>Źródło</span>
          {header('duration', 'Czas')}
          {header('bpm', 'BPM')}
          <span />
        </div>
      )}
      <div ref={scroller} className="min-h-0 flex-1 overflow-x-hidden overflow-y-auto [scrollbar-gutter:stable]">
        <div className="relative" style={{ height: virtual.getTotalSize() }}>
        {virtual.getVirtualItems().map((item) => {
          const i = item.index, t = rows[i];
          const state = light(t);
          const busy = progress.active.includes(t.id);
          const done = played.has(trackKey(t));
          const dim = done ? 'opacity-45' : '';
          return (
            <div key={item.key} data-track={t.id} {...dragRow((d) => loadTrack(d, t))} className="absolute inset-x-0 top-0 overflow-hidden" style={{ height: row, transform: `translateY(${item.start}px)` }}>
              <div className={`group ${GRID} h-full border-l-2 ${i === current ? 'ring-1 ring-zinc-300/70 ring-inset' : ''} ${onDeck(t)} ${matches(t) ? 'bg-ok/10' : i === current ? 'bg-elevated' : i % 2 ? 'bg-white/[0.02] hover:bg-elevated' : 'hover:bg-elevated'}`} aria-selected={i === current} onClick={() => setSelected(t.id)}>
                <span title={t.errorReason ?? LABEL[state]} className={busy ? 'animate-pulse' : ''}>{DOT[state]}</span>
                <span className="text-xs whitespace-nowrap text-ok">{done ? '✓ Zagrany' : ''}</span>
                <span className={`${dim} ${matches(t) ? 'rounded-full shadow-[0_0_.6rem_var(--color-sync)]' : ''}`} title={matches(t) ? 'Pasuje harmonicznie do grającego utworu' : undefined}><KeyBadge value={parseKey(t.key)} /></span>
                <span className={`min-w-0 truncate ${dim}`} title={t.errorReason}>{t.title} <span className="text-zinc-500">{t.artist}</span></span>
                <span className="text-xs text-zinc-500">{t.sourceType === 'youtube' ? 'YT' : 'plik'}</span>
                <span className={`text-xs tabular-nums ${dim}`}>{t.duration ? fmtTime(t.duration) : '—'}</span>
                <div className="flex items-center gap-1 text-xs tabular-nums">
                  <button className={`btn !px-1 group-hover:visible ${editingBpm === t.id ? 'visible' : 'invisible'}`} disabled={!t.bpm} onClick={() => library.setBpm(t.id, 0.5)}>÷2</button>
                  <button className={`w-12 text-right ${dim}`} onClick={() => setEditingBpm(editingBpm === t.id ? '' : t.id)}>{t.bpm ? t.bpm.toFixed(1) : '—'}</button>
                  <button className={`btn !px-1 group-hover:visible ${editingBpm === t.id ? 'visible' : 'invisible'}`} disabled={!t.bpm} onClick={() => library.setBpm(t.id, 2)}>x2</button>
                  <span className="w-4" title="BPM poprawione ręcznie">{t.bpmLocked ? '🔒' : ''}</span>
                </div>
                <div className="flex justify-end gap-1">
                  {state === 'red' && <button className="btn !border-warn" onClick={() => setReplacing(t.id)}>Podmień</button>}
                  <LoadButtons onLoad={(d) => loadTrack(d, t)} />
                  <button className="btn" title="Usuń z playlisty" onClick={() => library.removeTrack(t.id)}>✕</button>
                </div>
              </div>
            </div>
          );
        })}
        </div>
      </div>
    </div>
  );
});
