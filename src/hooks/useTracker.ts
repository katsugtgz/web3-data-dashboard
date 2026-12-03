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
  buildBackup,
  emptyEntry,
  entriesFromBackup,
  MAX_ENTRIES,
  mergeBackup,
  mergeEntries,
  parseLegacyTaskKey,
  parseTrackerStore,
  readTrackerStore,
  reconcileDropLinks,
  refreshEntrySnapshot,
  removeCustomTask as removeCustomTaskFrom,
  resetStatus as resetStatusOn,
  setNotes as setNotesOn,
  setPriority as setPriorityOn,
  setStatus as setStatusOn,
  setWalletTag as setWalletTagOn,
  snapshotFromCard,
  snapshotFromDrop,
  syncAutoStatus,
  toggleCustomTask as toggleCustomTaskOn,
  toggleTaskKey,
  trackerKeyForCard,
  trackerKeyForDrop,
  writeTrackerStore,
} from '../lib/trackerStorage';
import { cardLegacyStorageKey, cardStorageKey, getCardTaskKeyPairs, getCardTasks, migrateLegacySheetIds } from './useWatchlist';

const LEGACY_SAVED_KEY = 'icq:saved-projects';
const LEGACY_TASKS_KEY = 'icq:done-tasks';
// Set once the legacy keys were folded in (or superseded by replace/clear), so the upgrade runs one time even across sessions.
const LEGACY_DONE_KEY = 'radar.tracker.legacy-done';
// Tombstones for legacy airdrop keys the user untracked while the upgrade stayed pending.
const LEGACY_DISMISSED_KEY = 'radar.tracker.legacy-dismissed';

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

/** True until the one-time legacy watchlist upgrade has run. */
function legacyUpgradePending(): boolean {
  try {
    return globalThis.localStorage?.getItem(LEGACY_DONE_KEY) !== '1';
  } catch {
    return false;
  }
}

function markLegacyUpgradeDone(): void {
  try {
    globalThis.localStorage?.setItem(LEGACY_DONE_KEY, '1');
    globalThis.localStorage?.removeItem(LEGACY_DISMISSED_KEY);
  } catch {
    // Storage can be unavailable; the upgrade simply runs again next session.
  }
}

function recordLegacyDismissed(keys: Iterable<string>): void {
  if (!legacyUpgradePending()) return;
  try {
    const dismissed = readStringSet(LEGACY_DISMISSED_KEY);
    let added = false;
    for (const key of keys) {
      if (!key.startsWith('airdrop:') || dismissed.has(key)) continue;
      dismissed.add(key);
      added = true;
    }
    if (added) globalThis.localStorage?.setItem(LEGACY_DISMISSED_KEY, JSON.stringify([...dismissed]));
  } catch {
    // Storage can be unavailable; best effort only.
  }
}

function clearLegacyDismissed(key: string): void {
  if (!legacyUpgradePending() || !key.startsWith('airdrop:')) return;
  try {
    const dismissed = readStringSet(LEGACY_DISMISSED_KEY);
    if (!dismissed.delete(key)) return;
    if (dismissed.size === 0) globalThis.localStorage?.removeItem(LEGACY_DISMISSED_KEY);
    else globalThis.localStorage?.setItem(LEGACY_DISMISSED_KEY, JSON.stringify([...dismissed]));
  } catch {
    // Storage can be unavailable; best effort only.
  }
}

function hasPersistedStore(): boolean {
  try {
    return globalThis.localStorage?.getItem(TRACKER_STORAGE_KEY) !== null;
  } catch {
    return false;
  }
}

/** Reads the store. The legacy watchlist upgrade runs later, once cards arrive. */
export function loadInitialStore(): TrackerStoreV1 {
  if (hasPersistedStore()) return readTrackerStore();
  return { version: 1, entries: {} };
}

function legacyEntry(
  key: string,
  doneKeys: string[],
  snapshot: TrackedSnapshot,
  addedAt: number,
  updatedAt = addedAt,
): TrackerEntry {
  return {
    key,
    kind: 'airdrop',
    status: 'pending',
    statusManual: false,
    priority: '',
    walletTag: '',
    notes: '',
    doneTaskKeys: doneKeys,
    doneTaskTombstones: [],
    customTasks: [],
    customTaskTombstones: [],
    addedAt,
    updatedAt,
    snapshot,
  };
}

