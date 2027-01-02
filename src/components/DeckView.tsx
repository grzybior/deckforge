import { memo, useRef, useState, type CSSProperties, type DragEvent } from 'react';
import { JogWheel } from './JogWheel';
import { LOOP_SIZES, PAD_LOOPS, loopId, loopLabel } from '../audio/loops';
import { CUE_COLORS } from './BeatgridWaveform';
import { engine, type DeckId, type PadMode } from '../audio/AudioEngine';
import { dispatch } from '../actions';
import { midi } from '../midi/MidiManager';
import { Btn, Fader, Knob } from './controls';
import { FX_NAMES, FX_VARIANTS, ROLL_LABELS } from '../audio/effects';
import { OverviewWave } from './Waveform';
import { KeyBadge } from './KeyBadge';
import { fmtTime, useEngine, useRaf } from './hooks';
import { dropRow } from '../ui/dragTrack';

const MODES: [PadMode, string, string][] = [
  ['hotcue', 'HOT CUE', 'padModeHotcue'], ['loop', 'LOOP', 'padModeLoop'], ['fx', 'FX', 'padModeFx'], ['sampler', 'SAMPLER', 'padModeSampler'],
];

interface PadProps { deck: DeckId; onDropSample: (deck: DeckId, slot: number, file: File) => void }

/** Cztery pady, jak na kontrolerze: ich rola zależy od wybranego trybu. */
function Pads({ deck, onDropSample }: PadProps) {
  const st = engine.decks[deck];
  const pad = 'btn pad h-full min-w-0 truncate !px-1';
  if (st.padMode === 'hotcue') {
    return <>{st.hotCues.map((t, i) => (
      <button key={i} data-midi={`${deck}.hotcue${i + 1}`} title="Shift / prawy przycisk = usuń"
        className={`${pad} font-mono ${t !== null ? 'btn-on' : ''}`} style={{ '--led': CUE_COLORS[i] } as CSSProperties}
        onClick={(e) => (e.shiftKey ? engine.hotCue(deck, i, true) : dispatch(`${deck}.hotcue${i + 1}`, {}))}
        onContextMenu={(e) => { e.preventDefault(); engine.hotCue(deck, i, true); }}>
        {i + 1} {t !== null ? fmtTime(t) : ''}
      </button>
    ))}</>;
  }
  if (st.padMode === 'loop') {
    return <>{PAD_LOOPS.map((n, i) => (
      <button key={n} data-midi={`${deck}.loopPad${i + 1}`} className={`${pad} font-mono ${st.loop?.beats === n ? 'btn-on' : ''}`}
        onClick={() => engine.autoLoop(deck, n)}>LOOP {loopLabel(n)}</button>
    ))}</>;
  }
  if (st.padMode === 'fx') {
    return <>
      {FX_NAMES.map((name, i) => (
        <button key={name} data-midi={`${deck}.fx${i + 1}`} title="Prawy przycisk = wariant" className={`${pad} ${st.fx.slots[i] ? 'btn-on' : ''}`}
          onClick={() => dispatch(`${deck}.fx${i + 1}`, {})} onContextMenu={(e) => { e.preventDefault(); engine.cycleFx(deck, i); }}>
          {name} <span className="text-[0.6rem] opacity-70">{FX_VARIANTS[i][st.fx.variant[i]]}</span>
        </button>
      ))}
      <button data-midi={`${deck}.fx4`} title="Trzymaj. Prawy przycisk = długość" className={`${pad} ${st.fx.roll ? 'btn-on' : ''}`}
        onPointerDown={(e) => { if (e.button === 0) { e.currentTarget.setPointerCapture(e.pointerId); dispatch(`${deck}.fx4`, { pressed: true }); } }}
        onPointerUp={() => dispatch(`${deck}.fx4`, { pressed: false })} onPointerCancel={() => dispatch(`${deck}.fx4`, { pressed: false })}
        onContextMenu={(e) => { e.preventDefault(); engine.cycleFx(deck, 3); }}>
        Roll <span className="text-[0.6rem] opacity-70">{ROLL_LABELS[st.fx.variant[3]]}</span>
      </button>
    </>;
  }
  return <>{st.samples.map((name, i) => (
    <button key={i} data-midi={`${deck}.sampler${i + 1}`} title={`${name} — upuść plik, aby podmienić; prawy przycisk przywraca wbudowany`}
      className={`${pad} ${st.samplePlaying[i] ? 'btn-on' : ''}`}
      onClick={() => dispatch(`${deck}.sampler${i + 1}`, {})}
      onContextMenu={(e) => { e.preventDefault(); engine.clearSample(deck, i); }}
      onDrop={(e) => { e.preventDefault(); e.stopPropagation(); const f = e.dataTransfer.files[0]; if (f) onDropSample(deck, i, f); }}>
      {name}
    </button>
  ))}</>;
}

