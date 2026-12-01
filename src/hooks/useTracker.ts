import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { Card, FeedItem } from '../../shared/types';
import {
  TRACKER_STORAGE_KEY,
  type BackupPayload,
  type TrackerEntry,
  type TrackerPriority,
  type TrackerStatus,
  type TrackerStoreV1,
  type TrackedSnapshot,
} from '../lib/trackerTypes';
import {
  addCustomTask as addCustomTaskTo,
  applyAutoStatus,
  buildBackup,
  emptyEntry,
  entriesFromBackup,
  isTaskKeyTracked,
  mergeBackup,
  migrateLegacyWatchlist,
  parseTrackerStore,
  readTrackerStore,
  reconcileDropLinks,
  refreshEntrySnapshot,
  removeCustomTask as removeCustomTaskFrom,
  setNotes as setNotesOn,
  setPriority as setPriorityOn,
  setStatus as setStatusOn,
  setWalletTag as setWalletTagOn,
  snapshotFromCard,
  snapshotFromDrop,
  toggleCustomTask as toggleCustomTaskOn,
  toggleTaskKey,
  trackerKeyForCard,
  trackerKeyForDrop,
  writeTrackerStore,
} from '../lib/trackerStorage';
import { cardStorageKey, getCardTaskKeyPairs, getCardTasks } from './useWatchlist';

const LEGACY_SAVED_KEY = 'icq:saved-projects';
const LEGACY_TASKS_KEY = 'icq:done-tasks';

function readStringSet(key: string): Set<string> {
  try {
    const raw = globalThis.localStorage?.getItem(key);
    if (!raw) return new Set();
    const parsed: unknown = JSON.parse(raw);
    return Array.isArray(parsed) ? new Set(parsed.filter((v): v is string => typeof v === 'string')) : new Set();
  } catch {
    return new Set();
  }
}

function hasPersistedStore(): boolean {
  try {
    return globalThis.localStorage?.getItem(TRACKER_STORAGE_KEY) !== null;
  } catch {
    return false;
  }
}

/** Reads the store, upgrading the pre-tracker watchlist keys the first time. */
export function loadInitialStore(cards: readonly Card[], now: number): TrackerStoreV1 {
  if (hasPersistedStore()) return readTrackerStore();
  const saved = readStringSet(LEGACY_SAVED_KEY);
  const doneTasks = readStringSet(LEGACY_TASKS_KEY);
  if (saved.size === 0 && doneTasks.size === 0) return { version: 1, entries: {} };
  return migrateLegacyWatchlist(saved, doneTasks, cards, now);
}

/** State wrapper; `rev` bumps on every local mutation so storage events never clobber it. */
interface StoreState {
  rev: number;
  store: TrackerStoreV1;
}

function doneCountFor(entry: TrackerEntry): number {
  const keys = new Set(entry.doneTaskKeys);
  return (entry.snapshot.tasks ?? []).filter(task => keys.has(task.key)).length;
}

export interface TrackerApi {
  entries: Record<string, TrackerEntry>;
  /** Tracked entries in recent-first order. */
  tracked: TrackerEntry[];
  count: number;
  isTracked: (key: string) => boolean;
  trackCard: (card: Card) => void;
  trackDrop: (item: FeedItem, radarIndex?: ReadonlyMap<string, Card> | null) => void;
  /** Tracks on demand, then toggles the task and re-derives the status. */
  toggleTask: (key: string, taskKey: string, snapshot: TrackedSnapshot, catalogTotal: number) => void;
  untrack: (key: string) => void;
  setStatus: (key: string, status: TrackerStatus) => void;
  setPriority: (key: string, priority: TrackerPriority) => void;
  setWalletTag: (key: string, walletTag: string) => void;
  setNotes: (key: string, notes: string) => void;
  addCustomTask: (key: string, title: string) => void;
  toggleCustomTask: (key: string, id: string) => void;
  removeCustomTask: (key: string, id: string) => void;
  /** Checklist progress for a card, derived from its live catalog tasks plus custom ones. */
  cardProgress: (card: Card) => { done: number; total: number; percent: number };
  exportBackup: () => BackupPayload;
  importBackup: (payload: BackupPayload, mode: 'merge' | 'replace') => void;
  clearAll: () => void;
}

