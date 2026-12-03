import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { TYPE_MAP } from '../shared/constants';
import type { Card, FeedItem, Tge } from '../shared/types';
import { AppDialogs } from './components/AppDialogs';
import { DashboardFrame } from './components/DashboardFrame';
import { useAgentProfile } from './hooks/useAgentProfile';
import { useActiveDashboardFeeds } from './hooks/useActiveDashboardFeeds';
import { countPreTokenCards, useAirdropFilters } from './hooks/useAirdropFilters';
import { useCopyBriefController } from './hooks/useCopyBriefController';
import { useDashboardDerived } from './hooks/useDashboardDerived';
import { getTabGroupMeta, useDashboardTabs } from './hooks/useDashboardTabs';
import { useDetailSelection, useDropsDetailSelection } from './hooks/useDetailSelection';
import { useDropsFilterControls, useDropsFilters } from './hooks/useDropsFilters';
import { useTheme } from './hooks/useTheme';
import { useTracker } from './hooks/useTracker';
import { useTrackerBridge } from './hooks/useTrackerBridge';
import { useExportDialog, useTrackerWiring } from './hooks/useTrackerWiring';
import { isCardSaved } from './hooks/useWatchlist';
import { indexRadarCards } from './lib/feedDisplay';
import { trackerKeyForCard, trackerKeyForDrop } from './lib/trackerStorage';

import { buildProjectLogoIndex } from './lib/visualAssets';

const EMPTY_CARDS: Card[] = [];
const EMPTY_TGE: Tge[] = [];

