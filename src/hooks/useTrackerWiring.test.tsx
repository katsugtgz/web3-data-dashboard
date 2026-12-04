import { describe, expect, mock, test } from 'bun:test';
import { renderToStaticMarkup } from 'react-dom/server';
import type { Card, FeedItem } from '../../shared/types';
import type { FormatTab } from '../components/ExportModal';
import type { ToastState } from '../components/Toast';
import type { ExportScope } from '../lib/export/model';
import { TRACKER_BACKUP_SCHEMA } from '../lib/trackerTypes';
import { restoreGlobals, saveGlobals } from '../lib/testGlobals';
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
  const exportBackup = mock(() => ({
    schema: TRACKER_BACKUP_SCHEMA,
    exportedAt: '2026-01-01T00:00:00.000Z',
    entries: [],
  }));
  const tracker = {
    tracked: [],
    entries: {},
    count: 0,
    resetStatus,
    exportBackup,
  } as unknown as TrackerApi;
  const onOpenExport = mock((_scope: ExportScope, _tab?: FormatTab) => {});
  const onBackupDone = mock((_toast: ToastState) => {});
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
      onBackupDone={onBackupDone}
      {...overrides}
    />,
  );
  return { wiring, onOpenExport, resetStatus, exportBackup, onBackupDone };
}

describe('useTrackerWiring Current view keys', () => {
  test('Airdrops tab: every filtered card past the first page, and no drops', () => {
    const { wiring } = mount({ tab: 'airdrops' });
    expect(wiring.hasCurrentView).toBe(true);
    expect(wiring.visibleCardKeys.size).toBe(30);
    expect(wiring.visibleCardKeys.has('airdrop:c29')).toBe(true);
    expect(wiring.visibleDropIds.size).toBe(0);
  });

  test('Drops tab: every filtered drop past the first page, and no cards', () => {
    const { wiring } = mount({ tab: 'drops' });
    expect(wiring.hasCurrentView).toBe(true);
    expect(wiring.visibleDropIds.size).toBe(30);
    expect(wiring.visibleDropIds.has('d29')).toBe(true);
    expect(wiring.visibleCardKeys.size).toBe(0);
  });

  test('Tracker and Markets tabs: neither panel is the current view', () => {
    const trackerTab = mount({ tab: 'tracker' }).wiring;
    expect(trackerTab.hasCurrentView).toBe(false);
    expect(trackerTab.visibleCardKeys.size).toBe(0);
    expect(trackerTab.visibleDropIds.size).toBe(0);

    const marketsTab = mount({ tab: 'markets' }).wiring;
    expect(marketsTab.hasCurrentView).toBe(false);
    expect(marketsTab.visibleCardKeys.size).toBe(0);
    expect(marketsTab.visibleDropIds.size).toBe(0);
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

  test('Backup downloads a JSON blob from exportBackup and reports success toast', async () => {
    const { wiring, exportBackup, onBackupDone } = mount();
    const savedDocument = saveGlobals(['document']);
    const origCreateObjectURL = URL.createObjectURL;
    const origRevokeObjectURL = URL.revokeObjectURL;
    const origSetTimeout = globalThis.setTimeout;

    let capturedBlob: Blob | null = null;
    let clicked = 0;
    let appended = 0;
    let removed = 0;
    let scheduledRevoke: (() => void) | null = null;
    const anchor = {
      href: '',
      download: '',
      click() {
        clicked += 1;
      },
    };
    const revokedUrls: string[] = [];

    Object.defineProperty(globalThis, 'document', {
      value: {
        body: {
          appendChild(node: unknown) {
            expect(node).toBe(anchor);
            appended += 1;
            return node;
          },
          removeChild(node: unknown) {
            expect(node).toBe(anchor);
            removed += 1;
            return node;
          },
        },
        createElement(tag: string) {
          expect(tag).toBe('a');
          return anchor;
        },
      },
      configurable: true,
    });
    URL.createObjectURL = (blob: Blob | MediaSource) => {
      capturedBlob = blob as Blob;
      return 'blob:mock-backup';
    };
    URL.revokeObjectURL = (url: string) => {
      revokedUrls.push(url);
    };
    globalThis.setTimeout = ((fn: () => void) => {
      scheduledRevoke = fn;
      return 0 as unknown as ReturnType<typeof setTimeout>;
    }) as typeof setTimeout;

    try {
      wiring.trackerProps.onBackup();
      expect(exportBackup).toHaveBeenCalledTimes(1);
      expect(capturedBlob).not.toBeNull();
      expect(capturedBlob!.type).toMatch(/^application\/json\b/);
      expect(JSON.parse(await capturedBlob!.text())).toEqual({
        schema: TRACKER_BACKUP_SCHEMA,
        exportedAt: '2026-01-01T00:00:00.000Z',
        entries: [],
      });
      expect(anchor.href).toBe('blob:mock-backup');
      expect(anchor.download).toMatch(/^web3-radar-tracker-backup-.*\.json$/);
      expect(appended).toBe(1);
      expect(clicked).toBe(1);
      expect(removed).toBe(1);
      expect(onBackupDone).toHaveBeenCalledTimes(1);
      expect(onBackupDone).toHaveBeenCalledWith({ message: 'Backup downloaded.', tone: 'ok' });
      expect(scheduledRevoke).not.toBeNull();
      scheduledRevoke!();
      expect(revokedUrls).toEqual(['blob:mock-backup']);
    } finally {
      restoreGlobals(savedDocument);
      URL.createObjectURL = origCreateObjectURL;
      URL.revokeObjectURL = origRevokeObjectURL;
      globalThis.setTimeout = origSetTimeout;
    }
  });
});
