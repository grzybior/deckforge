// Historia setu -> .txt / .csv / .json
import type { SessionTrackEntry } from '../shared/types';

export type SetlistFormat = 'txt' | 'csv' | 'json';

const clean = (v: unknown, max = 500) => String(v ?? '').replace(/[\r\n\t]+/g, ' ').slice(0, max);

export function sanitizeEntries(v: unknown): SessionTrackEntry[] {
  if (!Array.isArray(v)) throw new Error('Brak historii do zapisania');
  return v.slice(0, 5000).map((e: SessionTrackEntry) => ({
    playedAt: clean(e.playedAt, 8), offsetFromSessionStart: clean(e.offsetFromSessionStart, 10),
    deck: e.deck === 'B' ? 'B' : 'A', title: clean(e.title), artist: clean(e.artist),
    bpm: typeof e.bpm === 'number' && Number.isFinite(e.bpm) ? e.bpm : null, camelot: e.camelot ? clean(e.camelot, 3) : null,
    sourceType: e.sourceType === 'youtube' ? 'youtube' : 'local', pathOrUrl: clean(e.pathOrUrl, 2000),
  }));
}

// pliki lokalne nie mają prawdziwego artysty
const name = (e: SessionTrackEntry) => (e.artist && e.artist !== 'Plik lokalny' ? `${e.artist} - ${e.title}` : e.title);

function csvCell(v: string | number | null) {
  let s = v === null ? '' : String(v);
  if (/^[=+\-@]/.test(s)) s = `'${s}`; // tytuł z internetu nie może być formułą w Excelu
  return /[;"']/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export function formatSetlist(entries: SessionTrackEntry[], format: SetlistFormat, exportedAt = new Date()): string {
  if (format === 'json') return JSON.stringify({ app: 'deckYT', exportedAt: exportedAt.toISOString(), tracks: entries }, null, 2);
  if (format === 'csv') {
    const head = ['Start w secie', 'Godzina', 'Deck', 'Artysta', 'Tytuł', 'BPM', 'Camelot', 'Źródło', 'Ścieżka lub URL'];
    const rows = entries.map((e) => [e.offsetFromSessionStart, e.playedAt, e.deck, e.artist, e.title,
      e.bpm === null ? null : String(e.bpm).replace('.', ','), e.camelot, e.sourceType === 'youtube' ? 'YouTube' : 'plik', e.pathOrUrl]);
    return '\uFEFF' + [head, ...rows].map((r) => r.map(csvCell).join(';')).join('\r\n') + '\r\n';
  }
  return entries.map((e) => {
    const info = [e.bpm === null ? '' : `${Math.round(e.bpm)} BPM`, e.camelot ?? ''].filter(Boolean).join(' | ');
    return `${e.offsetFromSessionStart} | ${name(e)}${info ? ` [${info}]` : ''}`;
  }).join('\r\n') + '\r\n';
}