export default function App() {
  const dropsSearchRef = useRef<HTMLInputElement>(null);
  const trackerSearchRef = useRef<HTMLInputElement>(null);
  const airdropSearchRef = useRef<HTMLInputElement>(null);
  const marketSearchRef = useRef<HTMLInputElement>(null);
  const metaSearchRef = useRef<HTMLInputElement>(null);

  const [contributionOpen, setContributionOpen] = useState(false);
  const exportDialog = useExportDialog();
  const handleOpenContribution = useCallback(() => setContributionOpen(true), []);
  const handleCloseContribution = useCallback(() => setContributionOpen(false), []);

  const { tab, visitedTabs, tabRefs, tabbarRef, selectTab, onTabKey } = useDashboardTabs({
    searchRefs: {
      drops: dropsSearchRef,
      airdrops: airdropSearchRef,
      meta: metaSearchRef,
      tracker: trackerSearchRef,
      markets: marketSearchRef,
    },
    isModalOpen: () =>
      Boolean(detail) || dropsDetail !== null || copyFlow.profileOpen || contributionOpen || exportDialog.open,
  });

  const reconcileCardsRef = useRef<((nextCards: readonly Card[]) => void) | null>(null);
  const handleAirdropCardsChange = useCallback((nextCards: readonly Card[]) => {
    reconcileCardsRef.current?.(nextCards);
  }, []);

  const reconcileDropsRef = useRef<((nextItems: readonly FeedItem[]) => void) | null>(null);
  const handleFeedItemsChange = useCallback((nextItems: readonly FeedItem[]) => {
    reconcileDropsRef.current?.(nextItems);
  }, []);

  const controls = useDropsFilterControls(tab === 'drops');
  const { drops, airdrops, market, sourceHealth, activeLoading, refresh } = useActiveDashboardFeeds({
    tab, sort: controls.sort, onItemsChange: handleFeedItemsChange, onCardsChange: handleAirdropCardsChange,
  });
  const cards = airdrops.feed?.cards ?? EMPTY_CARDS;
  const radarIndex = useMemo(() => indexRadarCards(cards), [cards]);
  const { markets, loading: marketsLoading, failed: marketsFailed, isLiveApi: marketsIsLiveApi } = market;
  const { sources, loading: sourcesLoading, failed: sourcesFailed, isLiveApi: sourcesIsLiveApi } = sourceHealth;
  // The tracker is the single source of truth; the bridge projects it into the saved/done-task views.
  const tracker = useTracker(cards, drops.items);
  const { saved, doneTasks, toggleSaved, toggleCardTask } = useTrackerBridge(tracker, cards);
  const { profile, hasConfigured, saveProfile } = useAgentProfile();
  const theme = useTheme();

  // Entire copy-agent-brief flow (region-scoped outcome reporting, first-copy
  // profile gate, risk revalidation vs. the live feeds) lives in this hook.
  const copyFlow = useCopyBriefController({
    hasConfigured,
    profile,
    saveProfile,
    getVisibleItems: drops.getVisibleItems,
    getVisibleCards: airdrops.getVisibleCards,
  });
  const { handleCopyBrief, copyStatus, clearCopyStatus, toast, dismissToast } = copyFlow;

  // Resolved against the live feed on every render: a refresh updates the open drawer, and removal clears the ID.
  const {
    detail: dropsDetail,
    handleSelectDetail: handleSelectDropsDetail,
    handleCloseDetail: handleCloseDropsDetail,
    reconcileItems: reconcileDropsItems,
  } = useDropsDetailSelection(drops.items, clearCopyStatus);

  useEffect(() => {
    reconcileDropsRef.current = reconcileDropsItems;
  }, [reconcileDropsItems]);

  const tgeItems = airdrops.feed?.tge ?? EMPTY_TGE;
  const projectLogoIndex = useMemo(
    () =>
      buildProjectLogoIndex(cards, markets?.sections, {
        tge: tgeItems,
        feedItems: drops.items,
      }),
    [cards, markets?.sections, tgeItems, drops.items],
  );
  const {
    detail,
    handleSelectDetail,
    handleCloseDetail,
    reconcileCards: reconcileDetailCards,
  } = useDetailSelection(cards, clearCopyStatus);

  useEffect(() => {
    reconcileCardsRef.current = reconcileDetailCards;
  }, [reconcileDetailCards]);

  // Detail checklist ticks land on the tracker entry, so the card badge, Airdrops Saved filter, and Exports stay in sync.
  const handleToggleDetailTask = useCallback(
    (taskKey: string, legacyKey?: string) => {
      if (detail) toggleCardTask(detail, taskKey, legacyKey);
    },
    [detail, toggleCardTask],
  );

  const airdropFilters = useAirdropFilters(visitedTabs.has('airdrops') ? cards : EMPTY_CARDS, saved, TYPE_MAP);
  const preCount = useMemo(() => countPreTokenCards(cards), [cards]);
  const dropsFilters = useDropsFilters(drops.items, controls);
  const { flushHashSync } = dropsFilters;

  const handleSelectTab = useCallback(
    (nextId: string) => {
      if (tab === 'drops' && nextId !== 'drops') {
        flushHashSync();
      }
      selectTab(nextId);
    },
    [flushHashSync, selectTab, tab],
  );

  const mainRef = useRef<HTMLElement>(null);

  /** Radar cross-link: leave the drawer, switch to the Airdrops tab, and open the matched curated card. */
  const handleOpenRadar = useCallback(
    (card: Card) => {
      handleCloseDropsDetail();
      handleSelectTab('airdrops');
      handleSelectDetail(card);
    },
    [handleCloseDropsDetail, handleSelectTab, handleSelectDetail],
  );

  const {
    xUnavailable,
    mountedMarkets,
    totalCount,
    headerFetchedAt,
    headerFailed,
    headerIsLiveApi,
    headerStale,
    isMarketTab,
  } = useDashboardDerived({
    sources,
    marketSections: markets?.sections ?? null,
    marketsGeneratedAt: markets?.generatedAt ?? null,
    marketsFailed,
    marketsIsLiveApi,
    visitedTabs,
    tab,
    dropsCount: drops.items.length,
    dropsGeneratedAt: drops.generatedAt,
    dropsFailed: drops.failed,
    dropsIsLiveApi: drops.isLiveApi,
    airdropsFetchedAt: airdrops.feed?.fetchedAt ?? null,
    airdropsFailed: airdrops.failed,
    airdropsIsLiveApi: airdrops.isLiveApi,
    cardsCount: cards.length,
    trackerCount: tracker.count,
  });
  const activeTabMeta = getTabGroupMeta(tab);

  const openExport = exportDialog.openAt;

  const { trackerProps, visibleCardKeys, visibleDropIds, hasCurrentView } = useTrackerWiring({
    tracker,
    searchRef: trackerSearchRef,
    tab,
    filteredCards: airdropFilters.visible,
    filteredDrops: dropsFilters.visible,
    onOpenExport: openExport,
    onSelectTab: handleSelectTab,
    onBackupDone: exportDialog.setToast,
  });

  return (
    <>
      <a className="skip" href="#main">Skip to content</a>

      <DashboardFrame
        sidebar={{
          tab,
          counts: { drops: drops.items.length, airdrops: cards.length, tracker: tracker.count },
          tabRefs,
          tabbarRef,
          onSelectTab: handleSelectTab,
          onTabKey,
        }}
        header={{
          activeTabLabel: activeTabMeta.label,
          activeSectionGroup: activeTabMeta.group,
          cardCount: totalCount,
          fetchedAt: headerFetchedAt,
          loading: activeLoading,
          failed: headerFailed,
          isLiveApi: headerIsLiveApi,
          isStale: headerStale,
          isMarketTab,
          localOnly: tab === 'tracker',
          resolvedTheme: theme.resolved,
          onRefresh: refresh,
          onOpenContribution: handleOpenContribution,
          onOpenProfile: copyFlow.openProfile,
          onToggleTheme: theme.toggle,
        }}
        panels={{
          tab,
          visitedTabs,
          mainRef,
          dropsFilters,
          drops,
          airdrops: { cards, fetchedAt: airdrops.feed?.fetchedAt ?? null, hasFeed: airdrops.feed !== null, loading: airdrops.loading, failed: airdrops.failed, isLiveApi: airdrops.isLiveApi },
          airdropFilters,
          tgeItems,
          saved,
          doneTasks,
          logoIndex: projectLogoIndex,
          radarIndex,
          dropsSearchRef,
          airdropSearchRef,
          marketSearchRef,
          metaSearchRef,
          trackerProps,
          trackerEntries: tracker.entries,
          mountedMarkets,
          marketsLoading,
          marketsFailed,
          sectors: markets?.sectors,
          xUnavailable,
          onToggleSaved: toggleSaved,
          onTrackDrop: item => tracker.trackDrop(item, radarIndex),
          onTrackCard: tracker.trackCard,
          onUntrack: tracker.untrack,
          onSetStatus: tracker.setStatus,
          onOpenExport: openExport,
          onSelectDropsDetail: handleSelectDropsDetail,
          onSelectCardDetail: handleSelectDetail,
          onCopyBrief: handleCopyBrief,
          onOpenRadar: handleOpenRadar,
        }}
        footer={{
          preCount,
          dropsCount: drops.items.length,
          sources,
          sourcesLoading,
          sourcesIsLiveApi,
          sourcesFailed,
        }}
      />

      <AppDialogs
        profile={profile}
        copyFlow={copyFlow}
        copyStatus={copyStatus}
        contributionOpen={contributionOpen}
        onCloseContribution={handleCloseContribution}
        detail={detail}
        dropsDetail={dropsDetail}
        saved={detail ? isCardSaved(saved, detail) : false}
        doneTasks={doneTasks}
        radarIndex={radarIndex}
        logoIndex={projectLogoIndex}
        entries={tracker.entries}
        cardTrackerEntry={detail ? tracker.entries[trackerKeyForCard(detail)] : undefined}
        dropTrackerEntry={dropsDetail ? tracker.entries[trackerKeyForDrop(dropsDetail, radarIndex)] : undefined}
        onToggleSaved={toggleSaved}
        onToggleTask={handleToggleDetailTask}
        onCopyCardBrief={(card: Card) => handleCopyBrief(card, 'detail')}
        onCopyItemBrief={(item: FeedItem) => handleCopyBrief(item, 'detail')}
        onOpenRadar={handleOpenRadar}
        onCloseCard={handleCloseDetail}
        onCloseItem={handleCloseDropsDetail}
        onToggleTrackCard={() => {
          if (!detail) return;
          const key = trackerKeyForCard(detail);
          if (tracker.entries[key]) tracker.untrack(key);
          else tracker.trackCard(detail);
        }}
        onToggleTrackDrop={() => {
          if (!dropsDetail) return;
          const key = trackerKeyForDrop(dropsDetail, radarIndex);
          if (tracker.entries[key]) tracker.untrack(key);
          else tracker.trackDrop(dropsDetail, radarIndex);
        }}
        onStatusCard={status => detail && tracker.setStatus(trackerKeyForCard(detail), status)}
        onStatusDrop={status => dropsDetail && tracker.setStatus(trackerKeyForDrop(dropsDetail, radarIndex), status)}
        exportOpen={exportDialog.open}
        exportScope={exportDialog.scope}
        exportHasCurrentView={hasCurrentView}
        exportTab={exportDialog.tab}
        exportToast={exportDialog.toast}
        onExportToast={exportDialog.setToast}
        onDismissExportToast={() => exportDialog.setToast(null)}
        onCloseExport={exportDialog.close}
        cards={cards}
        drops={drops.items}
        visibleCardKeys={visibleCardKeys}
        visibleDropIds={visibleDropIds}
        onExportBackup={tracker.exportBackup}
        onImportBackup={tracker.importBackup}
        toast={toast}
        onDismissToast={dismissToast}
      />
    </>
  );
}
