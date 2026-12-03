import { afterEach, describe, expect, test } from 'bun:test';
import type { Card } from '../../shared/types';
import { restoreGlobals, saveGlobals, setGlobal } from '../lib/testGlobals';
import { emptyEntry, serializeTrackerStore, snapshotFromCard } from '../lib/trackerStorage';
import { TRACKER_STORAGE_KEY } from '../lib/trackerTypes';
import { createHookHarness } from '../components/hookTestHarness';
import { useTracker } from './useTracker';
import { useTrackerBridge } from './useTrackerBridge';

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
  ],
  sc: 90,
  sub: [9, 9, null],
  url: null,
};

const faucetKey = JSON.stringify(['surf-42', 'Claim faucet', 'faucet', 0]);
const legacyFaucetKey = JSON.stringify(['MegaTestnet', 'Claim faucet', 'faucet', 0]);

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

const savedGlobals = saveGlobals(['localStorage']);

afterEach(() => {
  restoreGlobals(savedGlobals);
});

function mount(cards: readonly Card[] = [card]) {
  const storage = createMemoryStorage();
  setGlobal('localStorage', storage);
  storage.setItem('radar.tracker.legacy-done', '1');
  const harness = createHookHarness();
  let bridge!: ReturnType<typeof useTrackerBridge>;
  const render = () => {
    harness.render(() => {
      const tracker = useTracker(cards, []);
      bridge = useTrackerBridge(tracker, cards);
      return null;
    });
    return bridge;
  };
  render();
  return { render, storage, harness };
}

describe('useTrackerBridge', () => {
  test('a card is saved as soon as it is tracked', () => {
    const { render } = mount();
    expect(render().saved.size).toBe(0);
    render().toggleSaved('surf-42');
    const bridge = render();
    expect([...bridge.saved]).toEqual(['surf-42']);
    expect(bridge.doneTasks.size).toBe(0);
  });

  test('untracking removes the card from saved and its tasks from doneTasks', () => {
    const { render } = mount();
    render().toggleSaved('surf-42');
    render().toggleCardTask(card, faucetKey);
    let bridge = render();
    expect([...bridge.saved]).toEqual(['surf-42']);
    expect([...bridge.doneTasks]).toEqual([faucetKey]);

    render().toggleSaved('surf-42');
    bridge = render();
    expect(bridge.saved.size).toBe(0);
    expect(bridge.doneTasks.size).toBe(0);
  });

  test('a legacy-key card is untracked through its canonical tracker key', () => {
    const storage = createMemoryStorage();
    setGlobal('localStorage', storage);
    storage.setItem('radar.tracker.legacy-done', '1');
    storage.setItem(
      TRACKER_STORAGE_KEY,
      serializeTrackerStore({ version: 1, entries: { 'airdrop:surf-42': emptyEntry('airdrop:surf-42', 'pending', snapshotFromCard(card, NOW), NOW) } }),
    );
    const harness = createHookHarness();
    let bridge!: ReturnType<typeof useTrackerBridge>;
    const render = () => {
      harness.render(() => {
        bridge = useTrackerBridge(useTracker([card], []), [card]);
        return null;
      });
      return bridge;
    };
    render();
    render().toggleSaved('surf-42', 'MegaTestnet');
    expect(render().saved.size).toBe(0);
    harness.unmount();
  });

  test('unticking a task stored under its legacy key clears it and tombstones both keys', () => {
    const storage = createMemoryStorage();
    setGlobal('localStorage', storage);
    storage.setItem('radar.tracker.legacy-done', '1');
    const seeded = {
      ...emptyEntry('airdrop:surf-42', 'ongoing', snapshotFromCard(card, NOW), NOW),
      doneTaskKeys: [legacyFaucetKey],
    };
    storage.setItem(TRACKER_STORAGE_KEY, serializeTrackerStore({ version: 1, entries: { 'airdrop:surf-42': seeded } }));
    const harness = createHookHarness();
    let bridge!: ReturnType<typeof useTrackerBridge>;
    const render = () => {
      harness.render(() => {
        bridge = useTrackerBridge(useTracker([card], []), [card]);
        return null;
      });
      return bridge;
    };
    expect([...render().doneTasks]).toEqual([legacyFaucetKey]);
    render().toggleCardTask(card, faucetKey, legacyFaucetKey);
    expect(render().doneTasks.size).toBe(0);
    const persisted = JSON.parse(storage.getItem(TRACKER_STORAGE_KEY)!);
    expect(persisted.entries['airdrop:surf-42'].doneTaskTombstones).toEqual([faucetKey, legacyFaucetKey]);
    harness.unmount();
  });

  test('toggling an unknown card key is a safe no-op', () => {
    const { render, harness } = mount();
    expect(() => render().toggleSaved('missing-card')).not.toThrow();
    expect(render().saved.size).toBe(0);
    harness.unmount();
  });

  test('a detail tick tracks an untracked card on demand', () => {
    const { render, harness } = mount();
    render().toggleCardTask(card, faucetKey);
    const bridge = render();
    expect([...bridge.saved]).toEqual(['surf-42']);
    expect([...bridge.doneTasks]).toEqual([faucetKey]);
    harness.unmount();
  });
});
