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
    cacheLimitGb: p.cacheLimitGb === 0 || p.cacheLimitGb === 2 || p.cacheLimitGb === 10 ? p.cacheLimitGb : 5,
    cacheProtectPlaylist: p.cacheProtectPlaylist !== false,
    acceptedDisclaimer: p.acceptedDisclaimer === true,
    automix: {
      duration: range(p.automix?.duration, 2, 12, 6),
      lead: range(p.automix?.lead, 5, 60, 15),
      autoSync: p.automix?.autoSync !== false,
      order: p.automix?.order === 'harmonic' ? 'harmonic' : 'list',
      bpmTolerance: p.automix?.bpmTolerance === 10 ? 10 : 6,
      bassSwap: p.automix?.bassSwap !== false,
      returnLimit: range(p.automix?.returnLimit, 0, 16, 6),
      loopList: p.automix?.loopList === true,
    },
  };
}
