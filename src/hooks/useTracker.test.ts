import { describe, expect, test } from 'bun:test';
import type { Card } from '../../shared/types';
import type { TrackerStoreV1 } from '../lib/trackerTypes';
import { emptyEntry, setStatus, snapshotFromCard } from '../lib/trackerStorage';
import { mergeLegacyIntoStore } from './useTracker';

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
    const store = mergeLegacyIntoStore({ version: 1, entries: {} }, new Set(['surf-42']), new Set([faucetKey]), [card], NOW);
    const entry = store.entries['airdrop:surf-42'];
    expect(entry.snapshot.name).toBe('MegaTestnet');
    expect(entry.snapshot.tasks!.map(t => t.key)).toEqual([faucetKey, swapKey, closedKey]);
    expect(entry.doneTaskKeys).toEqual([faucetKey]);
    expect(entry.status).toBe('ongoing');
  });

  test('legacy keys stored under card.n rekey onto card.id and map task keys to the primary form', () => {
    const store = mergeLegacyIntoStore({ version: 1, entries: {} }, new Set(['MegaTestnet']), new Set([legacyFaucetKey]), [card], NOW);
    expect(Object.keys(store.entries)).toEqual(['airdrop:surf-42']);
    expect(store.entries['airdrop:surf-42'].doneTaskKeys).toEqual([faucetKey]);
  });

  test('a stored entry the user already changed keeps its edits and gains the legacy ticks', () => {
    const key = 'airdrop:surf-42';
    const mine = setStatus({ ...emptyEntry(key, 'pending', snapshotFromCard(card, NOW - 50), NOW - 50), notes: 'mine', walletTag: '0xabc' }, 'claimed', NOW - 10);
    const store = mergeLegacyIntoStore({ version: 1, entries: { [key]: mine } }, new Set(['surf-42']), new Set([faucetKey, swapKey]), [card], NOW);
    const entry = store.entries[key];
    expect(entry.status).toBe('claimed');
    expect(entry.statusManual).toBe(true);
    expect(entry.notes).toBe('mine');
    expect(entry.walletTag).toBe('0xabc');
    expect(entry.doneTaskKeys).toEqual([faucetKey, swapKey]);
  });

  test('a non-manual stored entry matched by a live card gets its status re-derived from open tasks', () => {
    const key = 'airdrop:surf-42';
    const stale = { ...emptyEntry(key, 'done', { name: 'surf-42', chains: [], capturedAt: 0 }, NOW - 50), doneTaskKeys: [closedKey] };
    const store = mergeLegacyIntoStore({ version: 1, entries: { [key]: stale } }, new Set(), new Set(), [card], NOW);
    expect(store.entries[key].snapshot.name).toBe('MegaTestnet');
    expect(store.entries[key].status).toBe('pending');
  });

  test('projects missing from the live feed keep a readable snapshot', () => {
    const store = mergeLegacyIntoStore({ version: 1, entries: {} }, new Set(['ghost-project']), new Set(), [card], NOW);
    expect(store.entries['airdrop:ghost-project'].snapshot.name).toBe('ghost-project');
  });

  test('an empty store and no legacy keys return the same store object', () => {
    const store: TrackerStoreV1 = { version: 1, entries: {} };
    expect(mergeLegacyIntoStore(store, new Set(), new Set(), [card], NOW)).toBe(store);
  });
});
