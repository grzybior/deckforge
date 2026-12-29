import { memo, useRef } from 'react';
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
    <div className="well relative w-1.5 self-stretch overflow-hidden rounded">
      <div ref={bar} className="absolute inset-0 bg-gradient-to-t from-ok via-deck-b via-70% to-warn" />
    </div>
  );
}

function Channel({ deck, mirrored }: { deck: DeckId; mirrored?: boolean }) {
  const c = () => engine.mix.channels[deck];
  const state = c();
  return (
    <div className={`deck-${deck} flex min-h-0 gap-1.5 ${mirrored ? 'flex-row-reverse' : ''}`}>
      <div className="flex flex-col items-center justify-between gap-0.5">
        <Knob control={`mixer.${deck}.trim`} read={() => c().trim} label="Trim" />
        {(['high', 'mid', 'low'] as const).map((b) => (
          <div key={b} className={`flex items-center gap-1 ${mirrored ? 'flex-row-reverse' : ''}`}>
            <Knob control={`mixer.${deck}.${b}`} read={() => c()[b]} label={b === 'high' ? 'Hi' : b} />
            <Btn control={`mixer.${deck}.kill_${b}`} active={state.kill[b]} className="!px-1 !py-0.5 !text-[0.55rem]">KILL</Btn>
          </div>
        ))}
        <Knob control={`mixer.${deck}.filter`} read={() => c().filter} label="Filtr" />
      </div>
      <div className="flex w-9 flex-col items-center gap-1">
        <Btn control={`mixer.${deck}.pfl`} active={state.pfl} className="w-full !px-0">🎧{deck.toUpperCase()}</Btn>
        <div className="flex min-h-0 flex-1 justify-center gap-1">
          <Vu source={deck} />
          <Fader control={`mixer.${deck}.fader`} read={() => c().fader} reset={1} className="w-6" />
        </div>
      </div>
    </div>
  );
}

export const Mixer = memo(function Mixer() {
  useEngine();
  const m = engine.mix;
  return (
    <section className="panel flex min-h-0 flex-col gap-1 p-1.5">
      <div className="flex min-h-0 flex-1 justify-between gap-1">
        <Channel deck={DECKS[0]} />
        <div className="flex min-h-0 flex-col items-center justify-between gap-0.5">
          <Knob control="mixer.master" read={() => m.master} label="Master" reset={0.8} />
          <Knob control="mixer.cueMix" read={() => m.cueMix} label="Cue/Mst" reset={0} />
          <Knob control="mixer.hpVol" read={() => m.hpVol} label="Phones" reset={0.8} />
          <Knob control="mixer.resonance" read={() => m.resonance} label="Filtr Q" reset={0.25} />
          <div className="flex min-h-4 flex-1"><Vu source="master" /></div>
        </div>
        <Channel deck={DECKS[1]} mirrored />
      </div>
      <div className="flex shrink-0 items-center gap-1">
        {(['smooth', 'sharp'] as const).map((k, i) => (
          <button key={k} style={{ order: i * 2 }} className={`btn !px-1 !text-[0.55rem] ${m.curve === k ? 'btn-on' : ''}`} onClick={() => engine.updateMix((x) => { x.curve = k; })}>{k.toUpperCase()}</button>
        ))}
        <div className="order-1 min-w-0 flex-1"><Fader control="mixer.crossfader" read={() => m.crossfader} vertical={false} reset={0.5} className="h-6 w-full" /></div>
      </div>
    </section>
  );
});
