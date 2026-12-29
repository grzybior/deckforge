import { useCallback, useEffect, useState } from 'react';
import { engine } from '../audio/AudioEngine';
import { listOutputs, type OutputDevice } from '../audio/outputs';
import { outputs } from '../audio/outputController';
import { useEngine } from './hooks';
import type { OutputSettings } from '../../shared/types';

export function AudioRoutingPanel() {
  useEngine();
  const [devices, setDevices] = useState<OutputDevice[]>([]);
  const refresh = useCallback(() => void listOutputs().then(setDevices), []);
  useEffect(() => {
    refresh();
    navigator.mediaDevices.addEventListener('devicechange', refresh);
    return () => navigator.mediaDevices.removeEventListener('devicechange', refresh);
  }, [refresh]);

  const active = engine.output;
  const label = (id: string) => devices.find((d) => d.deviceId === id)?.label ?? '';
  const choose = (patch: Partial<OutputSettings>) => void outputs.choose({ ...outputs.wanted, ...patch });
  const options = devices.map((d) => <option key={d.deviceId} value={d.deviceId}>{d.label}</option>);
  const select = 'min-w-0 flex-1 rounded border border-zinc-700 bg-black p-1.5';
  const status = engine.routing.cue === 'off' ? 'Odsłuch wyłączony'
    : `Odsłuch: ${engine.routing.cue === 'multichannel' ? 'ta sama karta' : 'osobna karta'}, kanały ${engine.routing.cueChannels}`;

  return (
    <div className="space-y-3">
      <label className="block">Master (głośniki)
        <span className="mt-1 flex gap-2">
          <select className={select} value={active.masterSink} onChange={(e) => choose({ masterSink: e.target.value, masterLabel: label(e.target.value) })}>
            <option value="">Domyślne urządzenie Windows</option>{options}
          </select>
          <button type="button" className="btn" onClick={() => void engine.testOutput('master')}>Testuj</button>
        </span>
      </label>
      <label className="block">Słuchawki (Cue / PFL)
        <span className="mt-1 flex gap-2">
          <select className={select} value={active.cueSink} onChange={(e) => choose({ cueSink: e.target.value, cueLabel: label(e.target.value) })}>
            <option value="off">Wyłączone</option>
            <option value="">Domyślne urządzenie Windows</option>{options}
          </select>
          <button type="button" className="btn" onClick={() => void engine.testOutput('cue')}>Testuj</button>
        </span>
      </label>
      <label className="block">Kanały słuchawek
        <select className={`mt-1 w-full ${select}`} value={active.cueChannels} onChange={(e) => choose({ cueChannels: e.target.value as OutputSettings['cueChannels'] })}>
          <option value="auto">Automatycznie (3/4, jeśli karta je ma)</option>
          <option value="3-4">3/4 (gniazdo słuchawkowe kontrolera)</option>
          <option value="1-2">1/2 (zwykła karta lub słuchawki)</option>
        </select>
      </label>
      <p className="text-xs text-zinc-400">{status}. Kanały wyjścia Master: {engine.ctx.destination.maxChannelCount}. Latencja: {(engine.ctx.baseLatency * 1000).toFixed(1)} ms.</p>
      <button className="btn" onClick={() => { refresh(); void outputs.apply(); }}>Odśwież listę urządzeń</button>
    </div>
  );
}
