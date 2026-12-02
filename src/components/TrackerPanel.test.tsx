import * as React from 'react';
import type { ReactNode } from 'react';
import { describe, expect, test } from 'bun:test';
import { renderToStaticMarkup } from 'react-dom/server';
import type { TrackerEntry } from '../lib/trackerTypes';
import { emptyEntry, addCustomTask, toggleTaskKey } from '../lib/trackerStorage';
import { buildTrackerViewRows, filterTrackerViewRows, sortRows, useTrackerFilters } from '../hooks/useTrackerFilters';
import { entryProgress } from '../lib/trackerStorage';
import { TrackerStatusControl } from './TrackerStatusControl';
import { TrackerPanel, type TrackerPanelProps } from './TrackerPanel';

const NOW = 1_700_000_000_000;

type AnyProps = Record<string, any>;

/**
 * Runs a component or hook as a plain function with slot-based hook stubs, so handler
 * props can be called without a DOM. ponytail: covers useState, useRef, useMemo and
 * useCallback only; swap for a DOM test runner if the repo adds one.
 */
function createRenderer() {
  const internals = (React as any).__CLIENT_INTERNALS_DO_NOT_USE_OR_WARN_USERS_THEY_CANNOT_UPGRADE;
  const slots: unknown[] = [];
  let cursor = 0;
  const same = (a: readonly unknown[], b: readonly unknown[]) => a.length === b.length && a.every((v, i) => Object.is(v, b[i]));
  const memo = (fn: () => unknown, deps: readonly unknown[]) => {
    const i = cursor++;
    const prev = slots[i] as { deps: readonly unknown[]; value: unknown } | undefined;
    if (!prev || !same(prev.deps, deps)) slots[i] = { deps, value: fn() };
    return (slots[i] as { value: unknown }).value;
  };
  const dispatcher = {
    useState(init: unknown) {
      const i = cursor++;
      if (!(i in slots)) slots[i] = typeof init === 'function' ? (init as () => unknown)() : init;
      return [slots[i], (next: unknown) => { slots[i] = typeof next === 'function' ? (next as (v: unknown) => unknown)(slots[i]) : next; }];
    },
    useRef(init: unknown) {
      const i = cursor++;
      return (slots[i] ??= { current: init });
    },
    useMemo: memo,
    useCallback: (fn: unknown, deps: readonly unknown[]) => memo(() => fn, deps),
  };
  return {
    render<T>(fn: () => T): T {
      cursor = 0;
      const prev = internals.H;
      internals.H = dispatcher;
      try {
        return fn();
      } finally {
        internals.H = prev;
      }
    },
  };
}

/** Props of every host element in tree order, expanding function components. */
function hostProps(node: ReactNode, out: AnyProps[] = []): AnyProps[] {
  if (Array.isArray(node)) node.forEach(child => hostProps(child, out));
  else if (React.isValidElement<AnyProps>(node)) {
    const { type, props } = node;
    if (typeof type === 'function') hostProps((type as (p: AnyProps) => ReactNode)(props), out);
    else {
      out.push(props);
      hostProps(props.children, out);
    }
  }
  return out;
}

/** Props of the first host element matching `pick`; throws when it is not rendered. */
function firstProps(node: ReactNode, pick: (p: AnyProps) => boolean): AnyProps {
  const found = hostProps(node).find(pick);
  if (!found) throw new Error('element not rendered');
  return found;
}

function entry(key: string, name: string, overrides: Partial<TrackerEntry> = {}): TrackerEntry {
  const base = emptyEntry(
    key,
    'pending',
    { name, ticker: 'TKN', chains: ['Base'], tier: 'A', capturedAt: NOW, tasks: [
      { key: `${key}-t1`, title: 'One', type: 'claim' },
      { key: `${key}-t2`, title: 'Two', type: 'quest' },
    ] },
    NOW,
  );
  return { ...base, ...overrides };
}

const progressOf = (e: TrackerEntry) => entryProgress(e, new Set(), e.snapshot.tasks?.length ?? 0);

