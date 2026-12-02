import { describe, expect, mock, test } from 'bun:test';
import { renderToStaticMarkup } from 'react-dom/server';
import type { Card, FeedItem } from '../../shared/types';
import type { FormatTab } from '../components/ExportModal';
import type { ExportScope } from '../lib/export/model';
import type { TrackerApi } from './useTracker';
import { type TrackerWiring, useTrackerWiring } from './useTrackerWiring';

const card = (id: string | null | undefined, n: string): Card => ({ id, n }) as Card;
const drop = (id: string): FeedItem => ({ id }) as FeedItem;

// 30 filtered items per panel: more than one rendered page, so the keys must not stop at the page.
const cards = Array.from({ length: 30 }, (_, i) => card(`c${i}`, `Card ${i}`));
const drops = Array.from({ length: 30 }, (_, i) => drop(`d${i}`));

type Input = Parameters<typeof useTrackerWiring>[0];

function mount(overrides: Partial<Input> = {}) {
  const resetStatus = mock(() => {});
  const tracker = {
    tracked: [],
    entries: {},
    count: 0,
    resetStatus,
    exportBackup: () => ({ schema: 'radar.tracker.backup.v1', exportedAt: '2026-01-01T00:00:00.000Z', entries: [] }),
  } as unknown as TrackerApi;
  const onOpenExport = mock((_scope: ExportScope, _tab?: FormatTab) => {});
  let wiring!: TrackerWiring;
  function Probe(props: Input) {
    wiring = useTrackerWiring(props);
    return null;
  }
  renderToStaticMarkup(
    <Probe
      tracker={tracker}
      searchRef={{ current: null }}
      tab="airdrops"
      filteredCards={cards}
      filteredDrops={drops}
      onOpenExport={onOpenExport}
      onSelectTab={() => {}}
      onBackupDone={() => {}}
      {...overrides}
    />,
  );
  return { wiring, onOpenExport, resetStatus };
}

describe('useTrackerWiring Current view keys', () => {
  test('Airdrops tab: every filtered card past the first page, and no drops', () => {
    const { wiring } = mount({ tab: 'airdrops' });
    expect(wiring.visibleCardKeys.size).toBe(30);
    expect(wiring.visibleCardKeys.has('airdrop:c29')).toBe(true);
    expect(wiring.visibleDropIds.size).toBe(0);
  });

  test('Drops tab: every filtered drop past the first page, and no cards', () => {
    const { wiring } = mount({ tab: 'drops' });
    expect(wiring.visibleDropIds.size).toBe(30);
    expect(wiring.visibleDropIds.has('d29')).toBe(true);
    expect(wiring.visibleCardKeys.size).toBe(0);
  });

  test('Tracker tab: neither panel is the current view', () => {
    const { wiring } = mount({ tab: 'tracker' });
    expect(wiring.visibleCardKeys.size).toBe(0);
    expect(wiring.visibleDropIds.size).toBe(0);
  });

  test('card keys follow the tracker key format, with the name as the id fallback', () => {
    const { wiring } = mount({
      filteredCards: [card('alpha', 'Alpha'), card(null, 'Bravo'), card(undefined, 'Charlie')],
      filteredDrops: [],
    });
    expect([...wiring.visibleCardKeys]).toEqual(['airdrop:alpha', 'airdrop:Bravo', 'airdrop:Charlie']);
  });
});

describe('useTrackerWiring tracker actions', () => {
  test('Restore opens the export dialog on the Backup tab', () => {
    const { wiring, onOpenExport } = mount();
    wiring.trackerProps.onRestore();
    expect(onOpenExport).toHaveBeenCalledTimes(1);
    expect(onOpenExport).toHaveBeenCalledWith('tracked', 'backup');
  });

  test('passes the status reset through to the panel', () => {
    const { wiring, resetStatus } = mount();
    expect(wiring.trackerProps.onResetStatus).toBe(resetStatus);
  });
});
