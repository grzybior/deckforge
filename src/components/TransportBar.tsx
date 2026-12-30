// Jednowierszowy pasek widoczny w trybie "Full Playlist": co gra, czas, Play/Pause.
import { useRef } from 'react';
import { engine, type DeckId } from '../audio/AudioEngine';
import { Btn } from './controls';
import { fmtTime, useEngine, useRaf } from './hooks';

function Slot({ deck }: { deck: DeckId }) {
  const st = engine.decks[deck];
  const time = useRef<HTMLSpanElement>(null);
  useRaf(() => {
    const p = engine.position(deck);
    const v = st.loaded ? `${fmtTime(p)}  −${fmtTime(Math.max(0, st.duration - p))}` : '';
    if (time.current && time.current.textContent !== v) time.current.textContent = v;
  });
  return (
    <div data-deck={deck} className={`panel deck-${deck} flex min-w-0 flex-1 items-center gap-2 px-2 py-1`}>
      <span className={`text-lg font-black text-(--accent)`}>{deck.toUpperCase()}</span>
      <Btn control={`${deck}.play`} active={st.playing} className="btn-play w-12">{st.playing ? '❚❚' : '▶'}</Btn>
      <span className="min-w-0 flex-1 truncate text-sm font-semibold">{st.title || '—'} <span className="font-normal text-zinc-500">{st.artist}</span></span>
      <span ref={time} className="text-sm whitespace-pre tabular-nums" />
    </div>
  );
}

export function TransportBar() {
  useEngine();
  return <div className="flex gap-2"><Slot deck="a" /><Slot deck="b" /></div>;
}
