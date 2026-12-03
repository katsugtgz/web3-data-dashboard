import * as React from 'react';
import { describe, expect, test } from 'bun:test';
import { renderToStaticMarkup } from 'react-dom/server';
import { DEFAULT_AGENT_PROFILE } from '../hooks/useAgentProfile';
import type { Card } from '../../shared/types';
import { AppDialogs } from './AppDialogs';
import { CopyStatusBanner } from './CopyStatusBanner';
import { DetailDrawers } from './DetailDrawers';
import { ExportHost } from './ExportHost';
import { createHookHarness } from './hookTestHarness';

const noop = () => {};
const emptyIndex = { byName: new Map(), byDomain: new Map(), byTicker: new Map() };
const emptyBackup = { schema: 'web3-radar-tracker-v1' as const, exportedAt: '', entries: [] };

type DialogProps = React.ComponentProps<typeof AppDialogs>;

function makeProps(over: Partial<DialogProps> = {}): DialogProps {
  return {
    profile: DEFAULT_AGENT_PROFILE,
    copyFlow: { profileOpen: false, handleSaveProfile: noop, pendingCopyName: null, copyPendingNow: noop, closeProfile: noop },
    copyStatus: null,
    contributionOpen: false,
    onCloseContribution: noop,
    detail: null,
    dropsDetail: null,
    saved: false,
    doneTasks: new Set(),
    radarIndex: new Map(),
    logoIndex: emptyIndex,
    entries: {},
    onToggleSaved: noop,
    onToggleTask: noop,
    onCopyCardBrief: noop,
    onCopyItemBrief: noop,
    onOpenRadar: noop,
    onCloseCard: noop,
    onCloseItem: noop,
    onToggleTrackCard: noop,
    onToggleTrackDrop: noop,
    onStatusCard: noop,
    onStatusDrop: noop,
    exportOpen: false,
    exportScope: 'tracked',
    exportToast: null,
    onExportToast: noop,
    onDismissExportToast: noop,
    onCloseExport: noop,
    cards: [],
    drops: [],
    visibleCardKeys: new Set(),
    visibleDropIds: new Set(),
    onExportBackup: () => emptyBackup,
    onImportBackup: () => 0,
    toast: null,
    onDismissToast: noop,
    ...over,
  };
}

/** Renders AppDialogs to static HTML. */
function renderDialogs(over: Partial<DialogProps> = {}): string {
  return renderToStaticMarkup(<AppDialogs {...makeProps(over)} />);
}

/** Runs AppDialogs' top-level hooks directly to inspect timer gating and ExportHost props. */
function inspectDialogs(over: Partial<DialogProps> = {}) {
  const harness = createHookHarness();

  const renderOnce = (nextOver: Partial<DialogProps> = over) => {
    const { result, cleanupsRegistered } = harness.renderWithEffectInfo(
      () => AppDialogs(makeProps(nextOver)) as React.ReactElement<{ children: React.ReactElement[] }>,
    );
    const children = React.Children.toArray(result.props.children) as React.ReactElement<Record<string, unknown>>[];
    const exportHost = children.find(el => el.type === ExportHost);
    const detailDrawers = children.find(el => el.type === DetailDrawers);
    return {
      exportHostProps: exportHost?.props ?? {},
      detailDrawersProps: detailDrawers?.props ?? {},
      timerArmed: cleanupsRegistered > 0,
    };
  };

  return { renderOnce, unmount: harness.unmount };
}

