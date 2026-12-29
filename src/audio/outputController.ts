// Pamięta wybór użytkownika, stosuje go i reaguje na podłączanie / odłączanie urządzeń.
import { engine } from './AudioEngine';
import { DEFAULT_OUTPUT, listOutputs, resolveOutputs } from './outputs';
import type { OutputSettings } from '../../shared/types';

class OutputController {
  wanted: OutputSettings = { ...DEFAULT_OUTPUT };
  hasSaved = false;
  onNotice: (m: string) => void = () => {};
  private timer = 0;
  private last = '';

  async start() {
    const saved = await window.dj.loadOutput();
    if (saved) { this.wanted = { ...DEFAULT_OUTPUT, ...saved }; this.hasSaved = true; }
    await this.apply();
    const onChange = () => {
      clearTimeout(this.timer); // Windows zgłasza kilka zdarzeń na jedno wpięcie
      this.timer = window.setTimeout(() => void this.apply(true), 600);
    };
    navigator.mediaDevices.addEventListener('devicechange', onChange);
    return () => navigator.mediaDevices.removeEventListener('devicechange', onChange);
  }

  async apply(onlyIfChanged = false) {
    const devices = await listOutputs();
    const signature = devices.map((d) => d.deviceId).join();
    if (onlyIfChanged && signature === this.last) return;
    this.last = signature;
    const { active, missing } = resolveOutputs(this.wanted, devices);
    await engine.init();
    await engine.routeOutputs(active);
    missing.forEach((m) => this.onNotice(m));
  }

  async choose(next: OutputSettings) {
    this.wanted = next;
    this.hasSaved = true;
    await window.dj.saveOutput(next);
    await this.apply();
  }
}

export const outputs = new OutputController();
