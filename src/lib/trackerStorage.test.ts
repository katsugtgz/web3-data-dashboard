import { describe, expect, test } from 'bun:test';
import type { Card, FeedItem } from '../../shared/types';
import type { TrackerEntry } from './trackerTypes';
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
  MAX_ENTRIES,
  mergeBackup,
  parseBackup,
  refreshEntrySnapshot,
  snapshotsEqual,
  parseTrackerStore,
  reconcileDropLinks,
  removeCustomTask,
  resetStatus,
  serializeTrackerStore,
  setNotes,
  setPriority,
  setStatus,
  setWalletTag,
  snapshotFromCard,
  snapshotFromDrop,
  syncAutoStatus,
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

  test('status re-derives from the entry itself, counting open snapshot tasks and custom tasks', () => {
    const snapshot = { ...snapshotFromCard(card(), NOW), tasks: [
      { key: 'a', title: 'A', type: 'x' },
      { key: 'b', title: 'B', type: 'x', closed: true },
    ] };
    const done = { ...emptyEntry('airdrop:surf-42', 'done', snapshot, NOW), doneTaskKeys: ['a'] };
    expect(syncAutoStatus({ ...done, status: 'ongoing' }, NOW + 1).status).toBe('done');
    expect(syncAutoStatus({ ...done, doneTaskKeys: [] }, NOW + 1).status).toBe('pending');
    const withCustom = addCustomTask({ ...done, doneTaskKeys: [] }, 'extra', NOW + 1);
    expect(syncAutoStatus(withCustom, NOW + 2).status).toBe('pending');
    expect(syncAutoStatus(toggleCustomTask(withCustom, withCustom.customTasks[0].id, NOW + 2), NOW + 2).status).toBe('ongoing');
    expect(syncAutoStatus({ ...done, statusManual: true, status: 'claimed' }, NOW + 1).status).toBe('claimed');
  });

  test('resetting status clears the manual override, stamps updatedAt and statusResetAt, and re-derives', () => {
    const snapshot = { ...snapshotFromCard(card(), NOW), tasks: [{ key: 'a', title: 'A', type: 'x' }] };
    const manual = setStatus({ ...emptyEntry('airdrop:surf-42', 'pending', snapshot, NOW), doneTaskKeys: ['a'] }, 'skipped', NOW + 1);
    const reset = resetStatus(manual, NOW + 2);
    expect(reset.statusManual).toBe(false);
    expect(reset.status).toBe('done');
    expect(reset.updatedAt).toBe(NOW + 2);
    expect(reset.statusResetAt).toBe(NOW + 2);

    const manualPending = setStatus(emptyEntry('airdrop:surf-42', 'pending', snapshot, NOW), 'pending', NOW + 1);
    const resetPending = resetStatus(manualPending, NOW + 5);
    expect(resetPending.status).toBe('pending');
    expect(resetPending.statusManual).toBe(false);
    expect(resetPending.updatedAt).toBe(NOW + 5);
    expect(resetPending.statusResetAt).toBe(NOW + 5);

    const remadeManual = setStatus(resetPending, 'claimed', NOW + 10);
    expect(remadeManual.statusManual).toBe(true);
    expect(remadeManual.updatedAt).toBe(NOW + 10);
    expect(remadeManual.statusResetAt).toBeUndefined();
  });

  test('un-ticking a task records a tombstone and ticking again clears it', () => {
    const entry = { ...emptyEntry('airdrop:surf-42', 'pending', snapshotFromCard(card(), NOW), NOW), doneTaskKeys: ['a'] };
    const off = toggleTaskKey(entry, 'a', NOW + 1);
    expect(off.doneTaskKeys).toEqual([]);
    expect(off.doneTaskTombstones).toEqual(['a']);
    const on = toggleTaskKey(off, 'a', NOW + 2);
    expect(on.doneTaskKeys).toEqual(['a']);
    expect(on.doneTaskTombstones).toEqual([]);
  });

  test('toggling a done legacy task key unticks it and normalizes onto the primary key', () => {
    const entry = { ...emptyEntry('airdrop:surf-42', 'pending', snapshotFromCard(card(), NOW), NOW), doneTaskKeys: ['legacy-key'] };
    const off = toggleTaskKey(entry, 'primary-key', NOW + 1, 'legacy-key');
    expect(off.doneTaskKeys).toEqual([]);
    expect(off.doneTaskTombstones).toContain('legacy-key');

    const empty = { ...entry, doneTaskKeys: [] };
    const on = toggleTaskKey(empty, 'primary-key', NOW + 2, 'legacy-key');
    expect(on.doneTaskKeys).toEqual(['primary-key']);
  });

  test('parse defaults tombstone fields on entries stored before they existed', () => {
    const entry = emptyEntry('drop:x', 'pending', snapshotFromDrop(drop(), NOW), NOW);
    const raw = JSON.stringify({ version: 1, entries: { 'drop:x': entry } });
    const parsed = parseTrackerStore(raw).entries['drop:x'];
    expect(parsed.doneTaskTombstones).toEqual([]);
    expect(parsed.customTaskTombstones).toEqual([]);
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
    const added = addCustomTask(entry, 'extra', NOW);
    const withCustom = toggleCustomTask(added, added.customTasks[0].id, NOW);
    const progress = entryProgress(toggleTaskKey(withCustom, entry.snapshot.tasks![0].key, NOW), new Set(), 2);
    expect(progress.done).toBe(2);
    expect(progress.total).toBe(3);
    expect(progress.percent).toBe(67);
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

  test('out-of-range timestamps are clamped into the valid Date range on parse', () => {
    const entry = emptyEntry('drop:x', 'pending', snapshotFromDrop(drop(), NOW), NOW);
    const raw = JSON.stringify({
      version: 1,
      entries: {
        'drop:x': {
          ...entry,
          addedAt: -5,
          updatedAt: 9e15,
          snapshot: { ...entry.snapshot, capturedAt: Number.MAX_VALUE },
        },
      },
    });
    const parsed = parseTrackerStore(raw).entries['drop:x'];
    expect(parsed.addedAt).toBe(0);
    expect(parsed.updatedAt).toBe(8.64e15);
    expect(parsed.snapshot.capturedAt).toBe(8.64e15);
    expect(() => new Date(parsed.updatedAt).toISOString()).not.toThrow();
  });

  test('backup entries with out-of-range timestamps are clamped too', () => {
    const entry = emptyEntry('drop:x', 'pending', snapshotFromDrop(drop(), NOW), NOW);
    const raw = JSON.stringify({
      schema: 'web3-radar-tracker-v1',
      exportedAt: '2026-12-01T00:00:00Z',
      entries: [{ ...entry, updatedAt: 1e20, snapshot: { ...entry.snapshot, capturedAt: -1 } }],
    });
    const parsed = parseBackup(raw);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(parsed.payload.entries[0].updatedAt).toBe(8.64e15);
    expect(parsed.payload.entries[0].snapshot.capturedAt).toBe(0);
  });

  test('statusResetAt is preserved when finite and positive, clamped to Date range, and omitted otherwise', () => {
    const entry = emptyEntry('drop:x', 'pending', snapshotFromDrop(drop(), NOW), NOW);
    const store = parseTrackerStore(
      JSON.stringify({
        version: 1,
        entries: {
          'drop:pos': { ...entry, key: 'drop:pos', statusResetAt: NOW + 50 },
          'drop:huge': { ...entry, key: 'drop:huge', statusResetAt: 1e20 },
          'drop:zero': { ...entry, key: 'drop:zero', statusResetAt: 0 },
          'drop:neg': { ...entry, key: 'drop:neg', statusResetAt: -10 },
          'drop:bad': { ...entry, key: 'drop:bad', statusResetAt: 'nope' },
        },
      }),
    );
    expect(store.entries['drop:pos'].statusResetAt).toBe(NOW + 50);
    expect(store.entries['drop:huge'].statusResetAt).toBe(8.64e15);
    expect('statusResetAt' in store.entries['drop:zero']).toBe(false);
    expect('statusResetAt' in store.entries['drop:neg']).toBe(false);
    expect('statusResetAt' in store.entries['drop:bad']).toBe(false);
  });

  test('corrupt entries do not displace valid entries before the MAX_ENTRIES cap', () => {
    const rawEntries: Record<string, unknown> = {};
    for (let i = 0; i < 10; i += 1) rawEntries[`bad:${i}`] = { key: `bad:${i}`, snapshot: null };
    for (let i = 0; i < MAX_ENTRIES + 2; i += 1) {
      rawEntries[`drop:v-${i}`] = emptyEntry(`drop:v-${i}`, 'pending', snapshotFromDrop(drop(), NOW), NOW + i);
    }
    const store = parseTrackerStore(JSON.stringify({ version: 1, entries: rawEntries }));
    expect(Object.keys(store.entries)).toHaveLength(MAX_ENTRIES);
    expect(store.entries['drop:v-0']).toBeDefined();
    expect(store.entries[`drop:v-${MAX_ENTRIES - 1}`]).toBeDefined();
    expect(store.entries[`drop:v-${MAX_ENTRIES}`]).toBeUndefined();
  });
});

