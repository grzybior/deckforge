import { useState } from 'react';
import { engine, DECKS, type DeckId, type TrackSource } from '../audio/AudioEngine';
import { compatible } from '../audio/KeyAnalyzer';
import { library, sourceOf } from '../library/store';
import { light, newTrack, parseKey, type Light } from '../library/track';
import { uiHooks } from '../actions';
import { KeyBadge } from './KeyBadge';
import { fmtTime, useEngine, useLibrary } from './hooks';
import type { TrackMetadata } from '../../shared/types';

interface Props { load: (deck: DeckId, make: () => Promise<TrackSource>) => Promise<void>; notify: (m: string) => void }
const DOT: Record<Light, string> = { green: '🟢', yellow: '🟡', red: '🔴' };
const LABEL: Record<Light, string> = { green: 'Gotowy', yellow: 'Do analizy', red: 'Niedostępny' };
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
    <div className="flex items-center gap-2 bg-zinc-900 px-2 py-1 text-xs">
      <span className="text-red-400">{track.errorReason}</span>
      <input autoFocus value={url} onChange={(e) => setUrl(e.target.value)} placeholder="Nowy link YouTube" className="min-w-0 flex-1 rounded border border-zinc-700 bg-black px-2 py-1 select-text" />
      <button className="btn" onClick={() => void youtube()}>Użyj linku</button>
      <button className="btn" onClick={() => void file()}>Wybierz plik…</button>
      <button className="btn" onClick={close}>✕</button>
    </div>
  );
}

