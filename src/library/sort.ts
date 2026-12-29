// Sortowanie widoku playlisty. Nie zmienia tablicy źródłowej.
import { light, trackKey } from './track';
import type { TrackMetadata } from '../../shared/types';

export type SortColumn = 'title' | 'artist' | 'bpm' | 'key' | 'duration' | 'status' | 'played';
export type Sort = { column: SortColumn; dir: 1 | -1 } | null;

/** 1A, 1B, 2A, … 12B */
export function camelotRank(c: string | null): number | null {
  const m = c?.match(/^(\d{1,2})([AB])$/);
  return m ? Number(m[1]) * 2 + (m[2] === 'B' ? 1 : 0) : null;
}

/** rosnąco → malejąco → kolejność playlisty */
export const nextSort = (s: Sort, column: SortColumn): Sort =>
  s?.column !== column ? { column, dir: 1 } : s.dir === 1 ? { column, dir: -1 } : null;

const STATUS = { green: 0, yellow: 1, red: 2 };

export function sortTracks(tracks: TrackMetadata[], sort: Sort, played: ReadonlySet<string>): TrackMetadata[] {
  if (!sort) return tracks;
  const value: Record<SortColumn, (t: TrackMetadata) => string | number | null> = {
    title: (t) => t.title || null,
    artist: (t) => t.artist || null,
    bpm: (t) => t.bpm,
    key: (t) => camelotRank(t.camelot),
    duration: (t) => t.duration,
    status: (t) => STATUS[light(t)],
    played: (t) => (played.has(trackKey(t)) ? 1 : 0),
  };
  const get = value[sort.column];
  return [...tracks].sort((a, b) => {
    const x = get(a), y = get(b);
    if (x === null || y === null) return x === y ? 0 : x === null ? 1 : -1; // braki zawsze na końcu
    const diff = typeof x === 'string' ? x.localeCompare(y as string, 'pl', { sensitivity: 'base', numeric: true }) : x - (y as number);
    return diff * sort.dir;
  });
}