const banners = (html: string) => html.match(/class="toast-banner/g) ?? [];

describe('AppDialogs toast slot', () => {
  test('renders one banner and the page toast wins over an export toast', () => {
    const html = renderDialogs({
      toast: { message: 'Brief copied.', tone: 'ok' },
      exportToast: { message: 'Excel workbook downloaded.', tone: 'ok' },
    });
    expect(banners(html)).toHaveLength(1);
    expect(html).toContain('Brief copied.');
    expect(html).not.toContain('Excel workbook downloaded.');
  });

  test('shows the export toast with its own tone when no page toast is set', () => {
    const html = renderDialogs({ exportToast: { message: 'Export failed. Try a smaller scope.', tone: 'warn' } });
    expect(banners(html)).toHaveLength(1);
    expect(html).toContain('toast-warn');
    expect(html).not.toContain('toast-ok');
    expect(html).toContain('Export failed. Try a smaller scope.');
    expect(html).toContain('aria-label="Dismiss notification"');
  });

  test('renders no banner without toasts', () => {
    expect(banners(renderDialogs())).toHaveLength(0);
  });

  test('suppresses the outer export toast banner while the export modal is open, keeping page toasts', () => {
    const exportOnly = renderDialogs({
      exportOpen: true,
      exportToast: { message: 'Excel workbook downloaded.', tone: 'ok' },
    });
    expect(banners(exportOnly)).toHaveLength(0);

    const withPageToast = renderDialogs({
      exportOpen: true,
      toast: { message: 'Brief copied.', tone: 'ok' },
      exportToast: { message: 'Excel workbook downloaded.', tone: 'ok' },
    });
    expect(banners(withPageToast)).toHaveLength(1);
    expect(withPageToast).toContain('Brief copied.');
  });

  test('pauses the export auto-dismiss timer while the export modal is open and forwards status and memoized entries', () => {
    const entries = {};
    const exportToast = { message: 'Excel workbook downloaded.', tone: 'ok' as const };
    const inspector = inspectDialogs();

    const whileOpen = inspector.renderOnce({ exportOpen: true, exportToast, entries, exportHasCurrentView: false });
    expect(whileOpen.timerArmed).toBe(false);
    expect(whileOpen.exportHostProps.status).toEqual(exportToast);
    expect(whileOpen.exportHostProps.hasCurrentView).toBe(false);

    const afterClose = inspector.renderOnce({ exportOpen: false, exportToast, entries, exportHasCurrentView: false });
    expect(afterClose.timerArmed).toBe(true);
    expect(afterClose.exportHostProps.entries).toBe(whileOpen.exportHostProps.entries);
    inspector.unmount();
  });

  test('renders action buttons in both Toast and CopyStatusBanner', () => {
    const undo = { message: 'Removed Acme from Tracker.', tone: 'warn' as const, action: { label: 'Undo', onClick: noop } };
    const toastHtml = renderDialogs({ exportToast: undo });
    expect(toastHtml).toContain('class="toast-action"');
    expect(toastHtml).toContain('>Undo<');

    const bannerHtml = renderToStaticMarkup(<CopyStatusBanner status={undo} />);
    expect(bannerHtml).toContain('copy-status-warn');
    expect(bannerHtml).toContain('class="copy-status-action"');
    expect(bannerHtml).toContain('>Undo<');
  });

  test('routes tracker toast inside DetailDrawers and hides outer banner while a detail drawer is open', () => {
    const detailCard = {
      r: 1,
      n: 'Acme',
      id: 'acme',
      t: null,
      g: 'A',
      b: ['live'],
      f: '$1M',
      tk: '1',
      h: 1,
      u: 'today',
      fit: ['zero'],
      best: { n: 'Task', ty: 'quest', c: 'Free', m: '1 min' },
      sc: 80,
      sub: [8, 8, null],
      url: null,
    } as Card;
    const fullWarn = { message: 'Tracker limit reached (2,000 entries).', tone: 'warn' as const };
    const inspector = inspectDialogs();
    const openState = inspector.renderOnce({ detail: detailCard, exportToast: fullWarn });
    expect(openState.detailDrawersProps.trackerStatus).toEqual(fullWarn);
    inspector.unmount();

    const closedHtml = renderDialogs({ detail: null, exportToast: fullWarn });
    expect(banners(closedHtml)).toHaveLength(1);
    const openHtml = renderDialogs({ detail: detailCard, exportToast: fullWarn });
    expect(banners(openHtml)).toHaveLength(0);
  });
});
