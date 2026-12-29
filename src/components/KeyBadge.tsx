import { camelotColor, type TrackKey } from '../audio/KeyAnalyzer';

export function KeyBadge({ value }: { value: TrackKey | null }) {
  if (!value) return <span className="inline-block w-12 text-center text-xs text-zinc-600">—</span>;
  return (
    <span className="inline-block w-12 rounded text-center text-xs font-bold text-black" style={{ background: camelotColor(value) }} title={value.name}>
      {value.camelot}
    </span>
  );
}
