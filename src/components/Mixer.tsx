import { memo, useRef } from 'react';
import { engine, DECKS, type DeckId } from '../audio/AudioEngine';
import { midi } from '../midi/MidiManager';
import { Btn, Fader, Knob } from './controls';
import { useEngine, useRaf } from './hooks';

/** Jeden słupek diod z łagodnym opadaniem; rysowany poza Reactem. */
function Bar({ source, channel }: { source: DeckId | 'master'; channel: 0 | 1 }) {
  const bar = useRef<HTMLDivElement>(null);
  const level = useRef(0);
  useRaf(() => {
    level.current = Math.max(engine.level(source, channel), level.current - 0.018);
    bar.current!.style.clipPath = `inset(${(1 - level.current) * 100}% 0 0 0)`;
  });
  return (
    <div className="led-meter relative w-[0.3rem] self-stretch">
      <div ref={bar} className="absolute inset-0" />
    </div>
  );
}
const Meter = ({ source }: { source: DeckId | 'master' }) => (
  <div className="flex min-h-0 gap-0.5 self-stretch" title={`Poziom ${source === 'master' ? 'Master' : `deck ${source.toUpperCase()}`}`}>
    <Bar source={source} channel={0} /><Bar source={source} channel={1} />
  </div>
);

function Channel({ deck, mirrored }: { deck: DeckId; mirrored?: boolean }) {
  const c = () => engine.mix.channels[deck];
  const state = c();
  const lowLabel = useRef<HTMLDivElement>(null);
  const filterLabel = useRef<HTMLDivElement>(null);
  // Starlight: jedno pokrętło, tryb Bass albo Filter - podświetlamy to, którego ostatnio dotyczyło
  useRaf(() => {
    const mode = midi.knobMode[deck];
    lowLabel.current!.style.opacity = mode === 'low' ? '1' : '0';
    filterLabel.current!.style.opacity = mode === 'filter' ? '1' : '0';
  });
  const dot = <div className="h-1.5 w-1.5 rounded-full bg-(--accent)" title="Pokrętło kontrolera steruje teraz tym parametrem" />;
  return (
    <div className={`deck-${deck} flex min-h-0 gap-1 ${mirrored ? 'flex-row-reverse' : ''}`}>
      <div className="flex w-[3.4rem] flex-col items-center justify-between">
        <Knob control={`mixer.${deck}.trim`} read={() => c().trim} label="Trim" />
        {(['high', 'mid', 'low'] as const).map((b) => (
          <div key={b} className={`flex items-center gap-1 ${mirrored ? 'flex-row-reverse' : ''}`}>
            {b === 'low' && <div ref={lowLabel} className="opacity-0">{dot}</div>}
            <Knob control={`mixer.${deck}.${b}`} read={() => c()[b]} label={b === 'high' ? 'Hi' : b} />
            <Btn control={`mixer.${deck}.kill_${b}`} active={state.kill[b]} className="!h-3.5 !w-3.5 !rounded-full !p-0 !text-[0.5rem] !leading-none">K</Btn>
          </div>
        ))}
        <div className="flex items-center gap-1">
          <div ref={filterLabel} className="opacity-0">{dot}</div>
          <Knob control={`mixer.${deck}.filter`} read={() => c().filter} label="LPF·HPF" bipolar />
        </div>
      </div>
      <div className="flex w-8 flex-col items-center gap-1">
        <Btn control={`mixer.${deck}.pfl`} active={state.pfl} className="w-full !px-0">🎧</Btn>
        <div className="flex min-h-0 flex-1 justify-center">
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
        <div className="flex min-h-0 flex-col items-center gap-0.5">
          <Knob control="mixer.master" read={() => m.master} label="Master" reset={0.8} />
          <Knob control="mixer.cueMix" read={() => m.cueMix} label="Cue/Mst" reset={0} />
          <Knob control="mixer.hpVol" read={() => m.hpVol} label="Phones" reset={0.8} />
          <Knob control="mixer.resonance" read={() => m.resonance} label="Filtr Q" reset={0.25} />
          <div className="flex min-h-6 flex-1 justify-center gap-2 pt-1">
            <div className="deck-a flex"><Meter source="a" /></div>
            <Meter source="master" />
            <div className="deck-b flex"><Meter source="b" /></div>
          </div>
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