/**
 * Folds the pre-tracker watchlist into the store without overwriting anything
 * the user already changed. A legacy project matched by a live card lands on
 * that card's key with its real snapshot. Every stored entry matched by a live
 * card gets its snapshot refreshed and, unless manual, its status re-derived
 * from open tasks. Respects MAX_ENTRIES and reports how many new legacy keys
 * could not fit.
 */
export function mergeLegacyIntoStore(
  store: TrackerStoreV1,
  savedInput: ReadonlySet<string>,
  doneTasksInput: ReadonlySet<string>,
  cards: readonly Card[],
  now: number,
  dismissed?: ReadonlySet<string>,
): { store: TrackerStoreV1; skipped: number } {
  // Pre-tracker sheet IDs (`asso7878:<slug>`, ...) only resolve once live cards exist.
  const { saved, doneTasks } = migrateLegacySheetIds(savedInput, doneTasksInput, cards);
  const cardByKey = new Map<string, Card>();
  for (const card of cards) {
    cardByKey.set(cardStorageKey(card), card);
    const legacy = cardLegacyStorageKey(card);
    if (legacy !== undefined) cardByKey.set(legacy, card);
  }

  const doneByProject = new Map<string, string[]>();
  for (const raw of doneTasks) {
    const parsed = parseLegacyTaskKey(raw);
    if (!parsed) continue;
    const list = doneByProject.get(parsed.projectKey) ?? [];
    list.push(raw);
    doneByProject.set(parsed.projectKey, list);
  }

  const rawProjectKeys = [...new Set([...saved, ...doneByProject.keys()])];
  const projectKeys = [
    ...rawProjectKeys.filter(pk => cardByKey.has(pk)),
    ...rawProjectKeys.filter(pk => !cardByKey.has(pk)),
  ];

  const entries = { ...store.entries };
  let size = Object.keys(entries).length;
  const skippedKeys = new Set<string>();
  const migrated = new Set<string>();
  for (const projectKey of projectKeys) {
    const card = cardByKey.get(projectKey);
    const key = `airdrop:${card ? cardStorageKey(card) : projectKey}`;
    const existing = entries[key];
    if (!existing && dismissed && (dismissed.has(key) || dismissed.has(`airdrop:${projectKey}`))) {
      continue;
    }
    if (!existing && size >= MAX_ENTRIES) {
      skippedKeys.add(key);
      continue;
    }
    const snapshot = card ? snapshotFromCard(card, now) : { name: projectKey.slice(0, 160), chains: [], capturedAt: now };
    let doneKeys = doneByProject.get(projectKey) ?? [];
    if (card) {
      const pairs = getCardTaskKeyPairs(card, getCardTasks(card));
      doneKeys = pairs
        .filter(pair => doneTasks.has(pair.primary) || (pair.legacy !== null && doneTasks.has(pair.legacy)))
        .map(pair => pair.primary);
    }
    if (existing) {
      // Stamp updatedAt=0 so existing edits, cleared fields, and un-tick tombstones always win.
      const incoming = legacyEntry(key, doneKeys, snapshot, now, 0);
      const merged = mergeEntries(existing, incoming, { fillEmpty: true });
      entries[key] = card ? syncAutoStatus(refreshEntrySnapshot(merged, snapshot), now) : merged;
    } else {
      entries[key] = syncAutoStatus(legacyEntry(key, doneKeys, snapshot, now), now);
      size += 1;
    }
    migrated.add(key);
  }

  let changed = migrated.size > 0;
  for (const card of cards) {
    const key = `airdrop:${cardStorageKey(card)}`;
    const entry = entries[key];
    if (!entry || migrated.has(key)) continue;
    const refreshed = syncAutoStatus(refreshEntrySnapshot(entry, snapshotFromCard(card, now)), now);
    if (refreshed !== entry) {
      entries[key] = refreshed;
      changed = true;
    }
  }
  return { store: changed ? { version: 1, entries } : store, skipped: skippedKeys.size };
}

