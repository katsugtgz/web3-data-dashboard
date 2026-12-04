import { useCallback, useMemo } from 'react';
import type { Card, FeedItem } from '../../shared/types';
import type { ToastState } from '../components/Toast';
import {
  deriveAirdropSets,
  hasTrackerUserData,
  MAX_ENTRIES,
  snapshotFromCard,
  trackerKeyForCard,
  trackerKeyForDrop,
} from '../lib/trackerStorage';
import type { TrackerApi } from './useTracker';

export interface TrackerBridge {
  /** Saved project keys and done task keys in the shape the old watchlist exposed. */
  saved: Set<string>;
  doneTasks: Set<string>;
  /** Tracks a card, surfacing a warning toast when the store is at MAX_ENTRIES. */
  trackCard: (card: Card) => void;
  /** Tracks a drop, surfacing a warning toast when the store is at MAX_ENTRIES. */
  trackDrop: (item: FeedItem, radarIndex?: ReadonlyMap<string, Card> | null) => void;
  /** Untracks an entry and offers an Undo toast when it had user-entered data. */
  untrack: (key: string) => void;
  /** Toggles tracking on a card with limit/undo feedback. */
  toggleCardTrack: (card: Card) => void;
  /** Toggles tracking on a drop with limit/undo feedback. */
  toggleDropTrack: (item: FeedItem, radarIndex?: ReadonlyMap<string, Card> | null) => void;
  /** Toggles tracking for a card, matching the old watchlist star's key and legacy-key contract. */
  toggleSaved: (key: string, legacyKey?: string) => void;
  /** Toggles a card checklist key on the tracker entry, tracking on demand (warns when full). */
  toggleCardTask: (card: Card, taskKey: string, legacyKey?: string) => void;
}

export const TRACKER_FULL_MESSAGE = `Tracker limit reached (${MAX_ENTRIES.toLocaleString('en-US')} entries). Remove a tracked project to add another.`;

/**
 * Adapts the tracker store to the saved/done-task views the Airdrops UI and
 * detail drawer read, and adds limit/undo notifications around track actions.
 */
export function useTrackerBridge(
  tracker: TrackerApi,
  cards: readonly Card[],
  onToast?: (toast: ToastState) => void,
): TrackerBridge {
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

  const warnFull = useCallback(() => {
    onToast?.({ message: TRACKER_FULL_MESSAGE, tone: 'warn' });
  }, [onToast]);

  const trackCard = useCallback(
    (card: Card) => {
      if (!tracker.trackCard(card)) warnFull();
    },
    [tracker, warnFull],
  );

  const trackDrop = useCallback(
    (item: FeedItem, radarIndex?: ReadonlyMap<string, Card> | null) => {
      if (!tracker.trackDrop(item, radarIndex)) warnFull();
    },
    [tracker, warnFull],
  );

  const untrack = useCallback(
    (key: string) => {
      const removed = tracker.untrack(key);
      if (!removed || !hasTrackerUserData(removed)) return;
      onToast?.({
        message: `Removed ${removed.snapshot.name} from Tracker.`,
        tone: 'warn',
        action: {
          label: 'Undo',
          onClick: () => {
            if (tracker.restoreEntry(removed)) {
              onToast({ message: `Restored ${removed.snapshot.name}.`, tone: 'ok' });
            } else {
              warnFull();
            }
          },
        },
      });
    },
    [onToast, tracker, warnFull],
  );

  const toggleCardTrack = useCallback(
    (card: Card) => {
      const key = trackerKeyForCard(card);
      if (entries[key]) untrack(key);
      else trackCard(card);
    },
    [entries, trackCard, untrack],
  );

  const toggleDropTrack = useCallback(
    (item: FeedItem, radarIndex?: ReadonlyMap<string, Card> | null) => {
      const key = trackerKeyForDrop(item, radarIndex);
      if (entries[key]) untrack(key);
      else trackDrop(item, radarIndex);
    },
    [entries, trackDrop, untrack],
  );

  const toggleSaved = useCallback(
    (key: string, legacyKey?: string) => {
      const tracked = entries[`airdrop:${key}`] ?? (legacyKey !== undefined ? entries[`airdrop:${legacyKey}`] : undefined);
      if (tracked) {
        untrack(tracked.key);
        return;
      }
      const card = cardByKey.get(key) ?? (legacyKey !== undefined ? cardByKey.get(legacyKey) : undefined);
      if (card) trackCard(card);
    },
    [cardByKey, entries, trackCard, untrack],
  );

  const toggleCardTask = useCallback(
    (card: Card, taskKey: string, legacyKey?: string) => {
      const ok = tracker.toggleTask(trackerKeyForCard(card), taskKey, snapshotFromCard(card, Date.now()), legacyKey);
      if (!ok) warnFull();
    },
    [tracker, warnFull],
  );

  return { saved, doneTasks, trackCard, trackDrop, untrack, toggleCardTrack, toggleDropTrack, toggleSaved, toggleCardTask };
}

