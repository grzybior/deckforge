// Stan zewnętrznych narzędzi po stronie interfejsu (jedno źródło dla paska, ustawień i komunikatów).
import { useSyncExternalStore } from 'react';
import type { ToolsStatus } from '../../shared/types';

let status: ToolsStatus | null = null;
const listeners = new Set<() => void>();

export function setTools(next: ToolsStatus) {
  status = next;
  listeners.forEach((l) => l());
}
export const refreshTools = (rescan = false) => window.dj.toolsStatus(rescan).then((s) => { setTools(s); return s; });

const subscribe = (fn: () => void) => {
  listeners.add(fn);
  if (!status) void refreshTools();
  return () => void listeners.delete(fn);
};
export const useTools = () => useSyncExternalStore(subscribe, () => status);
