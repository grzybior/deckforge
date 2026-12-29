import { useRef, useState, type DragEvent, type PointerEvent as PE } from 'react';
import { engine, type DeckId } from '../audio/AudioEngine';
import { dispatch } from '../actions';
import { Btn, Fader, Knob } from './controls';
import { FX_NAMES, FX_VARIANTS, ROLL_LABELS } from '../audio/effects';
import { OverviewWave } from './Waveform';
import { KeyBadge } from './KeyBadge';
import { fmtTime, useEngine, useRaf } from './hooks';

function JogWheel({ deck }: { deck: DeckId }) {
  const platter = useRef<HTMLDivElement>(null);
  const drag = useRef<{ angle: number; scratch: boolean } | null>(null);
  useRaf(() => { platter.current!.style.transform = `rotate(${(engine.position(deck) / 1.8) * 360}deg)`; });
  const angle = (e: PE<HTMLElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    const x = e.clientX - r.left - r.width / 2, y = e.clientY - r.top - r.height / 2;
    return { a: Math.atan2(y, x) / (2 * Math.PI), radius: Math.hypot(x, y) / (r.width / 2) };
  };
  const end = () => { if (drag.current?.scratch) engine.scratchEnd(deck); drag.current = null; };
  return (
    <div data-midi={`${deck}.jog`} className="relative aspect-square h-full touch-none rounded-full border-4 border-zinc-700 bg-zinc-900"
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
      <div ref={platter} className="pointer-events-none absolute inset-[12%] rounded-full border border-zinc-600 bg-gradient-to-br from-zinc-800 to-black">
        <div className="mx-auto mt-1 h-1/3 w-1 rounded bg-cyan-400" />
      </div>
    </div>
  );
}

