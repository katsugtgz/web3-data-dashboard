import { describe, expect, test } from 'bun:test';
import type { Card, FeedItem } from '../../shared/types';
import {
  addCustomTask,
  applyAutoStatus,
  buildBackup,
  deriveAutoStatus,
  emptyEntry,
  entriesFromBackup,
  entryProgress,
  entryTaskProjectKey,
  isAirdropKey,
  mergeBackup,
  migrateLegacyWatchlist,
  parseBackup,
  parseTrackerStore,
  reconcileDropLinks,
  removeCustomTask,
  serializeTrackerStore,
  setNotes,
  setPriority,
  setStatus,
  setWalletTag,
  snapshotFromCard,
  snapshotFromDrop,
  toggleCustomTask,
  toggleTaskKey,
  trackerKeyForCard,
  trackerKeyForDrop,
} from './trackerStorage';
import { cardStorageKey, taskStorageKey } from '../hooks/useWatchlist';

const NOW = 1_700_000_000_000;

function card(overrides: Partial<Card> = {}): Card {
  return {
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
      { title: 'Bridge', type: 'bridge', status: 'OPEN', cost: 2, timeMinutes: 10, url: 'https://bridge.test' },
    ],
    sc: 90,
    sub: [9, 9, null],
    url: 'https://mega.test',
    ...overrides,
  };
}

function drop(overrides: Partial<FeedItem> = {}): FeedItem {
  return {
    id: 'drop-1',
    project: 'Acme',
    ticker: 'ACME',
    chains: ['Base'],
    taskTypes: ['quest'],
    summary: 'Do the quest.',
    links: [{ url: 'https://app.acme.xyz/quest', known: true }],
    sources: [],
    sourceCount: 1,
    score: 0.8,
    risk: { level: 'ok', reasons: [] },
    steps: ['Connect wallet', 'Complete quest'],
    firstSeen: 100,
    lastSeen: 900,
    ...overrides,
  };
}

describe('tracker identity', () => {
  test('cards key on their storage key and drops key on their id', () => {
    expect(trackerKeyForCard(card())).toBe('airdrop:surf-42');
    expect(trackerKeyForDrop(drop())).toBe('drop:drop-1');
  });

  test('a drop with a live radar link resolves to the curated card key', () => {
    const index = new Map([['surf-42', card()]]);
    expect(trackerKeyForDrop(drop({ radarId: 'surf-42' }), index)).toBe('airdrop:surf-42');
    expect(trackerKeyForDrop(drop({ radarId: 'missing' }), index)).toBe('drop:drop-1');
  });

  test('task project keys strip the airdrop prefix only', () => {
    expect(entryTaskProjectKey({ key: 'airdrop:surf-42' })).toBe('surf-42');
    expect(entryTaskProjectKey({ key: 'drop:drop-1' })).toBe('drop:drop-1');
    expect(isAirdropKey('airdrop:x')).toBe(true);
    expect(isAirdropKey('drop:x')).toBe(false);
  });
});

describe('snapshots', () => {
  test('card snapshot keeps metadata and catalog task keys in order', () => {
    const snap = snapshotFromCard(card(), NOW);
    expect(snap.name).toBe('MegaTestnet');
    expect(snap.chains).toEqual([]);
    expect(snap.ticker).toBe('MEGA');
    expect(snap.tier).toBe('S');
    expect(snap.tasks?.map(t => t.key)).toEqual([
      taskStorageKey(cardStorageKey(card()), 'Claim faucet', 'faucet', 0),
      taskStorageKey(cardStorageKey(card()), 'Bridge', 'bridge', 0),
    ]);
    expect(snap.tasks?.[1].url).toBe('https://bridge.test/');
  });

  test('card risk badge becomes the snapshot risk level', () => {
    expect(snapshotFromCard(card({ b: ['risk'] }), NOW).riskLevel).toBe('risk');
  });

  test('drop snapshot maps steps to stable keys and drops unsafe urls', () => {
    const item = drop({ links: [{ url: 'javascript:alert(1)', known: false }], risk: { level: 'warn', reasons: [] } });
    const snap = snapshotFromDrop(item, NOW);
    expect(snap.url).toBeNull();
    expect(snap.riskLevel).toBe('warn');
    expect(snap.tasks?.map(t => t.title)).toEqual(['Connect wallet', 'Complete quest']);
    expect(new Set(snap.tasks?.map(t => t.key)).size).toBe(2);
  });
});

