import { expect, spyOn, test } from 'bun:test';
import { checkBrowserOrigin } from './check-browser-origin.mts';
import { MARKET_SECTIONS_ORDER } from '../shared/constants';

test('uses the serving site configuration, recognizes stale Worker despite healthy jobs and explicit static fallback', async () => {
  const now = 1800000000000;
  let ts = now-5*86400000;
  let apiBase = 'https://api.test';
  const urls: string[] = [];
  const get = async (url: string) => {
    urls.push(url);
    if (url.endsWith('radar-origin.json')) return { apiBase };
    if (url.endsWith('markets.json')) return { sections: MARKET_SECTIONS_ORDER.map(id=>({ id, fetchedAt:ts, stale:false, rows:[{}] })) };
    if (url.endsWith('airdrops.json')) return { fetchedAt: now, cards:[{}] };
    if (url.endsWith('feed.json')) return { generatedAt: now, items:[{}] };
    if (url.endsWith('sources.json')) return [{id:'telegram:fixture'}];
    throw Error('unexpected route');
  };
  expect(await checkBrowserOrigin('https://pages.test/radar/',get,now)).toMatchObject({ origin:'live', ready:false, feeds:{'markets:defi':'stale'} });
  expect(urls).toContain('https://api.test/markets.json');
  apiBase = ''; ts = now;
  expect(await checkBrowserOrigin('https://pages.test/radar/',get,now)).toMatchObject({origin:'fallback', ready:true});
  expect(urls).toContain('https://pages.test/radar/data/markets.json');
  apiBase = 'same-origin';
  expect(await checkBrowserOrigin('https://pages.test/radar/',get,now)).toMatchObject({ origin:'live', ready:true });
  expect(urls).toContain('https://pages.test/markets.json');
});

test('includes a manual source-review flag in the existing report without adding fetches or changing readiness', async () => {
  const now = 1800000000000;
  const calls: string[] = [];
  const source = { id: 'x:DarkLord_gr', platform: 'x', handle: 'DarkLord_gr', status: 'down', lastOkAt: now - 11 * 86400000 };
  let rows: unknown = [source];
  const get = async (url: string) => {
    calls.push(url);
    if (url.endsWith('radar-origin.json')) return { apiBase: 'https://api.test' };
    if (url.endsWith('markets.json')) return { sections: MARKET_SECTIONS_ORDER.map(id => ({ id, fetchedAt: now, stale: false, rows: [{}] })) };
    if (url.endsWith('airdrops.json')) return { fetchedAt: now, cards: [{}] };
    if (url.endsWith('feed.json')) return { generatedAt: now, items: [{}] };
    if (url.endsWith('sources.json')) return rows;
    throw Error('unexpected route');
  };
  const result = await checkBrowserOrigin('https://pages.test/radar/', get, now);
  expect(result.ready).toBe(true);
  expect(result.sourceReview).toMatchObject({ reviewRequired: true, sourcesNeedingReview: [{ id: source.id, reason: 'last_success_7d_or_older' }] });
  expect(calls.filter(url => url.endsWith('sources.json'))).toHaveLength(1);
  expect(calls).toHaveLength(5);
  rows = null;
  expect((await checkBrowserOrigin('https://pages.test/radar/', get, now)).sourceReview).toBeNull();
});


test('observes sources and feed freshness after responses arrive when no clock is injected', async () => {
  const now = 1800000000000;
  const clock = spyOn(Date, 'now').mockReturnValue(now);
  try {
    const get = async (url: string) => {
      if (url.endsWith('radar-origin.json')) return { apiBase: 'https://api.test' };
      if (url.endsWith('markets.json')) return { sections: MARKET_SECTIONS_ORDER.map(id => ({ id, fetchedAt: now + 1000, stale: false, rows: [{}] })) };
      if (url.endsWith('airdrops.json')) return { fetchedAt: now + 1000, cards: [{}] };
      if (url.endsWith('feed.json')) return { generatedAt: now + 1000, items: [{}] };
      if (url.endsWith('sources.json')) {
        clock.mockReturnValue(now + 2000);
        return [{ id: 'x:recent', platform: 'x', handle: 'recent', status: 'ok', lastOkAt: now + 1000 }];
      }
      throw Error('unexpected route');
    };
    const result = await checkBrowserOrigin('https://pages.test/radar/', get);
    expect(result.ready).toBe(true);
    expect(result.sourceReview).toMatchObject({ observedAt: now + 2000, reviewRequired: false });
    const explicit = await checkBrowserOrigin('https://pages.test/radar/', get, now);
    expect(explicit.ready).toBe(false);
    expect(explicit.sourceReview).toBeNull();
  } finally {
    clock.mockRestore();
  }
});
