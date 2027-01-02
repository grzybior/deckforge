import { useEffect, useState } from 'react';
import { prefs } from '../library/prefs';
import { usePrefs } from './hooks';
import type { AutomixSettings, RecordFormat } from '../../shared/types';

const Check = ({ label, value, set }: { label: string; value: boolean; set: (v: boolean) => void }) => (
  <label className="flex items-center gap-2"><input type="checkbox" checked={value} onChange={(e) => set(e.target.checked)} /> {label}</label>
);

export function AutomixSettingsPanel() {
  const { automix } = usePrefs();
  const set = (patch: Partial<AutomixSettings>) => prefs.set({ automix: { ...prefs.values.automix, ...patch } });
  const slider = (label: string, key: 'duration' | 'lead', min: number, max: number) => (
    <label className="flex items-center gap-2">
      <span className="w-44">{label}</span>
      <input type="range" min={min} max={max} value={automix[key]} onChange={(e) => set({ [key]: Number(e.target.value) })} className="flex-1" />
      <span className="w-10 text-right tabular-nums">{automix[key]} s</span>
    </label>
  );
  return (
    <div className="space-y-3 text-xs">
      {slider('Czas przejścia', 'duration', 2, 12)}
      {slider('Początek przed końcem', 'lead', 5, 60)}
      <label className="flex items-center gap-2">Kolejność
        <select className="btn" value={automix.order} onChange={(e) => set({ order: e.target.value as AutomixSettings['order'] })}>
          <option value="list">Po kolei</option>
          <option value="harmonic">Smart Harmonic (Camelot + BPM)</option>
        </select>
        Tolerancja BPM
        <select className="btn" value={automix.bpmTolerance} onChange={(e) => set({ bpmTolerance: Number(e.target.value) as 6 | 10 })}>
          <option value={6}>±6%</option>
          <option value={10}>±10%</option>
        </select>
      </label>
      <Check label="Auto-Sync: zrównaj tempo i fazę beatów na czas przejścia" value={automix.autoSync} set={(autoSync) => set({ autoSync })} />
      <label className="flex items-center gap-2">Po przejściu wróć do oryginalnego tempa, gdy różnica do
        <select className="btn" value={automix.returnLimit} onChange={(e) => set({ returnLimit: Number(e.target.value) })}>
          {[0, 6, 8, 10, 16].map((v) => <option key={v} value={v}>{v ? `${v}%` : 'nigdy'}</option>)}
        </select>
      </label>
      <Check label="Bass Swap: płynnie zamień bas między deckami (EQ Low)" value={automix.bassSwap} set={(bassSwap) => set({ bassSwap })} />
      <Check label="Zapętlaj listę, gdy wszystko zagrane" value={automix.loopList} set={(loopList) => set({ loopList })} />
    </div>
  );
}

export function RecordingSettingsPanel() {
  const { recordFormat } = usePrefs();
  const [dir, setDir] = useState('');
  useEffect(() => void window.dj.recordDir().then(setDir), []);
  return (
    <div className="space-y-3 text-xs">
      <div className="flex items-center gap-2">
        <span className="min-w-0 flex-1 break-all">Folder: {dir}</span>
        <button className="btn" onClick={() => void window.dj.pickRecordDir().then(setDir)}>Zmień…</button>
      </div>
      <label className="flex items-center gap-2">Format
        <select className="btn" value={recordFormat} onChange={(e) => prefs.set({ recordFormat: e.target.value as RecordFormat })}>
          <option value="mp3">MP3 320 kbps (wymaga FFmpeg)</option>
          <option value="wav">WAV (ok. 650 MB na godzinę)</option>
        </select>
      </label>
      <p className="text-zinc-400">Nagrywany jest dźwięk Master (z pokrętłem Master), bez słuchawek. Zapis trwa w WAV; MP3 powstaje po zatrzymaniu, jeśli jest FFmpeg.</p>
    </div>
  );
}
