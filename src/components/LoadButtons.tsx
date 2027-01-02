import { engine, DECKS, type DeckId } from '../audio/AudioEngine';
import { useLoadLock, usePlaying } from './hooks';

/** Load A / Load B; chroniony deck jest przygaszony z kłódką, a kliknięcie tylko wyjaśnia dlaczego. */
export function LoadButtons({ onLoad }: { onLoad: (deck: DeckId) => void }) {
  usePlaying();
  useLoadLock();
  return (
    <>
      {DECKS.map((d) => {
        const locked = engine.isLocked(d);
        return (
          <button key={d} className={`btn !rounded-full whitespace-nowrap ${d === 'a' ? '!border-deck-a' : '!border-deck-b'} ${locked ? 'opacity-40' : ''}`}
            title={locked ? `Deck ${d.toUpperCase()} gra (Load Lock)` : `Załaduj na deck ${d.toUpperCase()}`}
            onClick={() => onLoad(d)}>
            {locked ? '🔒 ' : ''}Load {d.toUpperCase()}
          </button>
        );
      })}
    </>
  );
}
