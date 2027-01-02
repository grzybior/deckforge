// Jednowierszowy pasek widoczny w trybie rozszerzonej biblioteki: co gra, czas do końca, Play/Pause.
import { useRef } from 'react';
import { engine, type DeckId } from '../audio/AudioEngine';
import { Btn } from './controls';
import { fmtTime, useEngine, useRaf } from './hooks';
import { dropRow } from '../ui/dragTrack';

function Slot({ deck }: { deck: DeckId }) {
  const st = engine.decks[deck];
  const time = useRef<HTMLSpanElement>(null);
  useRaf(() => {
    const left = Math.max(0, st.duration - engine.position(deck));
    const v = st.loaded ? `-${fmtTime(left)}` : '';
    const el = time.current;
    if (!el) return;
    if (el.textContent !== v) el.textContent = v;
    const color = st.loaded && left < 15 ? 'var(--color-warn)' : st.loaded && left < 30 ? 'var(--color-amber)' : '';
    if (el.style.color !== color) el.style.color = color;
  });
  return (
    <div data-deck={deck} className={`panel deck-${deck} flex min-w-0 flex-1 items-center gap-2 px-2 py-1`}
      onDragOver={(e) => e.preventDefault()} onDrop={(e) => { if (dropRow(e, deck)) e.preventDefault(); }}>
      <span className="text-lg font-black text-(--accent)">{deck.toUpperCase()}</span>
      <Btn control={`${deck}.play`} active={st.playing} className="btn-play w-12">{st.playing ? '❚❚' : '▶'}</Btn>
      <span className="min-w-0 flex-1 truncate text-sm font-semibold">{st.title || '—'} <span className="font-normal text-zinc-500">{st.artist}</span></span>
      <span ref={time} className="text-base font-bold text-zinc-100 tabular-nums" />
    </div>
  );
}

export function TransportBar() {
  useEngine();
  return <div className="flex gap-1.5"><Slot deck="a" /><Slot deck="b" /></div>;
}
