import * as React from 'react';
import { describe, expect, test } from 'bun:test';
import { renderToStaticMarkup } from 'react-dom/server';
import { DEFAULT_AGENT_PROFILE } from '../hooks/useAgentProfile';
import { AppDialogs } from './AppDialogs';
import { ExportHost } from './ExportHost';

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
  const internals = (React as any).__CLIENT_INTERNALS_DO_NOT_USE_OR_WARN_USERS_THEY_CANNOT_UPGRADE;
  const slots: unknown[] = [];
  let cursor = 0;
  let effectFn: (() => void | (() => void)) | null = null;

  const same = (a: readonly unknown[], b: readonly unknown[]) =>
    a.length === b.length && a.every((v, i) => Object.is(v, b[i]));
  const dispatcher = {
    useEffectEvent: (fn: unknown) => fn,
    useEffect(fn: () => void | (() => void)) {
      effectFn = fn;
    },
    useMemo(fn: () => unknown, deps: readonly unknown[]) {
      const i = cursor++;
      const prev = slots[i] as { deps: readonly unknown[]; value: unknown } | undefined;
      if (!prev || !same(prev.deps, deps)) slots[i] = { deps, value: fn() };
      return (slots[i] as { value: unknown }).value;
    },
  };

  const renderOnce = (nextOver: Partial<DialogProps> = over) => {
    cursor = 0;
    effectFn = null;
    const prev = internals.H;
    internals.H = dispatcher;
    let tree: React.ReactElement<{ children: React.ReactElement[] }>;
    try {
      tree = AppDialogs(makeProps(nextOver)) as React.ReactElement<{ children: React.ReactElement[] }>;
    } finally {
      internals.H = prev;
    }
    const children = React.Children.toArray(tree.props.children) as React.ReactElement<Record<string, unknown>>[];
    const exportHost = children.find(el => el.type === ExportHost);
    const cleanup = effectFn ? (effectFn as () => void | (() => void))() : undefined;
    const timerArmed = typeof cleanup === 'function';
    if (typeof cleanup === 'function') cleanup();
    return { exportHostProps: exportHost?.props ?? {}, timerArmed };
  };

  return { renderOnce };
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
  });
});