describe('status transitions', () => {
  test('auto status follows checklist progress', () => {
    expect(deriveAutoStatus(0, 3)).toBe('pending');
    expect(deriveAutoStatus(1, 3)).toBe('ongoing');
    expect(deriveAutoStatus(3, 3)).toBe('done');
    expect(deriveAutoStatus(0, 0)).toBe('pending');
  });

  test('a manual pick survives later checklist changes', () => {
    const entry = emptyEntry('drop:x', 'pending', snapshotFromDrop(drop(), NOW), NOW);
    const manual = setStatus(entry, 'claimed', NOW + 1);
    expect(manual.statusManual).toBe(true);
    const after = applyAutoStatus(manual, 2, 2, NOW + 2);
    expect(after.status).toBe('claimed');
  });

  test('un-managed entries track checklist progress', () => {
    const entry = emptyEntry('drop:x', 'pending', snapshotFromDrop(drop(), NOW), NOW);
    expect(applyAutoStatus(entry, 1, 2, NOW + 1).status).toBe('ongoing');
    expect(applyAutoStatus(entry, 2, 2, NOW + 1).status).toBe('done');
  });

  test('skipped and claimed are never auto-overwritten', () => {
    const entry = { ...emptyEntry('drop:x', 'skipped', snapshotFromDrop(drop(), NOW), NOW) };
    expect(applyAutoStatus(entry, 2, 2, NOW + 1).status).toBe('skipped');
  });
});

describe('field editing', () => {
  test('notes, wallet tag, and priority are trimmed to their limits', () => {
    const entry = emptyEntry('drop:x', 'pending', snapshotFromDrop(drop(), NOW), NOW);
    expect(setNotes(entry, 'x'.repeat(5000), NOW).notes).toHaveLength(1000);
    expect(setWalletTag(entry, 'w'.repeat(200), NOW).walletTag).toHaveLength(40);
    expect(setPriority(entry, 'high', NOW).priority).toBe('high');
    expect(setNotes(entry, 'hi', NOW + 5).updatedAt).toBe(NOW + 5);
  });

  test('custom tasks add, toggle, and remove', () => {
    const entry = emptyEntry('drop:x', 'pending', snapshotFromDrop(drop(), NOW), NOW);
    const added = addCustomTask(entry, '  Check discord  ', NOW);
    expect(added.customTasks).toHaveLength(1);
    expect(added.customTasks[0].title).toBe('Check discord');
    const toggled = toggleCustomTask(added, added.customTasks[0].id, NOW);
    expect(toggled.customTasks[0].done).toBe(true);
    const removed = removeCustomTask(toggled, added.customTasks[0].id, NOW);
    expect(removed.customTasks).toHaveLength(0);
    expect(addCustomTask(entry, '   ', NOW).customTasks).toHaveLength(0);
  });

  test('task key toggle is idempotent per key', () => {
    const entry = emptyEntry('drop:x', 'pending', snapshotFromDrop(drop(), NOW), NOW);
    const on = toggleTaskKey(entry, 'k1', NOW);
    expect(on.doneTaskKeys).toEqual(['k1']);
    expect(toggleTaskKey(on, 'k1', NOW).doneTaskKeys).toEqual([]);
  });

  test('progress counts catalog and custom tasks', () => {
    const item = drop({ steps: ['a', 'b'] });
    const entry = emptyEntry('drop:x', 'pending', snapshotFromDrop(item, NOW), NOW);
    const withCustom = toggleCustomTask(addCustomTask(entry, 'extra', NOW), entry.customTasks[0]?.id ?? '', NOW);
    const progress = entryProgress(toggleTaskKey(withCustom, entry.snapshot.tasks![0].key, NOW), new Set(), 2);
    expect(progress.done).toBe(1);
    expect(progress.total).toBe(3);
    expect(progress.percent).toBe(33);
  });
});

