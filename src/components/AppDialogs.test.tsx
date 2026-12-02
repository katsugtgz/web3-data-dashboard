import { describe, expect, test } from 'bun:test';
import { renderToStaticMarkup } from 'react-dom/server';
import { DEFAULT_AGENT_PROFILE } from '../hooks/useAgentProfile';
import { AppDialogs } from './AppDialogs';

const noop = () => {};
const emptyIndex = { byName: new Map(), byDomain: new Map(), byTicker: new Map() };
const emptyBackup = { schema: 'web3-radar-tracker-v1' as const, exportedAt: '', entries: [] };

type DialogProps = React.ComponentProps<typeof AppDialogs>;

/** Every dialog closed, so the markup holds only the toast slot. */
function renderDialogs(over: Partial<DialogProps> = {}): string {
  const props: DialogProps = {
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
  return renderToStaticMarkup(<AppDialogs {...props} />);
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
});
