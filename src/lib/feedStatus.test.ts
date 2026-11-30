import { expect, test } from 'bun:test';
import { deriveDashboardHeaderState } from '../hooks/useDashboardDerived';
import { describeStatus } from './feedStatus';
import type { MarketSection } from '../../shared/types';

test('stale live, retained live on failure, old static fallback, live recovery and missing section use distinct labels and timestamps', () => {
  const now = 1800000000000;
  const state = (fetchedAt: number, live: boolean, failed = false, id = 'defi') =>
    deriveDashboardHeaderState({ tab: 'defi', marketSections: [{ id, rows: [], fetchedAt, stale: false } as unknown as MarketSection],
      marketsIsLiveApi: live, marketsFailed: failed, marketsGeneratedAt: now, dropsCount: 0, cardsCount: 0, dropsGeneratedAt: null, airdropsFetchedAt: null, now });
  const describe = (s: ReturnType<typeof state>) => describeStatus(s.headerFetchedAt, s.headerIsLiveApi, s.headerStale, s.headerFailed);
  expect(describe(state(now-91*60000,true))).toBe('Live · Stale');
  const fallback = state(now-10*86400_000,false);
  expect(describe(fallback)).toBe('Fallback · Stale');
  expect(fallback.headerFetchedAt).toBe(now-10*86400_000);
  const retained = state(now-5000,true,true);
  expect(describe(retained)).toBe('Live · Stale · Refresh failed');
  expect(retained.headerFetchedAt).toBe(now-5000);
  expect(describe(state(now,true))).toBe('Live · Fresh');
  expect(describe(state(now,true,false,'crypto'))).toBe('Unavailable');
});
