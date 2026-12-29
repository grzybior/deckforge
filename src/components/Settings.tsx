import { useState } from 'react';
import { midi } from '../midi/MidiManager';
import { AudioRoutingPanel } from './AudioRoutingPanel';
import { KeyboardSettingsPanel } from './KeyboardSettingsPanel';
import { UpdatePanel } from './UpdatePanel';
import { useMidi } from './hooks';

const TABS = ['Audio / Wyjścia', 'Klawiatura', 'MIDI', 'Aktualizacje'] as const;

export function Settings({ onClose }: { onClose: () => void }) {
  useMidi();
  const [tab, setTab] = useState<(typeof TABS)[number]>('Audio / Wyjścia');
  return (
    <div className="fixed inset-0 z-20 flex items-center justify-center bg-black/70" onClick={onClose}>
      <div className={`${tab === 'Klawiatura' ? 'w-[58rem]' : 'w-[36rem]'} max-h-[90vh] space-y-3 overflow-y-auto rounded-lg border border-zinc-700 bg-zinc-900 p-4 text-sm`} onClick={(e) => e.stopPropagation()}>
        <div className="flex gap-1">
          {TABS.map((t) => <button key={t} className={`btn ${tab === t ? 'btn-on' : ''}`} onClick={() => setTab(t)}>{t}</button>)}
          <button className="btn ml-auto" onClick={onClose}>Zamknij</button>
        </div>
        {tab === 'Audio / Wyjścia' && <AudioRoutingPanel />}
        {tab === 'Klawiatura' && <KeyboardSettingsPanel />}
        {tab === 'Aktualizacje' && <UpdatePanel />}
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
