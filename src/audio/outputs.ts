// Czysta logika wyboru urządzeń: co zostało zapisane vs. co jest teraz podłączone.
import type { OutputSettings } from '../../shared/types';

export interface OutputDevice { deviceId: string; label: string }
export const DEFAULT_OUTPUT: OutputSettings = { masterSink: '', masterLabel: '', cueSink: 'off', cueLabel: '', cueChannels: 'auto' };

function find(devices: OutputDevice[], id: string, label: string) {
  return devices.find((d) => d.deviceId === id) ?? (label ? devices.find((d) => d.label === label) : undefined);
}

/**
 * Zwraca konfigurację do użycia teraz. Odłączony Master -> urządzenie domyślne.
 * Odłączone słuchawki -> wyłączone (przełączenie na domyślne puściłoby odsłuch na głośniki).
 */
export function resolveOutputs(wanted: OutputSettings, devices: OutputDevice[]): { active: OutputSettings; missing: string[] } {
  const active = { ...wanted };
  const missing: string[] = [];
  if (wanted.masterSink) {
    const d = find(devices, wanted.masterSink, wanted.masterLabel);
    if (d) active.masterSink = d.deviceId;
    else { active.masterSink = ''; missing.push(`Master: ${wanted.masterLabel || 'urządzenie'} odłączone - używam domyślnego`); }
  }
  if (wanted.cueSink && wanted.cueSink !== 'off') {
    const d = find(devices, wanted.cueSink, wanted.cueLabel);
    if (d) active.cueSink = d.deviceId;
    else { active.cueSink = 'off'; missing.push(`Słuchawki: ${wanted.cueLabel || 'urządzenie'} odłączone - odsłuch wyłączony`); }
  }
  return { active, missing };
}

export async function listOutputs(): Promise<OutputDevice[]> {
  const all = await navigator.mediaDevices.enumerateDevices();
  return all
    .filter((d) => d.kind === 'audiooutput' && d.deviceId !== 'default' && d.deviceId !== 'communications')
    .map((d, i) => ({ deviceId: d.deviceId, label: d.label || `Wyjście ${i + 1}` }));
}
