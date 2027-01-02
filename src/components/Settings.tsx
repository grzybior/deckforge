import { useState } from 'react';
import { midi } from '../midi/MidiManager';
import { AudioRoutingPanel } from './AudioRoutingPanel';
import { KeyboardSettingsPanel } from './KeyboardSettingsPanel';
import { UpdatePanel } from './UpdatePanel';
import { AutomixSettingsPanel, RecordingSettingsPanel } from './MixSettingsPanels';
import { ExternalToolsPanel } from './ExternalToolsPanel';
import { AboutAndLegalPanel } from './AboutAndLegalPanel';
import { CacheSettingsPanel } from './CacheSettingsPanel';
import { LibrarySettingsPanel, PlaybackSettingsPanel } from './LibrarySettingsPanel';
import { useMidi } from './hooks';

import type { SettingsTab } from './TopBar';

const TABS: SettingsTab[] = ['Audio / Wyjścia', 'Klawiatura', 'MIDI', 'Odtwarzanie', 'Automix', 'Nagrywanie', 'Biblioteka / Dane', 'Pamięć i Cache', 'Źródła zewnętrzne', 'Aktualizacje', 'O aplikacji / Licencje'];

export function Settings({ initial, onClose }: { initial: SettingsTab; onClose: () => void }) {
  useMidi();
  const [tab, setTab] = useState<SettingsTab>(initial);
  return (
    <div className="fixed inset-0 z-20 flex items-center justify-center bg-black/70" onClick={onClose}>
      <div className={`${tab === 'Klawiatura' ? 'w-[58rem]' : 'w-[44rem]'} max-h-[90vh] space-y-3 overflow-y-auto rounded-xl border border-line bg-elevated p-4 shadow-2xl text-sm`} onClick={(e) => e.stopPropagation()}>
        <div className="flex flex-wrap gap-1">
          {TABS.map((t) => <button key={t} className={`btn ${tab === t ? 'btn-on' : ''}`} onClick={() => setTab(t)}>{t}</button>)}
          <button className="btn ml-auto" onClick={onClose}>Zamknij</button>
        </div>
        {tab === 'Audio / Wyjścia' && <AudioRoutingPanel />}
        {tab === 'Klawiatura' && <KeyboardSettingsPanel />}
        {tab === 'Odtwarzanie' && <PlaybackSettingsPanel />}
        {tab === 'Automix' && <AutomixSettingsPanel />}
        {tab === 'Nagrywanie' && <RecordingSettingsPanel />}
        {tab === 'Biblioteka / Dane' && <LibrarySettingsPanel />}
        {tab === 'Pamięć i Cache' && <CacheSettingsPanel />}
        {tab === 'Źródła zewnętrzne' && <ExternalToolsPanel />}
        {tab === 'Aktualizacje' && <UpdatePanel />}
        {tab === 'O aplikacji / Licencje' && <AboutAndLegalPanel />}
        {tab === 'MIDI' && (
          <div className="space-y-2">
            {midi.devices.length ? midi.devices.map((d) => <p key={d} className="text-xs">● {d} — {midi.describe(d)}</p>) : <p className="text-xs text-zinc-400">Brak podłączonych urządzeń.</p>}
            <p className="text-xs text-zinc-500">Ostatni komunikat: {midi.lastMessage || '—'}</p>
            <label className="flex items-center gap-2 text-xs"><input type="checkbox" checked={midi.invertTempo} onChange={(e) => midi.setInvertTempo(e.target.checked)} /> Odwróć fader tempa kontrolera</label>
            <button className="btn" onClick={() => void midi.clearUser()}>Usuń własne mapowania</button>
          </div>
        )}
      </div>
    </div>
  );
}