describe('snapshot refresh', () => {
  test('structural equality ignores capturedAt but tracks every content field', () => {
    const a = snapshotFromCard(card(), NOW);
    const same = { ...a, capturedAt: NOW + 500 };
    expect(snapshotsEqual(a, same)).toBe(true);
    expect(snapshotsEqual(a, { ...same, name: 'Other' })).toBe(false);
    expect(snapshotsEqual(a, { ...same, tasks: [] })).toBe(false);
    expect(snapshotsEqual(a, { ...same, chains: ['Base'] })).toBe(false);
  });

  test('an unchanged live snapshot returns the same entry object', () => {
    const entry = emptyEntry('airdrop:surf-42', 'pending', snapshotFromCard(card(), NOW - 100), NOW - 100);
    const refreshed = refreshEntrySnapshot(entry, snapshotFromCard(card(), NOW));
    expect(refreshed).toBe(entry);
  });

  test('a changed live snapshot replaces the entry, and an older capture never regresses it', () => {
    const entry = { ...emptyEntry('airdrop:surf-42', 'pending', snapshotFromCard(card(), NOW), NOW), doneTaskKeys: ['k'] };
    const changed = { ...snapshotFromCard(card(), NOW + 10), name: 'Renamed' };
    const refreshed = refreshEntrySnapshot(entry, changed);
    expect(refreshed).not.toBe(entry);
    expect(refreshed.snapshot.name).toBe('Renamed');
    expect(refreshed.doneTaskKeys).toEqual(['k']);
    expect(refreshEntrySnapshot(entry, snapshotFromCard(card(), NOW - 5))).toBe(entry);
  });

  test('an archived entry with capturedAt 0 still refreshes when matched by a live card', () => {
    const archived = emptyEntry('airdrop:surf-42', 'pending', { name: 'Old', chains: [], capturedAt: 0 }, NOW);
    const refreshed = refreshEntrySnapshot(archived, snapshotFromCard(card(), NOW));
    expect(refreshed.snapshot.name).toBe('MegaTestnet');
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

  test('a newer auto drop status never displaces a manual status on the airdrop entry', () => {
    const index = new Map([['surf-42', card()]]);
    const dropEntry = emptyEntry('drop:drop-1', 'pending', snapshotFromDrop(drop({ radarId: 'surf-42' }), NOW), NOW + 500);
    const cardEntry = setStatus(emptyEntry('airdrop:surf-42', 'pending', snapshotFromCard(card(), NOW), NOW - 10), 'claimed', NOW - 5);
    const store = reconcileDropLinks(
      { version: 1, entries: { 'drop:drop-1': dropEntry, 'airdrop:surf-42': cardEntry } },
      [drop({ radarId: 'surf-42' })],
      index,
    );
    const merged = store.entries['airdrop:surf-42'];
    expect(merged.status).toBe('claimed');
    expect(merged.statusManual).toBe(true);
  });

  test('when neither side is manual the merged status is re-derived from the merged checklist', () => {
    const index = new Map([['surf-42', card()]]);
    const snapshot = snapshotFromCard(card(), NOW);
    const dropEntry = {
      ...emptyEntry('drop:drop-1', 'pending', snapshot, NOW),
      doneTaskKeys: [snapshot.tasks![0].key],
    };
    const cardEntry = {
      ...emptyEntry('airdrop:surf-42', 'ongoing', snapshot, NOW - 10),
      doneTaskKeys: snapshot.tasks!.slice(1).map(t => t.key),
    };
    const store = reconcileDropLinks(
      { version: 1, entries: { 'drop:drop-1': dropEntry, 'airdrop:surf-42': cardEntry } },
      [drop({ radarId: 'surf-42' })],
      index,
    );
    expect(store.entries['airdrop:surf-42'].status).toBe('done');
  });

  test('a padded radar id still folds the drop entry', () => {
    const index = new Map([['surf-42', card()]]);
    const entry = emptyEntry('drop:drop-1', 'pending', snapshotFromDrop(drop({ radarId: ' surf-42 ' }), NOW), NOW);
    const store = reconcileDropLinks({ version: 1, entries: { 'drop:drop-1': entry } }, [drop({ radarId: ' surf-42 ' })], index);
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
    const result = merged.store.entries['airdrop:surf-42'];
    expect(result.notes).toBe('new');
    expect(result.doneTaskKeys.sort()).toEqual(['a', 'b']);
  });

  test('merge re-derives an auto status from the merged checklist', () => {
    const snapshot = snapshotFromCard(card(), NOW);
    const [firstKey, secondKey] = snapshot.tasks!.map(t => t.key);
    const older = { ...emptyEntry('airdrop:surf-42', 'pending', snapshot, NOW), doneTaskKeys: [firstKey] };
    const newer = { ...emptyEntry('airdrop:surf-42', 'ongoing', snapshot, NOW + 100), doneTaskKeys: [secondKey] };
    const merged = mergeBackup(
      { version: 1, entries: { 'airdrop:surf-42': older } },
      { schema: 'web3-radar-tracker-v1', exportedAt: '2026-12-01T00:00:00Z', entries: [newer] },
    );
    expect(merged.store.entries['airdrop:surf-42'].status).toBe('done');
  });

  test('merge keeps a manual status from whichever side has it', () => {
    const snapshot = snapshotFromCard(card(), NOW);
    const olderManual = setStatus({ ...emptyEntry('airdrop:surf-42', 'pending', snapshot, NOW), doneTaskKeys: [] }, 'claimed', NOW + 1);
    const newerAuto = { ...emptyEntry('airdrop:surf-42', 'done', snapshot, NOW + 100), doneTaskKeys: snapshot.tasks!.map(t => t.key) };
    const merged = mergeBackup(
      { version: 1, entries: { 'airdrop:surf-42': olderManual } },
      { schema: 'web3-radar-tracker-v1', exportedAt: '2026-12-01T00:00:00Z', entries: [newerAuto] },
    );
    expect(merged.store.entries['airdrop:surf-42'].status).toBe('claimed');
    expect(merged.store.entries['airdrop:surf-42'].statusManual).toBe(true);
  });

  test('resetting a manual status survives merging an older manual backup', () => {
    const snapshot = snapshotFromCard(card(), NOW);
    const allTasks = snapshot.tasks!.map(t => t.key);
    const olderManual = setStatus(
      { ...emptyEntry('airdrop:surf-42', 'pending', snapshot, NOW), doneTaskKeys: allTasks },
      'skipped',
      NOW + 1,
    );
    const reset = resetStatus(olderManual, NOW + 100);
    const merged = mergeBackup(
      { version: 1, entries: { 'airdrop:surf-42': reset } },
      { schema: 'web3-radar-tracker-v1', exportedAt: '2026-12-01T00:00:00Z', entries: [olderManual] },
    );
    const result = merged.store.entries['airdrop:surf-42'];
    expect(result.status).toBe('done');
    expect(result.statusManual).toBe(false);
    expect(result.statusResetAt).toBe(NOW + 100);

    const laterManual = setStatus(reset, 'claimed', NOW + 200);
    const mergedWithReset = mergeBackup(
      { version: 1, entries: { 'airdrop:surf-42': laterManual } },
      { schema: 'web3-radar-tracker-v1', exportedAt: '2026-12-01T00:00:00Z', entries: [reset] },
    );
    expect(mergedWithReset.store.entries['airdrop:surf-42'].status).toBe('claimed');
    expect(mergedWithReset.store.entries['airdrop:surf-42'].statusManual).toBe(true);
  });

  test('clearing notes, walletTag, and priority on the newer entry survives merging an older backup', () => {
    const snapshot = snapshotFromCard(card(), NOW);
    const older = setPriority(
      setWalletTag(
        setNotes(emptyEntry('airdrop:surf-42', 'pending', snapshot, NOW), 'old note', NOW),
        '0xold',
        NOW,
      ),
      'high',
      NOW,
    );
    const newer = setPriority(
      setWalletTag(setNotes(older, '', NOW + 100), '', NOW + 100),
      '',
      NOW + 100,
    );
    const merged = mergeBackup(
      { version: 1, entries: { 'airdrop:surf-42': newer } },
      { schema: 'web3-radar-tracker-v1', exportedAt: '2026-12-01T00:00:00Z', entries: [older] },
    );
    const result = merged.store.entries['airdrop:surf-42'];
    expect(result.notes).toBe('');
    expect(result.walletTag).toBe('');
    expect(result.priority).toBe('');
  });

  test('an un-tick recorded on the newer side survives merging an older backup', () => {
    const snapshot = snapshotFromCard(card(), NOW);
    const taskKey = snapshot.tasks![0].key;
    const older = { ...emptyEntry('airdrop:surf-42', 'ongoing', snapshot, NOW), doneTaskKeys: [taskKey] };
    const newer = { ...emptyEntry('airdrop:surf-42', 'pending', snapshot, NOW + 100), doneTaskKeys: [], doneTaskTombstones: [taskKey] };
    const merged = mergeBackup(
      { version: 1, entries: { 'airdrop:surf-42': newer } },
      { schema: 'web3-radar-tracker-v1', exportedAt: '2026-12-01T00:00:00Z', entries: [older] },
    );
    expect(merged.store.entries['airdrop:surf-42'].doneTaskKeys).toEqual([]);
  });

  test('a tick on the older side survives merge unless the newer side removed it', () => {
    const snapshot = snapshotFromCard(card(), NOW);
    const taskKey = snapshot.tasks![0].key;
    const older = { ...emptyEntry('airdrop:surf-42', 'ongoing', snapshot, NOW), doneTaskKeys: [taskKey] };
    const newer = { ...emptyEntry('airdrop:surf-42', 'pending', snapshot, NOW + 100), doneTaskKeys: [] };
    const merged = mergeBackup(
      { version: 1, entries: { 'airdrop:surf-42': newer } },
      { schema: 'web3-radar-tracker-v1', exportedAt: '2026-12-01T00:00:00Z', entries: [older] },
    );
    expect(merged.store.entries['airdrop:surf-42'].doneTaskKeys).toEqual([taskKey]);
  });

  test('ticking a removed task again clears its tombstone so a later merge keeps it', () => {
    const snapshot = snapshotFromCard(card(), NOW);
    const taskKey = snapshot.tasks![0].key;
    const base = { ...emptyEntry('airdrop:surf-42', 'ongoing', snapshot, NOW), doneTaskKeys: [taskKey] };
    const unticked = toggleTaskKey(base, taskKey, NOW + 50);
    const current = toggleTaskKey(unticked, taskKey, NOW + 100);
    const merged = mergeBackup(
      { version: 1, entries: { 'airdrop:surf-42': current } },
      { schema: 'web3-radar-tracker-v1', exportedAt: '2026-12-01T00:00:00Z', entries: [base] },
    );
    expect(merged.store.entries['airdrop:surf-42'].doneTaskKeys).toEqual([taskKey]);
    expect(merged.store.entries['airdrop:surf-42'].doneTaskTombstones).toEqual([]);
  });

  test('a task re-ticked on the newer side survives merging an older backup carrying a tombstone', () => {
    const snapshot = snapshotFromCard(card(), NOW);
    const taskKey = snapshot.tasks![0].key;
    const initial = { ...emptyEntry('airdrop:surf-42', 'ongoing', snapshot, NOW), doneTaskKeys: [taskKey] };
    const olderUnticked = toggleTaskKey(initial, taskKey, NOW + 10);
    const newerReticked = toggleTaskKey(olderUnticked, taskKey, NOW + 100);
    const merged = mergeBackup(
      { version: 1, entries: { 'airdrop:surf-42': newerReticked } },
      { schema: 'web3-radar-tracker-v1', exportedAt: '2026-12-01T00:00:00Z', entries: [olderUnticked] },
    );
    expect(merged.store.entries['airdrop:surf-42'].doneTaskKeys).toEqual([taskKey]);
    expect(merged.store.entries['airdrop:surf-42'].doneTaskTombstones).toEqual([]);
  });

  test('a removed custom task is not resurrected by an older backup', () => {
    const snapshot = snapshotFromCard(card(), NOW);
    const withTask = addCustomTask(emptyEntry('airdrop:surf-42', 'pending', snapshot, NOW), 'extra', NOW);
    const id = withTask.customTasks[0].id;
    const older = { ...withTask, updatedAt: NOW };
    const newer = removeCustomTask(withTask, id, NOW + 100);
    const merged = mergeBackup(
      { version: 1, entries: { 'airdrop:surf-42': newer } },
      { schema: 'web3-radar-tracker-v1', exportedAt: '2026-12-01T00:00:00Z', entries: [older] },
    );
    expect(merged.store.entries['airdrop:surf-42'].customTasks).toEqual([]);
  });

  test('the newer side wins the done flag when a custom task exists on both sides', () => {
    const snapshot = snapshotFromCard(card(), NOW);
    const withTask = addCustomTask(emptyEntry('airdrop:surf-42', 'pending', snapshot, NOW), 'extra', NOW);
    const id = withTask.customTasks[0].id;
    const olderTicked = toggleCustomTask({ ...withTask, updatedAt: NOW }, id, NOW + 1);
    const newerUnticked = { ...withTask, updatedAt: NOW + 100 };
    const merged = mergeBackup(
      { version: 1, entries: { 'airdrop:surf-42': newerUnticked } },
      { schema: 'web3-radar-tracker-v1', exportedAt: '2026-12-01T00:00:00Z', entries: [olderTicked] },
    );
    expect(merged.store.entries['airdrop:surf-42'].customTasks[0].done).toBe(false);
  });

  test('replace builds a store from the payload only', () => {
    const { store, skipped } = entriesFromBackup({
      schema: 'web3-radar-tracker-v1',
      exportedAt: '2026-12-01T00:00:00Z',
      entries: [entry],
    });
    expect(Object.keys(store.entries)).toEqual(['airdrop:surf-42']);
    expect(skipped).toBe(0);
  });

  test('merge into a full store leaves new backup entries out and counts them', () => {
    const full: Record<string, TrackerEntry> = {};
    for (let i = 0; i < MAX_ENTRIES; i += 1) full[`drop:d-${i}`] = emptyEntry(`drop:d-${i}`, 'pending', snapshotFromDrop(drop(), NOW), NOW);
    const incoming = [emptyEntry('drop:extra', 'pending', snapshotFromDrop(drop(), NOW), NOW), full['drop:d-0']];
    const result = mergeBackup(
      { version: 1, entries: full },
      { schema: 'web3-radar-tracker-v1', exportedAt: '2026-12-01T00:00:00Z', entries: incoming },
    );
    expect(result.skipped).toBe(1);
    expect(Object.keys(result.store.entries)).toHaveLength(MAX_ENTRIES);
    expect(result.store.entries['drop:d-0']).toBeDefined();
    expect(result.store.entries['drop:extra']).toBeUndefined();
  });

  test('replace keeps the newest entries up to the cap and counts the rest', () => {
    const incoming = Array.from({ length: MAX_ENTRIES + 1 }, (_, i) =>
      emptyEntry(`drop:d-${i}`, 'pending', snapshotFromDrop(drop(), NOW), NOW + i),
    );
    const { store, skipped } = entriesFromBackup({
      schema: 'web3-radar-tracker-v1',
      exportedAt: '2026-12-01T00:00:00Z',
      entries: incoming,
    });
    expect(skipped).toBe(1);
    expect(Object.keys(store.entries)).toHaveLength(MAX_ENTRIES);
    expect(store.entries[`drop:d-${MAX_ENTRIES}`]).toBeDefined();
    expect(store.entries['drop:d-0']).toBeUndefined();
  });

  test('parseBackup deduplicates repeated keys via mergeEntries and preserves insertion order', () => {
    const snap = snapshotFromCard(card(), NOW);
    const first = { ...emptyEntry('airdrop:surf-42', 'pending', snap, NOW), doneTaskKeys: ['a'], notes: 'old' };
    const middle = emptyEntry('drop:drop-1', 'pending', snapshotFromDrop(drop(), NOW), NOW + 10);
    const second = { ...emptyEntry('airdrop:surf-42', 'pending', snap, NOW + 100), doneTaskKeys: ['b'], notes: 'new' };
    const parsed = parseBackup(
      JSON.stringify({
        schema: 'web3-radar-tracker-v1',
        exportedAt: '2026-12-01T00:00:00Z',
        entries: [first, middle, second],
      }),
    );
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(parsed.payload.entries).toHaveLength(2);
    expect(parsed.payload.entries.map(e => e.key)).toEqual(['airdrop:surf-42', 'drop:drop-1']);
    expect(parsed.payload.entries[0].notes).toBe('new');
    expect(parsed.payload.entries[0].doneTaskKeys.sort()).toEqual(['a', 'b']);
  });

  test('mergeBackup deduplicates repeated payload keys and counts distinct skipped keys', () => {
    const snap = snapshotFromDrop(drop(), NOW);
    const dupA = { ...emptyEntry('drop:dup', 'pending', snap, NOW), doneTaskKeys: ['a'] };
    const dupB = { ...emptyEntry('drop:dup', 'pending', snap, NOW + 50), doneTaskKeys: ['b'], notes: 'latest' };
    const mergedDup = mergeBackup(
      { version: 1, entries: {} },
      { schema: 'web3-radar-tracker-v1', exportedAt: '2026-12-01T00:00:00Z', entries: [dupA, dupB] },
    );
    expect(mergedDup.skipped).toBe(0);
    expect(mergedDup.store.entries['drop:dup'].doneTaskKeys.sort()).toEqual(['a', 'b']);
    expect(mergedDup.store.entries['drop:dup'].notes).toBe('latest');

    const full: Record<string, TrackerEntry> = {};
    for (let i = 0; i < MAX_ENTRIES; i += 1) full[`drop:d-${i}`] = emptyEntry(`drop:d-${i}`, 'pending', snap, NOW);
    const extraDup1 = emptyEntry('drop:extra-1', 'pending', snap, NOW);
    const extraDup2 = emptyEntry('drop:extra-1', 'pending', snap, NOW + 10);
    const extraOther = emptyEntry('drop:extra-2', 'pending', snap, NOW + 20);
    const result = mergeBackup(
      { version: 1, entries: full },
      { schema: 'web3-radar-tracker-v1', exportedAt: '2026-12-01T00:00:00Z', entries: [extraDup1, extraDup2, extraOther] },
    );
    expect(result.skipped).toBe(2);
    expect(Object.keys(result.store.entries)).toHaveLength(MAX_ENTRIES);
  });

  test('entriesFromBackup deduplicates repeated keys via mergeEntries and counts distinct skipped keys', () => {
    const snap = snapshotFromDrop(drop(), NOW);
    const dupA = { ...emptyEntry('drop:dup', 'pending', snap, NOW), doneTaskKeys: ['a'] };
    const dupB = { ...emptyEntry('drop:dup', 'pending', snap, NOW + 50), doneTaskKeys: ['b'], notes: 'merged' };
    const single = entriesFromBackup({
      schema: 'web3-radar-tracker-v1',
      exportedAt: '2026-12-01T00:00:00Z',
      entries: [dupA, dupB],
    });
    expect(single.skipped).toBe(0);
    expect(Object.keys(single.store.entries)).toEqual(['drop:dup']);
    expect(single.store.entries['drop:dup'].doneTaskKeys.sort()).toEqual(['a', 'b']);
    expect(single.store.entries['drop:dup'].notes).toBe('merged');

    const incoming = [
      ...Array.from({ length: MAX_ENTRIES + 1 }, (_, i) => emptyEntry(`drop:d-${i}`, 'pending', snap, NOW + i)),
      emptyEntry('drop:d-0', 'pending', snap, NOW + 1),
    ];
    const capped = entriesFromBackup({
      schema: 'web3-radar-tracker-v1',
      exportedAt: '2026-12-01T00:00:00Z',
      entries: incoming,
    });
    expect(capped.skipped).toBe(1);
    expect(Object.keys(capped.store.entries)).toHaveLength(MAX_ENTRIES);
  });
});
