// Preferencje zapisywane w userData/preferences.json.
import { engine } from '../audio/AudioEngine';
import type { Preferences } from '../../shared/types';

class PreferenceStore {
  values: Preferences = { loadLock: true, autoGain: true, autoCue: 'silence' };
  version = 0;
  private listeners = new Set<() => void>();
  subscribe = (fn: () => void) => {
    this.listeners.add(fn);
    return () => void this.listeners.delete(fn);
  };
  getVersion = () => this.version;
  private apply(patch: Partial<Preferences>) {
    this.values = { ...this.values, ...patch };
    engine.loadLock = this.values.loadLock;
    engine.autoCue = this.values.autoCue;
    engine.setAutoGain(this.values.autoGain);
    this.version++;
    this.listeners.forEach((l) => l());
  }
  async load() {
    this.apply((await window.dj.loadPreferences()) ?? {});
  }
  set(patch: Partial<Preferences>) {
    this.apply(patch);
    void window.dj.savePreferences(this.values);
  }
}
export const prefs = new PreferenceStore();
