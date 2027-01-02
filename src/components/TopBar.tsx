import { memo, useSyncExternalStore } from 'react';
import { usePrefs, useMidi } from './hooks';
import { prefs } from '../library/prefs';
import { RecButton } from './RecButton';
import { AutomixButton } from './AutomixButton';
import { useUpdates } from './updates';
import { useTools } from '../library/tools';
import { APP_NAME } from '../config/appInfo';
import { midi } from '../midi/MidiManager';
import { outputs } from '../audio/outputController';

export type SettingsTab = 'Audio / Wyjścia' | 'Klawiatura' | 'MIDI' | 'Odtwarzanie' | 'Automix' | 'Nagrywanie' | 'Biblioteka / Dane' | 'Pamięć i Cache' | 'Źródła zewnętrzne' | 'Aktualizacje' | 'O aplikacji / Licencje';
interface Props { learn: boolean; toggleLearn: () => void; openSettings: (tab: SettingsTab) => void }

const Dot = ({ color }: { color: string }) => <span className={`h-1.5 w-1.5 shrink-0 rounded-full ${color}`} />;
const pill = 'flex h-6 items-center gap-1.5 rounded-full border border-subtle bg-surface px-2.5 text-xs whitespace-nowrap text-zinc-400 hover:border-line';

/** Czy odsłuch (Cue) ma osobne wyjście od Mastera. */
function AudioPill({ open }: { open: () => void }) {
  const status = useSyncExternalStore(outputs.subscribe, () => outputs.summary());
  return (
    <button className={pill} onClick={open} title="Audio / Wyjścia">
      <Dot color={status === 'dual' ? 'bg-ok' : 'bg-zinc-600'} />{status === 'dual' ? 'Master + Cue' : 'Tylko Master'}
    </button>
  );
}

export const TopBar = memo(function TopBar({ learn, toggleLearn, openSettings }: Props) {
  useMidi();
  const { loadLock: locked, autoGain } = usePrefs();
  const { ytdlp, app } = useUpdates();
  const busy = ['checking', 'downloading', 'verifying'].includes(ytdlp.phase);
  const tools = useTools();
  const online = !!tools?.online && tools.tools['yt-dlp'].state === 'ready';
  const newVersion = ['available', 'downloading', 'downloaded'].includes(app.phase);
  return (
    <header className="flex h-8 min-w-0 items-center gap-2">
      <img src="./assets/deckyt-logo.png" alt="" className="h-5 w-5" />
      <h1 className="mr-1 text-[0.95rem] font-extrabold tracking-wide">{APP_NAME}</h1>
      {learn ? (
        <span className="truncate text-xs text-deck-b">{midi.learning ? `Porusz kontrolką na kontrolerze → ${midi.learning}` : 'Kliknij kontrolkę w programie (Esc = koniec)'}</span>
      ) : (
        <>
          <button className={`${pill} min-w-0`} onClick={() => openSettings('MIDI')} title={midi.devices.join(', ') || 'MIDI: brak kontrolera'}>
            <Dot color={midi.devices.length ? 'bg-ok' : 'bg-zinc-600'} /><span className="max-w-44 truncate">{midi.devices.join(', ') || 'MIDI'}</span>
          </button>
          <AudioPill open={() => openSettings('Audio / Wyjścia')} />
          <button className={`${pill} relative overflow-hidden`} onClick={() => openSettings(online ? 'Aktualizacje' : 'Źródła zewnętrzne')} title={online ? ytdlp.message : 'Źródła zewnętrzne: nieskonfigurowane (pliki z dysku działają)'}>
            <Dot color={!online ? 'bg-zinc-600' : ytdlp.phase === 'error' ? 'bg-warn' : busy ? 'bg-amber' : 'bg-ok'} />{online ? 'yt-dlp' : 'Tylko pliki'}
            {online && <span className="tabular-nums text-zinc-500">{tools.tools['yt-dlp'].version}</span>}
            {online && tools.tools.deno.state !== 'ready' && <span className="text-amber">brak Deno</span>}
            {busy && <span className={`absolute bottom-0 left-0 h-0.5 bg-ok ${ytdlp.indeterminate ? 'indeterminate w-1/3' : ''}`} style={ytdlp.indeterminate ? undefined : { width: `${ytdlp.progress}%` }} />}
          </button>
        </>
      )}
      <nav className="ml-auto flex shrink-0 gap-1 whitespace-nowrap">
        <RecButton />
        <button className={`btn ${autoGain ? 'btn-on' : ''}`} aria-pressed={autoGain} title="Wyrównywanie głośności utworów"
          onClick={(e) => { e.currentTarget.blur(); prefs.set({ autoGain: !autoGain }); }}>Auto-Gain</button>
        <button className={`btn ${locked ? 'btn-on' : ''}`} aria-pressed={locked} title="Chroń grający deck przed załadowaniem nowego utworu"
          onClick={(e) => { e.currentTarget.blur(); prefs.set({ loadLock: !locked }); }}>{locked ? '🔒' : '🔓'} Load Lock</button>
        <AutomixButton />
        <button className={`btn ${learn ? 'btn-on' : ''}`} onClick={toggleLearn}>MIDI Learn</button>
        <button className="btn" onClick={() => openSettings('Audio / Wyjścia')}>⚙ Ustawienia</button>
        {newVersion && <button className="btn btn-on" onClick={() => openSettings('Aktualizacje')}>⬆ {app.version ?? 'Aktualizacja'}</button>}
      </nav>
    </header>
  );
});
