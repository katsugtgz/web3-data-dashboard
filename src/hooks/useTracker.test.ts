import { afterEach, describe, expect, test } from 'bun:test';
import type { Card } from '../../shared/types';
import type { TrackerEntry, TrackerStoreV1 } from '../lib/trackerTypes';
import { TRACKER_STORAGE_KEY } from '../lib/trackerTypes';
import { emptyEntry, MAX_ENTRIES, serializeTrackerStore, setStatus, snapshotFromCard, toggleTaskKey } from '../lib/trackerStorage';
import { deriveAirdropSets } from '../lib/trackerStorage';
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

  test('legacy bare-slug sheet IDs resolve onto the current card ID before folding in', () => {
    const sheetCard = { ...card, id: 'asso7878:mega-testnet-1a2b3c4d', n: 'Mega Testnet' } as Card;
    const { store, skipped } = mergeLegacyIntoStore(
      { version: 1, entries: {} },
      new Set(['asso7878:mega-testnet']),
      new Set([JSON.stringify(['asso7878:mega-testnet', 'Claim faucet', 'faucet', 0])]),
      [sheetCard],
      NOW,
    );
    expect(skipped).toBe(0);
    expect(store.entries['airdrop:asso7878:mega-testnet-1a2b3c4d']).toBeDefined();
    expect(store.entries['airdrop:asso7878:mega-testnet']).toBeUndefined();
    expect(store.entries['airdrop:asso7878:mega-testnet-1a2b3c4d'].doneTaskKeys).toEqual([
      JSON.stringify(['asso7878:mega-testnet-1a2b3c4d', 'Claim faucet', 'faucet', 0]),
    ]);
  });

  test('a ghost legacy key still migrates verbatim when no card matches it', () => {
    const { store } = mergeLegacyIntoStore({ version: 1, entries: {} }, new Set(['asso7878:ghost']), new Set(), [card], NOW);
    expect(store.entries['airdrop:asso7878:ghost']).toBeDefined();
  });
});