describe('store parsing', () => {
  test('malformed storage is ignored instead of throwing', () => {
    expect(parseTrackerStore('not json').entries).toEqual({});
    expect(parseTrackerStore(null).entries).toEqual({});
    expect(parseTrackerStore('[]').entries).toEqual({});
  });

  test('invalid and unknown-scheme entries are dropped, valid ones kept', () => {
    const valid = emptyEntry('airdrop:surf-42', 'pending', snapshotFromCard(card(), NOW), NOW);
    const store = parseTrackerStore(
      JSON.stringify({
        version: 1,
        entries: {
          'airdrop:surf-42': valid,
          'evil:1': { ...valid, key: 'evil:1' },
          'drop:no-snapshot': { ...valid, key: 'drop:no-snapshot', snapshot: null },
        },
      }),
    );
    expect(Object.keys(store.entries)).toEqual(['airdrop:surf-42']);
  });

  test('round trip preserves the entry set', () => {
    const entry = setStatus(emptyEntry('drop:x', 'pending', snapshotFromDrop(drop(), NOW), NOW), 'done', NOW);
    const store = { version: 1 as const, entries: { 'drop:x': entry } };
    expect(Object.keys(parseTrackerStore(serializeTrackerStore(store)).entries)).toEqual(['drop:x']);
  });

  test('unsafe snapshot urls are stripped on parse', () => {
    const entry = emptyEntry('drop:x', 'pending', snapshotFromDrop(drop(), NOW), NOW);
    const raw = JSON.stringify({
      version: 1,
      entries: { 'drop:x': { ...entry, snapshot: { ...entry.snapshot, url: 'javascript:alert(1)' } } },
    });
    expect(parseTrackerStore(raw).entries['drop:x'].snapshot.url).toBeNull();
  });
});

describe('legacy migration', () => {
  test('saved projects become tracked entries with derived status', () => {
    const c = card();
    const doneKey = taskStorageKey(cardStorageKey(c), 'Claim faucet', 'faucet', 0);
    const store = migrateLegacyWatchlist(new Set(['surf-42']), new Set([doneKey]), [c], NOW);
    const entry = store.entries['airdrop:surf-42'];
    expect(entry).toBeDefined();
    expect(entry.status).toBe('ongoing');
    expect(entry.doneTaskKeys).toEqual([doneKey]);
    expect(entry.snapshot.name).toBe('MegaTestnet');
  });

  test('done-task-only projects are migrated too', () => {
    const c = card();
    const doneKey = taskStorageKey(cardStorageKey(c), 'Claim faucet', 'faucet', 0);
    const store = migrateLegacyWatchlist(new Set(), new Set([doneKey]), [c], NOW);
    expect(store.entries['airdrop:surf-42'].doneTaskKeys).toEqual([doneKey]);
  });

  test('projects missing from the live feed keep a readable snapshot', () => {
    const store = migrateLegacyWatchlist(new Set(['pendle:old-thing']), new Set(), [], NOW);
    const entry = store.entries['airdrop:pendle:old-thing'];
    expect(entry.snapshot.name).toBe('pendle:old-thing');
    expect(entry.status).toBe('pending');
  });

  test('malformed done-task keys are skipped without breaking migration', () => {
    const c = card();
    const store = migrateLegacyWatchlist(new Set(['surf-42']), new Set(['{oops']), [c], NOW);
    expect(store.entries['airdrop:surf-42'].doneTaskKeys).toEqual([]);
  });
});

