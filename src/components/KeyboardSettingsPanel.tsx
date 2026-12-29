import { useEffect, useState } from 'react';
import { ACTIONS, comboLabel, keyboard, type ActionDef } from '../input/KeyboardManager';
import { useKeyboard } from './hooks';

export function KeyboardSettingsPanel() {
  useKeyboard();
  const [learning, setLearning] = useState('');
  const [conflict, setConflict] = useState<{ action: string; combo: string; other: ActionDef } | null>(null);

  useEffect(() => {
    if (!learning) return;
    keyboard.capture = (combo) => {
      setLearning('');
      if (!combo) return;
      const other = keyboard.conflict(combo, learning);
      if (other) setConflict({ action: learning, combo, other });
      else keyboard.assign(learning, combo);
    };
    return () => { keyboard.capture = null; };
  }, [learning]);

  const { bindings, step } = keyboard.config;
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-3">
        <button className="btn" onClick={() => keyboard.reset()}>Przywróć domyślne</button>
        <button className="btn" onClick={() => { if (window.confirm('Usunąć wszystkie skróty?')) keyboard.clearAll(); }}>Wyczyść</button>
        <label className="flex items-center gap-2 text-xs">Krok EQ
          <input type="range" min={0.01} max={0.2} step={0.01} value={step} onChange={(e) => keyboard.setStep(Number(e.target.value))} />
          <span className="w-10 tabular-nums">{Math.round(step * 100)}%</span>
        </label>
      </div>
      {conflict && (
        <div role="alert" className="flex items-center gap-2 rounded border border-amber-500 p-2 text-xs">
          <span>Klawisz <b>{comboLabel(conflict.combo)}</b> jest już użyty: {conflict.other.group} – {conflict.other.label}.</span>
          <button className="btn ml-auto" onClick={() => { keyboard.assign(conflict.action, conflict.combo); setConflict(null); }}>Przenieś</button>
          <button className="btn" onClick={() => setConflict(null)}>Anuluj</button>
        </div>
      )}
      <div className="grid max-h-[26rem] grid-cols-3 gap-3 overflow-y-auto">
        {(['Deck A', 'Deck B', 'Mikser'] as const).map((group) => (
          <div key={group}>
            <h4 className="mb-1 font-bold">{group}</h4>
            {ACTIONS.filter((a) => a.group === group).map((a) => (
              <div key={a.id} className="flex items-center gap-1 py-0.5 text-xs">
                <span className="flex-1 truncate">{a.label}</span>
                <button className={`btn w-24 ${learning === a.id ? 'btn-on animate-pulse' : ''}`}
                  onClick={(e) => { e.currentTarget.blur(); setConflict(null); setLearning(a.id); }}>
                  {learning === a.id ? 'Naciśnij…' : comboLabel(bindings[a.id])}
                </button>
                <button className="btn !px-1" title="Wyczyść" onClick={() => keyboard.clear(a.id)}>✕</button>
              </div>
            ))}
          </div>
        ))}
      </div>
      <p className="text-xs text-zinc-500">Esc przerywa przypisywanie. Skróty nie działają, gdy piszesz w polu tekstowym.</p>
    </div>
  );
}
