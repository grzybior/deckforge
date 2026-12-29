// Jedna wspólna pętla requestAnimationFrame dla całego UI (waveformy, VU, jogi, gałki, czasy).
type Task = (time: number) => void;
const tasks = new Set<Task>();
let id = 0;

function run(time: number) {
  id = tasks.size ? requestAnimationFrame(run) : 0;
  for (const task of tasks) {
    try { task(time); } catch (e) { console.error(e); }
  }
}

export function onFrame(task: Task): () => void {
  tasks.add(task);
  if (!id) id = requestAnimationFrame(run);
  return () => void tasks.delete(task);
}
