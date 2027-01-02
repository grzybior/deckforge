import { useRef, type PointerEvent as PE } from 'react';
import { engine, type DeckId } from '../audio/AudioEngine';
import { jogTime } from './jogTime';
import { useRaf } from './hooks';

export function JogWheel({ deck }: { deck: DeckId }) {
  const root = useRef<HTMLDivElement>(null);
  const platter = useRef<HTMLDivElement>(null);
  const ring = useRef<SVGCircleElement>(null);
  const timeRemainingRef = useRef<HTMLSpanElement>(null);
  const elapsedMode = useRef(false);
  const drag = useRef<{ angle: number; scratch: boolean } | null>(null);

  useRaf(() => {
    const position = engine.position(deck);
    platter.current!.style.transform = `rotate(${(position / 1.8) * 360}deg)`;
    const st = engine.decks[deck];
    const { text, warning } = jogTime(position, st.loaded ? st.duration : 0, elapsedMode.current);
    const offset = String(100 - (st.loaded && st.duration ? Math.min(1, position / st.duration) * 100 : 0));
    if (ring.current!.style.strokeDashoffset !== offset) ring.current!.style.strokeDashoffset = offset;
    const label = timeRemainingRef.current!;
    if (label.textContent !== text) label.textContent = text; // DOM tylko przy zmianie sekundy
    if (root.current!.dataset.warning !== warning) root.current!.dataset.warning = warning;
  });

  const angle = (e: PE<HTMLElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    const x = e.clientX - r.left - r.width / 2, y = e.clientY - r.top - r.height / 2;
    return { a: Math.atan2(y, x) / (2 * Math.PI), radius: Math.hypot(x, y) / (r.width / 2) };
  };
  const end = () => { if (drag.current?.scratch) engine.scratchEnd(deck); drag.current = null; };

  return (
    <div ref={root} data-midi={`${deck}.jog`} className="jog relative aspect-square h-full touch-none rounded-full"
      onPointerDown={(e) => {
        e.currentTarget.setPointerCapture(e.pointerId);
        const p = angle(e);
        // środek = scratch, pierścień = pitch bend / przewijanie
        const scratch = engine.decks[deck].scratchMode && p.radius < 0.75;
        drag.current = { angle: p.a, scratch };
        if (scratch) engine.scratchStart(deck);
      }}
      onPointerMove={(e) => {
        const d = drag.current;
        if (!d) return;
        const { a } = angle(e);
        let turn = a - d.angle;
        if (turn > 0.5) turn -= 1;
        if (turn < -0.5) turn += 1;
        d.angle = a;
        if (d.scratch) engine.scratchMove(deck, turn * 1.8);
        else if (engine.decks[deck].playing) engine.nudge(deck, turn * 6);
        else engine.seek(deck, engine.position(deck) + turn * 1.8);
      }}
      onPointerUp={end} onPointerCancel={end}>
      <svg viewBox="0 0 100 100" className="pointer-events-none absolute inset-0 h-full w-full -rotate-90">
        <circle cx="50" cy="50" r="47" fill="var(--color-base)" stroke="#2a303b" strokeWidth="5" />
        <circle ref={ring} className="jog-progress" cx="50" cy="50" r="47" fill="none" strokeWidth="5" pathLength="100" strokeDasharray="100" strokeDashoffset="100" />
      </svg>
      <div ref={platter} className="pointer-events-none absolute inset-[9%] rounded-full">
        <div className="mx-auto h-[14%] w-1 rounded bg-(--accent)" />
      </div>
      <button type="button" title="Przełącz: pozostały / upływający czas"
        className="jog-center absolute inset-[22%] flex items-center justify-center rounded-full"
        onPointerDown={(e) => e.stopPropagation()}
        onClick={() => { elapsedMode.current = !elapsedMode.current; }}>
        <span ref={timeRemainingRef} className="font-mono text-[0.85rem] font-bold tabular-nums" />
      </button>
    </div>
  );
}
