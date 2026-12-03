import * as React from 'react';
import { describe, expect, test } from 'bun:test';
import { renderToStaticMarkup } from 'react-dom/server';
import type { Card } from '../../shared/types';
import App from '../App';
import { countPreTokenCards } from '../hooks/useAirdropFilters';
import { DashboardFrame } from './DashboardFrame';
import { createHookHarness } from './hookTestHarness';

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
  // Always install our own window: a leftover global from another test file may be
  // read-only or incomplete (no matchMedia), and defineProperty keeps this assignable.
  Object.defineProperty(globalThis, 'window', {
    value: {
      location: { hash: '' },
      matchMedia: () => ({ matches: false }),
    },
    configurable: true,
    writable: true,
  });
  try {
    return fn();
  } finally {
    if (!hadWindow) delete (globalThis as Record<string, unknown>).window;
    else Object.defineProperty(globalThis, 'window', { value: prevWindow, configurable: true, writable: true });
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

  test('App computes footer preCount from loaded cards even before the Airdrops tab is visited', async () => {
    const prevWindow = (globalThis as Record<string, unknown>).window;
    const prevDocument = (globalThis as Record<string, unknown>).document;
    const prevFetch = globalThis.fetch;
    const prevRaf = globalThis.requestAnimationFrame;
    const prevCancelRaf = globalThis.cancelAnimationFrame;

    const sampleCards: Card[] = [
      {
        r: 1,
        n: 'PreAlpha',
        id: 'pre-alpha',
        t: null,
        g: 'S',
        b: ['live'],
        f: '$20M',
        tk: '1/1',
        h: 100,
        u: 'today',
        fit: ['zero'],
        best: { n: 'Task', ty: 'test', c: 'Free', m: '5 min' },
        sc: 90,
        sub: [9, 9, null],
        url: null,
      },
      {
        r: 2,
        n: 'TokenBeta',
        id: 'token-beta',
        t: 'BETA',
        g: 'A',
        b: ['token'],
        f: '$10M',
        tk: '1/1',
        h: 50,
        u: 'today',
        fit: ['zero'],
        best: { n: 'Task', ty: 'test', c: 'Free', m: '5 min' },
        sc: 80,
        sub: [8, 8, null],
        url: null,
      },
    ];

    // Other test files may have left a read-only global; defineProperty keeps this assignable.
    Object.defineProperty(globalThis, 'window', {
      value: {
        location: { hash: '#tracker' },
        matchMedia: () => ({ matches: false, addEventListener: noop, removeEventListener: noop }),
        addEventListener: noop,
        removeEventListener: noop,
        setInterval: () => 1,
        clearInterval: noop,
        setTimeout: globalThis.setTimeout.bind(globalThis),
        clearTimeout: globalThis.clearTimeout.bind(globalThis),
      },
      configurable: true,
      writable: true,
    });
    Object.defineProperty(globalThis, 'document', {
      value: {
        visibilityState: 'visible',
        addEventListener: noop,
        removeEventListener: noop,
        querySelector: () => null,
      },
      configurable: true,
      writable: true,
    });
    globalThis.requestAnimationFrame = (() => 1) as unknown as typeof requestAnimationFrame;
    globalThis.cancelAnimationFrame = noop as typeof cancelAnimationFrame;
    globalThis.fetch = (async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes('airdrops.json')) {
        return new Response(JSON.stringify({ fetchedAt: Date.now(), cards: sampleCards, tge: [] }));
      }
      if (url.includes('feed.json')) {
        return new Response(JSON.stringify({ generatedAt: Date.now(), items: [] }));
      }
      return new Response(JSON.stringify([]));
    }) as unknown as typeof fetch;

    const harness = createHookHarness();
    try {
      harness.render(() => App());
      await new Promise(resolve => setTimeout(resolve, 25));
      const root = harness.render(() => App()) as React.ReactElement<{ children: React.ReactElement[] }>;
      const children = React.Children.toArray(root.props.children) as React.ReactElement<
        React.ComponentProps<typeof DashboardFrame>
      >[];
      const frame = children.find(el => el.type === DashboardFrame);
      expect(frame).toBeDefined();
      const loadedCards = frame!.props.panels.airdrops.cards;
      expect(loadedCards.length).toBeGreaterThanOrEqual(sampleCards.length);
      expect(frame!.props.panels.visitedTabs.has('airdrops')).toBe(false);
      // Filter state remains gated to avoid work before Airdrops is visited, while footer gets full preCount.
      expect(frame!.props.panels.airdropFilters.counts.pre).toBe(0);
      expect(frame!.props.footer.preCount).toBe(countPreTokenCards(loadedCards));
      expect(frame!.props.footer.preCount).toBeGreaterThanOrEqual(1);
    } finally {
      harness.unmount();
      if (prevWindow === undefined) delete (globalThis as Record<string, unknown>).window;
      else Object.defineProperty(globalThis, 'window', { value: prevWindow, configurable: true, writable: true });
      if (prevDocument === undefined) delete (globalThis as Record<string, unknown>).document;
      else Object.defineProperty(globalThis, 'document', { value: prevDocument, configurable: true, writable: true });
      globalThis.fetch = prevFetch;
      globalThis.requestAnimationFrame = prevRaf;
      globalThis.cancelAnimationFrame = prevCancelRaf;
    }
  });
});
