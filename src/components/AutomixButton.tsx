import { useSyncExternalStore } from 'react';
import { automix } from '../automix/automix';

export function AutomixButton() {
  useSyncExternalStore(automix.subscribe, automix.getVersion);
  return (
    <button className={`btn ${automix.enabled ? 'btn-on' : ''} ${automix.fading ? 'animate-pulse' : ''}`} aria-pressed={automix.enabled}
      title="Auto-DJ: sam wybiera i miksuje kolejne utwory z playlisty" onClick={(e) => { e.currentTarget.blur(); automix.setEnabled(!automix.enabled); }}>
      Automix
    </button>
  );
}
