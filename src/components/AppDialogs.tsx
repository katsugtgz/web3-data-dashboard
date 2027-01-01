import type { AgentProfile, Card, FeedItem } from '../../shared/types';
import type { CopyStatus } from '../hooks/useCopyBriefController';
import type { ExportScope } from '../lib/export/model';
import type { BackupPayload, TrackerEntry } from '../lib/trackerTypes';
import type { ProjectLogoIndex } from '../lib/visualAssets';
import { useEffect, useEffectEvent, useMemo } from 'react';
import { AgentProfileDialog } from './AgentProfileDialog';
import { ContributionDialogLazy } from './ContributionDialogLazy';
import { DetailDrawers } from './DetailDrawers';
import { ExportHost } from './ExportHost';
import type { FormatTab } from './ExportModal';
import { Toast, type ToastState } from './Toast';

interface Props {
  profile: AgentProfile;
  copyFlow: {
    profileOpen: boolean;
    handleSaveProfile: (profile: AgentProfile) => void;
    pendingCopyName: string | null;
    copyPendingNow: () => void;
    closeProfile: () => void;
  };
  copyStatus: CopyStatus | null;
  contributionOpen: boolean;
  onCloseContribution: () => void;
  detail: Card | null;
  dropsDetail: FeedItem | null;
  dropsDetailsLive?: boolean;
  saved: boolean;
  doneTasks: Set<string>;
  radarIndex: ReadonlyMap<string, Card>;
  logoIndex: ProjectLogoIndex;
  entries: Readonly<Record<string, TrackerEntry>>;
  cardTrackerEntry?: TrackerEntry;
  dropTrackerEntry?: TrackerEntry;
  onToggleSaved: (key: string, legacyKey?: string) => void;
  onToggleTask: (taskKey: string, legacyKey?: string) => void;
  onCopyCardBrief: (card: Card) => void;
  onCopyItemBrief: (item: FeedItem) => void;
  onOpenRadar: (card: Card) => void;
  onCloseCard: () => void;
  onCloseItem: () => void;
  onToggleTrackCard: () => void;
  onToggleTrackDrop: () => void;
  onStatusCard: (status: import('../lib/trackerTypes').TrackerStatus) => void;
  onStatusDrop: (status: import('../lib/trackerTypes').TrackerStatus) => void;
  exportOpen: boolean;
  exportScope: ExportScope;
  /** False on tabs without a filterable catalog view (so "Current view" is hidden). */
  exportHasCurrentView?: boolean;
  /** Format tab the export dialog opens on; defaults to the Excel / Sheets tab. */
  exportTab?: FormatTab;
  exportToast: ToastState | null;
  onExportToast: (toast: ToastState) => void;
  onDismissExportToast: () => void;
  onCloseExport: () => void;
  cards: readonly Card[];
  drops: readonly FeedItem[];
  visibleCardKeys: ReadonlySet<string>;
  visibleDropIds: ReadonlySet<string>;
  onExportBackup: () => BackupPayload;
  /** Returns how many backup entries the tracker skipped because of its entry limit. */
  onImportBackup: (payload: BackupPayload, mode: 'merge' | 'replace') => number;
  toast: ToastState | null;
  onDismissToast: () => void;
}

/** Matches the page toast lifetime in useCopyBriefController. */
const EXPORT_TOAST_MS = 4500;
/** Extra reading window when the toast carries an Undo action. */
const UNDO_TOAST_MS = 6500;

/** Every overlay: agent profile, contribution, detail drawers, export, and toasts. */
export function AppDialogs(props: Props) {
  const dismissExport = useEffectEvent(props.onDismissExportToast);
  const entryList = useMemo(() => Object.values(props.entries), [props.entries]);
  const detailOpen = props.detail !== null || props.dropsDetail !== null;
  const dismissMs = props.exportToast?.action ? UNDO_TOAST_MS : EXPORT_TOAST_MS;
  // An export/tracker toast closes on its own unless a page toast or the export modal holds the clock.
  useEffect(() => {
    if (!props.exportToast || props.toast || props.exportOpen) return;
    const timer = setTimeout(dismissExport, dismissMs);
    return () => clearTimeout(timer);
  }, [props.exportToast, props.toast, props.exportOpen, dismissMs]);

  // While a top-layer modal dialog is open, the toast renders inside it via CopyStatusBanner instead.
  const outerExportToast = props.exportOpen || detailOpen ? null : props.exportToast;

  return (
    <>
      <AgentProfileDialog
        open={props.copyFlow.profileOpen}
        profile={props.profile}
        onSave={props.copyFlow.handleSaveProfile}
        copyStatus={props.copyStatus?.target === 'profile' ? props.copyStatus : null}
        pendingCopyName={props.copyFlow.pendingCopyName}
        onCopyPending={props.copyFlow.copyPendingNow}
        onClose={props.copyFlow.closeProfile}
      />

      <DetailDrawers
        card={props.detail}
        saved={props.saved}
        doneTasks={props.doneTasks}
        item={props.dropsDetail}
        dropsDetailsLive={props.dropsDetailsLive}
        radarIndex={props.radarIndex}
        profile={props.profile}
        logoIndex={props.logoIndex}
        copyStatus={props.copyStatus}
        trackerStatus={detailOpen ? props.exportToast : null}
        cardTrackerEntry={props.cardTrackerEntry}
        dropTrackerEntry={props.dropTrackerEntry}
        onToggleSaved={props.onToggleSaved}
        onToggleTask={props.onToggleTask}
        onCopyCardBrief={props.onCopyCardBrief}
        onCopyItemBrief={props.onCopyItemBrief}
        onOpenRadar={props.onOpenRadar}
        onCloseCard={props.onCloseCard}
        onCloseItem={props.onCloseItem}
        onToggleTrackCard={props.onToggleTrackCard}
        onToggleTrackDrop={props.onToggleTrackDrop}
        onStatusCard={props.onStatusCard}
        onStatusDrop={props.onStatusDrop}
      />

      <ContributionDialogLazy open={props.contributionOpen} onClose={props.onCloseContribution} />

      <ExportHost
        open={props.exportOpen}
        scope={props.exportScope}
        hasCurrentView={props.exportHasCurrentView ?? true}
        tab={props.exportTab}
        status={props.exportToast}
        entries={entryList}
        cards={props.cards}
        drops={props.drops}
        visibleCardKeys={props.visibleCardKeys}
        visibleDropIds={props.visibleDropIds}
        onToast={props.onExportToast}
        onClose={props.onCloseExport}
        onExportBackup={props.onExportBackup}
        onImportBackup={props.onImportBackup}
      />

      <Toast
        toast={props.toast ?? outerExportToast}
        onDismiss={props.toast ? props.onDismissToast : props.onDismissExportToast}
      />
    </>
  );
}
