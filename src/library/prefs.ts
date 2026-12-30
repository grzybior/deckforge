// Preferencje zapisywane w userData/preferences.json.
import { engine } from '../audio/AudioEngine';

class Preferences {
  version = 0;
  private listeners = new Set<() => void>();
  subscribe = (fn: () => void) => {
    this.listeners.add(fn);
    return () => void this.listeners.delete(fn);
  };
  getVersion = () => this.version;
  private apply(loadLock: boolean) {
    engine.loadLock = loadLock;
    this.version++;
    this.listeners.forEach((l) => l());
  }
  async load() {
    const saved = await window.dj.loadPreferences();
    if (saved) this.apply(saved.loadLock !== false);
  }
  setLoadLock(on: boolean) {
    this.apply(on);
    void window.dj.savePreferences({ loadLock: on });
  }
}
export const prefs = new Preferences();