describe('tracker view rows', () => {
  test('search text covers name, ticker, chains, wallet, and notes', () => {
    const rows = buildTrackerViewRows(
      [entry('airdrop:a', 'Alpha', { walletTag: 'Main', notes: 'needs gas' })],
      progressOf,
    );
    expect(filterTrackerViewRows(rows, { status: 'all', source: 'all', priority: 'all', wallet: '', query: 'alpha' })).toHaveLength(1);
    expect(filterTrackerViewRows(rows, { status: 'all', source: 'all', priority: 'all', wallet: '', query: 'needs gas' })).toHaveLength(1);
    expect(filterTrackerViewRows(rows, { status: 'all', source: 'all', priority: 'all', wallet: '', query: 'zzz' })).toHaveLength(0);
  });

  test('status, source, priority, and wallet filters compose', () => {
    const rows = buildTrackerViewRows(
      [
        entry('airdrop:a', 'Alpha', { status: 'ongoing', priority: 'high', walletTag: 'Main' }),
        entry('drop:b', 'Beta', { status: 'done', priority: 'low', walletTag: 'Alt' }),
      ],
      progressOf,
    );
    expect(filterTrackerViewRows(rows, { status: 'ongoing', source: 'all', priority: 'all', wallet: '', query: '' })).toHaveLength(1);
    expect(filterTrackerViewRows(rows, { status: 'all', source: 'drop', priority: 'all', wallet: '', query: '' })[0].entry.snapshot.name).toBe('Beta');
    expect(filterTrackerViewRows(rows, { status: 'all', source: 'all', priority: 'high', wallet: 'Main', query: '' })).toHaveLength(1);
  });

  test('sorting orders by status, progress, and name', () => {
    const rows = buildTrackerViewRows(
      [
        entry('airdrop:a', 'Zeta', { status: 'pending' }),
        entry('airdrop:b', 'Alpha', { status: 'ongoing' }),
      ],
      progressOf,
    );
    expect(sortRows(rows, 'status')[0].entry.snapshot.name).toBe('Alpha');
    expect(sortRows(rows, 'name')[0].entry.snapshot.name).toBe('Alpha');
    const progressed = buildTrackerViewRows(
      [entry('airdrop:c', 'Mid', { doneTaskKeys: ['airdrop:c-t1'] }), entry('airdrop:d', 'None', {})],
      progressOf,
    );
    expect(sortRows(progressed, 'progress')[0].entry.snapshot.name).toBe('Mid');
  });

  test('progress counts catalog and custom tasks together', () => {
    let e = entry('airdrop:a', 'Alpha');
    e = toggleTaskKey(e, 'airdrop:a-t1', NOW);
    e = addCustomTask(e, 'Extra', NOW);
    expect(progressOf(e)).toEqual({ done: 1, total: 3, percent: 33 });
  });
});

describe('TrackerStatusControl', () => {
  test('untracked items render only the track star', () => {
    const html = renderToStaticMarkup(
      <TrackerStatusControl entry={undefined} tracked={false} onToggleTrack={() => {}} onChangeStatus={() => {}} name="Alpha" />,
    );
    expect(html).toContain('Track Alpha');
    expect(html).not.toContain('<select');
  });

  test('tracked items render the status select with the current value', () => {
    const html = renderToStaticMarkup(
      <TrackerStatusControl
        entry={entry('airdrop:a', 'Alpha', { status: 'done' })}
        tracked
        onToggleTrack={() => {}}
        onChangeStatus={() => {}}
        name="Alpha"
      />,
    );
    expect(html).toContain('<select');
    expect(html).toContain('status-done');
    expect(html).toContain('<option value="done" selected="">Done</option>');
    expect(html).not.toContain('<option value="claimed" selected');
    expect(html).not.toContain('Tidak diketahui');
  });
});

function panelProps(overrides: Partial<TrackerPanelProps> = {}): TrackerPanelProps {
  const noop = () => {};
  return {
    entries: [],
    searchRef: { current: null },
    onSetStatus: noop,
    onResetStatus: noop,
    onSetPriority: noop,
    onSetWalletTag: noop,
    onSetNotes: noop,
    onToggleTask: noop,
    onAddCustomTask: noop,
    onToggleCustomTask: noop,
    onRemoveCustomTask: noop,
    onRemoveEntry: noop,
    onOpenExport: noop,
    onBackup: noop,
    onRestore: noop,
    onGoAirdrops: noop,
    onGoDrops: noop,
    ...overrides,
  };
}

describe('TrackerPanel', () => {
  test('progress display ignores closed catalog tasks', () => {
    const tracked = entry('airdrop:a', 'Alpha', { doneTaskKeys: ['airdrop:a-t1'] });
    tracked.snapshot = {
      ...tracked.snapshot,
      tasks: [
        { key: 'airdrop:a-t1', title: 'One', type: 'claim' },
        { key: 'airdrop:a-t2', title: 'Two', type: 'quest', closed: true },
      ],
    };
    const html = renderToStaticMarkup(<TrackerPanel {...panelProps({ entries: [tracked] })} />);
    expect(html).toContain('tracker-progress-text">1/1<');
    expect(html).not.toContain('tracker-progress-text">1/2<');
  });

  test('ticking a task passes only the key, task key, and snapshot to onToggleTask', () => {
    const tracked = entry('airdrop:a', 'Alpha');
    const calls: unknown[][] = [];
    const props = panelProps({ entries: [tracked], onToggleTask: (...args: unknown[]) => { calls.push(args); } });
    const r = createRenderer();
    const element = (pick: (p: AnyProps) => boolean) => r.render(() => firstProps(TrackerPanel(props), pick));
    element(p => p['aria-label'] === 'Expand checklist for Alpha').onClick();
    element(p => p.type === 'checkbox').onChange();
    expect(calls).toEqual([['airdrop:a', 'airdrop:a-t1', tracked.snapshot]]);
  });
});