export function DeckView({ deck, onDropFile, onDropSample }: { deck: DeckId; onDropFile: (deck: DeckId, file: File) => void; onDropSample: (slot: number, file: File) => void }) {
  useEngine();
  const st = engine.decks[deck];
  const [over, setOver] = useState(false);
  const time = useRef<HTMLSpanElement>(null);
  useRaf(() => {
    const p = engine.position(deck);
    time.current!.textContent = `${fmtTime(p)}  −${fmtTime(Math.max(0, st.duration - p))}`;
  });
  const bpm = engine.currentBpm(deck);
  const percent = st.pitch * st.pitchRange;
  const drop = (e: DragEvent) => {
    e.preventDefault();
    setOver(false);
    const file = e.dataTransfer.files[0];
    if (file) onDropFile(deck, file);
  };

  return (
    <section onDragOver={(e) => { e.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)} onDrop={drop}
      className={`flex min-h-0 min-w-0 flex-col gap-1.5 rounded-lg border bg-zinc-950 p-2 ${over ? 'border-cyan-400' : 'border-zinc-800'}`}>
      <header className="flex items-center gap-3">
        <span className={`text-2xl font-black ${deck === 'a' ? 'text-cyan-400' : 'text-fuchsia-400'}`}>{deck.toUpperCase()}</span>
        <div className="min-w-0 flex-1">
          <div className="truncate font-semibold">{st.loading ? 'Ładowanie…' : st.title || 'Przeciągnij plik lub wybierz z listy'}</div>
          <div className="truncate text-xs text-zinc-400">{st.artist || '\u00a0'}</div>
        </div>
        <div className="text-right">
          <div className="flex items-center justify-end gap-1">
            <Btn control={`${deck}.bpmHalf`} className="!px-1">÷2</Btn>
            <input key={`${st.key}:${bpm?.toFixed(2)}`} defaultValue={bpm ? bpm.toFixed(1) : ''} placeholder="—" aria-label={`BPM deck ${deck}`} inputMode="decimal"
              title="Wpisz dokładne tempo i naciśnij Enter" disabled={!st.loaded}
              className="w-16 rounded border border-transparent bg-transparent text-right text-xl font-bold tabular-nums select-text hover:border-zinc-700 focus:border-cyan-500"
              onKeyDown={(e) => {
                if (e.key === 'Escape') { e.currentTarget.value = bpm?.toFixed(1) ?? ''; e.currentTarget.blur(); }
                if (e.key !== 'Enter') return;
                const value = Number(e.currentTarget.value.replace(',', '.'));
                // pole pokazuje tempo z pitchem, zapisujemy tempo utworu
                engine.setBpm(deck, value / (1 + (st.pitch * st.pitchRange) / 100));
                e.currentTarget.blur();
              }} />
            <span className="text-xs text-zinc-500" title={st.bpmLocked ? 'BPM poprawione ręcznie' : ''}>{st.bpmLocked ? '🔒' : 'BPM'}</span>
            <Btn control={`${deck}.bpmDouble`} className="!px-1">x2</Btn>
          </div>
          <div className="flex items-center justify-end gap-1 text-xs text-zinc-400">{st.musicalKey?.name}<KeyBadge value={st.musicalKey} /></div>
        </div>
        <span ref={time} className="w-28 text-right text-sm whitespace-pre tabular-nums" />
      </header>
      <div className="h-8 shrink-0"><OverviewWave deck={deck} /></div>

      <div className="flex min-h-0 flex-1 items-center justify-between gap-2">
        <div className="flex flex-col gap-1">
          <Btn control={`${deck}.scratchMode`} active={st.scratchMode}>SCRATCH</Btn>
          <Btn control={`${deck}.tap`}>TAP</Btn>
          <Btn control={`${deck}.sync`} active={st.synced}>SYNC</Btn>
          <Btn control={`${deck}.keyLock`} active={st.keyLock}>KEY LOCK</Btn>
        </div>
        <div className="flex h-full max-h-56 min-h-0 justify-center"><JogWheel deck={deck} /></div>
        <div className="flex h-full flex-col items-center gap-1">
          <Btn control={`${deck}.pitchRange`}>±{st.pitchRange}%</Btn>
          <Fader control={`${deck}.pitch`} value={(st.pitch + 1) / 2} reset={0.5} className="min-h-0 w-7 flex-1" />
          <span className="text-xs tabular-nums">{percent >= 0 ? '+' : ''}{percent.toFixed(2)}%</span>
          <div className="flex gap-1">
            <Btn control={`${deck}.bendDown`} hold>−</Btn>
            <Btn control={`${deck}.bendUp`} hold>+</Btn>
          </div>
        </div>
      </div>

      <div className="flex items-center gap-2">
        <Btn control={`${deck}.cue`} hold className="h-10 w-20 !border-orange-500 !text-sm">CUE</Btn>
        <Btn control={`${deck}.play`} active={st.playing} className="h-10 w-20 !border-emerald-500 !text-sm">{st.playing ? '❚❚' : '▶'}</Btn>
        <div className="grid flex-1 grid-cols-4 gap-1">
          {st.hotCues.map((t, i) => (
            <button key={i} data-midi={`${deck}.hotcue${i + 1}`} title="Shift / prawy przycisk = usuń"
              className={`btn h-10 ${t !== null ? 'btn-on' : ''}`}
              onClick={(e) => (e.shiftKey ? engine.hotCue(deck, i, true) : dispatch(`${deck}.hotcue${i + 1}`, {}))}
              onContextMenu={(e) => { e.preventDefault(); engine.hotCue(deck, i, true); }}>
              {i + 1} {t !== null ? fmtTime(t) : ''}
            </button>
          ))}
        </div>
      </div>
      <div className="flex gap-1">
        <span className="self-center text-[0.65rem] text-zinc-500">LOOP</span>
        {[1, 2, 4, 8, 16].map((n) => <Btn key={n} control={`${deck}.loop${n}`} active={st.loop?.beats === n} className="flex-1">{n}</Btn>)}
        <Btn control={`${deck}.loopIn`} active={st.loopIn !== null}>IN</Btn>
        <Btn control={`${deck}.loopOut`} active={!!st.loop && st.loop.beats === null}>OUT</Btn>
        <Btn control={`${deck}.loopExit`}>EXIT</Btn>
        <Btn control={`${deck}.saveLoop`}>💾</Btn>
        {st.savedLoops.map((l, i) => (
          <button key={`${l.start}-${l.end}`} className="btn !px-1" title="Zapisana pętla. Prawy przycisk = usuń"
            onClick={() => engine.recallLoop(deck, i)} onContextMenu={(e) => { e.preventDefault(); engine.removeLoop(deck, i); }}>L{i + 1}</button>
        ))}
      </div>
      <div className="flex items-center gap-1">
        <span className="text-[0.65rem] text-zinc-500">FX</span>
        {FX_NAMES.map((name, i) => (
          <button key={name} data-midi={`${deck}.fx${i + 1}`} title="Prawy przycisk = wariant" className={`btn !px-1.5 ${st.fx.slots[i] ? 'btn-on' : ''}`}
            onClick={() => dispatch(`${deck}.fx${i + 1}`, {})} onContextMenu={(e) => { e.preventDefault(); engine.cycleFx(deck, i); }}>
            {name} <span className="text-[0.55rem] opacity-70">{FX_VARIANTS[i][st.fx.variant[i]]}</span>
          </button>
        ))}
        <button data-midi={`${deck}.fx4`} title="Trzymaj. Prawy przycisk = długość" className={`btn !px-1.5 ${st.fx.roll ? 'btn-on' : ''}`}
          onPointerDown={(e) => { if (e.button === 0) { e.currentTarget.setPointerCapture(e.pointerId); dispatch(`${deck}.fx4`, { pressed: true }); } }}
          onPointerUp={() => dispatch(`${deck}.fx4`, { pressed: false })} onPointerCancel={() => dispatch(`${deck}.fx4`, { pressed: false })}
          onContextMenu={(e) => { e.preventDefault(); engine.cycleFx(deck, 3); }}>
          Roll <span className="text-[0.55rem] opacity-70">{ROLL_LABELS[st.fx.variant[3]]}</span>
        </button>
        <Btn control={`${deck}.fxOn`} active={st.fx.on} className="!px-1.5">ON</Btn>
        <Knob control={`${deck}.fxAmount`} value={st.fx.amount} label="Mix" reset={0.6} />
        <div className="grid min-w-0 flex-1 grid-cols-4 gap-1">
          {st.samples.map((name, i) => (
            <button key={i} data-midi={`${deck}.sampler${i + 1}`} title={`${name} — upuść plik, aby podmienić; prawy przycisk przywraca wbudowany`}
              className={`btn truncate !px-1 ${st.samplePlaying[i] ? 'btn-on' : ''}`}
              onClick={() => dispatch(`${deck}.sampler${i + 1}`, {})}
              onContextMenu={(e) => { e.preventDefault(); engine.clearSample(deck, i); }}
              onDrop={(e) => { e.preventDefault(); e.stopPropagation(); setOver(false); const f = e.dataTransfer.files[0]; if (f) onDropSample(i, f); }}>
              {name}
            </button>
          ))}
        </div>
      </div>
    </section>
  );
}
