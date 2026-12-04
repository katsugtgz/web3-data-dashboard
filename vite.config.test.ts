import { describe, expect, test } from 'bun:test';
import { buildPrefetchScript, injectPrefetchScriptTag } from './vite.config';

/** Runs the emitted prefetch script for one location hash and returns the URLs it requested. */
function prefetchFor(hash: string): string[] {
  const fetched: string[] = [];
  const win: { __RADAR_PREFETCH__?: unknown } = {};
  const fetch = (url: string) => {
    fetched.push(url);
    return Promise.resolve({ ok: true, json: () => ({}) });
  };
  new Function('window', 'location', 'fetch', buildPrefetchScript('/'))(win, { hash }, fetch);
  expect(win.__RADAR_PREFETCH__).toBeDefined();
  return fetched.sort();
}

describe('static prefetch script', () => {
  test('Tracker tab prefetches both radar feeds the tracker reads', () => {
    expect(prefetchFor('#tracker')).toEqual(['/data/airdrops.json', '/data/feed.json']);
  });

  test('other tabs prefetch only their own feed and Meta none', () => {
    expect(prefetchFor('#airdrops')).toEqual(['/data/airdrops.json']);
    expect(prefetchFor('#drops')).toEqual(['/data/feed.json']);
    expect(prefetchFor('#drops?type=testnet')).toEqual(['/data/feed.json']);
    expect(prefetchFor('#crypto')).toEqual(['/data/markets.json']);
    expect(prefetchFor('#meta')).toEqual([]);
  });
});

describe('injectPrefetchScriptTag', () => {
  test('injects a deferred non-async script after CSP and before the bundled module entry', () => {
    const builtHtml = [
      '<!doctype html>',
      '<html>',
      '<head>',
      '<meta charset="utf-8" />',
      '<meta http-equiv="Content-Security-Policy" content="default-src \'self\'" />',
      '  <script type="module" crossorigin src="/web3-data-dashboard/assets/index-abc.js"></script>',
      '</head>',
      '<body><div id="root"></div></body>',
      '</html>',
    ].join('\n');

    const out = injectPrefetchScriptTag(builtHtml, '/web3-data-dashboard/');
    const prefetchTag = '<script src="/web3-data-dashboard/prefetch-static.js" defer></script>';
    expect(out).toContain(prefetchTag);
    expect(out).not.toContain('async');
    expect(out.indexOf('Content-Security-Policy')).toBeLessThan(out.indexOf(prefetchTag));
    expect(out.indexOf(prefetchTag)).toBeLessThan(out.indexOf('type="module"'));
  });

  test('keeps the script inside head after CSP when dev HTML prepends /@vite/client and keeps main.tsx in body', () => {
    const devHtml = [
      '<!doctype html>',
      '<html>',
      '<head>',
      '<script type="module" src="/@vite/client"></script>',
      '<meta charset="utf-8" />',
      '<meta http-equiv="Content-Security-Policy" content="default-src \'self\'" />',
      '</head>',
      '<body><script type="module" src="/src/main.tsx"></script></body>',
      '</html>',
    ].join('\n');

    const out = injectPrefetchScriptTag(devHtml, '/');
    const prefetchTag = '<script src="/prefetch-static.js" defer></script>';
    expect(out).toContain(prefetchTag);
    expect(out.indexOf('Content-Security-Policy')).toBeLessThan(out.indexOf(prefetchTag));
    expect(out.indexOf(prefetchTag)).toBeLessThan(out.indexOf('</head>'));
    expect(out.indexOf(prefetchTag)).toBeLessThan(out.indexOf('/src/main.tsx'));
  });
});
