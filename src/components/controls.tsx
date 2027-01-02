import { useRef, type ReactNode, type PointerEvent as PE } from 'react';
import { dispatch } from '../actions';
import { useRaf } from './hooks';

export function Btn({ control, children, active, hold, className = '' }: { control: string; children: ReactNode; active?: boolean; hold?: boolean; className?: string }) {
  const down = useRef(false);
  const release = () => { if (down.current) { down.current = false; dispatch(control, { pressed: false }); } };
  return (
    <button
      data-midi={control}
      className={`btn ${active ? 'btn-on' : ''} ${className}`}
      onPointerDown={(e) => {
        if (e.button !== 0) return;
        if (hold) { down.current = true; e.currentTarget.setPointerCapture(e.pointerId); }
        dispatch(control, { pressed: true });
      }}
      onPointerUp={release}
      onPointerCancel={release}
      // aktywacja z klawiatury (Enter/Spacja) - kliknięcia myszą obsługuje onPointerDown
      onClick={(e) => { if (e.detail === 0 && !hold) dispatch(control, { pressed: true }); }}
    >
      {children}
    </button>
  );
}

function useDrag(onMove: (e: PE<HTMLElement>, dy: number) => void) {
  const last = useRef<number | null>(null);
  return {
    onPointerDown: (e: PE<HTMLElement>) => {
      e.currentTarget.setPointerCapture(e.pointerId);
      last.current = e.clientY;
      onMove(e, 0);
    },
    onPointerMove: (e: PE<HTMLElement>) => {
      if (last.current === null) return;
      onMove(e, last.current - e.clientY);
      last.current = e.clientY;
    },
    onPointerUp: () => { last.current = null; },
    onPointerCancel: () => { last.current = null; },
  };
}

const clamp = (v: number) => Math.max(0, Math.min(1, v));

/** Gałki i fadery same odczytują wartość raz na klatkę i przesuwają się przez CSS transform. */
function useLive(read: () => number, paint: (v: number) => void) {
  const shown = useRef<number | null>(null);
  const node = useRef<HTMLDivElement>(null);
  useRaf(() => {
    const v = read();
    if (v === shown.current || !node.current) return;
    shown.current = v;
    paint(v);
    node.current.parentElement!.setAttribute('aria-valuenow', String(Math.round(v * 100)));
  });
  return node;
}

/** Łuk 270° od v=a do v=b (pathLength = 360 jednostek = pełne koło). */
const arc = (el: SVGCircleElement, a: number, b: number) => {
  el.style.strokeDasharray = `${Math.abs(b - a) * 270} 360`;
  el.style.strokeDashoffset = `${-Math.min(a, b) * 270}`;
};
const RING = { cx: 18, cy: 18, r: 15, pathLength: 360, fill: 'none', strokeWidth: 3.5, transform: 'rotate(135 18 18)' };

export function Knob({ control, read, label, reset = 0.5, bipolar }: { control: string; read: () => number; label: string; reset?: number; bipolar?: boolean }) {
  const drag = useDrag((_e, dy) => { if (dy) dispatch(control, { value: clamp(read() + dy / 150) }); });
  const value = useRef<SVGCircleElement>(null);
  const pointer = useLive(read, (v) => {
    pointer.current!.style.transform = `rotate(${(v - 0.5) * 270}deg)`;
    arc(value.current!, bipolar ? 0.5 : 0, v);
  });
  return (
    <div className="flex flex-col items-center">
      <div
        data-midi={control} {...drag}
        onDoubleClick={() => dispatch(control, { value: reset })}
        onWheel={(e) => dispatch(control, { value: clamp(read() - Math.sign(e.deltaY) * 0.03) })}
        className="relative h-[2.1rem] w-[2.1rem] touch-none rounded-full"
        role="slider" aria-label={label}
      >
        <svg viewBox="0 0 36 36" className="absolute inset-0 h-full w-full">
          <circle {...RING} stroke="#2a303b" strokeDasharray="270 360" />
          <circle ref={value} {...RING} stroke="var(--accent)" strokeDasharray="0 360" />
        </svg>
        <div ref={pointer} className="absolute inset-[18%] rounded-full bg-elevated">
          <div className="mx-auto h-[45%] w-0.5 rounded bg-zinc-100" />
        </div>
      </div>
      <span className="text-[0.6rem] leading-tight text-zinc-400 uppercase">{label}</span>
    </div>
  );
}

export function Fader({ control, read, vertical = true, reset, className = '', ghost }: { control: string; read: () => number; vertical?: boolean; reset: number; className?: string; ghost?: () => number | null }) {
  const ghostRef = useRef<HTMLDivElement>(null);
  // soft takeover: przerywana kreska pokazuje, gdzie stoi fizyczny fader, dopóki nie dogoni wartości w programie
  useRaf(() => {
    const el = ghostRef.current;
    if (!el || !ghost) return;
    const g = ghost();
    el.style.display = g === null ? 'none' : 'block';
    if (g !== null) el.style.transform = `translateY(${(1 - g) * 100}%)`;
  });
  const drag = useDrag((e) => {
    const r = e.currentTarget.getBoundingClientRect();
    const v = vertical ? 1 - (e.clientY - r.top) / r.height : (e.clientX - r.left) / r.width;
    dispatch(control, { value: clamp(v) });
  });
  const rail = useLive(read, (v) => { rail.current!.style.transform = vertical ? `translateY(${(1 - v) * 100}%)` : `translateX(${v * 100}%)`; });
  return (
    <div data-midi={control} {...drag} onDoubleClick={() => dispatch(control, { value: reset })}
      className={`well relative touch-none overflow-hidden rounded ${className}`} role="slider" aria-label={control}>
      <div className={vertical ? 'absolute inset-y-1 left-1/2 w-0.5 bg-zinc-700' : 'absolute inset-x-1 top-1/2 h-0.5 bg-zinc-700'} />
      {ghost && (
        <div ref={ghostRef} className="pointer-events-none absolute top-0 left-0 hidden h-[calc(100%-0.75rem)] w-full">
          <div className="absolute inset-x-0 top-1.5 border-t-2 border-dashed border-(--accent)" title="Pozycja fizycznego fadera" />
        </div>
      )}
      <div ref={rail} className={`pointer-events-none absolute top-0 left-0 ${vertical ? 'h-[calc(100%-0.75rem)] w-full' : 'h-full w-[calc(100%-0.75rem)]'}`}>
        <div className={`cap absolute top-0 left-0 rounded-sm ${vertical ? 'h-3 w-full' : 'h-full w-3'}`} />
      </div>
    </div>
  );
}
