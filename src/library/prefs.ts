// Preferencje zapisywane w userData/preferences.json.
import { engine } from '../audio/AudioEngine';
import type { Preferences } from '../../shared/types';

class PreferenceStore {
  values: Preferences = {
    loadLock: true, autoGain: true, autoCue: 'silence', keyLockQuality: 'normal', recordFormat: 'mp3',
    automix: { duration: 6, lead: 15, autoSync: true, loopList: false, order: 'list', bpmTolerance: 6, bassSwap: true, returnLimit: 6 },
    cacheLimitGb: 5, cacheProtectPlaylist: true, acceptedDisclaimer: false,
  };
  version = 0;
  private listeners = new Set<() => void>();
  private timer = 0;
  subscribe = (fn: () => void) => {
    this.listeners.add(fn);
    return () => void this.listeners.delete(fn);
  };
  getVersion = () => this.version;
  private apply(patch: Partial<Preferences>) {
    this.values = { ...this.values, ...patch };
    engine.loadLock = this.values.loadLock;
    engine.autoCue = this.values.autoCue;
    engine.setKeyLockQuality(this.values.keyLockQuality);
    engine.setAutoGain(this.values.autoGain);
    this.version++;
    this.listeners.forEach((l) => l());
  }
  async load() {
    const saved: Partial<Preferences> = (await window.dj.loadPreferences()) ?? {};
    this.apply({ ...saved, automix: { ...this.values.automix, ...saved.automix } });
  }
  set(patch: Partial<Preferences>) {
    this.apply(patch);
    clearTimeout(this.timer); // suwaki zapisujemy dopiero po chwili spokoju
    this.timer = window.setTimeout(() => void window.dj.savePreferences(this.values), 200);
  }
}
export const prefs = new PreferenceStore();
