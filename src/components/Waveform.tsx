// Dolny widok: cały utwór z hot cue, pętlą i pozycją.
import { memo, useRef } from 'react';
import { engine, type DeckId } from '../audio/AudioEngine';
import type { Waveform as Wave } from '../audio/analysis';
import { CUE_COLORS, drawColumn, fitCanvas } from './BeatgridWaveform';
import { useRaf } from './hooks';

export const OverviewWave = memo(function OverviewWave({ deck }: { deck: DeckId }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const cache = useRef<{ wave: Wave | null; canvas: HTMLCanvasElement }>({ wave: null, canvas: document.createElement('canvas') });
  useRaf(() => {
    const { g, w, h, changed } = fitCanvas(ref.current!);
    const st = engine.decks[deck];
    g.clearRect(0, 0, w, h);
    if (!st.loaded) return;
    const off = cache.current;
    if (changed || off.wave !== st.wave) {
      off.wave = st.wave;
      off.canvas.width = w; off.canvas.height = h;
      const og = off.canvas.getContext('2d')!;
      if (st.wave) {
        const per = st.wave.peak.length / w;
        for (let x = 0; x < w; x++) drawColumn(og, st.wave, Math.floor(x * per), Math.ceil((x + 1) * per), x, h);
      }
    }
    g.drawImage(off.canvas, 0, 0);
    const xOf = (t: number) => (t / st.duration) * w;
    g.fillStyle = 'rgba(0,0,0,.55)'; g.fillRect(0, 0, xOf(engine.position(deck)), h);
    if (st.loop) { g.fillStyle = 'rgba(16,185,129,.35)'; g.fillRect(xOf(st.loop.start), 0, Math.max(2, xOf(st.loop.end - st.loop.start)), h); }
    st.hotCues.forEach((t, i) => {
      if (t === null) return;
      g.fillStyle = CUE_COLORS[i]; g.fillRect(xOf(t), 0, 2, h);
      g.font = `${9 * devicePixelRatio}px sans-serif`; g.fillText(String(i + 1), xOf(t) + 4, h - 3);
    });
    g.fillStyle = '#fff'; g.fillRect(xOf(engine.position(deck)), 0, 2, h);
  });
  return (
    <div className="relative h-full w-full">
    <canvas ref={ref} className="absolute inset-0 h-full w-full cursor-pointer rounded bg-[#050507]"
      onClick={(e) => {
        const r = e.currentTarget.getBoundingClientRect();
        engine.seek(deck, ((e.clientX - r.left) / r.width) * engine.decks[deck].duration);
      }} />
    </div>
  );
});
