import { afterEach, describe, expect, test } from 'bun:test';
import type { Card } from '../../shared/types';
import type { TrackerEntry, TrackerStoreV1 } from '../lib/trackerTypes';
import { TRACKER_STORAGE_KEY } from '../lib/trackerTypes';
import { emptyEntry, MAX_ENTRIES, serializeTrackerStore, setStatus, snapshotFromCard, toggleTaskKey } from '../lib/trackerStorage';
import { createHookHarness } from '../components/hookTestHarness';
import { mergeLegacyIntoStore, useTracker } from './useTracker';

const NOW = 1_700_000_000_000;

const card: Card = {
  r: 1,
  n: 'MegaTestnet',
  id: 'surf-42',
  t: 'MEGA',
  g: 'S',
  b: ['live'],
  f: '$25M',
  tk: '1/1',
  h: 500,
  u: 'today',
  fit: ['zero'],
  best: { n: 'Claim faucet', ty: 'faucet', c: 'Free', m: '5 min' },
  tasks: [
    { title: 'Claim faucet', type: 'faucet', status: 'OPEN', cost: 0, timeMinutes: 5, url: null },
    { title: 'Swap', type: 'swap', status: 'OPEN', cost: 0, timeMinutes: 5, url: null },
    { title: 'Closed task', type: 'test', status: 'CLOSED', cost: 0, timeMinutes: 5, url: null },
  ],
  sc: 90,
  sub: [9, 9, null],
  url: null,
};

const faucetKey = JSON.stringify(['surf-42', 'Claim faucet', 'faucet', 0]);
const swapKey = JSON.stringify(['surf-42', 'Swap', 'swap', 0]);
const closedKey = JSON.stringify(['surf-42', 'Closed task', 'test', 0]);
const legacyFaucetKey = JSON.stringify(['MegaTestnet', 'Claim faucet', 'faucet', 0]);

