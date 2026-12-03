import { useCallback, useMemo } from 'react';
import type { Card } from '../../shared/types';
import { deriveAirdropSets, snapshotFromCard, trackerKeyForCard } from '../lib/trackerStorage';
import type { TrackerApi } from './useTracker';

export interface TrackerBridge {
  /** Saved project keys and done task keys in the shape the old watchlist exposed. */
  saved: Set<string>;
  doneTasks: Set<string>;
  /** Toggles tracking for a card, matching the old watchlist star's key and legacy-key contract. */
  toggleSaved: (key: string, legacyKey?: string) => void;
  /** Toggles a card checklist key on the tracker entry, tracking the card on demand. */
  toggleCardTask: (card: Card, taskKey: string, legacyKey?: string) => void;
}

/**
 * Adapts the tracker store to the saved/done-task views the Airdrops UI and
 * detail drawer read. `cards` supplies the real snapshot when a star tracks a
 * card that the caller only knows by storage key.
 */
export function useTrackerBridge(tracker: TrackerApi, cards: readonly Card[]): TrackerBridge {
  const entries = tracker.entries;
  const { saved, doneTasks } = useMemo(() => deriveAirdropSets(entries), [entries]);
  const cardByKey = useMemo(() => {
    const byKey = new Map<string, Card>();
    for (const card of cards) {
      byKey.set(card.id ?? card.n, card);
      if (card.id && card.id !== card.n) byKey.set(card.n, card);
    }
    return byKey;
  }, [cards]);

  const toggleSaved = useCallback(
    (key: string, legacyKey?: string) => {
      const tracked = entries[`airdrop:${key}`] ?? (legacyKey !== undefined ? entries[`airdrop:${legacyKey}`] : undefined);
      if (tracked) {
        tracker.untrack(tracked.key);
        return;
      }
      const card = cardByKey.get(key) ?? (legacyKey !== undefined ? cardByKey.get(legacyKey) : undefined);
      if (card) tracker.trackCard(card);
    },
    [cardByKey, entries, tracker],
  );

  const toggleCardTask = useCallback(
    (card: Card, taskKey: string, legacyKey?: string) => {
      tracker.toggleTask(trackerKeyForCard(card), taskKey, snapshotFromCard(card, Date.now()), legacyKey);
    },
    [tracker],
  );

  return { saved, doneTasks, toggleSaved, toggleCardTask };
}
