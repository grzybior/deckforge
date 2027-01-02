// Przeciąganie wiersza biblioteki na deck. Sam utwór zostaje w pamięci, dataTransfer niesie tylko znacznik.
import type { DragEvent } from 'react';
import type { DeckId } from '../audio/AudioEngine';

const TYPE = 'application/x-deckyt-track';
let current: ((deck: DeckId) => void) | null = null;

export const dragRow = (load: (deck: DeckId) => void) => ({
  draggable: true,
  onDragStart: (e: DragEvent) => { current = load; e.dataTransfer.setData(TYPE, '1'); e.dataTransfer.effectAllowed = 'copy'; },
  onDragEnd: () => { current = null; },
});

/** true = upuszczono wiersz z biblioteki (załadowany na deck). */
export function dropRow(e: DragEvent, deck: DeckId): boolean {
  if (!e.dataTransfer.types.includes(TYPE)) return false;
  current?.(deck);
  current = null;
  return true;
}