describe('mergeLegacyIntoStore', () => {
  test('legacy saved projects become entries keyed by the live card with real snapshots', () => {
    const { store, skipped } = mergeLegacyIntoStore({ version: 1, entries: {} }, new Set(['surf-42']), new Set([faucetKey]), [card], NOW);
    const entry = store.entries['airdrop:surf-42'];
    expect(skipped).toBe(0);
    expect(entry.snapshot.name).toBe('MegaTestnet');
    expect(entry.snapshot.tasks!.map(t => t.key)).toEqual([faucetKey, swapKey, closedKey]);
    expect(entry.doneTaskKeys).toEqual([faucetKey]);
    expect(entry.status).toBe('ongoing');
  });

  test('legacy keys stored under card.n rekey onto card.id and map task keys to the primary form', () => {
    const { store, skipped } = mergeLegacyIntoStore({ version: 1, entries: {} }, new Set(['MegaTestnet']), new Set([legacyFaucetKey]), [card], NOW);
    expect(skipped).toBe(0);
    expect(Object.keys(store.entries)).toEqual(['airdrop:surf-42']);
    expect(store.entries['airdrop:surf-42'].doneTaskKeys).toEqual([faucetKey]);
  });

  test('a stored entry the user already changed keeps its edits and gains the legacy ticks', () => {
    const key = 'airdrop:surf-42';
    const mine = setStatus({ ...emptyEntry(key, 'pending', snapshotFromCard(card, NOW - 50), NOW - 50), notes: 'mine', walletTag: '0xabc' }, 'claimed', NOW - 10);
    const { store, skipped } = mergeLegacyIntoStore({ version: 1, entries: { [key]: mine } }, new Set(['surf-42']), new Set([faucetKey, swapKey]), [card], NOW);
    const entry = store.entries[key];
    expect(skipped).toBe(0);
    expect(entry.status).toBe('claimed');
    expect(entry.statusManual).toBe(true);
    expect(entry.notes).toBe('mine');
    expect(entry.walletTag).toBe('0xabc');
    expect(entry.updatedAt).toBe(NOW - 10);
    expect(entry.doneTaskKeys).toEqual([faucetKey, swapKey]);
  });

  test('legacy merge does not resurrect a task the user already unticked on an existing entry', () => {
    const key = 'airdrop:surf-42';
    const base = { ...emptyEntry(key, 'ongoing', snapshotFromCard(card, NOW - 50), NOW - 50), doneTaskKeys: [faucetKey] };
    const unticked = toggleTaskKey(base, faucetKey, NOW - 10);
    const { store, skipped } = mergeLegacyIntoStore(
      { version: 1, entries: { [key]: unticked } },
      new Set(['surf-42']),
      new Set([faucetKey, swapKey]),
      [card],
      NOW,
    );
    expect(skipped).toBe(0);
    expect(store.entries[key].doneTaskKeys).toEqual([swapKey]);
  });

  test('a non-manual stored entry matched by a live card gets its status re-derived from open tasks', () => {
    const key = 'airdrop:surf-42';
    const stale = { ...emptyEntry(key, 'done', { name: 'surf-42', chains: [], capturedAt: 0 }, NOW - 50), doneTaskKeys: [closedKey] };
    const { store, skipped } = mergeLegacyIntoStore({ version: 1, entries: { [key]: stale } }, new Set(), new Set(), [card], NOW);
    expect(skipped).toBe(0);
    expect(store.entries[key].snapshot.name).toBe('MegaTestnet');
    expect(store.entries[key].status).toBe('pending');
  });

  test('projects missing from the live feed keep a readable snapshot', () => {
    const { store, skipped } = mergeLegacyIntoStore({ version: 1, entries: {} }, new Set(['ghost-project']), new Set(), [card], NOW);
    expect(skipped).toBe(0);
    expect(store.entries['airdrop:ghost-project'].snapshot.name).toBe('ghost-project');
  });

  test('an empty store and no legacy keys return the same store object', () => {
    const store: TrackerStoreV1 = { version: 1, entries: {} };
    const result = mergeLegacyIntoStore(store, new Set(), new Set(), [card], NOW);
    expect(result.store).toBe(store);
    expect(result.skipped).toBe(0);
  });

  test('caps legacy migration at MAX_ENTRIES, prefers live cards over ghosts, and reports skipped count', () => {
    const entries: Record<string, TrackerEntry> = {};
    for (let i = 0; i < MAX_ENTRIES - 1; i += 1) {
      entries[`drop:d-${i}`] = emptyEntry(`drop:d-${i}`, 'pending', { name: `Drop ${i}`, chains: [], capturedAt: NOW - 10 }, NOW - 10);
    }
    const { store, skipped } = mergeLegacyIntoStore(
      { version: 1, entries },
      new Set(['ghost-1', 'ghost-2', 'surf-42']),
      new Set([faucetKey]),
      [card],
      NOW,
    );
    expect(Object.keys(store.entries)).toHaveLength(MAX_ENTRIES);
    expect(store.entries['airdrop:surf-42']).toBeDefined();
    expect(store.entries['airdrop:surf-42'].doneTaskKeys).toEqual([faucetKey]);
    expect(store.entries['airdrop:ghost-1']).toBeUndefined();
    expect(store.entries['airdrop:ghost-2']).toBeUndefined();
    expect(skipped).toBe(2);
  });

  test('merges legacy ticks into an already-tracked entry even when the store is at MAX_ENTRIES', () => {
    const key = 'airdrop:surf-42';
    const entries: Record<string, TrackerEntry> = {
      [key]: emptyEntry(key, 'pending', snapshotFromCard(card, NOW - 20), NOW - 20),
    };
    for (let i = 0; i < MAX_ENTRIES - 1; i += 1) {
      entries[`drop:d-${i}`] = emptyEntry(`drop:d-${i}`, 'pending', { name: `Drop ${i}`, chains: [], capturedAt: NOW - 10 }, NOW - 10);
    }
    const { store, skipped } = mergeLegacyIntoStore(
      { version: 1, entries },
      new Set(['surf-42']),
      new Set([faucetKey]),
      [card],
      NOW,
    );
    expect(skipped).toBe(0);
    expect(Object.keys(store.entries)).toHaveLength(MAX_ENTRIES);
    expect(store.entries[key].doneTaskKeys).toEqual([faucetKey]);
  });

  test('when the store is full and every legacy key is new, returns the same store reference and distinct skipped count', () => {
    const entries: Record<string, TrackerEntry> = {};
    for (let i = 0; i < MAX_ENTRIES; i += 1) {
      entries[`drop:d-${i}`] = emptyEntry(`drop:d-${i}`, 'pending', { name: `Drop ${i}`, chains: [], capturedAt: NOW - 10 }, NOW - 10);
    }
    const fullStore: TrackerStoreV1 = { version: 1, entries };
    const result = mergeLegacyIntoStore(
      fullStore,
      new Set(['surf-42', 'MegaTestnet', 'ghost-1']),
      new Set(),
      [card],
      NOW,
    );
    expect(result.store).toBe(fullStore);
    expect(result.skipped).toBe(2);
  });

  test('skips dismissed legacy keys without resurrecting them or counting them as skipped', () => {
    const { store, skipped } = mergeLegacyIntoStore(
      { version: 1, entries: {} },
      new Set(['MegaTestnet', 'ghost-1']),
      new Set([legacyFaucetKey]),
      [card],
      NOW,
      new Set(['airdrop:surf-42']),
    );
    expect(skipped).toBe(0);
    expect(store.entries['airdrop:surf-42']).toBeUndefined();
    expect(store.entries['airdrop:ghost-1']).toBeDefined();
  });
});