export function PlaylistTable({ load, notify }: Props) {
  useLibrary();
  useEngine();
  const [filter, setFilter] = useState<'all' | Light>('all');
  const [hideDead, setHideDead] = useState(false);
  const [force, setForce] = useState(false);
  const [selected, setSelected] = useState(0);
  const [replacing, setReplacing] = useState('');
  const [editingBpm, setEditingBpm] = useState('');
  const playlist = library.current;
  const progress = library.progress;
  const rows = (playlist?.tracks ?? []).filter((t) => (filter === 'all' || light(t) === filter) && !(hideDead && t.status === 'unavailable'));

  const loadTrack = (deck: DeckId, t: TrackMetadata) => {
    if (t.status === 'unavailable') return notify(`Utwór niedostępny: ${t.errorReason}`);
    void load(deck, () => sourceOf(t));
  };
  uiHooks.load = (deck) => { if (rows[selected]) loadTrack(deck, rows[selected]); };
  uiHooks.scroll = (d) => setSelected((s) => {
    let next = s;
    // pomijaj niedostępne przy przewijaniu z kontrolera / klawiatury
    do { next += Math.sign(d); } while (rows[next]?.status === 'unavailable');
    return rows[next] ? next : s;
  });

  const matches = (t: TrackMetadata) => {
    const k = parseKey(t.key);
    return !!k && DECKS.some((d) => engine.decks[d].playing && engine.decks[d].musicalKey && compatible(engine.decks[d].musicalKey!, k));
  };
  const addFiles = async () => {
    const files = await window.dj.pickFiles();
    if (files.length) await library.add(files.map((f) => newTrack({ sourceType: 'local', pathOrUrl: f.path, title: f.name.replace(/\.[^.]+$/, ''), artist: 'Plik lokalny' })));
  };
  const percent = progress.total ? (progress.done / progress.total) * 100 : 0;

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex flex-wrap items-center gap-2 border-b border-zinc-800 px-2 py-1">
        <select className="btn max-w-56" value={playlist?.id ?? ''} onChange={(e) => void library.open(e.target.value).catch(fail(notify))}>
          <option value="">Wybierz playlistę…</option>
          {library.summaries.map((p) => <option key={p.id} value={p.id}>{p.name} ({p.count})</option>)}
        </select>
        <button className="btn" onClick={() => void library.create('Nowa playlista')}>Nowa</button>
        <button className="btn" onClick={() => void library.importFile().catch(fail(notify))}>Wczytaj playlistę z pliku…</button>
        {playlist && (
          <>
            <input key={playlist.id} defaultValue={playlist.name} onBlur={(e) => library.rename(e.target.value.trim() || 'Playlista')} aria-label="Nazwa playlisty"
              className="w-44 rounded border border-zinc-700 bg-black px-2 py-1 text-xs select-text" />
            <button className="btn" onClick={() => void window.dj.exportPlaylist(playlist).then((p) => p && notify(`Zapisano: ${p}`)).catch(fail(notify))}>Eksportuj playlistę do pliku…</button>
            <button className="btn" onClick={() => void addFiles()}>+ Pliki</button>
            <button className="btn" disabled={progress.running} onClick={() => { if (window.confirm(`Usunąć playlistę „${playlist.name}”?`)) void library.deleteCurrent(); }}>Usuń</button>
          </>
        )}
      </div>
      {playlist && (
        <div className="flex items-center gap-2 border-b border-zinc-800 px-2 py-1">
          {progress.running
            ? <button className="btn !border-red-500" onClick={() => library.stopScan()}>Zatrzymaj</button>
            : <button className="btn btn-on" onClick={() => void library.scan(force).catch(fail(notify))}>Skanuj playlistę</button>}
          <label className="flex items-center gap-1 text-xs" title="Nadpisuje także ręcznie poprawione BPM (🔒)">
            <input type="checkbox" checked={force} onChange={(e) => setForce(e.target.checked)} /> Wymuś ponowną analizę wszystkiego
          </label>
          {(progress.running || progress.message) && (
            <div className="flex min-w-0 flex-1 items-center gap-2 text-xs">
              <div className="h-2 flex-1 overflow-hidden rounded bg-zinc-800"><div className="h-full bg-cyan-500 transition-all" style={{ width: `${percent}%` }} /></div>
              <span className="tabular-nums">{progress.done} / {progress.total}</span>
              {progress.message && <span className="truncate text-amber-400">{progress.message}</span>}
            </div>
          )}
          <span className="ml-auto" />
          {(['all', 'green', 'yellow', 'red'] as const).map((f) => (
            <button key={f} className={`btn ${filter === f ? 'btn-on' : ''}`} onClick={() => { setFilter(f); setSelected(0); }}>{f === 'all' ? 'Wszystkie' : `${DOT[f]} ${LABEL[f]}`}</button>
          ))}
          <label className="flex items-center gap-1 text-xs"><input type="checkbox" checked={hideDead} onChange={(e) => setHideDead(e.target.checked)} /> Pomijaj 🔴</label>
        </div>
      )}
      <div className="min-h-0 flex-1 overflow-y-auto">
        {!playlist && <p className="p-4 text-center text-zinc-500">Utwórz playlistę, wczytaj ją z pliku albo wklej link do playlisty w zakładce YouTube.</p>}
        {rows.map((t, i) => {
          const state = light(t);
          const busy = progress.active.includes(t.id);
          return (
            <div key={t.id}>
              <div className={`group flex items-center gap-2 border-b border-zinc-900 px-2 py-1 ${matches(t) ? 'bg-emerald-950' : i === selected ? 'bg-zinc-800' : 'hover:bg-zinc-900'}`} onClick={() => setSelected(i)}>
                <span title={t.errorReason ?? LABEL[state]} className={busy ? 'animate-pulse' : ''}>{DOT[state]}</span>
                <KeyBadge value={parseKey(t.key)} />
                <span className="min-w-0 flex-1 truncate" title={t.errorReason}>{t.title} <span className="text-zinc-500">{t.artist}</span></span>
                <span className="text-xs text-zinc-500">{t.sourceType === 'youtube' ? 'YT' : 'plik'}</span>
                <span className="w-12 text-right text-xs tabular-nums">{t.duration ? fmtTime(t.duration) : '—'}</span>
                <div className="flex w-36 items-center justify-end gap-1 text-xs tabular-nums">
                  <button className={`btn !px-1 group-hover:visible ${editingBpm === t.id ? 'visible' : 'invisible'}`} disabled={!t.bpm} onClick={() => library.setBpm(t.id, 0.5)}>÷2</button>
                  <button className="w-14 text-right" onClick={() => setEditingBpm(editingBpm === t.id ? '' : t.id)}>{t.bpm ? t.bpm.toFixed(1) : '—'}</button>
                  <button className={`btn !px-1 group-hover:visible ${editingBpm === t.id ? 'visible' : 'invisible'}`} disabled={!t.bpm} onClick={() => library.setBpm(t.id, 2)}>x2</button>
                  <span className="w-4" title="BPM poprawione ręcznie">{t.bpmLocked ? '🔒' : ''}</span>
                </div>
                {state === 'red' && <button className="btn !border-red-500" onClick={() => setReplacing(t.id)}>Podmień</button>}
                <button className="btn !border-cyan-600" onClick={() => loadTrack('a', t)}>Load A</button>
                <button className="btn !border-fuchsia-600" onClick={() => loadTrack('b', t)}>Load B</button>
                <button className="btn" title="Usuń z playlisty" onClick={() => library.removeTrack(t.id)}>✕</button>
              </div>
              {replacing === t.id && <Replace track={t} close={() => setReplacing('')} notify={notify} />}
            </div>
          );
        })}
      </div>
    </div>
  );
}
