const mmss = (s: number) => `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(Math.floor(s % 60)).padStart(2, '0')}`;

/** Tekst licznika w jogu i poziom ostrzeżenia przed końcem utworu. */
export function jogTime(position: number, duration: number, elapsed: boolean) {
  if (!duration) return { text: '--:--', warning: 'none' };
  const left = Math.max(0, duration - position);
  return {
    text: elapsed ? mmss(position) : `-${mmss(Math.ceil(left))}`,
    warning: left < 15 ? 'urgent' : left < 30 ? 'soon' : 'none',
  };
}
