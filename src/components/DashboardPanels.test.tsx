import { expect, test } from 'bun:test';
import { createRef } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { RADAR_TAB_IDS } from '../hooks/useDashboardTabs';
import type { DropsFiltersState } from '../hooks/useDropsFilters';
import { AppSidebarNav } from './DashboardPanels';
import { DropsPanel } from './DropsPanel';
import { KpiStrip } from './KpiStrip';

const noop = () => {};

test('the sidebar RADAR group is the exported RADAR tab set', () => {
  const html = renderToStaticMarkup(
    <AppSidebarNav
      tab="tracker"
      counts={{ drops: 0, airdrops: 0, tracker: 2 }}
      tabRefs={{ current: {} }}
      tabbarRef={{ current: null }}
      onSelectTab={noop}
      onTabKey={noop}
    />,
  );
  // Every tab button id, in sidebar order; the RADAR group ends where Meta starts.
  const ids = [...html.matchAll(/id="tab-([a-z]+)"/g)].map(match => match[1]);
  const radar = ids.slice(0, ids.indexOf('meta'));
  expect(radar).toEqual(['drops', 'airdrops', 'tracker']);
  expect(radar).toEqual([...RADAR_TAB_IDS]);
  expect(html).toMatch(/id="tab-tracker"[^>]*>.*?tab-count[^>]*>2</);
});

test('KPI action buttons avoid conflicting aria-label overrides and expose filter hints via aria-describedby', () => {
  const filters: DropsFiltersState = {
    chainOptions: [],
    curatedChains: new Set(),
    visible: [],
    rendered: [],
    remaining: 0,
    hasAnyFilter: false,
    taskType: 'All',
    chain: 'All',
    hideRisk: true,
    showEnded: false,
    endedCount: 0,
    allRequested: false,
    requestAll: noop,
    toggleShowEnded: noop,
    minSources: 1,
    sort: 'score',
    sourcePlatform: 'all',
    query: '',
    limit: 24,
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
  };

  const dropsHtml = renderToStaticMarkup(
    <DropsPanel
      filters={filters}
      totalCount={12}
      pendingCount={0}
      generatedAt={1_796_657_576_000}
      xUnavailable={false}
      loading={false}
      failed={false}
      searchRef={createRef<HTMLInputElement>()}
      onApplyPending={noop}
      onSelectDetail={noop}
      onCopyBrief={noop}
      onOpenRadar={noop}
    />,
  );
  const trackedBtn = dropsHtml.match(/<button[^>]*class="kpi-card"[^>]*>.*?Tracked Clusters.*?<\/button>/)?.[0] ?? '';
  expect(trackedBtn).toContain('Tracked Clusters');
  expect(trackedBtn).not.toMatch(/<button[^>]*\baria-label=/);
  expect(trackedBtn).toMatch(/<button[^>]*\baria-describedby="/);
  expect(trackedBtn).toContain('Resets drops filters.');

  const airdropsHtml = renderToStaticMarkup(
    <KpiStrip
      counts={{ total: 360, pre: 356, sTier: 12, savedMatch: 0 }}
      mix={{ updated: [], tiers: [], sources: [] }}
      tgeCount={83}
      isLive
      failed={false}
      status="all"
      grade="All"
      onSelectAll={noop}
      onTogglePre={noop}
      onToggleSTier={noop}
      onJumpTge={noop}
      onToggleSaved={noop}
    />,
  );
  const activeBtn = airdropsHtml.match(/<button[^>]*class="kpi-card"[^>]*>.*?Active Tracked.*?<\/button>/)?.[0] ?? '';
  const sTierBtn = airdropsHtml.match(/<button[^>]*class="kpi-card[^"]*"[^>]*>.*?S-Tier Projects.*?<\/button>/)?.[0] ?? '';
  expect(activeBtn).not.toMatch(/<button[^>]*\baria-label=/);
  expect(activeBtn).toMatch(/<button[^>]*\baria-describedby="/);
  expect(activeBtn).toContain('Resets status and tier filters.');
  expect(sTierBtn).not.toMatch(/<button[^>]*\baria-label=/);
  expect(sTierBtn).toMatch(/<button[^>]*\baria-describedby="/);
  expect(sTierBtn).toContain('Filters to S-Tier.');
});

