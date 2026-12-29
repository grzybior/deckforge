// Dwa przewijane przebiegi (A nad B) ze wspólnym playheadem, siatką rytmu i korektą siatki.
import { memo, useRef } from 'react';
import { engine, type DeckId } from '../audio/AudioEngine';
import { type Waveform } from '../audio/analysis';
import { Btn } from './controls';
import { useEngine, useRaf } from './hooks';

export const CUE_COLORS = ['#f43f5e', '#22c55e', '#eab308', '#a855f7'];
const BANDS = [
  { key: 'low', color: '#f4511e', scale: 1 }, // bas
  { key: 'mid', color: '#c6e03a', scale: 0.72 }, // średnie
  { key: 'high', color: '#3b9dff', scale: 0.55 }, // wysokie
] as const;
/** Okno w sekundach RZECZYWISTYCH: przy równym tempie kreski obu decków mają ten sam odstęp. */
const WINDOW = 8;

export function fitCanvas(c: HTMLCanvasElement) {
  const w = Math.round(c.clientWidth * devicePixelRatio), h = Math.round(c.clientHeight * devicePixelRatio);
  const changed = c.width !== w || c.height !== h;
  if (changed) { c.width = w; c.height = h; }
  return { g: c.getContext('2d')!, w, h, changed };
}

/** Kolumna przebiegu: warstwy bas / średnie / wysokie. */
export function drawColumn(g: CanvasRenderingContext2D, wave: Waveform, from: number, to: number, x: number, h: number) {
  const a = Math.max(0, from), b = Math.min(wave.peak.length, to);
  for (const band of BANDS) {
    let v = 0;
    for (let i = a; i < b; i++) v = Math.max(v, wave[band.key][i]);
    if (!v) continue;
    const bar = (v / 255) * h * 0.92 * band.scale;
    g.fillStyle = band.color;
    g.fillRect(x, (h - bar) / 2, 1, bar);
  }
}

function Lane({ deck }: { deck: DeckId }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const drag = useRef<number | null>(null);
  const span = () => {
    const st = engine.decks[deck];
    return WINDOW * Math.max(0.25, 1 + (st.pitch * st.pitchRange) / 100);
  };
  useRaf(() => {
    const { g, w, h } = fitCanvas(ref.current!);
    g.clearRect(0, 0, w, h);
    const st = engine.decks[deck];
    if (!st.loaded) return;
    const pos = engine.position(deck);
    const seconds = span();
    const spp = seconds / w;
    const xOf = (t: number) => w / 2 + (t - pos) / spp;
    if (st.loop) { g.fillStyle = 'rgba(16,185,129,.2)'; g.fillRect(xOf(st.loop.start), 0, (st.loop.end - st.loop.start) / spp, h); }
    if (st.wave) {
      const step = Math.max(1, spp * st.wave.binsPerSec);
      for (let x = 0; x < w; x++) {
        const t = pos + (x - w / 2) * spp;
        if (t < 0 || t > st.duration) continue;
        const from = Math.floor(Math.floor((t * st.wave.binsPerSec) / step) * step);
        drawColumn(g, st.wave, from, from + Math.ceil(step), x, h);
      }
    }
    if (st.bpm) {
      const beat = 60 / st.bpm;
      g.font = `${10 * devicePixelRatio}px sans-serif`;
      for (let n = Math.ceil((pos - seconds / 2 - st.beatOffset) / beat); ; n++) {
        const t = st.beatOffset + n * beat;
        if (t > pos + seconds / 2) break;
        const bar = ((n % 4) + 4) % 4 === 0;
        g.fillStyle = bar ? 'rgba(255,255,255,.35)' : 'rgba(255,255,255,.12)';
        g.fillRect(xOf(t), 0, (bar ? 2 : 1) * devicePixelRatio, h);
        g.fillStyle = 'rgba(255,255,255,.7)';
        if (bar && t >= -0.05) g.fillText(String(Math.round((t - st.beatOffset) / beat / 4) + 1), xOf(t) + 4, 11 * devicePixelRatio);
      }
    }
    g.fillStyle = '#fb923c'; g.fillRect(xOf(st.cuePoint), 0, 2, h);
    st.hotCues.forEach((t, i) => { if (t !== null) { g.fillStyle = CUE_COLORS[i]; g.fillRect(xOf(t), 0, 3, h); } });
    g.shadowColor = 'rgba(255,255,255,.8)'; g.shadowBlur = 6 * devicePixelRatio;
    g.fillStyle = '#fff'; g.fillRect(w / 2 - devicePixelRatio / 2, 0, 1.5 * devicePixelRatio, h);
    g.shadowBlur = 0;
  });
  const release = () => { drag.current = null; engine.scratchEnd(deck); };
  return (
    <div className={`deck-${deck} flex min-h-0 flex-1 items-stretch gap-1`}>
      <span className={`flex w-6 items-center justify-center text-lg font-black ${deck === 'a' ? 'text-deck-a' : 'text-deck-b'}`}>{deck.toUpperCase()}</span>
      <div className="relative min-h-0 min-w-0 flex-1">
      <canvas ref={ref} className="absolute inset-0 h-full w-full cursor-ew-resize touch-none rounded-md bg-[#050507]"
        onPointerDown={(e) => { e.currentTarget.setPointerCapture(e.pointerId); drag.current = e.clientX; engine.scratchStart(deck); }}
        onPointerMove={(e) => {
          if (drag.current === null) return;
          engine.scratchMove(deck, (-(e.clientX - drag.current) / e.currentTarget.clientWidth) * span());
          drag.current = e.clientX;
        }}
        onPointerUp={release} onPointerCancel={release} />
      </div>
      <div className="grid w-44 grid-cols-6 content-center gap-0.5" title="Korekta siatki rytmu">
        <Btn control={`${deck}.gridLeft`} className="col-span-2 !px-1">◀ GRID</Btn>
        <Btn control={`${deck}.beatOne`} className="col-span-2 !px-1">BEAT 1</Btn>
        <Btn control={`${deck}.gridRight`} className="col-span-2 !px-1">GRID ▶</Btn>
        <Btn control={`${deck}.tap`} className="col-span-6 !py-0.5">TAP BPM</Btn>
      </div>
    </div>
  );
}

export const BeatgridWaveform = memo(function BeatgridWaveform() {
  useEngine();
  return (
    <section className="panel flex min-h-0 flex-col gap-1 p-1">
      <Lane deck="a" />
      <Lane deck="b" />
    </section>
  );
});
