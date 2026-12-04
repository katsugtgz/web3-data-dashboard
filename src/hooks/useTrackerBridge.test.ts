import { afterEach, describe, expect, test } from 'bun:test';
import type { Card } from '../../shared/types';
import type { ToastState } from '../components/Toast';
import { restoreGlobals, saveGlobals, setGlobal } from '../lib/testGlobals';
import {
  addCustomTask,
  emptyEntry,
  hasTrackerUserData,
  MAX_ENTRIES,
  serializeTrackerStore,
  setNotes,
  setStatus,
  setWalletTag,
  snapshotFromCard,
} from '../lib/trackerStorage';
import { TRACKER_STORAGE_KEY, type TrackerEntry } from '../lib/trackerTypes';
import { createHookHarness } from '../components/hookTestHarness';
import { useTracker } from './useTracker';
import { TRACKER_FULL_MESSAGE, useTrackerBridge } from './useTrackerBridge';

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

function mount(cards: readonly Card[] = [card], onToast?: (toast: ToastState) => void) {
  const storage = createMemoryStorage();
  setGlobal('localStorage', storage);
  storage.setItem('radar.tracker.legacy-done', '1');
  const harness = createHookHarness();
  let bridge!: ReturnType<typeof useTrackerBridge>;
  const render = () => {
    harness.render(() => {
      const tracker = useTracker(cards, []);
      bridge = useTrackerBridge(tracker, cards, onToast);
      return null;
    });
    return bridge;
  };
  render();
  return { render, storage, harness };
}