function createMemoryStorage(): Storage {
  const data = new Map<string, string>();
  return {
    get length() {
      return data.size;
    },
    clear: () => data.clear(),
    getItem: key => data.get(key) ?? null,
    key: index => [...data.keys()][index] ?? null,
    removeItem: key => {
      data.delete(key);
    },
    setItem: (key, value) => {
      data.set(key, String(value));
    },
  };
}

describe('useTracker pending legacy upgrade tombstones', () => {
  const prevStorage = globalThis.localStorage;

  afterEach(() => {
    Object.defineProperty(globalThis, 'localStorage', { value: prevStorage, configurable: true, writable: true });
  });

  test('untracking a migrated legacy project while upgrade stays pending does not resurrect it on reload', () => {
    const storage = createMemoryStorage();
    Object.defineProperty(globalThis, 'localStorage', { value: storage, configurable: true, writable: true });

    const entries: Record<string, TrackerEntry> = {};
    for (let i = 0; i < MAX_ENTRIES - 1; i += 1) {
      entries[`drop:d-${i}`] = emptyEntry(`drop:d-${i}`, 'pending', { name: `Drop ${i}`, chains: [], capturedAt: NOW - 10 }, NOW - 10);
    }
    storage.setItem(TRACKER_STORAGE_KEY, serializeTrackerStore({ version: 1, entries }));
    storage.setItem('icq:saved-projects', JSON.stringify(['surf-42', 'ghost-1']));

    // Session 1: surf-42 migrates into the last slot while ghost-1 is skipped, keeping upgrade pending.
    const session1 = createHookHarness();
    let api1 = session1.render(() => useTracker([card], []));
    api1 = session1.render(() => useTracker([card], []));
    expect(api1.entries['airdrop:surf-42']).toBeDefined();
    expect(api1.entries['airdrop:ghost-1']).toBeUndefined();
    expect(storage.getItem('radar.tracker.legacy-done')).toBeNull();

    // User untracks the migrated legacy project.
    api1.untrack('airdrop:surf-42');
    api1 = session1.render(() => useTracker([card], []));
    expect(api1.entries['airdrop:surf-42']).toBeUndefined();
    session1.unmount();

    // Session 2: reload retries pending legacy upgrade; surf-42 stays removed while ghost-1 migrates.
    const session2 = createHookHarness();
    let api2 = session2.render(() => useTracker([card], []));
    api2 = session2.render(() => useTracker([card], []));
    expect(api2.entries['airdrop:surf-42']).toBeUndefined();
    expect(api2.entries['airdrop:ghost-1']).toBeDefined();
    expect(storage.getItem('radar.tracker.legacy-done')).toBe('1');
    expect(storage.getItem('radar.tracker.legacy-dismissed')).toBeNull();
    session2.unmount();
  });

  test('replace restore while upgrade is pending prevents previously skipped legacy projects from filling the restored store', () => {
    const storage = createMemoryStorage();
    Object.defineProperty(globalThis, 'localStorage', { value: storage, configurable: true, writable: true });

    const entries: Record<string, TrackerEntry> = {};
    for (let i = 0; i < MAX_ENTRIES - 1; i += 1) {
      entries[`drop:d-${i}`] = emptyEntry(`drop:d-${i}`, 'pending', { name: `Drop ${i}`, chains: [], capturedAt: NOW - 10 }, NOW - 10);
    }
    storage.setItem(TRACKER_STORAGE_KEY, serializeTrackerStore({ version: 1, entries }));
    storage.setItem('icq:saved-projects', JSON.stringify(['surf-42', 'ghost-1', 'ghost-2']));

    // Session 1: surf-42 migrates, ghost-1 and ghost-2 are skipped, leaving upgrade pending.
    const session1 = createHookHarness();
    let api1 = session1.render(() => useTracker([card], []));
    api1 = session1.render(() => useTracker([card], []));
    expect(storage.getItem('radar.tracker.legacy-done')).toBeNull();

    // User replaces the entire tracker with a smaller backup.
    const keepEntry = emptyEntry('drop:kept', 'ongoing', { name: 'Kept Drop', chains: [], capturedAt: NOW }, NOW);
    const skipped = api1.importBackup(
      { schema: 'web3-radar-tracker-v1', exportedAt: new Date(NOW).toISOString(), entries: [keepEntry] },
      'replace',
    );
    expect(skipped).toBe(0);
    api1 = session1.render(() => useTracker([card], []));
    expect(Object.keys(api1.entries)).toEqual(['drop:kept']);
    expect(storage.getItem('radar.tracker.legacy-done')).toBe('1');
    expect(storage.getItem('radar.tracker.legacy-dismissed')).toBeNull();
    session1.unmount();

    // Session 2: reload must keep only the replaced backup entries, without backfilling skipped legacy projects.
    const session2 = createHookHarness();
    let api2 = session2.render(() => useTracker([card], []));
    api2 = session2.render(() => useTracker([card], []));
    expect(Object.keys(api2.entries)).toEqual(['drop:kept']);
    session2.unmount();
  });

  test('replace restore before cards arrive prevents pending legacy projects from merging once cards load', () => {
    const storage = createMemoryStorage();
    Object.defineProperty(globalThis, 'localStorage', { value: storage, configurable: true, writable: true });
    storage.setItem('icq:saved-projects', JSON.stringify(['surf-42', 'ghost-1']));

    const harness = createHookHarness();
    let api = harness.render(() => useTracker([], []));
    const keepEntry = emptyEntry('drop:kept', 'ongoing', { name: 'Kept Drop', chains: [], capturedAt: NOW }, NOW);
    api.importBackup(
      { schema: 'web3-radar-tracker-v1', exportedAt: new Date(NOW).toISOString(), entries: [keepEntry] },
      'replace',
    );
    api = harness.render(() => useTracker([card], []));
    api = harness.render(() => useTracker([card], []));
    expect(Object.keys(api.entries)).toEqual(['drop:kept']);
    expect(storage.getItem('radar.tracker.legacy-done')).toBe('1');
    harness.unmount();
  });

  test('clearAll while upgrade is pending prevents previously skipped legacy projects from repopulating on reload', () => {
    const storage = createMemoryStorage();
    Object.defineProperty(globalThis, 'localStorage', { value: storage, configurable: true, writable: true });

    const entries: Record<string, TrackerEntry> = {};
    for (let i = 0; i < MAX_ENTRIES - 1; i += 1) {
      entries[`drop:d-${i}`] = emptyEntry(`drop:d-${i}`, 'pending', { name: `Drop ${i}`, chains: [], capturedAt: NOW - 10 }, NOW - 10);
    }
    storage.setItem(TRACKER_STORAGE_KEY, serializeTrackerStore({ version: 1, entries }));
    storage.setItem('icq:saved-projects', JSON.stringify(['surf-42', 'ghost-1']));

    const session1 = createHookHarness();
    let api1 = session1.render(() => useTracker([card], []));
    api1 = session1.render(() => useTracker([card], []));
    api1.clearAll();
    api1 = session1.render(() => useTracker([card], []));
    expect(Object.keys(api1.entries)).toEqual([]);
    session1.unmount();

    const session2 = createHookHarness();
    let api2 = session2.render(() => useTracker([card], []));
    api2 = session2.render(() => useTracker([card], []));
    expect(Object.keys(api2.entries)).toEqual([]);
    session2.unmount();
  });

  test('refreshes live catalog snapshots for tracked entries when cards update', () => {
    const storage = createMemoryStorage();
    Object.defineProperty(globalThis, 'localStorage', { value: storage, configurable: true, writable: true });
    storage.setItem('radar.tracker.legacy-done', '1');
    const stale = emptyEntry('airdrop:surf-42', 'pending', { name: 'OldName', chains: [], capturedAt: NOW - 100 }, NOW - 100);
    storage.setItem(TRACKER_STORAGE_KEY, serializeTrackerStore({ version: 1, entries: { 'airdrop:surf-42': stale } }));

    const harness = createHookHarness();
    let api = harness.render(() => useTracker([card], []));
    api = harness.render(() => useTracker([card], []));
    expect(api.entries['airdrop:surf-42'].snapshot.name).toBe('MegaTestnet');
    expect(api.entries['airdrop:surf-42'].snapshot.tasks).toHaveLength(3);
    harness.unmount();
  });
});
