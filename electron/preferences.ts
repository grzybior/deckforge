// Czyszczenie ustawień przed zapisem do preferences.json.
import type { Preferences } from '../shared/types';

const range = (v: unknown, lo: number, hi: number, fallback: number) =>
  typeof v === 'number' && Number.isFinite(v) ? Math.max(lo, Math.min(hi, v)) : fallback;

export function sanitizePreferences(p: Partial<Preferences>): Preferences {
  return {
    loadLock: p.loadLock !== false,
    autoGain: p.autoGain !== false,
    autoCue: p.autoCue === 'off' || p.autoCue === 'beat' ? p.autoCue : 'silence',
    keyLockQuality: p.keyLockQuality === 'eco' || p.keyLockQuality === 'high' ? p.keyLockQuality : 'normal',
    recordFormat: p.recordFormat === 'wav' ? 'wav' : 'mp3',
    automix: {
      duration: range(p.automix?.duration, 2, 12, 6),
      lead: range(p.automix?.lead, 5, 60, 15),
      autoSync: p.automix?.autoSync === true,
      loopList: p.automix?.loopList === true,
    },
  };
}
