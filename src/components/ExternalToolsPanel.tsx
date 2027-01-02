import { useState, type DragEvent } from 'react';
import { refreshTools, setTools, useTools } from '../library/tools';
import type { ToolName, ToolStatus, ToolsStatus } from '../../shared/types';

interface Card { tool: ToolName; title: string; purpose: string; links: { label: string; url: string }[]; download: string; hint: string }

const CARDS: Card[] = [
  {
    tool: 'yt-dlp', title: 'yt-dlp', purpose: 'Potrzebne do utworów i playlist z sieci.',
    links: [{ label: 'github.com/yt-dlp/yt-dlp', url: 'https://github.com/yt-dlp/yt-dlp/releases/latest' }],
    download: 'Pobierz plik yt-dlp.exe z oficjalnego repozytorium GitHub.', hint: 'Po pobraniu przeciągnij plik yt-dlp.exe tutaj.',
  },
  {
    tool: 'deno', title: 'Deno', purpose: 'Silnik JavaScript, którego yt-dlp potrzebuje do YouTube.',
    links: [{ label: 'github.com/denoland/deno', url: 'https://github.com/denoland/deno/releases/latest' }],
    download: 'Pobierz deno-x86_64-pc-windows-msvc.zip z oficjalnego repozytorium.', hint: 'Przeciągnij cały plik .zip (albo samo deno.exe) tutaj.',
  },
  {
    tool: 'ffmpeg', title: 'FFmpeg', purpose: 'Potrzebne tylko do zapisu nagrań REC jako MP3.',
    links: [{ label: 'gyan.dev (buildy Windows)', url: 'https://www.gyan.dev/ffmpeg/builds/' }, { label: 'ffmpeg.org', url: 'https://ffmpeg.org/download.html' }],
    download: 'Pobierz paczkę ffmpeg-release-essentials.zip ze strony buildów Windows.', hint: 'Nie musisz jej rozpakowywać — przeciągnij cały .zip (albo samo ffmpeg.exe) tutaj.',
  },
];

const clean = (e: unknown) => (e instanceof Error ? e.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '') : String(e));

function label(s: ToolStatus) {
  if (s.state === 'ready') return `🟢 Gotowe (wersja ${s.version}${s.source === 'system' ? ', z systemu' : ''})`;
  if (s.state === 'invalid') return '🔴 Nieprawidłowy plik';
  return '🟡 Opcjonalne / wymagane tylko do swojej funkcji';
}

function ToolCard({ card, status }: { card: Card; status: ToolStatus }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [over, setOver] = useState(false);

  const run = async (job: () => Promise<ToolsStatus | null | void>) => {
    setBusy(true);
    setError('');
    try {
      const next = await job();
      if (next) setTools(next);
    } catch (e) {
      setError(clean(e));
    } finally {
      setBusy(false);
    }
  };
  const drop = (e: DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setOver(false);
    const file = e.dataTransfer.files[0];
    if (file && !busy) void run(() => window.dj.toolsInstallDropped(card.tool, file));
  };

  return (
    <section data-tool={card.tool} onDragOver={(e) => { e.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)} onDrop={drop}
      className={`space-y-1.5 rounded-lg border p-3 ${over ? 'border-ok bg-ok/10' : 'border-line bg-surface'}`}>
      <div className="flex flex-wrap items-center gap-2">
        <h4 className="font-bold">{card.title}</h4>
        <span className="text-xs text-zinc-500">{card.purpose}</span>
        <span className="ml-auto text-xs" role="status">{busy ? '⏳ Sprawdzam…' : label(status)}</span>
      </div>
      <p className="text-xs">
        {card.download}{' '}
        {card.links.map((l) => (
          <button key={l.url} className="mr-2 text-deck-a underline" onClick={() => void run(() => window.dj.openExternalUrl(l.url))}>{l.label} ↗</button>
        ))}
      </p>
      <p className="rounded border border-dashed border-line px-2 py-2 text-center text-xs text-zinc-400">{card.hint}</p>
      <div className="flex flex-wrap items-center gap-2">
        <button className="btn" disabled={busy} onClick={() => void run(() => window.dj.toolsPickFile(card.tool))}>Wybierz plik z dysku…</button>
        <button className="btn" onClick={() => void run(() => window.dj.toolsOpenBinFolder())}>Otwórz folder bin</button>
        <button className="btn" disabled={busy} onClick={() => void run(() => refreshTools(true))}>Sprawdź ponownie</button>
        {status.source === 'app' && <button className="btn" disabled={busy} onClick={() => void run(() => window.dj.toolsRemove(card.tool))}>Usuń z aplikacji</button>}
      </div>
      {status.path && <p className="truncate text-[0.65rem] text-zinc-500 select-text" title={status.path}>{status.path}</p>}
      {error && <p className="text-xs text-warn">{error}</p>}
    </section>
  );
}

export function ExternalToolsPanel() {
  const status = useTools();
  if (!status) return <p className="text-xs text-zinc-500">Sprawdzam narzędzia…</p>;
  return (
    <div className="space-y-3">
      <p className="rounded-lg border border-ok/40 bg-ok/10 p-3 text-sm">
        Jeśli korzystasz wyłącznie z plików MP3/WAV/FLAC/M4A zapisanych na dysku, <b>nie musisz niczego pobierać</b>. Dodaj poniższe narzędzia
        tylko wtedy, gdy chcesz włączać strumienie z sieci lub eksportować nagrania REC do formatu MP3.
      </p>
      <label className="flex items-center gap-2 text-xs">
        <input type="checkbox" checked={status.online} onChange={(e) => void window.dj.toolsSetOnline(e.target.checked).then(setTools)} />
        Włącz obsługę zewnętrznych linków (utwory z sieci)
      </label>
      {CARDS.map((c) => <ToolCard key={c.tool} card={c} status={status.tools[c.tool]} />)}
    </div>
  );
}
