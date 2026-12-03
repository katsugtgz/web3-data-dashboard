import { defineConfig, type Plugin } from 'vite';
import { originManifest } from './src/lib/originManifest';
import react from '@vitejs/plugin-react';
import { TABS } from './shared/constants';
import { META_DIRECTORY } from './shared/metaPrograms.js';
import { createDevLocalhostCspPlugin } from './src/lib/devCsp';

const BASE = process.env.VITE_BASE || (process.env.GITHUB_ACTIONS ? '/web3-data-dashboard/' : '/');

export function buildPrefetchScript(base: string): string {
  const urls = {
    feed: `${base}data/feed.json`,
    airdrops: `${base}data/airdrops.json`,
    markets: `${base}data/markets.json`,
    sources: `${base}data/sources.json`,
  };
  return [
    'window.__RADAR_PREFETCH__ = (function (u) {',
    '  function load(url) {',
    '    return fetch(url).then(function (r) { return r.ok ? r.json() : null; }).catch(function () { return null; });',
    '  }',
    "  var tab = location.hash.slice(1).split('?')[0];",
    `  var markets = ${JSON.stringify(TABS.filter(t => !['drops','airdrops','meta','tracker'].includes(t.id)).map(t => t.id))};`,
    "  var key = tab === 'meta' ? null : tab === 'airdrops' ? 'airdrops' : markets.includes(tab) ? 'markets' : 'feed';",
    // The Tracker reads both radar feeds.
    "  if (tab === 'tracker') return { feed: load(u.feed), airdrops: load(u.airdrops) };",
    '  return key ? { [key]: load(u[key]) } : {};',
    `})(${JSON.stringify(urls)});`,
    '',
  ].join('\n');
}

/**
 * Injects the deferred snapshot prefetch script after any CSP meta tag and before
 * the module entry script so it never blocks rendering yet always populates
 * `window.__RADAR_PREFETCH__` before app startup.
 */
export function injectPrefetchScriptTag(html: string, base: string): string {
  const tag = `<script src="${base}prefetch-static.js" defer></script>`;
  const headCloseIdx = html.search(/<\/head>/i);
  const headSlice = headCloseIdx >= 0 ? html.slice(0, headCloseIdx) : html;
  const cspMatch = /<meta\b[^>]*http-equiv=["']Content-Security-Policy["'][^>]*>/i.exec(headSlice);
  const searchStart = cspMatch ? cspMatch.index + cspMatch[0].length : 0;
  const moduleMatch = /<script\b[^>]*\btype=["']module["']/i.exec(headSlice.slice(searchStart));
  if (moduleMatch) {
    const insertAt = searchStart + moduleMatch.index;
    return `${html.slice(0, insertAt)}${tag}\n  ${html.slice(insertAt)}`;
  }
  if (headCloseIdx >= 0) {
    return `${html.slice(0, headCloseIdx)}  ${tag}\n${html.slice(headCloseIdx)}`;
  }
  return `${tag}\n${html}`;
}

function prefetchStaticSnapshots(): Plugin {
  let isStatic = false;
  let resolvedBase = '/';

  return {
    name: 'prefetch-static-snapshots',
    configResolved(config) {
      const rawStatic = (config.env.VITE_STATIC ?? '').trim().toLowerCase();
      const apiBase = (config.env.VITE_API_BASE ?? '').replace(/\/+$/, '');
      isStatic = (rawStatic === '1' || rawStatic === 'true') && !apiBase;
      resolvedBase = config.base;
    },
    configureServer(server) {
      if (!isStatic) return;
      const route = `${resolvedBase}prefetch-static.js`;
      server.middlewares.use((req, res, next) => {
        if (req.url === route) {
          res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
          res.end(buildPrefetchScript(resolvedBase));
          return;
        }
        next();
      });
    },
    generateBundle() {
      if (!isStatic) return;
      this.emitFile({
        type: 'asset',
        fileName: 'prefetch-static.js',
        source: buildPrefetchScript(resolvedBase),
      });
    },
    transformIndexHtml(html) {
      if (!isStatic) return html;
      return injectPrefetchScriptTag(html, resolvedBase);
    },
  };
}

function exportMetaDirectory(): Plugin {
  const fileName = 'data/meta.json';
  const body = JSON.stringify(META_DIRECTORY, null, 2) + '\n';
  return {
    name: 'export-meta-directory',
    configureServer(server) {
      server.middlewares.use(`${server.config.base}${fileName}`, (_request, response) => {
        response.setHeader('Content-Type', 'application/json; charset=utf-8');
        response.end(body);
      });
    },
    generateBundle() {
      this.emitFile({ type: 'asset', fileName, source: body });
    },
  };
}

export function devLocalhostCsp(): Plugin {
  return createDevLocalhostCspPlugin();
}

export default defineConfig({
  plugins: [react(), originManifest(), prefetchStaticSnapshots(), exportMetaDirectory(), devLocalhostCsp()],
  base: BASE,
  build: { target: 'esnext', outDir: 'dist' },
});
