import { useRef, type ReactNode, type PointerEvent as PE } from 'react';
import { dispatch } from '../actions';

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

export function Knob({ control, value, label, reset = 0.5 }: { control: string; value: number; label: string; reset?: number }) {
  const drag = useDrag((_e, dy) => { if (dy) dispatch(control, { value: clamp(value + dy / 150) }); });
  return (
    <div className="flex flex-col items-center gap-0.5">
      <div
        data-midi={control} {...drag}
        onDoubleClick={() => dispatch(control, { value: reset })}
        onWheel={(e) => dispatch(control, { value: clamp(value - Math.sign(e.deltaY) * 0.03) })}
        className="relative h-9 w-9 touch-none rounded-full border border-zinc-600 bg-zinc-800"
        role="slider" aria-label={label} aria-valuenow={Math.round(value * 100)}
      >
        <div className="absolute inset-0" style={{ transform: `rotate(${(value - 0.5) * 270}deg)` }}>
          <div className="mx-auto mt-0.5 h-3 w-0.5 rounded bg-cyan-300" />
        </div>
      </div>
      <span className="text-[0.6rem] text-zinc-400 uppercase">{label}</span>
    </div>
  );
}

export function Fader({ control, value, vertical = true, reset, className = '' }: { control: string; value: number; vertical?: boolean; reset: number; className?: string }) {
  const drag = useDrag((e) => {
    const r = e.currentTarget.getBoundingClientRect();
    const v = vertical ? 1 - (e.clientY - r.top) / r.height : (e.clientX - r.left) / r.width;
    dispatch(control, { value: clamp(v) });
  });
  return (
    <div data-midi={control} {...drag} onDoubleClick={() => dispatch(control, { value: reset })}
      className={`relative touch-none rounded bg-zinc-900 ${className}`} role="slider" aria-label={control} aria-valuenow={Math.round(value * 100)}>
      <div className={vertical ? 'absolute inset-y-1 left-1/2 w-0.5 bg-zinc-700' : 'absolute inset-x-1 top-1/2 h-0.5 bg-zinc-700'} />
      <div
        className={`absolute rounded-sm border border-zinc-400 bg-zinc-600 ${vertical ? 'left-0 h-3 w-full' : 'top-0 h-full w-3'}`}
        style={vertical ? { bottom: `calc(${value} * (100% - 0.75rem))` } : { left: `calc(${value} * (100% - 0.75rem))` }}
      />
    </div>
  );
}