/** Jeden komponent dla obu decków: kolor z klasy deck-a / deck-b, deck B to lustrzane odbicie. */
export const DeckView = memo(function DeckView({ deck, onDropFile, onDropSample }: PadProps & { onDropFile: (deck: DeckId, file: File) => void }) {
  useEngine();
  const st = engine.decks[deck];
  const mirrored = deck === 'b';
  const [over, setOver] = useState(false);
  const bpmInput = useRef<HTMLInputElement>(null);
  const percentLabel = useRef<HTMLSpanElement>(null);
  // tempo zmienia się przy ruchu fadera - zapisujemy je prosto do DOM
  const bpmText = () => engine.currentBpm(deck)?.toFixed(1) ?? '';
  useRaf(() => {
    const percent = st.pitch * st.pitchRange;
    const v = `${percent >= 0 ? '+' : ''}${percent.toFixed(2)}%`;
    if (percentLabel.current && percentLabel.current.textContent !== v) percentLabel.current.textContent = v;
    const input = bpmInput.current;
    if (input && document.activeElement !== input && input.value !== bpmText()) input.value = bpmText();
  });
  const drop = (e: DragEvent) => {
    e.preventDefault();
    setOver(false);
    if (dropRow(e, deck)) return;
    const file = e.dataTransfer.files[0];
    if (file) onDropFile(deck, file);
  };
  const flip = mirrored ? 'flex-row-reverse' : '';

  return (
    <section data-deck={deck} onDragOver={(e) => { e.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)} onDrop={drop}
      className={`panel deck-${deck} flex min-h-0 min-w-0 flex-col gap-1 p-1.5 ${over ? '!border-(--accent)' : ''}`}>
      <header className={`flex shrink-0 items-center gap-2 ${flip}`}>
        <span className="text-2xl font-black text-(--accent)">{deck.toUpperCase()}</span>
        <div className={`min-w-0 flex-1 ${mirrored ? 'text-right' : ''}`}>
          <div className="truncate text-sm leading-tight font-semibold">{st.loading ? 'Ładowanie…' : st.title || 'Przeciągnij plik lub wybierz z listy'}</div>
          <div className="truncate text-xs text-zinc-400">{st.artist || '\u00a0'}</div>
        </div>
        <KeyBadge value={st.musicalKey} />
        <div className={`flex items-center gap-1 ${flip}`}>
          <Btn control={`${deck}.bpmHalf`} className="!px-1">÷2</Btn>
          <div className="w-[5.2rem] text-center leading-none">
            <input ref={bpmInput} defaultValue={bpmText()} placeholder="—" aria-label={`BPM deck ${deck}`} inputMode="decimal"
              title="Wpisz dokładne tempo i naciśnij Enter" disabled={!st.loaded}
              className="w-full rounded border border-transparent bg-transparent text-center text-2xl font-bold tabular-nums select-text hover:border-line focus:border-(--accent)"
              onKeyDown={(e) => {
                if (e.key === 'Escape') { e.currentTarget.value = bpmText(); e.currentTarget.blur(); }
                if (e.key !== 'Enter') return;
                const value = Number(e.currentTarget.value.replace(',', '.'));
                // pole pokazuje tempo z pitchem, zapisujemy tempo utworu
                engine.setBpm(deck, value / (1 + (st.pitch * st.pitchRange) / 100));
                e.currentTarget.blur();
              }} />
            <div className="text-[0.6rem] text-zinc-500" title={st.bpmLocked ? 'BPM poprawione ręcznie' : ''}>
              {st.bpmLocked ? '🔒 BPM' : 'BPM'}
              {engine.autoGain && st.autoGainDb !== null && st.loaded && <span className="tabular-nums" title="Korekcja Auto-Gain"> · AG {st.autoGainDb > 0 ? '+' : ''}{st.autoGainDb.toFixed(1)}</span>}
            </div>
          </div>
          <Btn control={`${deck}.bpmDouble`} className="!px-1">×2</Btn>
        </div>
      </header>

      <div className={`flex shrink-0 gap-1 ${flip}`}>
        <Btn control={`${deck}.keyLock`} active={st.keyLock} className="flex-1 !rounded-full">KEY LOCK</Btn>
        <Btn control={`${deck}.quantize`} active={st.quantize} className="btn-sync flex-1 !rounded-full">Q</Btn>
        <Btn control={`${deck}.sync`} active={st.synced} className="btn-sync flex-1 !rounded-full">SYNC</Btn>
        <Btn control={`${deck}.scratchMode`} active={st.scratchMode} className="flex-1 !rounded-full">SCRATCH</Btn>
        <Btn control={`${deck}.tap`} className="flex-1 !rounded-full">TAP</Btn>
      </div>
      <div className="h-7 shrink-0"><OverviewWave deck={deck} /></div>

      <div className={`flex max-h-[9rem] min-h-[5rem] flex-1 items-stretch justify-between gap-2 ${flip}`}>
        <div className="flex w-[9rem] flex-col justify-end gap-1">
          <div className="flex gap-1">
            <Btn control={`${deck}.beatJumpBack`} className="flex-1 !px-1">◀ 4</Btn>
            <Btn control={`${deck}.beatJumpFwd`} className="flex-1 !px-1">4 ▶</Btn>
          </div>
          <Btn control={`${deck}.cue`} hold className="btn-cue h-8 !text-sm">CUE</Btn>
          <Btn control={`${deck}.play`} active={st.playing} className="btn-play h-9 !text-base !text-zinc-100">{st.playing ? '❚❚' : '▶'}</Btn>
        </div>
        <div className="flex min-h-0 min-w-0 justify-center py-0.5"><JogWheel deck={deck} /></div>
        <div className={`flex w-[9rem] justify-end gap-1 ${flip}`}>
          <div className="flex flex-col justify-end gap-1">
            <Btn control={`${deck}.pitchRange`}>±{st.pitchRange}%</Btn>
            <span ref={percentLabel} className="w-[3.6rem] text-center text-[0.65rem] tabular-nums" />
            <div className="flex gap-1">
              <Btn control={`${deck}.bendDown`} hold className="flex-1">−</Btn>
              <Btn control={`${deck}.bendUp`} hold className="flex-1">+</Btn>
            </div>
          </div>
          <Fader control={`${deck}.pitch`} read={() => (st.pitch + 1) / 2} reset={0.5} className="h-full w-7"
            ghost={() => midi.waiting(`${deck}.pitch`)} />
        </div>
      </div>

      <div className="flex shrink-0 items-center gap-1">
        {MODES.map(([mode, label, control]) => <Btn key={mode} control={`${deck}.${control}`} active={st.padMode === mode} className="flex-1 !py-0.5 !text-[0.62rem]">{label}</Btn>)}
        {st.padMode === 'fx' && (
          <>
            <Btn control={`${deck}.fxOn`} active={st.fx.on} className="!px-2 !py-0.5">ON</Btn>
            <div className="-my-1 scale-90" title="Ilość efektu"><Knob control={`${deck}.fxAmount`} read={() => st.fx.amount} label="Mix" reset={0.6} /></div>
          </>
        )}
      </div>
      <div className="grid h-10 shrink-0 grid-cols-4 gap-1"><Pads deck={deck} onDropSample={onDropSample} /></div>

      <div className="flex shrink-0 gap-0.5">
        <Btn control={`${deck}.loopHalve`} className="!px-1">÷2</Btn>
        {LOOP_SIZES.map((n) => <Btn key={n} control={`${deck}.${loopId(n)}`} active={st.loop?.beats === n} className="pad min-w-0 flex-1 !px-0 font-mono">{loopLabel(n)}</Btn>)}
        <Btn control={`${deck}.loopDouble`} className="!px-1">×2</Btn>
        <Btn control={`${deck}.loopIn`} active={st.loopIn !== null} className="!px-1">IN</Btn>
        <Btn control={`${deck}.loopOut`} active={!!st.loop && st.loop.beats === null} className="!px-1">OUT</Btn>
        <Btn control={`${deck}.loopExit`} className="!px-1">EXIT</Btn>
        <Btn control={`${deck}.saveLoop`} className="!px-1">💾</Btn>
        {st.savedLoops.map((l, i) => (
          <button key={`${l.start}-${l.end}`} className="btn !px-1" title="Zapisana pętla. Prawy przycisk = usuń"
            onClick={() => engine.recallLoop(deck, i)} onContextMenu={(e) => { e.preventDefault(); engine.removeLoop(deck, i); }}>L{i + 1}</button>
        ))}
      </div>
    </section>
  );
});
