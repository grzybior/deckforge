import type { DeckId } from '../audio/AudioEngine';

/** Krótkie mignięcie ramki decka (i paska w trybie playlisty) - bez udziału Reacta. */
export function flashDeck(deck: DeckId) {
  document.querySelectorAll(`[data-deck="${deck}"]`).forEach((el) => {
    const on = { boxShadow: '0 0 0 2px #f43f5e, 0 0 1.2rem rgba(244,63,94,.5)' };
    el.animate([{ boxShadow: 'none' }, on, { boxShadow: 'none' }, on, { boxShadow: 'none' }], { duration: 700, easing: 'ease-out' });
  });
}