/**
 * Tracker state: one persisted entry per tracked card or drop, auto-migrated
 * from the legacy watchlist, with cross-tab sync and live snapshot refresh.
 */
export function useTracker(cards: readonly Card[], drops: readonly FeedItem[]): TrackerApi {
  const [state, setState] = useState<StoreState>(() => ({
    rev: 0,
    store: loadInitialStore(cards, Date.now()),
  }));
  const persistedRevRef = useRef(0);
  const indexRef = useRef<ReadonlyMap<string, Card>>(new Map());

  const radarIndex = useMemo(() => {
    const index = new Map<string, Card>();
    for (const card of cards) {
      const id = typeof card.id === 'string' ? card.id.trim() : '';
      if (id) index.set(id, card);
    }
    return index;
  }, [cards]);

  useEffect(() => {
    indexRef.current = radarIndex;
  }, [radarIndex]);

  useEffect(() => {
    if (state.rev <= persistedRevRef.current) return;
    persistedRevRef.current = state.rev;
    writeTrackerStore(state.store);
  }, [state]);

  useEffect(() => {
    const onStorage = (event: StorageEvent) => {
      if (event.key !== null && event.key !== TRACKER_STORAGE_KEY) return;
      setState(prev => {
        if (prev.rev > persistedRevRef.current) return prev;
        return { rev: prev.rev, store: { version: 1, entries: parseTrackerStore(event.newValue).entries } };
      });
    };
    globalThis.window?.addEventListener('storage', onStorage);
    return () => globalThis.window?.removeEventListener('storage', onStorage);
  }, []);

  /** Applies a reducer to one entry, creating it from `snapshot` when absent. */
  const updateEntry = useCallback(
    (key: string, snapshot: TrackedSnapshot | null, fn: (entry: TrackerEntry, now: number) => TrackerEntry) => {
      const now = Date.now();
      setState(prev => {
        const existing = prev.store.entries[key];
        if (!existing && !snapshot) return prev;
        const base = existing ?? emptyEntry(key, 'pending', snapshot as TrackedSnapshot, now);
        const next = fn(base, now);
        if (next === existing) return prev;
        return {
          rev: prev.rev + 1,
          store: { version: 1, entries: { ...prev.store.entries, [key]: next } },
        };
      });
    },
    [],
  );

  const trackCard = useCallback((card: Card) => {
    const now = Date.now();
    const key = trackerKeyForCard(card);
    updateEntry(key, snapshotFromCard(card, now), entry => entry);
  }, [updateEntry]);

  const trackDrop = useCallback(
    (item: FeedItem, radarIndexArg?: ReadonlyMap<string, Card> | null) => {
      const now = Date.now();
      const index = radarIndexArg ?? indexRef.current;
      const key = trackerKeyForDrop(item, index);
      const linkedCard = item.radarId ? index.get(item.radarId) : undefined;
      const snapshot = linkedCard ? snapshotFromCard(linkedCard, now) : snapshotFromDrop(item, now);
      updateEntry(key, snapshot, entry => entry);
    },
    [updateEntry],
  );

  const toggleTask = useCallback(
    (key: string, taskKey: string, snapshot: TrackedSnapshot, catalogTotal: number) => {
      updateEntry(key, snapshot, (entry, now) => {
        const toggled = toggleTaskKey(entry, taskKey, now);
        return applyAutoStatus(toggled, doneCountFor(toggled), catalogTotal, now);
      });
    },
    [updateEntry],
  );

  const untrack = useCallback((key: string) => {
    setState(prev => {
      if (!prev.store.entries[key]) return prev;
      const entries = { ...prev.store.entries };
      delete entries[key];
      return { rev: prev.rev + 1, store: { version: 1, entries } };
    });
  }, []);

  const tracked = useMemo(
    () => Object.values(state.store.entries).sort((a, b) => b.updatedAt - a.updatedAt),
    [state.store.entries],
  );

  const isTracked = useCallback((key: string) => Boolean(state.store.entries[key]), [state.store.entries]);

  const cardProgress = useCallback(
    (card: Card) => {
      const entry = state.store.entries[trackerKeyForCard(card)];
      const tasks = getCardTasks(card);
      const pairs = getCardTaskKeyPairs(card, tasks);
      const openPairs = pairs.filter((_, i) => tasks[i].status.trim().toUpperCase() !== 'CLOSED');
      const done = openPairs.filter(pair => isTaskKeyTracked(entry, pair.primary) || isTaskKeyTracked(entry, pair.legacy ?? '')).length;
      const custom = entry?.customTasks ?? [];
      const customDone = custom.filter(t => t.done).length;
      const total = openPairs.length + custom.length;
      const totalDone = done + customDone;
      return { done: totalDone, total, percent: total > 0 ? Math.round((totalDone / total) * 100) : 0 };
    },
    [state.store.entries],
  );

  const exportBackup = useCallback(() => buildBackup(state.store, new Date()), [state.store]);

  const importBackup = useCallback((payload: BackupPayload, mode: 'merge' | 'replace') => {
    setState(prev => ({
      rev: prev.rev + 1,
      store: mode === 'merge' ? mergeBackup(prev.store, payload) : entriesFromBackup(payload),
    }));
  }, []);

  const clearAll = useCallback(() => {
    setState(prev => ({ rev: prev.rev + 1, store: { version: 1, entries: {} } }));
  }, []);

  // Folds drop entries into matched curated cards once the radar feed hydrates.
  useEffect(() => {
    if (drops.length === 0) return;
    setState(prev => {
      const store = reconcileDropLinks(prev.store, drops, radarIndex);
      return store === prev.store ? prev : { rev: prev.rev + 1, store };
    });
  }, [drops, radarIndex]);

  // Refreshes catalog metadata for tracked items still present in the live feeds.
  const snapshots = useMemo(() => {
    const now = Date.now();
    const map = new Map<string, TrackedSnapshot>();
    for (const card of cards) map.set(`airdrop:${cardStorageKey(card)}`, snapshotFromCard(card, now));
    for (const item of drops) map.set(`drop:${item.id}`, snapshotFromDrop(item, now));
    return map;
  }, [cards, drops]);

  useEffect(() => {
    if (snapshots.size === 0) return;
    setState(prev => {
      let changed = false;
      const entries = { ...prev.store.entries };
      for (const [key, entry] of Object.entries(prev.store.entries)) {
        const snapshot = snapshots.get(key);
        if (!snapshot) continue;
        const refreshed = refreshEntrySnapshot(entry, snapshot);
        if (refreshed !== entry) {
          entries[key] = refreshed;
          changed = true;
        }
      }
      return changed ? { rev: prev.rev + 1, store: { version: 1, entries } } : prev;
    });
  }, [snapshots]);

  return {
    entries: state.store.entries,
    tracked,
    count: tracked.length,
    isTracked,
    trackCard,
    trackDrop,
    toggleTask,
    untrack,
    setStatus: useCallback((key, status) => updateEntry(key, null, (entry, now) => setStatusOn(entry, status, now)), [updateEntry]),
    setPriority: useCallback((key, priority) => updateEntry(key, null, (entry, now) => setPriorityOn(entry, priority, now)), [updateEntry]),
    setWalletTag: useCallback((key, walletTag) => updateEntry(key, null, (entry, now) => setWalletTagOn(entry, walletTag, now)), [updateEntry]),
    setNotes: useCallback((key, notes) => updateEntry(key, null, (entry, now) => setNotesOn(entry, notes, now)), [updateEntry]),
    addCustomTask: useCallback((key, title) => updateEntry(key, null, (entry, now) => addCustomTaskTo(entry, title, now)), [updateEntry]),
    toggleCustomTask: useCallback((key, id) => updateEntry(key, null, (entry, now) => toggleCustomTaskOn(entry, id, now)), [updateEntry]),
    removeCustomTask: useCallback((key, id) => updateEntry(key, null, (entry, now) => removeCustomTaskFrom(entry, id, now)), [updateEntry]),
    cardProgress,
    exportBackup,
    importBackup,
    clearAll,
  };
}
