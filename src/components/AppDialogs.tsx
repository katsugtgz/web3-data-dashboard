import type { AgentProfile, Card, FeedItem } from '../../shared/types';
import type { CopyStatus } from '../hooks/useCopyBriefController';
import type { ExportScope } from '../lib/export/model';
import type { BackupPayload, TrackerEntry } from '../lib/trackerTypes';
import type { ProjectLogoIndex } from '../lib/visualAssets';
import { AgentProfileDialog } from './AgentProfileDialog';
import { ContributionDialogLazy } from './ContributionDialogLazy';
import { DetailDrawers } from './DetailDrawers';
import { ExportHost } from './ExportHost';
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
  exportToast: string | null;
  onExportToast: (message: string) => void;
  onDismissExportToast: () => void;
  onCloseExport: () => void;
  cards: readonly Card[];
  drops: readonly FeedItem[];
  visibleCardKeys: ReadonlySet<string>;
  visibleDropIds: ReadonlySet<string>;
  onExportBackup: () => BackupPayload;
  onImportBackup: (payload: BackupPayload, mode: 'merge' | 'replace') => void;
  toast: ToastState | null;
  onDismissToast: () => void;
}

/** Every overlay: agent profile, contribution, detail drawers, export, and toasts. */
export function AppDialogs(props: Props) {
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
        radarIndex={props.radarIndex}
        profile={props.profile}
        logoIndex={props.logoIndex}
        copyStatus={props.copyStatus}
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
        entries={Object.values(props.entries)}
        cards={props.cards}
        drops={props.drops}
        visibleCardKeys={props.visibleCardKeys}
        visibleDropIds={props.visibleDropIds}
        toast={props.exportToast}
        onToast={props.onExportToast}
        onDismissToast={props.onDismissExportToast}
        onClose={props.onCloseExport}
        onExportBackup={props.onExportBackup}
        onImportBackup={props.onImportBackup}
      />

      <Toast toast={props.toast} onDismiss={props.onDismissToast} />
    </>
  );
}
