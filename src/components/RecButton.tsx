import { useEffect, useRef, useSyncExternalStore } from 'react';
import { recorder } from '../recording/RecorderManager';

export function RecButton() {
  useSyncExternalStore(recorder.subscribe, recorder.getVersion);
  const time = useRef<HTMLSpanElement>(null);
  const on = recorder.state === 'recording' || recorder.state === 'stopping';
  useEffect(() => (on && time.current ? recorder.bind(time.current) : undefined), [on]);
  return (
    <button className={`btn flex items-center gap-1.5 ${on ? '!border-warn' : ''}`} aria-pressed={on} disabled={recorder.state === 'starting' || recorder.state === 'stopping'}
      title={on ? 'Zatrzymaj i zapisz nagranie' : 'Nagrywaj Master do pliku'} onClick={(e) => { e.currentTarget.blur(); void recorder.toggle(); }}>
      <span className={`h-2.5 w-2.5 rounded-full bg-warn ${on ? 'animate-pulse' : ''}`} />
      REC
      {on && <span ref={time} className="font-mono tabular-nums" />}
    </button>
  );
}