describe('deriveAirdropSets', () => {
  test('saved and doneTasks come from airdrop entries only', () => {
    const airdrop = { ...emptyEntry('airdrop:surf-42', 'pending', snapshotFromCard(card, NOW), NOW), doneTaskKeys: [faucetKey, swapKey] };
    const dropEntry = { ...emptyEntry('drop:d1', 'pending', { name: 'D', chains: [], capturedAt: NOW }, NOW), doneTaskKeys: ['step'] };
    const { saved, doneTasks } = deriveAirdropSets({ 'airdrop:surf-42': airdrop, 'drop:d1': dropEntry });
    expect([...saved]).toEqual(['surf-42']);
    expect([...doneTasks].sort()).toEqual([faucetKey, swapKey].sort());
  });

  test('an empty store yields empty sets', () => {
    const { saved, doneTasks } = deriveAirdropSets({});
    expect(saved.size).toBe(0);
    expect(doneTasks.size).toBe(0);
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

  test('an unchanged live card does not write the store a second time', () => {
    const storage = createMemoryStorage();
    Object.defineProperty(globalThis, 'localStorage', { value: storage, configurable: true, writable: true });
    storage.setItem('radar.tracker.legacy-done', '1');
    // One real difference on the first refresh, then nothing afterward.
    const entry = emptyEntry('airdrop:surf-42', 'pending', { name: 'OldName', chains: [], capturedAt: NOW - 100 }, NOW - 100);
    storage.setItem(TRACKER_STORAGE_KEY, serializeTrackerStore({ version: 1, entries: { 'airdrop:surf-42': entry } }));

    let writes = 0;
    const originalSetItem = storage.setItem.bind(storage);
    storage.setItem = (key, value) => {
      if (key === TRACKER_STORAGE_KEY) writes += 1;
      originalSetItem(key, value);
    };

    const harness = createHookHarness();
    const cardsRef = { current: [card] as readonly Card[] };
    harness.render(() => useTracker(cardsRef.current, []));
    harness.render(() => useTracker(cardsRef.current, []));
    const writesAfterMount = writes;
    expect(writesAfterMount).toBe(1);
    // A fresh array with identical card content is still a no-op.
    cardsRef.current = [{ ...card }];
    harness.render(() => useTracker(cardsRef.current, []));
    expect(writes).toBe(writesAfterMount);
    harness.unmount();
  });

  test('closing a live card task updates the snapshot and auto-advances a non-manual entry', () => {
    const storage = createMemoryStorage();
    Object.defineProperty(globalThis, 'localStorage', { value: storage, configurable: true, writable: true });
    storage.setItem('radar.tracker.legacy-done', '1');
    const entry = {
      ...emptyEntry('airdrop:surf-42', 'ongoing', snapshotFromCard(card, NOW - 100), NOW - 100),
      doneTaskKeys: [faucetKey],
    };
    storage.setItem(TRACKER_STORAGE_KEY, serializeTrackerStore({ version: 1, entries: { 'airdrop:surf-42': entry } }));

    // The live catalog closes the unticked Swap task, leaving only the ticked faucet task open.
    const closedSwapCard = {
      ...card,
      tasks: card.tasks!.map(t => (t.title === 'Swap' ? { ...t, status: 'CLOSED' } : t)),
    } as Card;
    const harness = createHookHarness();
    let api = harness.render(() => useTracker([closedSwapCard], []));
    api = harness.render(() => useTracker([closedSwapCard], []));
    const updated = api.entries['airdrop:surf-42'];
    expect(updated.snapshot.tasks!.find(t => t.title === 'Swap')?.closed).toBe(true);
    expect(updated.status).toBe('done');
    harness.unmount();
  });

  test('a manual status survives a live card change', () => {
    const storage = createMemoryStorage();
    Object.defineProperty(globalThis, 'localStorage', { value: storage, configurable: true, writable: true });
    storage.setItem('radar.tracker.legacy-done', '1');
    const manual = setStatus(
      { ...emptyEntry('airdrop:surf-42', 'pending', snapshotFromCard(card, NOW - 100), NOW - 100), doneTaskKeys: [faucetKey] },
      'claimed',
      NOW - 50,
    );
    storage.setItem(TRACKER_STORAGE_KEY, serializeTrackerStore({ version: 1, entries: { 'airdrop:surf-42': manual } }));

    const closedCard = { ...card, tasks: card.tasks!.filter(t => t.status.toUpperCase() !== 'OPEN') } as Card;
    const harness = createHookHarness();
    let api = harness.render(() => useTracker([closedCard], []));
    api = harness.render(() => useTracker([closedCard], []));
    expect(api.entries['airdrop:surf-42'].status).toBe('claimed');
    harness.unmount();
  });
});

describe('useTracker task toggles feed the derived airdrop sets', () => {
  const prevStorage = globalThis.localStorage;

  afterEach(() => {
    Object.defineProperty(globalThis, 'localStorage', { value: prevStorage, configurable: true, writable: true });
  });

  function trackedSession() {
    const storage = createMemoryStorage();
    Object.defineProperty(globalThis, 'localStorage', { value: storage, configurable: true, writable: true });
    storage.setItem('radar.tracker.legacy-done', '1');
    storage.setItem(
      TRACKER_STORAGE_KEY,
      serializeTrackerStore({ version: 1, entries: { 'airdrop:surf-42': emptyEntry('airdrop:surf-42', 'pending', snapshotFromCard(card, NOW), NOW) } }),
    );
    const harness = createHookHarness();
    let api = harness.render(() => useTracker([card], []));
    api = harness.render(() => useTracker([card], []));
    return { harness, storage, current: () => api, rerender: () => (api = harness.render(() => useTracker([card], []))) };
  }

  test('ticking and unticking a primary task key walks pending -> ongoing -> done -> back', () => {
    const session = trackedSession();
    session.current().toggleTask('airdrop:surf-42', faucetKey, snapshotFromCard(card, NOW));
    session.rerender();
    let entry = session.current().entries['airdrop:surf-42'];
    expect(entry.doneTaskKeys).toEqual([faucetKey]);
    expect(entry.status).toBe('ongoing');
    expect([...deriveAirdropSets(session.current().entries).doneTasks]).toEqual([faucetKey]);

    session.current().toggleTask('airdrop:surf-42', swapKey, snapshotFromCard(card, NOW));
    session.rerender();
    entry = session.current().entries['airdrop:surf-42'];
    expect(entry.status).toBe('done');

    session.current().toggleTask('airdrop:surf-42', faucetKey, snapshotFromCard(card, NOW));
    session.rerender();
    expect(session.current().entries['airdrop:surf-42'].status).toBe('ongoing');
    session.harness.unmount();
  });

  test('a done legacy task key unticks cleanly when toggled with its primary key', () => {
    const session = trackedSession();
    session.current().toggleTask('airdrop:surf-42', faucetKey, snapshotFromCard(card, NOW), legacyFaucetKey);
    session.rerender();
    expect(session.current().entries['airdrop:surf-42'].doneTaskKeys).toEqual([faucetKey]);

    session.current().toggleTask('airdrop:surf-42', faucetKey, snapshotFromCard(card, NOW), legacyFaucetKey);
    session.rerender();
    const entry = session.current().entries['airdrop:surf-42'];
    expect(entry.doneTaskKeys).toEqual([]);
    expect(entry.doneTaskTombstones).toContain(faucetKey);
    session.harness.unmount();
  });

  test('untracking removes the card from both derived sets', () => {
    const session = trackedSession();
    expect([...deriveAirdropSets(session.current().entries).saved]).toEqual(['surf-42']);
    session.current().toggleTask('airdrop:surf-42', faucetKey, snapshotFromCard(card, NOW));
    session.rerender();
    expect(deriveAirdropSets(session.current().entries).doneTasks.size).toBe(1);

    session.current().untrack('airdrop:surf-42');
    session.rerender();
    const derived = deriveAirdropSets(session.current().entries);
    expect(derived.saved.size).toBe(0);
    expect(derived.doneTasks.size).toBe(0);
    session.harness.unmount();
  });
});

describe('useTracker synchronous cap and ref tracking', () => {
  const prevStorage = globalThis.localStorage;

  afterEach(() => {
    Object.defineProperty(globalThis, 'localStorage', { value: prevStorage, configurable: true, writable: true });
  });

  const card2: Card = {
    ...card,
    r: 2,
    id: 'surf-43',
    n: 'SecondCard',
    t: 'SEC',
  };
  const taskKey2 = JSON.stringify(['surf-43', 'Claim faucet', 'faucet', 0]);

  function seedEntries(count: number, extra: Record<string, TrackerEntry> = {}): Record<string, TrackerEntry> {
    const entries: Record<string, TrackerEntry> = { ...extra };
    for (let i = 0; i < count; i += 1) {
      entries[`drop:d-${i}`] = emptyEntry(`drop:d-${i}`, 'pending', { name: `Drop ${i}`, chains: [], capturedAt: NOW - 10 }, NOW - 10);
    }
    return entries;
  }

  function mountWith(initialEntries: Record<string, TrackerEntry>) {
    const storage = createMemoryStorage();
    Object.defineProperty(globalThis, 'localStorage', { value: storage, configurable: true, writable: true });
    storage.setItem('radar.tracker.legacy-done', '1');
    storage.setItem(TRACKER_STORAGE_KEY, serializeTrackerStore({ version: 1, entries: initialEntries }));
    const harness = createHookHarness();
    let api = harness.render(() => useTracker([card, card2], []));
    api = harness.render(() => useTracker([card, card2], []));
    return { harness, current: () => api, rerender: () => (api = harness.render(() => useTracker([card, card2], []))) };
  }

  test('consecutive trackCard calls in one tick respect MAX_ENTRIES and return false on the overflow write', () => {
    const session = mountWith(seedEntries(MAX_ENTRIES - 1));
    const api = session.current();

    expect(api.trackCard(card)).toBe(true);
    expect(api.trackCard(card2)).toBe(false);

    session.rerender();
    expect(session.current().entries['airdrop:surf-42']).toBeDefined();
    expect(session.current().entries['airdrop:surf-43']).toBeUndefined();
    expect(session.current().count).toBe(MAX_ENTRIES);
    session.harness.unmount();
  });

  test('trackCard followed by toggleTask for another card in one tick rejects the second write at MAX_ENTRIES', () => {
    const session = mountWith(seedEntries(MAX_ENTRIES - 1));
    const api = session.current();

    expect(api.trackCard(card)).toBe(true);
    expect(api.toggleTask('airdrop:surf-43', taskKey2, snapshotFromCard(card2, NOW))).toBe(false);

    session.rerender();
    expect(session.current().entries['airdrop:surf-42']).toBeDefined();
    expect(session.current().entries['airdrop:surf-43']).toBeUndefined();
    expect(session.current().count).toBe(MAX_ENTRIES);
    session.harness.unmount();
  });

  test('consecutive restoreEntry calls in one tick respect MAX_ENTRIES', () => {
    const session = mountWith(seedEntries(MAX_ENTRIES - 1));
    const api = session.current();
    const e1 = emptyEntry('airdrop:surf-42', 'pending', snapshotFromCard(card, NOW), NOW);
    const e2 = emptyEntry('airdrop:surf-43', 'pending', snapshotFromCard(card2, NOW), NOW);

    expect(api.restoreEntry(e1)).toBe(true);
    expect(api.restoreEntry(e2)).toBe(false);

    session.rerender();
    expect(session.current().entries['airdrop:surf-42']).toBeDefined();
    expect(session.current().entries['airdrop:surf-43']).toBeUndefined();
    expect(session.current().count).toBe(MAX_ENTRIES);
    session.harness.unmount();
  });

  test('untrack followed by duplicate untrack and trackCard in one tick uses synchronous state', () => {
    const session = mountWith(
      seedEntries(MAX_ENTRIES - 1, {
        'airdrop:surf-42': emptyEntry('airdrop:surf-42', 'pending', snapshotFromCard(card, NOW), NOW),
      }),
    );
    const api = session.current();

    const removed1 = api.untrack('airdrop:surf-42');
    const removed2 = api.untrack('airdrop:surf-42');
    const ok = api.trackCard(card2);

    expect(removed1).not.toBeNull();
    expect(removed2).toBeNull();
    expect(ok).toBe(true);

    session.rerender();
    expect(session.current().entries['airdrop:surf-42']).toBeUndefined();
    expect(session.current().entries['airdrop:surf-43']).toBeDefined();
    expect(session.current().count).toBe(MAX_ENTRIES);
    session.harness.unmount();
  });
});
