import { camelotColor, type TrackKey } from '../audio/KeyAnalyzer';

export function KeyBadge({ value }: { value: TrackKey | null }) {
  if (!value) return <span className="inline-block w-11 text-center text-xs text-zinc-600">—</span>;
  const color = camelotColor(value);
  return (
    <span className="inline-block w-11 rounded-full border text-center font-mono text-[0.7rem] font-bold text-zinc-100" title={value.name}
      style={{ borderColor: color, background: `color-mix(in srgb, ${color} 15%, transparent)` }}>
      {value.camelot}
    </span>
  );
}
