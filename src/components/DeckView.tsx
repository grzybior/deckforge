import { memo, useRef, useState, type DragEvent } from 'react';
import { JogWheel } from './JogWheel';
import { LOOP_SIZES, loopId, loopLabel } from '../audio/loops';
import { CUE_COLORS } from './BeatgridWaveform';
import { engine, type DeckId } from '../audio/AudioEngine';
import { dispatch } from '../actions';
import { Btn, Fader, Knob } from './controls';
import { FX_NAMES, FX_VARIANTS, ROLL_LABELS } from '../audio/effects';
import { OverviewWave } from './Waveform';
import { KeyBadge } from './KeyBadge';
import { fmtTime, useEngine, useRaf } from './hooks';

export const DeckView = memo(function DeckView({ deck, onDropFile, onDropSample }: { deck: DeckId; onDropFile: (deck: DeckId, file: File) => void; onDropSample: (deck: DeckId, slot: number, file: File) => void }) {
  useEngine();
  const st = engine.decks[deck];
  const [over, setOver] = useState(false);
  const time = useRef<HTMLSpanElement>(null);
  const bpmInput = useRef<HTMLInputElement>(null);
  const percentLabel = useRef<HTMLSpanElement>(null);
  // tempo i czas zmieniają się przy ruchu fadera - zapisujemy je prosto do DOM
  const bpmText = () => engine.currentBpm(deck)?.toFixed(1) ?? '';
  useRaf(() => {
    const p = engine.position(deck);
    const text = (el: HTMLElement | null, v: string) => { if (el && el.textContent !== v) el.textContent = v; };
    text(time.current, `${fmtTime(p)}  −${fmtTime(Math.max(0, st.duration - p))}`);
    const percent = st.pitch * st.pitchRange;
    text(percentLabel.current, `${percent >= 0 ? '+' : ''}${percent.toFixed(2)}%`);
    const input = bpmInput.current;
    if (input && document.activeElement !== input && input.value !== bpmText()) input.value = bpmText();
  });
  const drop = (e: DragEvent) => {
    e.preventDefault();
    setOver(false);
    const file = e.dataTransfer.files[0];
    if (file) onDropFile(deck, file);
  };

  return (
    <section data-deck={deck} onDragOver={(e) => { e.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)} onDrop={drop}
      className={`panel deck-${deck} flex min-h-0 min-w-0 flex-col gap-1 p-1.5 ${over ? '!border-(--accent)' : ''}`}>
      <header className="flex items-center gap-3">
        <span className={`text-2xl font-black text-(--accent)`}>{deck.toUpperCase()}</span>
        <div className="min-w-0 flex-1">
          <div className="truncate font-semibold">{st.loading ? 'Ładowanie…' : st.title || 'Przeciągnij plik lub wybierz z listy'}</div>
          <div className="truncate text-xs text-zinc-400">{st.artist || '\u00a0'}</div>
        </div>
        <div className="text-right">
          <div className="flex items-center justify-end gap-1">
            <Btn control={`${deck}.bpmHalf`} className="!px-1">÷2</Btn>
            <input ref={bpmInput} defaultValue={bpmText()} placeholder="—" aria-label={`BPM deck ${deck}`} inputMode="decimal"
              title="Wpisz dokładne tempo i naciśnij Enter" disabled={!st.loaded}
              className="w-16 rounded border border-transparent bg-transparent text-right text-xl font-bold tabular-nums select-text hover:border-line focus:border-deck-a"
              onKeyDown={(e) => {
                if (e.key === 'Escape') { e.currentTarget.value = bpmText(); e.currentTarget.blur(); }
                if (e.key !== 'Enter') return;
                const value = Number(e.currentTarget.value.replace(',', '.'));
                // pole pokazuje tempo z pitchem, zapisujemy tempo utworu
                engine.setBpm(deck, value / (1 + (st.pitch * st.pitchRange) / 100));
                e.currentTarget.blur();
              }} />
            <span className="text-xs text-zinc-500" title={st.bpmLocked ? 'BPM poprawione ręcznie' : ''}>{st.bpmLocked ? '🔒' : 'BPM'}</span>
            <Btn control={`${deck}.bpmDouble`} className="!px-1">x2</Btn>
            {engine.autoGain && st.autoGainDb !== null && st.loaded && (
              <span className="text-[0.65rem] tabular-nums text-zinc-500" title="Korekcja Auto-Gain">AG {st.autoGainDb > 0 ? '+' : ''}{st.autoGainDb.toFixed(1)}</span>
            )}
          </div>
          <div className="flex items-center justify-end gap-1 text-xs text-zinc-400">{st.musicalKey?.name}<KeyBadge value={st.musicalKey} /></div>
        </div>
        <span ref={time} className="w-28 text-right text-sm whitespace-pre tabular-nums" />
      </header>
      <div className="h-6 shrink-0"><OverviewWave deck={deck} /></div>

      <div className="flex h-36 shrink-0 items-center justify-between gap-2">
        <div className="flex flex-col gap-0.5">
          <Btn control={`${deck}.scratchMode`} active={st.scratchMode}>SCRATCH</Btn>
          <Btn control={`${deck}.tap`}>TAP</Btn>
          <div className="flex gap-0.5">
            <Btn control={`${deck}.sync`} active={st.synced} className="flex-1">SYNC</Btn>
            <Btn control={`${deck}.quantize`} active={st.quantize} className="!px-2">Q</Btn>
          </div>
          <Btn control={`${deck}.keyLock`} active={st.keyLock}>KEY LOCK</Btn>
          <div className="flex gap-0.5">
            <Btn control={`${deck}.beatJumpBack`} className="flex-1 !px-1">◀ 4</Btn>
            <Btn control={`${deck}.beatJumpFwd`} className="flex-1 !px-1">4 ▶</Btn>
          </div>
        </div>
        <div className="flex h-full min-h-0 justify-center"><JogWheel deck={deck} /></div>
        <div className="flex h-full flex-col items-center gap-1">
          <Btn control={`${deck}.pitchRange`}>±{st.pitchRange}%</Btn>
          <Fader control={`${deck}.pitch`} read={() => (st.pitch + 1) / 2} reset={0.5} className="well min-h-0 w-7 flex-1" />
          <span ref={percentLabel} className="text-[0.65rem] tabular-nums" />
          <div className="flex gap-1">
            <Btn control={`${deck}.bendDown`} hold>−</Btn>
            <Btn control={`${deck}.bendUp`} hold>+</Btn>
          </div>
        </div>
      </div>

      <div className="flex items-center gap-2">
        <Btn control={`${deck}.cue`} hold className="btn-cue h-8 w-20 !text-sm">CUE</Btn>
        <Btn control={`${deck}.play`} active={st.playing} className="btn-play h-8 w-20 !text-sm">{st.playing ? '❚❚' : '▶'}</Btn>
        <div className="grid flex-1 grid-cols-4 gap-1">
          {st.hotCues.map((t, i) => (
            <button key={i} data-midi={`${deck}.hotcue${i + 1}`} title="Shift / prawy przycisk = usuń"
              className={`btn pad h-8 font-mono ${t !== null ? 'btn-on' : ''}`} style={{ '--led': CUE_COLORS[i] } as React.CSSProperties}
              onClick={(e) => (e.shiftKey ? engine.hotCue(deck, i, true) : dispatch(`${deck}.hotcue${i + 1}`, {}))}
              onContextMenu={(e) => { e.preventDefault(); engine.hotCue(deck, i, true); }}>
              {i + 1} {t !== null ? fmtTime(t) : ''}
            </button>
          ))}
        </div>
      </div>
      <div className="flex gap-1">
        <span className="self-center text-[0.65rem] text-zinc-500">LOOP</span>
        <Btn control={`${deck}.loopHalve`} className="!px-1">÷2</Btn>
        {LOOP_SIZES.map((n) => <Btn key={n} control={`${deck}.${loopId(n)}`} active={st.loop?.beats === n} className="pad min-w-0 flex-1 !px-0">{loopLabel(n)}</Btn>)}
        <Btn control={`${deck}.loopDouble`} className="!px-1">x2</Btn>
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
          <button key={name} data-midi={`${deck}.fx${i + 1}`} title="Prawy przycisk = wariant" className={`btn pad !px-1.5 ${st.fx.slots[i] ? 'btn-on' : ''}`}
            onClick={() => dispatch(`${deck}.fx${i + 1}`, {})} onContextMenu={(e) => { e.preventDefault(); engine.cycleFx(deck, i); }}>
            {name} <span className="text-[0.55rem] opacity-70">{FX_VARIANTS[i][st.fx.variant[i]]}</span>
          </button>
        ))}
        <button data-midi={`${deck}.fx4`} title="Trzymaj. Prawy przycisk = długość" className={`btn pad !px-1.5 ${st.fx.roll ? 'btn-on' : ''}`}
          onPointerDown={(e) => { if (e.button === 0) { e.currentTarget.setPointerCapture(e.pointerId); dispatch(`${deck}.fx4`, { pressed: true }); } }}
          onPointerUp={() => dispatch(`${deck}.fx4`, { pressed: false })} onPointerCancel={() => dispatch(`${deck}.fx4`, { pressed: false })}
          onContextMenu={(e) => { e.preventDefault(); engine.cycleFx(deck, 3); }}>
          Roll <span className="text-[0.55rem] opacity-70">{ROLL_LABELS[st.fx.variant[3]]}</span>
        </button>
        <Btn control={`${deck}.fxOn`} active={st.fx.on} className="!px-1.5">ON</Btn>
        <Knob control={`${deck}.fxAmount`} read={() => st.fx.amount} label="Mix" reset={0.6} />
        <div className="grid min-w-0 flex-1 grid-cols-4 gap-1">
          {st.samples.map((name, i) => (
            <button key={i} data-midi={`${deck}.sampler${i + 1}`} title={`${name} — upuść plik, aby podmienić; prawy przycisk przywraca wbudowany`}
              className={`btn pad truncate !px-1 ${st.samplePlaying[i] ? 'btn-on' : ''}`}
              onClick={() => dispatch(`${deck}.sampler${i + 1}`, {})}
              onContextMenu={(e) => { e.preventDefault(); engine.clearSample(deck, i); }}
              onDrop={(e) => { e.preventDefault(); e.stopPropagation(); setOver(false); const f = e.dataTransfer.files[0]; if (f) onDropSample(deck, i, f); }}>
              {name}
            </button>
          ))}
        </div>
      </div>
    </section>
  );
});
