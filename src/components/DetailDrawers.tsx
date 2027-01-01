import { lazy, Suspense } from 'react';
import { FIT } from '../../shared/constants';
import type { AgentProfile, Card, FeedItem } from '../../shared/types';
import type { CopyStatus } from '../hooks/useCopyBriefController';
import { ChunkErrorBoundary } from './ChunkErrorBoundary';
import type { TrackerEntry, TrackerStatus } from '../lib/trackerTypes';
import type { ToastState } from './Toast';

const DetailDialog = lazy(() => import('./DetailDialog').then(m => ({ default: m.DetailDialog })));
const DropsDetailDialog = lazy(() =>
  import('./DropsDetailDialog').then(m => ({ default: m.DropsDetailDialog })),
);

interface Props {
  card: Card | null;
  saved: boolean;
  doneTasks: Set<string>;
  item: FeedItem | null;
  dropsDetailsLive?: boolean;
  radarIndex: ReadonlyMap<string, Card>;
  profile: AgentProfile;
  logoIndex: import('../lib/visualAssets').ProjectLogoIndex;
  copyStatus: CopyStatus | null;
  trackerStatus?: ToastState | null;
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
  onStatusCard: (status: TrackerStatus) => void;
  onStatusDrop: (status: TrackerStatus) => void;
}

/** Both lazy detail drawers, so App does not carry their prop wiring. */
export function DetailDrawers({
  card,
  saved,
  doneTasks,
  item,
  dropsDetailsLive,
  radarIndex,
  profile,
  logoIndex,
  copyStatus,
  trackerStatus = null,
  cardTrackerEntry,
  dropTrackerEntry,
  onToggleSaved,
  onToggleTask,
  onCopyCardBrief,
  onCopyItemBrief,
  onOpenRadar,
  onCloseCard,
  onCloseItem,
  onToggleTrackCard,
  onToggleTrackDrop,
  onStatusCard,
  onStatusDrop,
}: Props) {
  return (
    <>
      {item && (
        <ChunkErrorBoundary label="drop details" onReset={onCloseItem}>
          <Suspense fallback={null}>
            <DropsDetailDialog
              item={item}
              sourceDetailsLive={dropsDetailsLive}
              radarIndex={radarIndex}
              profile={profile}
              logoIndex={logoIndex}
              copyStatus={copyStatus}
              trackerStatus={trackerStatus}
              onCopyBrief={onCopyItemBrief}
              onOpenRadar={onOpenRadar}
              onClose={onCloseItem}
              trackerEntry={dropTrackerEntry}
              onTrackToggle={onToggleTrackDrop}
              onStatusChange={onStatusDrop}
            />
          </Suspense>
        </ChunkErrorBoundary>
      )}

      {card && (
        <ChunkErrorBoundary label="project details" onReset={onCloseCard}>
          <Suspense fallback={null}>
            <DetailDialog
              card={card}
              fit={FIT}
              profile={profile}
              saved={saved}
              doneTasks={doneTasks}
              onToggleSaved={onToggleSaved}
              onToggleTask={onToggleTask}
              copyStatus={(copyStatus?.target === 'detail' ? copyStatus : null) ?? trackerStatus}
              onCopyBrief={onCopyCardBrief}
              onClose={onCloseCard}
              trackerEntry={cardTrackerEntry}
              onTrackToggle={onToggleTrackCard}
              onStatusChange={onStatusCard}
            />
          </Suspense>
        </ChunkErrorBoundary>
      )}
    </>
  );
}
