// Local UI contract test. Fixtures intercept every request, with no live network or user data.
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
if (!process.env.PLAYWRIGHT_CORE || !process.env.CHROME_PATH) throw Error('Set PLAYWRIGHT_CORE and CHROME_PATH');
const { chromium } = require(process.env.PLAYWRIGHT_CORE);

const now = Date.parse('2027-01-01T13:00:00Z');
const first = {
  r: 1, id: 'asso7878:arc', n: 'Arc', t: null, g: 'S', b: ['live'],
  f: '$420.00M', tk: '5/5', h: 600, u: 'today', updatedTs: Date.UTC(2027, 2, 4) / 1000,
  source: 'ASSO7878', fit: ['small'], best: { n: 'Claim faucet', ty: 'testnet', c: 'Unknown', m: '—' },
  sc: 95, sub: [9,7,10], url: 'https://arc.network/',
};
const second = { ...first, r: 2, id: 'asso7878:other-fixture', n: 'Other fixture', url: 'https://example.test' };
const airdrops = {
  cards: [first, second], counts: { active: 2, preToken: 2 },
  tge: [{ n: 'Announced future', s: 'Upcoming', d: '2027-01-05', t: '', source: 'AirdropAlert' }],
  fetchedAt: now,
};

(async () => {
  const browser = await chromium.launch({ headless: true, executablePath: process.env.CHROME_PATH });
  try {
    for (const mode of ['live', 'fallback']) {
      for (const width of [320, 390, 768, 1280]) {
        const ctx = await browser.newContext({ viewport: { width, height: 820 } });
        const page = await ctx.newPage();
        const errors = [];
        const feedRequests = { api: 0, snapshot: 0 };
        page.on('pageerror', err => errors.push(err.message));
        await page.clock.setFixedTime(new Date(now));
        await page.route('**/*', route => {
          const url = new URL(route.request().url());
          if (url.hostname !== 'radar.test') return route.abort();
          const file = url.pathname.replace(/^\/web3-data-dashboard\//, '/').replace(/^\//,'') || 'index.html';
          if (url.pathname === '/airdrops.json') {
            feedRequests.api++;
            return mode === 'fallback' ? route.fulfill({ status: 503 }) : route.fulfill({ json: airdrops });
          }
          if (url.pathname === '/web3-data-dashboard/data/airdrops.json') {
            feedRequests.snapshot++;
            return route.fulfill({ json: airdrops });
          }
          if (file === 'airdrops.json' || file === 'data/airdrops.json') return route.fulfill({ status: 404 });
          if (file === 'feed.json' || file === 'data/feed.json') return route.fulfill({ json: { items: [], generatedAt: now, cursor: null } });
          if (file === 'sources.json' || file === 'data/sources.json') return route.fulfill({ json: [] });
          const local = path.resolve('dist', file);
          return fs.existsSync(local) && fs.statSync(local).isFile() ? route.fulfill({ path: local }) : route.fulfill({ status: 404, body: '' });
        });
        await page.goto('http://radar.test/web3-data-dashboard/#airdrops');
        await page.getByRole('button', { name: 'Details for Arc', exact: true }).waitFor({ timeout: 12000 });
        const activeStatus = page.locator('.kpi-strip .kpi-card').filter({ hasText: 'Active Tracked' }).locator('.kpi-sub');
        await activeStatus.getByText(mode === 'live' ? 'Live API feed' : 'Last available data', { exact: true }).waitFor();
        assert.ok(feedRequests.api >= 1, 'attempted the live API');
        assert.equal(feedRequests.snapshot > 0, mode === 'fallback', 'snapshot only after the simulated API failure');
        const measure = async (phase) => {
          const result = await page.locator('.airdrop-results-bar').evaluate(el => {
            const buttons = [...el.querySelectorAll('button')].map(btn => {
              const r = btn.getBoundingClientRect();
              return { name: btn.innerText, left: r.left, right: r.right, width: r.width };
            });
            const r = el.getBoundingClientRect(), table = document.querySelector('.compact-projects')?.getBoundingClientRect();
            const wrapper = document.querySelector('[aria-label="Airdrop projects table"]')?.getBoundingClientRect();
            return { viewport: innerWidth, document: document.documentElement.scrollWidth, body: document.body.scrollWidth,
              bar: { left: r.left, right: r.right }, buttons, table: table?.width, wrapper: wrapper?.width };
          });
          assert.equal(result.viewport, width);
          assert.equal(result.document, width, 'document overflow');
          assert.ok(result.body <= width + 1, 'body overflow');
          for (const btn of result.buttons) {
            assert.ok(btn.width > 0 && btn.left >= result.bar.left - 1 && btn.right <= result.bar.right + 1, JSON.stringify(btn));
          }
          if (phase === 'compact') {
            assert.ok(result.wrapper > 0 && result.wrapper <= width, 'table wrapper exceeds viewport');
            if (width <= 390) assert.ok(result.table <= width, 'mobile table failed to wrap');
          }
          return { doc: result.document, body: result.body, toggleRight: result.buttons.at(-1)?.right, table: result.table, wrapper: result.wrapper };
        };
        const base = await measure('cards');
        const kpiHint = await page.locator('.kpi-strip .kpi-card').filter({hasText:'S-Tier Projects'}).evaluate(button => {
          const hint = [...button.querySelectorAll('.sr')].find(e => e.textContent.includes('Filters to S-Tier.'));
          return { described: Boolean(hint && button.getAttribute('aria-describedby')?.split(/\s+/).includes(hint.id)), anchored: hint?.offsetParent === button };
        });
        assert.deepEqual(kpiHint, { described: true, anchored: true }, 'screen-reader hint remains associated and contained');

        await page.getByRole('searchbox').first().fill('Arc');
        const reset = page.getByRole('button', {name:'Reset filters', exact:true});
        await reset.waitFor();
        await page.getByRole('button', {name:'Details for Other fixture',exact:true}).waitFor({state:'hidden'});
        const filtered = await measure('filtered');
        await page.getByRole('button', {name:'Compact',exact:true}).click();
        await page.getByRole('region', {name:'Airdrop projects table'}).waitFor();
        const compact = await measure('compact');
        await reset.click();
        await reset.waitFor({state:'hidden'});
        await page.getByRole('button', {name:'Details for Other fixture',exact:true}).waitFor();
        const resetCompact = await measure('compact');
        assert.deepEqual(errors,[]);
        console.log(JSON.stringify({mode,width,feedRequests,base,filtered,compact,resetCompact,kpiHint,errors}));
        await ctx.close();
      }
    }
  } finally { await browser.close(); }
})().catch(err => { console.error(err); process.exitCode = 1; });
