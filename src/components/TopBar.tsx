import { memo } from 'react';
import { usePrefs, useMidi } from './hooks';
import { prefs } from '../library/prefs';
import { RecButton } from './RecButton';
import { AutomixButton } from './AutomixButton';
import { useUpdates } from './updates';
import { midi } from '../midi/MidiManager';

export type SettingsTab = 'Audio / Wyjścia' | 'Klawiatura' | 'MIDI' | 'Odtwarzanie' | 'Automix' | 'Nagrywanie' | 'Biblioteka / Dane' | 'Pamięć i Cache' | 'Aktualizacje';
interface Props { full: boolean; learn: boolean; toggleFull: () => void; toggleLearn: () => void; openSettings: (tab: SettingsTab) => void }

const ICONS = {
  expand: 'M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5',
  audio: 'M4 14v-2a8 8 0 0 1 16 0v2M4 14h3v6H5a1 1 0 0 1-1-1zM20 14h-3v6h2a1 1 0 0 0 1-1z',
  keys: 'M3 6h18v12H3zM7 10h.01M11 10h.01M15 10h.01M8 14h8',
  gear: 'M4 6h10M18 6h2M4 12h2M10 12h10M4 18h12M20 18h0M14 4v4M6 10v4M16 16v4',
};
function Icon({ name }: { name: keyof typeof ICONS }) {
  return <svg viewBox="0 0 24 24" className="h-3.5 w-3.5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d={ICONS[name]} /></svg>;
}
const Dot = ({ color }: { color: string }) => <span className={`h-1.5 w-1.5 rounded-full ${color}`} />;

export const TopBar = memo(function TopBar({ full, learn, toggleFull, toggleLearn, openSettings }: Props) {
  useMidi();
  const { loadLock: locked, autoGain } = usePrefs();
  const { ytdlp } = useUpdates();
  const busy = ['checking', 'downloading', 'verifying'].includes(ytdlp.phase);
  const button = 'btn flex items-center gap-1.5';
  return (
    <header className="grid grid-cols-[1fr_auto_1fr] items-center gap-3">
      <div className="flex items-center gap-2">
        <img src="./assets/deckyt-logo.png" alt="" className="h-6 w-6" />
        <h1 className="text-[1rem] font-extrabold tracking-wide">deck<span className="text-deck-a">YT</span></h1>
      </div>
      <div className="flex min-w-0 items-center gap-4 text-xs text-zinc-400">
        {learn ? (
          <span className="text-deck-b">{midi.learning ? `Porusz kontrolką na kontrolerze → ${midi.learning}` : 'Kliknij kontrolkę w programie (Esc = koniec)'}</span>
        ) : (
          <>
            <span className="flex max-w-80 items-center gap-1.5 truncate"><Dot color={midi.devices.length ? 'bg-ok' : 'bg-zinc-600'} />{midi.devices.length ? midi.devices.join(', ') : 'MIDI: brak kontrolera'}</span>
            <span className="flex items-center gap-1.5" title={ytdlp.message}><Dot color={ytdlp.phase === 'error' ? 'bg-warn' : busy ? 'bg-deck-b' : 'bg-ok'} />yt-dlp</span>
          </>
        )}
      </div>
      <nav className="flex justify-end gap-1 whitespace-nowrap">
        <RecButton />
        <AutomixButton />
        <button className={`${button} ${locked ? 'btn-on' : ''}`} aria-pressed={locked} title="Chroń grający deck przed załadowaniem nowego utworu"
          onClick={(e) => { e.currentTarget.blur(); prefs.set({ loadLock: !locked }); }}>{locked ? '🔒' : '🔓'} Load Lock</button>
        <button className={`${button} ${autoGain ? 'btn-on' : ''}`} aria-pressed={autoGain} title="Wyrównywanie głośności utworów"
          onClick={(e) => { e.currentTarget.blur(); prefs.set({ autoGain: !autoGain }); }}>Auto-Gain</button>
        <button className={button} title="Powiększ playlistę / pokaż decki (Tab)" onClick={(e) => { e.currentTarget.blur(); toggleFull(); }}><Icon name="expand" /><span className="max-[1700px]:hidden">{full ? 'Pokaż decki' : 'Powiększ playlistę'}</span></button>
        <button className={button} title="Audio / Wyjścia" onClick={() => openSettings('Audio / Wyjścia')}><Icon name="audio" /><span className="max-[1700px]:hidden">Audio / Wyjścia</span></button>
        <button className={button} title="Klawiatura" onClick={() => openSettings('Klawiatura')}><Icon name="keys" /><span className="max-[1700px]:hidden">Klawiatura</span></button>
        <button className={`${button} ${learn ? 'btn-on' : ''}`} onClick={toggleLearn}>MIDI Learn</button>
        <button className={button} onClick={() => openSettings('Aktualizacje')}><Icon name="gear" />Ustawienia</button>
      </nav>
    </header>
  );
});