function fullStoreEntries(): Record<string, TrackerEntry> {
  const entries: Record<string, TrackerEntry> = {};
  for (let i = 0; i < MAX_ENTRIES; i += 1) {
    entries[`drop:d-${i}`] = emptyEntry(`drop:d-${i}`, 'pending', { name: `Drop ${i}`, chains: [], capturedAt: NOW }, NOW);
  }
  return entries;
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

  test('a card stored under its legacy key is untracked via the legacy fallback', () => {
    const storage = createMemoryStorage();
    setGlobal('localStorage', storage);
    storage.setItem('radar.tracker.legacy-done', '1');
    storage.setItem(
      TRACKER_STORAGE_KEY,
      serializeTrackerStore({
        version: 1,
        entries: { 'airdrop:MegaTestnet': emptyEntry('airdrop:MegaTestnet', 'pending', snapshotFromCard(card, NOW), NOW) },
      }),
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
    expect([...render().saved]).toEqual(['MegaTestnet']);
    render().toggleSaved('surf-42', 'MegaTestnet');
    expect(render().saved.size).toBe(0);
    const persisted = JSON.parse(storage.getItem(TRACKER_STORAGE_KEY)!);
    expect(persisted.entries['airdrop:MegaTestnet']).toBeUndefined();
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

  test('ticking a task or tracking a card when at MAX_ENTRIES surfaces a warning toast', () => {
    const storage = createMemoryStorage();
    setGlobal('localStorage', storage);
    storage.setItem('radar.tracker.legacy-done', '1');
    storage.setItem(TRACKER_STORAGE_KEY, serializeTrackerStore({ version: 1, entries: fullStoreEntries() }));
    const toasts: ToastState[] = [];
    const harness = createHookHarness();
    let bridge!: ReturnType<typeof useTrackerBridge>;
    const render = () => {
      harness.render(() => {
        bridge = useTrackerBridge(useTracker([card], []), [card], toast => toasts.push(toast));
        return null;
      });
      return bridge;
    };
    render();

    render().toggleCardTask(card, faucetKey);
    expect(render().doneTasks.size).toBe(0);
    expect(toasts).toEqual([{ message: TRACKER_FULL_MESSAGE, tone: 'warn' }]);

    render().trackCard(card);
    expect(render().saved.size).toBe(0);
    expect(toasts).toHaveLength(2);
    expect(toasts[1]).toEqual({ message: TRACKER_FULL_MESSAGE, tone: 'warn' });
    harness.unmount();
  });

  test('untracking an entry with user data offers Undo that restores notes, wallet, status, and custom tasks', () => {
    const storage = createMemoryStorage();
    setGlobal('localStorage', storage);
    storage.setItem('radar.tracker.legacy-done', '1');
    let rich = emptyEntry('airdrop:surf-42', 'pending', snapshotFromCard(card, NOW), NOW);
    rich = setStatus(rich, 'ongoing', NOW + 1);
    rich = setWalletTag(rich, '0xmain', NOW + 2);
    rich = setNotes(rich, 'keep my notes', NOW + 3);
    rich = addCustomTask(rich, 'Bridge daily', NOW + 4);
    rich = { ...rich, doneTaskKeys: [faucetKey] };
    expect(hasTrackerUserData(rich)).toBe(true);
    storage.setItem(TRACKER_STORAGE_KEY, serializeTrackerStore({ version: 1, entries: { 'airdrop:surf-42': rich } }));

    const toasts: ToastState[] = [];
    const harness = createHookHarness();
    let bridge!: ReturnType<typeof useTrackerBridge>;
    let latestEntries: Record<string, TrackerEntry> = {};
    const render = () => {
      harness.render(() => {
        const tracker = useTracker([card], []);
        latestEntries = tracker.entries;
        bridge = useTrackerBridge(tracker, [card], toast => toasts.push(toast));
        return null;
      });
      return bridge;
    };
    render();

    render().untrack('airdrop:surf-42');
    expect(render().saved.size).toBe(0);
    expect(toasts).toHaveLength(1);
    expect(toasts[0].tone).toBe('warn');
    expect(toasts[0].action?.label).toBe('Undo');

    toasts[0].action!.onClick();
    const afterUndo = render();
    expect([...afterUndo.saved]).toEqual(['surf-42']);
    expect([...afterUndo.doneTasks]).toEqual([faucetKey]);
    expect(latestEntries['airdrop:surf-42'].notes).toBe('keep my notes');
    expect(latestEntries['airdrop:surf-42'].walletTag).toBe('0xmain');
    expect(latestEntries['airdrop:surf-42'].status).toBe('ongoing');
    expect(latestEntries['airdrop:surf-42'].customTasks.map(t => t.title)).toEqual(['Bridge daily']);
    expect(toasts[1]).toEqual({ message: 'Restored MegaTestnet.', tone: 'ok' });
    harness.unmount();
  });

  test('untracking a plain entry without user edits emits no Undo toast', () => {
    const toasts: ToastState[] = [];
    const { render, harness } = mount([card], toast => toasts.push(toast));
    render().trackCard(card);
    render();
    render().untrack('airdrop:surf-42');
    expect(render().saved.size).toBe(0);
    expect(toasts).toEqual([]);
    harness.unmount();
  });

  test('back-to-back trackCard and toggleCardTask in one tick warns when the second crosses MAX_ENTRIES', () => {
    const card2: Card = { ...card, r: 2, id: 'surf-43', n: 'SecondCard', t: 'SEC' };
    const taskKey2 = JSON.stringify(['surf-43', 'Claim faucet', 'faucet', 0]);
    const entries = fullStoreEntries();
    delete entries[`drop:d-${MAX_ENTRIES - 1}`];

    const storage = createMemoryStorage();
    setGlobal('localStorage', storage);
    storage.setItem('radar.tracker.legacy-done', '1');
    storage.setItem(TRACKER_STORAGE_KEY, serializeTrackerStore({ version: 1, entries }));

    const toasts: ToastState[] = [];
    const harness = createHookHarness();
    let bridge!: ReturnType<typeof useTrackerBridge>;
    const render = () => {
      harness.render(() => {
        bridge = useTrackerBridge(useTracker([card, card2], []), [card, card2], toast => toasts.push(toast));
        return null;
      });
      return bridge;
    };
    const active = render();

    active.trackCard(card);
    active.toggleCardTask(card2, taskKey2);

    expect(toasts).toEqual([{ message: TRACKER_FULL_MESSAGE, tone: 'warn' }]);
    const after = render();
    expect([...after.saved]).toEqual(['surf-42']);
    expect([...after.doneTasks]).toEqual([]);
    harness.unmount();
  });
});
