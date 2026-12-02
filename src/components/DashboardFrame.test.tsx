import { describe, expect, test } from 'bun:test';
import { renderToStaticMarkup } from 'react-dom/server';
import App from '../App';
import { DashboardFrame } from './DashboardFrame';

const noop = () => {};
const emptyIndex = { byName: new Map(), byDomain: new Map(), byTicker: new Map() };

function frameProps(): React.ComponentProps<typeof DashboardFrame> {
  return {
    sidebar: {
      tab: 'drops',
      counts: { drops: 0, airdrops: 0, tracker: 0 },
      tabRefs: { current: {} },
      tabbarRef: { current: null },
      onSelectTab: noop,
      onTabKey: noop,
    },
    header: {
      activeTabLabel: 'Drops',
      activeSectionGroup: 'RADAR',
      cardCount: 0,
      fetchedAt: null,
      loading: false,
      failed: false,
      isLiveApi: false,
      isStale: false,
      isMarketTab: false,
      resolvedTheme: 'light',
      onRefresh: noop,
      onOpenContribution: noop,
      onOpenProfile: noop,
      onToggleTheme: noop,
    },
    panels: {
      tab: 'drops',
      visitedTabs: new Set(['drops']),
      mainRef: { current: null },
      dropsFilters: {
        taskType: 'All',
        chain: 'All',
        hideRisk: true,
        minSources: 1,
        sort: 'score',
        sourcePlatform: 'all',
        query: '',
        limit: 24,
        chainOptions: [],
        curatedChains: new Set(),
        visible: [],
        rendered: [],
        remaining: 0,
        hasAnyFilter: false,
        setLimit: noop,
        setTaskType: noop,
        setChain: noop,
        toggleHideRisk: noop,
        setMinSources: noop,
        setSort: noop,
        setSourcePlatform: noop,
        setQuery: noop,
        resetFilters: noop,
        flushHashSync: noop,
        showMore: noop,
        showAll: noop,
      },
      drops: {
        items: [],
        pendingCount: 0,
        generatedAt: null,
        isLiveApi: false,
        loading: false,
        failed: false,
        applyPending: noop,
      },
      airdrops: {
        cards: [],
        fetchedAt: null,
        hasFeed: false,
        loading: false,
        failed: false,
        isLiveApi: false,
      },
      airdropFilters: {
        status: 'all',
        type: 'All',
        activeChain: 'All',
        grade: 'All',
        fitFilter: 'All',
        freeOnly: false,
        sortBy: 'rank',
        query: '',
        counts: { total: 0, pre: 0, launched: 0, sTier: 0, savedMatch: 0 },
        chainCounts: [],
        topChains: [],
        extraChains: [],
        visible: [],
        renderedCards: [],
        remaining: 0,
        activeAdvancedCount: 0,
        hasAnyFilter: false,
        setStatus: noop,
        setType: noop,
        setChain: noop,
        setGrade: noop,
        setFitFilter: noop,
        toggleFreeOnly: noop,
        setSortBy: noop,
        setQuery: noop,
        resetFilters: noop,
        showMore: noop,
        showAll: noop,
      },
      tgeItems: [],
      saved: new Set(),
      doneTasks: new Set(),
      logoIndex: emptyIndex,
      radarIndex: new Map(),
      dropsSearchRef: { current: null },
      airdropSearchRef: { current: null },
      marketSearchRef: { current: null },
      metaSearchRef: { current: null },
      trackerProps: {
        entries: [],
        searchRef: { current: null },
        onSetStatus: noop,
        onResetStatus: noop,
        onSetPriority: noop,
        onSetWalletTag: noop,
        onSetNotes: noop,
        onToggleTask: noop,
        onAddCustomTask: noop,
        onToggleCustomTask: noop,
        onRemoveCustomTask: noop,
        onRemoveEntry: noop,
        onOpenExport: noop,
        onBackup: noop,
        onRestore: noop,
        onGoAirdrops: noop,
        onGoDrops: noop,
      },
      trackerEntries: {},
      mountedMarkets: [],
      marketsLoading: false,
      marketsFailed: false,
      xUnavailable: false,
      onToggleSaved: noop,
      onTrackDrop: noop,
      onTrackCard: noop,
      onUntrack: noop,
      onSetStatus: noop,
      onOpenExport: noop,
      onSelectDropsDetail: noop,
      onSelectCardDetail: noop,
      onCopyBrief: noop,
      onOpenRadar: noop,
    },
    footer: {
      preCount: 0,
      dropsCount: 0,
      sources: [],
      sourcesLoading: false,
      sourcesIsLiveApi: false,
      sourcesFailed: false,
    },
  };
}

/** Provides minimal read-only window globals for static App SSR in Bun. */
function withBrowserWindow<T>(fn: () => T): T {
  const hadWindow = 'window' in globalThis;
  const prevWindow = (globalThis as Record<string, unknown>).window;
  if (!hadWindow) {
    (globalThis as Record<string, unknown>).window = {
      location: { hash: '' },
      matchMedia: () => ({ matches: false }),
    };
  }
  try {
    return fn();
  } finally {
    if (!hadWindow) delete (globalThis as Record<string, unknown>).window;
    else (globalThis as Record<string, unknown>).window = prevWindow;
  }
}

describe('DashboardFrame skip link', () => {
  test('DashboardFrame renders no skip link of its own', () => {
    const html = renderToStaticMarkup(<DashboardFrame {...frameProps()} />);
    expect(html).toContain('id="main"');
    expect(html).not.toContain('class="skip"');
    expect(html).not.toContain('href="#main"');
  });

  test('App renders exactly one skip link targeting #main', () => {
    const html = withBrowserWindow(() => renderToStaticMarkup(<App />));
    const matches = html.match(/<a class="skip" href="#main">/g) ?? [];
    expect(matches).toHaveLength(1);
    expect(html).toContain('id="main"');
  });
});