/** State wrapper; `rev` bumps on every local mutation so storage events never clobber it. */
interface StoreState {
  rev: number;
  store: TrackerStoreV1;
}

export interface TrackerApi {
  entries: Record<string, TrackerEntry>;
  /** Tracked entries in recent-first order. */
  tracked: TrackerEntry[];
  count: number;
  isTracked: (key: string) => boolean;
  /** Returns false when the store already holds MAX_ENTRIES distinct entries. */
  trackCard: (card: Card) => boolean;
  /** Returns false when the store already holds MAX_ENTRIES distinct entries. */
  trackDrop: (item: FeedItem, radarIndex?: ReadonlyMap<string, Card> | null) => boolean;
  /** Tracks on demand, then toggles the task and re-derives status. Returns false if blocked by MAX_ENTRIES. */
  toggleTask: (key: string, taskKey: string, snapshot: TrackedSnapshot, legacyTaskKey?: string) => boolean;
  /** Clears a manual status so the checklist drives it again. */
  resetStatus: (key: string) => void;
  /** Removes the entry and returns the removed copy (or null when absent) so callers can offer Undo. */
  untrack: (key: string) => TrackerEntry | null;
  /** Re-inserts a previously removed entry. Returns false if the store is full. */
  restoreEntry: (entry: TrackerEntry) => boolean;
  setStatus: (key: string, status: TrackerStatus) => void;
  setPriority: (key: string, priority: TrackerPriority) => void;
  setWalletTag: (key: string, walletTag: string) => void;
  setNotes: (key: string, notes: string) => void;
  addCustomTask: (key: string, title: string) => void;
  toggleCustomTask: (key: string, id: string) => void;
  removeCustomTask: (key: string, id: string) => void;
  exportBackup: () => BackupPayload;
  /** Returns how many backup entries were left out because the store is full. */
  importBackup: (payload: BackupPayload, mode: 'merge' | 'replace') => number;
}

/**
 * Tracker state: one persisted entry per tracked card or drop, auto-migrated
 * from the legacy watchlist once cards arrive, with cross-tab sync and live
 * snapshot refresh.
 */
