const fs = require('node:fs'),
  path = require('node:path'),
  assert = require('node:assert/strict');
// Optional local QA: point these at an already-installed Playwright and Chromium.
if (!process.env.PLAYWRIGHT_CORE || !process.env.CHROME_PATH)
  throw Error('Set PLAYWRIGHT_CORE and CHROME_PATH');
const { chromium } = require(process.env.PLAYWRIGHT_CORE);
(async () => {
  const b = await chromium.launch({ headless: true, executablePath: process.env.CHROME_PATH });
  const legacy = JSON.parse(fs.readFileSync('worker/test/fixtures/participation/solana-mobile-legacy.json'));
  try {
    for (const mode of ['live', 'fallback'])
      for (const width of [320, 1280]) {
        let sawFallback = false;
        const ctx = await b.newContext({ viewport: { width, height: 900 } }),
          page = await ctx.newPage();
        const body = { cards: [legacy], counts: { active: 1, preToken: 1 }, tge: [], fetchedAt: Date.now() };
        await page.route('**/*', (r) => {
          const u = new URL(r.request().url());
          const file = u.pathname.replace(/^\/web3-data-dashboard\//, '/').replace(/^\//, '') || 'index.html';
          if (u.hostname !== 'radar.test') return r.abort();
          if (file === 'airdrops.json')
            return mode === 'fallback' ? r.fulfill({ status: 503 }) : r.fulfill({ json: body });
          if (file === 'data/airdrops.json') {
            sawFallback = true;
            return r.fulfill({ json: body });
          }
          const loc = path.resolve('dist', file);
          return fs.existsSync(loc) && fs.statSync(loc).isFile()
            ? r.fulfill({ path: loc })
            : r.fulfill({ status: 404, body: '' });
        });
        await page.goto('http://radar.test/web3-data-dashboard/#airdrops');
        const details = page.getByRole('button', { name: 'Details for Solana Mobile', exact: true });
        await details.first().waitFor({ timeout: 10000 });
        const card = page.locator('.project-card').filter({ hasText: 'Solana Mobile' });
        const measure = async (view, loc) => {
          const facts = await loc.locator('.participation-facts').first().innerText();
          for (const text of [
            'Device: Solana Seeker',
            'Entry fee: Tidak diketahui',
            'Source: arndxt',
            'Status: Open',
          ])
            assert.ok(facts.includes(text), facts);
          assert.ok(!facts.includes('$10'));
          const geo = await page.evaluate(() => ({
            page: document.documentElement.scrollWidth,
            viewport: innerWidth,
            dialog: document.querySelector('dialog[open]')?.scrollWidth || 0,
            table: document.querySelector('.compact-projects')?.getBoundingClientRect().width || 0,
          }));
          console.log(mode, width, view, JSON.stringify(geo), JSON.stringify(facts));
          assert.equal(geo.page, width);
          assert.ok(geo.dialog <= width);
          if (width === 320) assert.ok(geo.table <= width);
        };
        await measure('card', card);
        assert.equal(sawFallback, mode === 'fallback');
        const toggle = page.getByRole('button', { name: '$0 Free', exact: true });
        await toggle.click();
        assert.equal(await details.count(), 0);
        assert.ok(await page.getByRole('button', { name: 'Details for GIWA', exact: true }).isVisible());
        await toggle.click();
        await page.getByTitle('Compact table view').last().click();
        const row = page.getByRole('row').filter({ hasText: 'Solana Mobile' });
        await row.waitFor();
        await measure('compact', row);
        const opener = row.getByRole('button', { name: 'Details for Solana Mobile', exact: true });
        await opener.focus();
        await page.keyboard.press('Enter');
        const dlg = page.getByRole('dialog');
        await dlg.waitFor();
        await measure('detail', dlg);
        await page.keyboard.press('Tab');
        assert.ok(
          await dlg.evaluate((el) => el.contains(document.activeElement)),
          'dialog keyboard containment',
        );
        await page.keyboard.press('Escape');
        await dlg.waitFor({ state: 'hidden' });
        assert.ok(await opener.evaluate((e) => e === document.activeElement), 'return focus');
        console.log(mode, width, '$0 exclusion, Enter/Tab/Escape/focus return PASS');
        await ctx.close();
      }
  } finally {
    await b.close();
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
