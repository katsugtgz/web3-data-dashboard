import { describe, expect, test } from 'bun:test';
import { renderToStaticMarkup } from 'react-dom/server';
import type { TrackerEntry } from '../lib/trackerTypes';
import { emptyEntry, addCustomTask, toggleTaskKey } from '../lib/trackerStorage';
import { buildTrackerViewRows, filterTrackerViewRows, sortRows } from '../hooks/useTrackerFilters';
import { entryProgress } from '../lib/trackerStorage';
import { TrackerStatusControl } from './TrackerStatusControl';

const NOW = 1_700_000_000_000;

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
    expect(html).toContain('Claimed');
    expect(html).not.toContain('Tidak diketahui');
  });
});
