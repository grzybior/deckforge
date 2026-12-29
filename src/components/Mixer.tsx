import { useRef } from 'react';
import { engine, DECKS, type DeckId } from '../audio/AudioEngine';
import { Btn, Fader, Knob } from './controls';
import { useEngine, useRaf } from './hooks';

function Vu({ source }: { source: DeckId | 'master' }) {
  const bar = useRef<HTMLDivElement>(null);
  const level = useRef(0);
  useRaf(() => {
    level.current = Math.max(engine.level(source), level.current - 0.02);
    bar.current!.style.clipPath = `inset(${(1 - level.current) * 100}% 0 0 0)`;
  });
  return (
    <div className="relative w-2 self-stretch overflow-hidden rounded bg-zinc-900">
      <div ref={bar} className="absolute inset-0 bg-gradient-to-t from-emerald-500 via-yellow-400 via-75% to-red-500" />
    </div>
  );
}

function Channel({ deck }: { deck: DeckId }) {
  const c = engine.mix.channels[deck];
  return (
    <div className="flex min-h-0 flex-col items-center gap-1">
      <Knob control={`mixer.${deck}.trim`} value={c.trim} label="Trim" />
      {(['high', 'mid', 'low'] as const).map((b) => (
        <div key={b} className="flex items-center gap-1">
          <Knob control={`mixer.${deck}.${b}`} value={c[b]} label={b === 'high' ? 'Hi' : b} />
          <Btn control={`mixer.${deck}.kill_${b}`} active={c.kill[b]} className="!px-1 !text-[0.6rem]">KILL</Btn>
        </div>
      ))}
      <Knob control={`mixer.${deck}.filter`} value={c.filter} label="LPF · HPF" />
      <Btn control={`mixer.${deck}.pfl`} active={c.pfl}>🎧 CUE {deck.toUpperCase()}</Btn>
      <div className="flex min-h-12 flex-1 gap-2">
        <Vu source={deck} />
        <Fader control={`mixer.${deck}.fader`} value={c.fader} reset={1} className="w-8" />
      </div>
    </div>
  );
}

export function Mixer() {
  useEngine();
  const m = engine.mix;
  return (
    <section className="flex min-h-0 flex-col gap-1.5 rounded-lg border border-zinc-800 bg-zinc-950 p-2">
      <div className="flex min-h-0 flex-1 justify-between gap-2">
        <Channel deck={DECKS[0]} />
        <div className="flex min-h-0 flex-col items-center gap-1">
          <Knob control="mixer.master" value={m.master} label="Master" reset={0.8} />
          <Knob control="mixer.cueMix" value={m.cueMix} label="Cue/Mst" reset={0} />
          <Knob control="mixer.hpVol" value={m.hpVol} label="Phones" reset={0.8} />
          <Knob control="mixer.resonance" value={m.resonance} label="Filtr Q" reset={0.25} />
          <div className="flex min-h-0 flex-1"><Vu source="master" /></div>
        </div>
        <Channel deck={DECKS[1]} />
      </div>
      <Fader control="mixer.crossfader" value={m.crossfader} vertical={false} reset={0.5} className="h-8 shrink-0" />
      <div className="flex justify-center gap-1">
        {(['smooth', 'sharp'] as const).map((k) => (
          <button key={k} className={`btn ${m.curve === k ? 'btn-on' : ''}`} onClick={() => engine.updateMix((x) => { x.curve = k; })}>{k.toUpperCase()}</button>
        ))}
      </div>
    </section>
  );
}
