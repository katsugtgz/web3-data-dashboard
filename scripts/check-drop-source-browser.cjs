// Optional isolated UI QA. All requests are intercepted and only synthetic fixtures are used.
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
if (!process.env.PLAYWRIGHT_CORE || !process.env.CHROME_PATH) throw Error('Set PLAYWRIGHT_CORE and CHROME_PATH');
const { chromium } = require(process.env.PLAYWRIGHT_CORE);
const id = 'a'.repeat(40);
const refs = [
  { platform: 'telegram', handle: 'fixture_latest', postUrl: 'https://t.me/fixture_latest/123', postedAt: Date.now() - 60_000 },
  { platform: 'telegram', handle: 'fixture_other', postUrl: 'https://t.me/fixture_other/456', postedAt: Date.now() - 120_000 },
  { platform: 'telegram', handle: 'long_publisher_'.repeat(15), postUrl: 'invalid', postedAt: Date.now() - 180_000 },
];
const steps = [
  'Open website', 'Connect account', 'Read original conditions', 'Complete survey',
  'Submit only if eligible', 'A'.repeat(400) + ' KEY ELIGIBILITY', 'Seventh step tail',
];
const text = 'Synthetic source post\nLine two — full original capture.\n' + steps.map((s, i) => `${i + 1}. ${s}`).join('\n') + '\n<source markup>\nhttps://example.test/text-only';
const item = {
  id, project: 'MMIX Fixture', domain: 'example.test', chains: ['Ethereum'], taskTypes: ['quest'], summary: 'Legacy cluster summary only…',
  summarySource: 'rule', links: [], sources: refs, sourceCount: 3,
  score: 0.9, risk: { level: 'ok', reasons: [] }, firstSeen: Date.now() - 200_000, lastSeen: Date.now() - 60_000,
  steps: ['Legacy one', 'Legacy two', 'Legacy three', 'Legacy four'], cost: 'Free',
};
const feed = { items: [item], generatedAt: Date.now(), cursor: null };
const details = { schemaVersion: 1, scope: 'displayed-public-references', id, sources: [
  { ...refs[0], status: 'captured', text, steps, stepsTruncated: false },
  { ...refs[1], status: 'partial', text: 'Partial source second post', steps: ['One captured'], stepsTruncated: true, reason: 'step-list-limit' },
]};
(async () => {
  const browser = await chromium.launch({ headless: true, executablePath: process.env.CHROME_PATH });
  try {
    for (const mode of ['live', 'endpoint-missing', 'fallback']) {
      for (const width of [320, 1280]) {
        const ctx = await browser.newContext({ viewport: { width, height: 820 } });
        const page = await ctx.newPage();
        let sourceCalls = 0;
        const errors = [];
        page.on('pageerror', e => errors.push(e.message));
        await page.route('**/*', async route => {
          const url = new URL(route.request().url());
          if (url.hostname !== 'radar.test') return route.abort();
          const file = url.pathname.replace(/^\/web3-data-dashboard\//, '/').replace(/^\//, '') || 'index.html';
          if (file === 'feed.json') return mode === 'fallback' ? route.fulfill({ status: 503 }) : route.fulfill({ json: feed });
          if (file === 'data/feed.json') return route.fulfill({ json: feed });
          if (file === `drops/${id}/sources.json`) {
            sourceCalls++;
            return mode === 'endpoint-missing' ? route.fulfill({ status: 404 }) : route.fulfill({ json: details });
          }
          if (file === 'airdrops.json' || file === 'data/airdrops.json') return route.fulfill({ json: { cards: [], tge: [], counts: { active: 0, preToken: 0 }, fetchedAt: Date.now() } });
          if (file === 'sources.json' || file === 'data/sources.json') return route.fulfill({ json: [] });
          if (file === 'markets.json' || file === 'data/markets.json') return route.fulfill({ json: { sections: [], sectors: [], generatedAt: Date.now() } });
          const local = path.resolve('dist', file);
          return fs.existsSync(local) && fs.statSync(local).isFile() ? route.fulfill({ path: local }) : route.fulfill({ status: 404, body: '' });
        });
        await page.goto('http://radar.test/web3-data-dashboard/');
        const open = page.getByRole('button', { name: 'Details for MMIX Fixture', exact: true });
        await open.waitFor({ timeout: 12000 });
        assert.equal(sourceCalls, 0, 'no prefetch of source evidences');
        const card = page.locator('.feed-card').filter({ hasText: 'MMIX Fixture' });
        assert.equal(await card.locator('.feed-step-text').count(), 3);
        assert.match(await card.innerText(), /\+1 more in details/);
        await open.focus();
        await page.keyboard.press('Enter');
        const dlg = page.getByRole('dialog', { name: 'MMIX Fixture' });
        await dlg.waitFor();
        await dlg.getByRole('region', { name: 'Source timeline' }).waitFor();
        if (mode === 'live') {
          await dlg.getByText('7 extracted source actions', { exact: true }).waitFor();
          const captured = dlg.locator('.drop-source-entry').first();
          assert.deepEqual(await captured.locator('.drop-source-step-text').allTextContents(), steps);
          assert.equal(await captured.locator('.drop-source-text').textContent(), text);
          assert.ok(await dlg.getByText('Partial step list — extraction was limited.').isVisible());
          assert.equal(await captured.locator('a').count(), 1, 'only provenance link; raw text URLs not linkified');
          assert.equal(await captured.locator('a').getAttribute('href'), refs[0].postUrl);
        } else {
          await dlg.getByText('Source text unavailable. The cluster summary and collected steps may be incomplete.').waitFor();
          assert.equal(await dlg.locator('.drop-source-text').filter({ hasText: 'Synthetic source post' }).count(), 0);
          assert.ok(await dlg.locator('a').filter({ hasText: 'fixture_latest' }).isVisible());
        }
        const unlinked = dlg.locator('.drop-source-name');
        assert.equal(await unlinked.textContent(), '@' + refs[2].handle);
        const unlinkedGeo = await unlinked.evaluate(e => ({ width: e.clientWidth, scroll: e.scrollWidth }));
        assert.ok(unlinkedGeo.scroll <= unlinkedGeo.width + 1, 'unlinked source handle wraps');
        assert.equal(await unlinked.locator('xpath=ancestor::li[1]').locator('a').count(), 0);
        assert.equal(await dlg.locator('section[aria-label="Task steps"] .drop-step-text').count(), 4);
        assert.equal(sourceCalls, mode === 'fallback' ? 0 : 1);
        const geo = await page.evaluate(() => {
          const dialog = document.querySelector('dialog[open]');
          const body = dialog.querySelector('.dlg-scroll-body');
          const targets = [...dialog.querySelectorAll('.drop-source-text,.drop-source-step-text')];
          return {
            page: document.documentElement.scrollWidth, viewport: innerWidth, dialog: dialog.scrollWidth,
            body: body.scrollHeight, client: body.clientHeight,
            clipped: targets.filter(e => e.scrollHeight > e.clientHeight + 1 || e.scrollWidth > e.clientWidth + 1).length,
          };
        });
        assert.equal(geo.page, width);
        assert.ok(geo.dialog <= width);
        assert.equal(geo.clipped, 0, 'no source text clipping');
        if (mode === 'live') assert.ok(geo.body > geo.client, 'scrollable complete source content');
        await page.keyboard.press('Tab');
        assert.ok(await dlg.evaluate(el => el.contains(document.activeElement)), 'focus stays in modal');
        await page.keyboard.press('Escape');
        await dlg.waitFor({ state: 'hidden' });
        assert.ok(await open.evaluate(el => document.activeElement === el), 'focus returned');
        assert.deepEqual(errors, []);
        console.log(JSON.stringify({ mode, width, sourceCalls, ...geo, errors }));
        await ctx.close();
      }
    }
  } finally { await browser.close(); }
})().catch(e => { console.error(e); process.exitCode = 1; });