describe('TrackerPanel inline edits', () => {
  function setup() {
    const calls: string[] = [];
    const props = panelProps({
      entries: [entry('airdrop:a', 'Alpha', { walletTag: 'Main' })],
      onSetWalletTag: (_key, tag) => { calls.push(tag); },
    });
    const r = createRenderer();
    const walletInput = () => r.render(() => firstProps(TrackerPanel(props), p => p['aria-label'] === 'Wallet tag for Alpha'));
    return {
      calls,
      /** Types into the wallet tag input and returns the props of the render that holds the typed draft. */
      typed(text: string) {
        walletInput().onChange({ target: { value: text } });
        return walletInput();
      },
    };
  }

  test('Escape reverts an inline edit instead of saving it', () => {
    const { calls, typed } = setup();
    const input = typed('Spare');
    // React runs onBlur before it re-renders, so blur sees the same handlers as keydown.
    input.onKeyDown({ key: 'Escape', currentTarget: { blur: () => input.onBlur() } });
    expect(calls).toEqual([]);
  });

  test('Enter saves an inline edit', () => {
    const { calls, typed } = setup();
    const input = typed('Spare');
    input.onKeyDown({ key: 'Enter', currentTarget: { blur: () => input.onBlur() } });
    expect(calls).toEqual(['Spare']);
  });

  test('leaving the input saves an inline edit', () => {
    const { calls, typed } = setup();
    typed('Spare').onBlur();
    expect(calls).toEqual(['Spare']);
  });
});

describe('TrackerPanel status control', () => {
  const manual = entry('airdrop:a', 'Alpha', { status: 'claimed', statusManual: true });

  test('a manual status offers Auto as the way back to checklist-derived status', () => {
    const html = renderToStaticMarkup(<TrackerPanel {...panelProps({ entries: [manual] })} />);
    expect(html).toContain('<option value="auto">Auto</option>');
  });

  test('an automatic status shows the derived status and no Auto option', () => {
    const html = renderToStaticMarkup(<TrackerPanel {...panelProps({ entries: [entry('airdrop:a', 'Alpha', { status: 'ongoing' })] })} />);
    expect(html).toContain('<option value="ongoing" selected="">Ongoing</option>');
    expect(html).not.toContain('value="auto"');
  });

  test('choosing Auto calls onResetStatus and leaves the status alone', () => {
    const reset: string[] = [];
    const set: unknown[] = [];
    const props = panelProps({
      entries: [manual],
      onResetStatus: key => { reset.push(key); },
      onSetStatus: (...args: unknown[]) => { set.push(args); },
    });
    const r = createRenderer();
    r.render(() => firstProps(TrackerPanel(props), p => p['aria-label'] === 'Status for Alpha')).onChange({ target: { value: 'auto' } });
    expect(reset).toEqual(['airdrop:a']);
    expect(set).toEqual([]);
  });
});

describe('useTrackerFilters', () => {
  const rows = buildTrackerViewRows([entry('airdrop:a', 'Alpha')], progressOf);

  test('a whitespace-only search is not an active filter', () => {
    const r = createRenderer();
    r.render(() => useTrackerFilters(rows)).setQuery('   ');
    expect(r.render(() => useTrackerFilters(rows)).hasAnyFilter).toBe(false);
    r.render(() => useTrackerFilters(rows)).setQuery('alpha');
    expect(r.render(() => useTrackerFilters(rows)).hasAnyFilter).toBe(true);
  });

  test('wallet filter falls back to all wallets once the tag is gone', () => {
    const r = createRenderer();
    const withTag = (tag: string) => buildTrackerViewRows([entry('airdrop:a', 'Alpha', { walletTag: tag })], progressOf);
    r.render(() => useTrackerFilters(withTag('Main'))).setWallet('Main');
    expect(r.render(() => useTrackerFilters(withTag('Main'))).visible).toHaveLength(1);
    const after = r.render(() => useTrackerFilters(withTag('Alt')));
    expect(after.visible.map(row => row.entry.key)).toEqual(['airdrop:a']);
    expect(after.wallet).toBe('');
    expect(after.hasAnyFilter).toBe(false);
  });
});
