import { expect, test } from 'bun:test';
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
