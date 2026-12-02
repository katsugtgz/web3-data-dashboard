import { beforeEach, expect, mock, test } from 'bun:test';
import { renderToStaticMarkup } from 'react-dom/server';

// The feed hooks own network polling. Record what the shell asks of them.
const calls: { feedEnabled: boolean[]; airdropsEnabled: boolean[]; refreshed: string[] } = {
  feedEnabled: [],
  airdropsEnabled: [],
  refreshed: [],
};
let loading = { drops: false, airdrops: false };

mock.module('./useFeed', () => ({
  useFeed: (_sort: string, enabled: boolean) => {
    calls.feedEnabled.push(enabled);
    return {
      items: [],
      pendingCount: 0,
      generatedAt: null,
      isLiveApi: false,
      loading: loading.drops,
      failed: false,
      applyPending() {},
      refresh: () => calls.refreshed.push('drops'),
      getVisibleItems: () => [],
    };
  },
}));

mock.module('./useAirdropFeed', () => ({
  useAirdropFeed: (_onChange: unknown, enabled: boolean) => {
    calls.airdropsEnabled.push(enabled);
    return {
      feed: null,
      loading: loading.airdrops,
      failed: false,
      isLiveApi: false,
      refresh: () => calls.refreshed.push('airdrops'),
      getVisibleCards: () => [],
    };
  },
}));

mock.module('./useMarkets', () => ({
  useMarkets: () => ({
    sections: [],
    loading: false,
    failed: false,
    isLiveApi: false,
    refresh: () => calls.refreshed.push('markets'),
  }),
}));

mock.module('./useSourcesHealth', () => ({
  useSourcesHealth: () => ({
    sources: [],
    loading: false,
    failed: false,
    isLiveApi: false,
    refresh: () => calls.refreshed.push('sources'),
  }),
}));

const { useActiveDashboardFeeds } = await import('./useActiveDashboardFeeds');

let latest: ReturnType<typeof useActiveDashboardFeeds> | undefined;

function Probe({ tab }: { tab: string }) {
  latest = useActiveDashboardFeeds({ tab, sort: 'score', onItemsChange() {}, onCardsChange() {} });
  return null;
}

function mount(tab: string) {
  renderToStaticMarkup(<Probe tab={tab} />);
  return latest!;
}

beforeEach(() => {
  calls.feedEnabled.length = 0;
  calls.airdropsEnabled.length = 0;
  calls.refreshed.length = 0;
  loading = { drops: false, airdrops: false };
});

test('Tracker tab loads both radar feeds', () => {
  mount('tracker');
  expect(calls.feedEnabled).toEqual([true]);
  expect(calls.airdropsEnabled).toEqual([true]);
});

test('Drops tab keeps the airdrop feed off and Airdrops tab keeps the drops feed off', () => {
  mount('drops');
  expect(calls.feedEnabled).toEqual([true]);
  expect(calls.airdropsEnabled).toEqual([false]);

  mount('airdrops');
  expect(calls.feedEnabled[calls.feedEnabled.length - 1]).toBe(false);
  expect(calls.airdropsEnabled[calls.airdropsEnabled.length - 1]).toBe(true);
});

test('header refresh on the Tracker tab reloads both feeds it reads', () => {
  mount('tracker').refresh();
  expect(calls.refreshed).toEqual(['drops', 'airdrops']);
});

test('header refresh on Drops and Airdrops tabs reloads only their own feed', () => {
  mount('drops').refresh();
  expect(calls.refreshed).toEqual(['drops']);

  mount('airdrops').refresh();
  expect(calls.refreshed).toEqual(['drops', 'airdrops']);
});

test('Tracker tab reports loading while either feed loads', () => {
  loading = { drops: true, airdrops: false };
  expect(mount('tracker').activeLoading).toBe(true);

  loading = { drops: false, airdrops: true };
  expect(mount('tracker').activeLoading).toBe(true);

  loading = { drops: true, airdrops: false };
  expect(mount('airdrops').activeLoading).toBe(false);
});