describe('drop to airdrop reconciliation', () => {
  test('matched drops fold into the curated key, keeping personal fields', () => {
    const index = new Map([['surf-42', card()]]);
    const dropEntry = {
      ...setNotes(emptyEntry('drop:drop-1', 'pending', snapshotFromDrop(drop({ radarId: 'surf-42' }), NOW), NOW), 'note', NOW),
      doneTaskKeys: ['step-1'],
    };
    const cardEntry = {
      ...emptyEntry('airdrop:surf-42', 'ongoing', snapshotFromCard(card(), NOW), NOW - 10),
      walletTag: 'Main',
    };
    const store = reconcileDropLinks(
      { version: 1, entries: { 'drop:drop-1': dropEntry, 'airdrop:surf-42': cardEntry } },
      [drop({ radarId: 'surf-42' })],
      index,
    );
    expect(store.entries['drop:drop-1']).toBeUndefined();
    const merged = store.entries['airdrop:surf-42'];
    expect(merged.notes).toBe('note');
    expect(merged.walletTag).toBe('Main');
    expect(merged.doneTaskKeys).toEqual(['step-1']);
    expect(merged.kind).toBe('airdrop');
  });

  test('unlinked drops are left untouched', () => {
    const entry = emptyEntry('drop:drop-1', 'pending', snapshotFromDrop(drop(), NOW), NOW);
    const store = { version: 1 as const, entries: { 'drop:drop-1': entry } };
    expect(reconcileDropLinks(store, [drop()], new Map())).toEqual(store);
  });

  test('a lone linked drop becomes the curated entry', () => {
    const index = new Map([['surf-42', card()]]);
    const entry = emptyEntry('drop:drop-1', 'pending', snapshotFromDrop(drop({ radarId: 'surf-42' }), NOW), NOW);
    const store = reconcileDropLinks({ version: 1, entries: { 'drop:drop-1': entry } }, [drop({ radarId: 'surf-42' })], index);
    expect(Object.keys(store.entries)).toEqual(['airdrop:surf-42']);
  });
});

describe('backup and restore', () => {
  const entry = emptyEntry('airdrop:surf-42', 'ongoing', snapshotFromCard(card(), NOW), NOW);

  test('backup carries the schema and every entry', () => {
    const backup = buildBackup({ version: 1, entries: { 'airdrop:surf-42': entry } }, new Date('2026-12-01T00:00:00Z'));
    expect(backup.schema).toBe('web3-radar-tracker-v1');
    expect(backup.exportedAt).toBe('2026-12-01T00:00:00.000Z');
    expect(backup.entries).toHaveLength(1);
  });

  test('parse rejects bad JSON, wrong schema, and invalid entries', () => {
    expect(parseBackup('nope').ok).toBe(false);
    expect(parseBackup(JSON.stringify({ schema: 'other', entries: [] })).ok).toBe(false);
    expect(parseBackup(JSON.stringify({ schema: 'web3-radar-tracker-v1', entries: [{ key: 'x' }] })).ok).toBe(false);
  });

  test('parse accepts a valid payload', () => {
    const payload = buildBackup({ version: 1, entries: { 'airdrop:surf-42': entry } }, new Date(NOW));
    const parsed = parseBackup(JSON.stringify(payload));
    expect(parsed.ok).toBe(true);
    if (parsed.ok) expect(parsed.payload.entries[0].key).toBe('airdrop:surf-42');
  });

  test('merge keeps the newer entry and unions checklists', () => {
    const older = {
      ...emptyEntry('airdrop:surf-42', 'pending', snapshotFromCard(card(), NOW), NOW),
      doneTaskKeys: ['a'],
      notes: 'old',
    };
    const newer = {
      ...emptyEntry('airdrop:surf-42', 'done', snapshotFromCard(card(), NOW), NOW + 100),
      doneTaskKeys: ['b'],
      notes: 'new',
    };
    const merged = mergeBackup(
      { version: 1, entries: { 'airdrop:surf-42': older } },
      { schema: 'web3-radar-tracker-v1', exportedAt: '2026-12-01T00:00:00Z', entries: [newer] },
    );
    const result = merged.entries['airdrop:surf-42'];
    expect(result.status).toBe('done');
    expect(result.notes).toBe('new');
    expect(result.doneTaskKeys.sort()).toEqual(['a', 'b']);
  });

  test('replace builds a store from the payload only', () => {
    const store = entriesFromBackup({
      schema: 'web3-radar-tracker-v1',
      exportedAt: '2026-12-01T00:00:00Z',
      entries: [entry],
    });
    expect(Object.keys(store.entries)).toEqual(['airdrop:surf-42']);
  });
});
