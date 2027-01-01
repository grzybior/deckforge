// Mówi procesowi głównemu, ile miejsca ma cache i których utworów nie wolno usunąć.
import { engine, DECKS } from '../audio/AudioEngine';
import { library } from './store';
import { prefs } from './prefs';
import { videoId } from './track';

export function protectedIds(): string[] {
  const ids = DECKS.map((d) => engine.decks[d].key).filter((k) => k.startsWith('yt:')).map((k) => k.slice(3));
  if (prefs.values.cacheProtectPlaylist) {
    for (const t of library.current?.tracks ?? []) if (t.sourceType === 'youtube') ids.push(videoId(t));
  }
  return [...new Set(ids)].sort();
}

/** Wysyła politykę po starcie i przy każdej zmianie decków, playlisty lub ustawień. */
export function watchCachePolicy() {
  let last = '';
  let timer = 0;
  const send = () => {
    const policy = { limitBytes: prefs.values.cacheLimitGb * 1024 ** 3, protect: protectedIds() };
    const signature = JSON.stringify(policy);
    if (signature === last) return;
    last = signature;
    void window.dj.cachePolicy(policy).catch(() => (last = ''));
  };
  const schedule = () => {
    clearTimeout(timer);
    timer = window.setTimeout(send, 1000);
  };
  const stops = [engine.subscribe(schedule), library.subscribe(schedule), prefs.subscribe(schedule)];
  schedule();
  return () => { clearTimeout(timer); stops.forEach((s) => s()); };
}