export function useTracker(cards: readonly Card[], drops: readonly FeedItem[]): TrackerApi {
  const [state, setState] = useState<StoreState>(() => ({
    rev: 0,
    store: loadInitialStore(),
  }));
  const persistedRevRef = useRef(0);
  const indexRef = useRef<ReadonlyMap<string, Card>>(new Map());
  // Latest committed store, for callbacks that must not close over a stale render.
  const storeRef = useRef(state.store);
  // Set inside the upgrade effect, never during render: React may replay render work.
  const upgradeRanRef = useRef(false);

  useEffect(() => {
    storeRef.current = state.store;
  }, [state.store]);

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

  // One-time legacy watchlist upgrade. It waits for live cards so migrated
  // entries land on real keys with real snapshots, then merges into whatever
  // the user already did.
  // ponytail: if the feed never delivers this session the legacy keys stay
  // untouched and the upgrade retries next session. Upgrade path: delete the
  // legacy keys after a successful merge once the tracker is the only list.
  useEffect(() => {
    if (upgradeRanRef.current || cards.length === 0) return;
    upgradeRanRef.current = true;
    // The flag is set after the read so a storage failure still retries next session.
    if (!legacyUpgradePending()) return;
    const saved = readStringSet(LEGACY_SAVED_KEY);
    const doneTasks = readStringSet(LEGACY_TASKS_KEY);
    if (saved.size === 0 && doneTasks.size === 0) {
      markLegacyUpgradeDone();
      return;
    }
    const dismissed = readStringSet(LEGACY_DISMISSED_KEY);
    const now = Date.now();
    const preview = mergeLegacyIntoStore(storeRef.current, saved, doneTasks, cards, now, dismissed);
    if (preview.skipped === 0) {
      markLegacyUpgradeDone();
    } else {
      console.warn(
        `[tracker] Legacy watchlist upgrade skipped ${preview.skipped} entries (store at ${MAX_ENTRIES} limit); keeping upgrade pending.`,
      );
    }
    setState(prev => {
      const merged = mergeLegacyIntoStore(prev.store, saved, doneTasks, cards, now, dismissed);
      return merged.store === prev.store ? prev : { rev: prev.rev + 1, store: merged.store };
    });
  }, [cards]);

  /** Applies a reducer to one entry, creating it from `snapshot` when absent. Returns false when blocked by MAX_ENTRIES. */
  const updateEntry = useCallback(
    (key: string, snapshot: TrackedSnapshot | null, fn: (entry: TrackerEntry, now: number) => TrackerEntry): boolean => {
      const current = storeRef.current.entries;
      if (!current[key] && snapshot && Object.keys(current).length >= MAX_ENTRIES) return false;
      const now = Date.now();
      setState(prev => {
        const existing = prev.store.entries[key];
        if (!existing && !snapshot) return prev;
        if (!existing && Object.keys(prev.store.entries).length >= MAX_ENTRIES) return prev;
        const base = existing ?? emptyEntry(key, 'pending', snapshot as TrackedSnapshot, now);
        const next = fn(base, now);
        if (next === existing) return prev;
        return {
          rev: prev.rev + 1,
          store: { version: 1, entries: { ...prev.store.entries, [key]: next } },
        };
      });
      return true;
    },
    [],
  );

  const trackCard = useCallback((card: Card): boolean => {
    const now = Date.now();
    const key = trackerKeyForCard(card);
    return updateEntry(key, snapshotFromCard(card, now), entry => entry);
  }, [updateEntry]);

  const trackDrop = useCallback(
    (item: FeedItem, radarIndexArg?: ReadonlyMap<string, Card> | null): boolean => {
      const now = Date.now();
      const index = radarIndexArg ?? indexRef.current;
      const key = trackerKeyForDrop(item, index);
      const radarId = typeof item.radarId === 'string' ? item.radarId.trim() : '';
      const linkedCard = radarId ? index.get(radarId) : undefined;
      const snapshot = linkedCard ? snapshotFromCard(linkedCard, now) : snapshotFromDrop(item, now);
      return updateEntry(key, snapshot, entry => entry);
    },
    [updateEntry],
  );

  const toggleTask = useCallback(
    (key: string, taskKey: string, snapshot: TrackedSnapshot, legacyTaskKey?: string): boolean =>
      updateEntry(key, snapshot, (entry, now) => syncAutoStatus(toggleTaskKey(entry, taskKey, now, legacyTaskKey), now)),
    [updateEntry],
  );

  const untrack = useCallback((key: string): TrackerEntry | null => {
    const removed = storeRef.current.entries[key] ?? null;
    recordLegacyDismissed([key]);
    setState(prev => {
      if (!prev.store.entries[key]) return prev;
      const entries = { ...prev.store.entries };
      delete entries[key];
      return { rev: prev.rev + 1, store: { version: 1, entries } };
    });
    return removed;
  }, []);

  const restoreEntry = useCallback((entry: TrackerEntry): boolean => {
    const current = storeRef.current.entries;
    if (!current[entry.key] && Object.keys(current).length >= MAX_ENTRIES) return false;
    clearLegacyDismissed(entry.key);
    setState(prev => {
      if (!prev.store.entries[entry.key] && Object.keys(prev.store.entries).length >= MAX_ENTRIES) return prev;
      return {
        rev: prev.rev + 1,
        store: { version: 1, entries: { ...prev.store.entries, [entry.key]: entry } },
      };
    });
    return true;
  }, []);

  const tracked = useMemo(
    () => Object.values(state.store.entries).sort((a, b) => b.updatedAt - a.updatedAt),
    [state.store.entries],
  );

  const isTracked = useCallback((key: string) => Boolean(state.store.entries[key]), [state.store.entries]);

  const exportBackup = useCallback(() => buildBackup(state.store, new Date()), [state.store]);

  const importBackup = useCallback((payload: BackupPayload, mode: 'merge' | 'replace'): number => {
    const result = mode === 'merge' ? mergeBackup(storeRef.current, payload) : entriesFromBackup(payload);
    if (mode === 'replace') {
      // Replace supersedes any pending or skipped legacy watchlist candidates.
      upgradeRanRef.current = true;
      markLegacyUpgradeDone();
    }
    setState(prev => ({ rev: prev.rev + 1, store: result.store }));
    return result.skipped;
  }, []);

  // Folds drop entries into matched curated cards once the radar feed hydrates.
  useEffect(() => {
    if (drops.length === 0) return;
    setState(prev => {
      const store = reconcileDropLinks(prev.store, drops, radarIndex);
      return store === prev.store ? prev : { rev: prev.rev + 1, store };
    });
  }, [drops, radarIndex]);

  // Refreshes catalog metadata only for tracked entries still present in the live feeds.
  useEffect(() => {
    if (cards.length === 0 && drops.length === 0) return;
    setState(prev => {
      const currentEntries = prev.store.entries;
      const trackedKeys = Object.keys(currentEntries);
      if (trackedKeys.length === 0) return prev;
      const now = Date.now();
      let cardByKey: Map<string, Card> | null = null;
      let dropByKey: Map<string, FeedItem> | null = null;
      let changed = false;
      const entries = { ...currentEntries };
      for (const key of trackedKeys) {
        const entry = currentEntries[key];
        let snapshot: TrackedSnapshot | null = null;
        if (key.startsWith('airdrop:') && cards.length > 0) {
          if (!cardByKey) {
            cardByKey = new Map<string, Card>();
            for (const card of cards) cardByKey.set(`airdrop:${cardStorageKey(card)}`, card);
          }
          const card = cardByKey.get(key);
          if (card) snapshot = snapshotFromCard(card, now);
        } else if (key.startsWith('drop:') && drops.length > 0) {
          if (!dropByKey) {
            dropByKey = new Map<string, FeedItem>();
            for (const item of drops) dropByKey.set(`drop:${item.id}`, item);
          }
          const item = dropByKey.get(key);
          if (item) snapshot = snapshotFromDrop(item, now);
        }
        if (!snapshot) continue;
        const refreshed = syncAutoStatus(refreshEntrySnapshot(entry, snapshot), now);
        if (refreshed !== entry) {
          entries[key] = refreshed;
          changed = true;
        }
      }
      return changed ? { rev: prev.rev + 1, store: { version: 1, entries } } : prev;
    });
  }, [cards, drops]);

  return {
    entries: state.store.entries,
    tracked,
    count: tracked.length,
    isTracked,
    trackCard,
    trackDrop,
    toggleTask,
    resetStatus: useCallback((key: string) => updateEntry(key, null, (entry, now) => resetStatusOn(entry, now)), [updateEntry]),
    untrack,
    restoreEntry,
    setStatus: useCallback((key, status) => updateEntry(key, null, (entry, now) => setStatusOn(entry, status, now)), [updateEntry]),
    setPriority: useCallback((key, priority) => updateEntry(key, null, (entry, now) => setPriorityOn(entry, priority, now)), [updateEntry]),
    setWalletTag: useCallback((key, walletTag) => updateEntry(key, null, (entry, now) => setWalletTagOn(entry, walletTag, now)), [updateEntry]),
    setNotes: useCallback((key, notes) => updateEntry(key, null, (entry, now) => setNotesOn(entry, notes, now)), [updateEntry]),
    addCustomTask: useCallback((key, title) => updateEntry(key, null, (entry, now) => syncAutoStatus(addCustomTaskTo(entry, title, now), now)), [updateEntry]),
    toggleCustomTask: useCallback((key, id) => updateEntry(key, null, (entry, now) => syncAutoStatus(toggleCustomTaskOn(entry, id, now), now)), [updateEntry]),
    removeCustomTask: useCallback((key, id) => updateEntry(key, null, (entry, now) => syncAutoStatus(removeCustomTaskFrom(entry, id, now), now)), [updateEntry]),
    exportBackup,
    importBackup,
  };
}
