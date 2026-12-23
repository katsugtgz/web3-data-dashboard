import type { ReactNode } from 'react';
import type { Card, FeedItem } from '../../shared/types';
import type { TrackerEntry, TrackerStatus } from '../lib/trackerTypes';
import type { TrackerPanelProps } from './TrackerPanel';
import { MainPanels, AppSidebarNav } from './DashboardPanels';
import { DashboardFooter } from './DashboardFooter';
import { DashboardHeader } from './DashboardHeader';
import type { AirdropFiltersState } from '../hooks/useAirdropFilters';
import type { FullFeedStatus } from '../hooks/useFullFeed';
import type { DropsFiltersState } from '../hooks/useDropsFilters';
import type { NavGroup } from '../hooks/useDashboardTabs';
import type { ProjectLogoIndex } from '../lib/visualAssets';
import type { MarketSection, MarketSector, SourceHealth, Tge } from '../../shared/types';

interface HeaderProps {
  activeTabLabel: string;
  activeSectionGroup: NavGroup;
  cardCount: number;
  fetchedAt: number | null;
  loading: boolean;
  failed: boolean;
  isLiveApi: boolean;
  isStale: boolean;
  isMarketTab: boolean;
  localOnly?: boolean;
  resolvedTheme: 'light' | 'dark';
  onRefresh: () => void;
  onOpenContribution: () => void;
  onOpenProfile: () => void;
  onToggleTheme: () => void;
}

interface SidebarProps {
  tab: string;
  counts: { drops: number; airdrops: number; tracker: number };
  tabRefs: React.RefObject<Record<string, HTMLButtonElement | null>>;
  tabbarRef: React.RefObject<HTMLElement | null>;
  onSelectTab: (id: string) => void;
  onTabKey: (e: React.KeyboardEvent) => void;
}

interface DropsFeed {
  hasMore?: boolean;
  rest?: FullFeedStatus;
  retryRest?: () => void;
  items: readonly FeedItem[];
  pendingCount: number;
  generatedAt: number | null;
  isLiveApi: boolean;
  loading: boolean;
  failed: boolean;
  applyPending: () => void;
}

interface AirdropFeedState {
  cards: readonly Card[];
  fetchedAt: number | null;
  hasFeed: boolean;
  loading: boolean;
  failed: boolean;
  isLiveApi: boolean;
}

interface PanelsProps {
  tab: string;
  visitedTabs: Set<string>;
  mainRef: React.RefObject<HTMLElement | null>;
  dropsFilters: DropsFiltersState;
  drops: DropsFeed;
  airdrops: AirdropFeedState;
  airdropFilters: AirdropFiltersState;
  tgeItems: Tge[];
  saved: Set<string>;
  doneTasks: Set<string>;
  logoIndex: ProjectLogoIndex;
  radarIndex: ReadonlyMap<string, Card>;
  dropsSearchRef: React.RefObject<HTMLInputElement | null>;
  airdropSearchRef: React.RefObject<HTMLInputElement | null>;
  marketSearchRef: React.RefObject<HTMLInputElement | null>;
  metaSearchRef: React.RefObject<HTMLInputElement | null>;
  trackerProps: TrackerPanelProps;
  trackerEntries: Readonly<Record<string, TrackerEntry>>;
  mountedMarkets: MarketSection[];
  marketsLoading: boolean;
  marketsFailed: boolean;
  sectors?: MarketSector[];
  xUnavailable: boolean;
  onToggleSaved: (key: string, legacyKey?: string) => void;
  onTrackDrop: (item: FeedItem) => void;
  onTrackCard: (card: Card) => void;
  onUntrack: (key: string) => void;
  onSetStatus: (key: string, status: TrackerStatus) => void;
  onOpenExport: (scope: 'tracked' | 'filtered' | 'all') => void;
  onSelectDropsDetail: (item: FeedItem) => void;
  onSelectCardDetail: (card: Card) => void;
  onCopyBrief: (target: Card | FeedItem, region: 'page') => void;
  onOpenRadar: (card: Card) => void;
}

interface FooterProps {
  preCount: number;
  dropsCount: number;
  sources: SourceHealth[];
  sourcesLoading: boolean;
  sourcesIsLiveApi: boolean;
  sourcesFailed: boolean;
}

interface Props {
  header: HeaderProps;
  sidebar: SidebarProps;
  panels: PanelsProps;
  footer: FooterProps;
  children?: ReactNode;
}

/** Sidebar, header, lazy panels, and footer. App keeps only state and dialogs. */
export function DashboardFrame({ header, sidebar, panels, footer, children }: Props) {
  const {
    dropsFilters,
    drops,
    airdrops,
    airdropFilters,
    tgeItems,
    saved,
    doneTasks,
    logoIndex,
    radarIndex,
    dropsSearchRef,
    airdropSearchRef,
    marketSearchRef,
    metaSearchRef,
    trackerProps,
    trackerEntries,
    mountedMarkets,
    marketsLoading,
    marketsFailed,
    sectors,
    xUnavailable,
    onToggleSaved,
    onTrackDrop,
    onTrackCard,
    onUntrack,
    onSetStatus,
    onOpenExport,
    onSelectDropsDetail,
    onSelectCardDetail,
    onCopyBrief,
    onOpenRadar,
  } = panels;

  return (
    <>
      <div className="app-shell">
        <AppSidebarNav {...sidebar} />

        <div className="app-main-col">
          <DashboardHeader {...header} />

          <MainPanels
            tab={panels.tab}
            visitedTabs={panels.visitedTabs}
            mainRef={panels.mainRef}
            dropsProps={{
              filters: dropsFilters,
              totalCount: drops.items.length,
              hasMore: drops.hasMore,
              rest: drops.rest,
              onRetryRest: drops.retryRest,
              pendingCount: drops.pendingCount,
              generatedAt: drops.generatedAt,
              snapshot: !drops.isLiveApi && drops.generatedAt !== null,
              xUnavailable,
              loading: drops.loading,
              failed: drops.failed,
              logoIndex,
              radarIndex,
              searchRef: dropsSearchRef,
              onApplyPending: drops.applyPending,
              onSelectDetail: onSelectDropsDetail,
              onCopyBrief: item => onCopyBrief(item, 'page'),
              onOpenRadar,
              trackerEntries,
              onTrackDrop,
              onUntrack,
              onSetStatus,
              onOpenExport,
            }}
            airdropsProps={{
              filters: airdropFilters,
              cardCount: airdrops.cards.length,
              cards: airdrops.cards,
              tgeItems,
              fetchedAt: airdrops.fetchedAt,
              hasFeed: airdrops.hasFeed,
              loading: airdrops.loading,
              failed: airdrops.failed,
              isLive: airdrops.isLiveApi,
              saved,
              doneTasks,
              logoIndex,
              searchRef: airdropSearchRef,
              onToggleSaved,
              onSelectDetail: onSelectCardDetail,
              onCopyBrief: card => onCopyBrief(card, 'page'),
              trackerEntries,
              onTrackCard,
              onUntrack,
              onSetStatus,
              onOpenExport,
            }}
            trackerProps={trackerProps}
            mountedMarkets={mountedMarkets}
            marketsLoading={marketsLoading}
            marketsFailed={marketsFailed}
            marketSearchRef={marketSearchRef}
            metaSearchRef={metaSearchRef}
            sectors={sectors}
          />

          <DashboardFooter {...footer} />
        </div>
      </div>

      {children}
    </>
  );
}
