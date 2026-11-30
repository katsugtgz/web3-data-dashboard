import { expect, test } from 'bun:test';
import { renderToStaticMarkup } from 'react-dom/server';
import { DashboardFooter } from './DashboardFooter';

test('renders an independent, non-affiliation and trademark notice at the bottom', () => {
  const html = renderToStaticMarkup(
    <DashboardFooter preCount={1} dropsCount={2} sources={[]} sourcesLoading={false} sourcesIsLiveApi={false} sourcesFailed={false} />,
  );
  expect(html).toContain('<footer');
  expect(html).toContain('Independent aggregator.');
  expect(html).toContain('not affiliated with, sponsored by, or endorsed by');
  expect(html).toContain('trademarks belong to their respective owners');
  expect(html).toContain('identification and informational purposes only');
  expect(html.indexOf('footer-disclaimer')).toBeGreaterThan(html.indexOf('footer-copy'));
});

function renderFooter(): string {
  return renderToStaticMarkup(
    <DashboardFooter preCount={1} dropsCount={2} sources={[]} sourcesLoading={false} sourcesIsLiveApi={false} sourcesFailed={false} />,
  );
}

test('renders the legal disclaimer under a real heading as the last block of the page', () => {
  const html = renderFooter();
  expect(html).toMatch(/<h2[^>]*id="footer-disclaimer-title"[^>]*>Legal disclaimer<\/h2>/);
  expect(html.indexOf('id="footer-disclaimer-title"')).toBeGreaterThan(html.indexOf('footer-copy'));
  // Nothing may follow the disclaimer inside the footer: it is the very bottom of the page.
  expect(html.endsWith('</ul></section></div></footer>')).toBe(true);
  expect(html).toContain('aria-labelledby="footer-disclaimer-title"');
  expect(html).toContain('<ul class="footer-disclaimer-list" role="list">');
});

test('states each legal topic in plain language', () => {
  const html = renderFooter();
  for (const statement of [
    'not financial, investment, legal, or tax advice',
    'No airdrop, reward, or eligibility is guaranteed',
    'may be inaccurate, incomplete, or out of date',
    '&quot;as is&quot; without warranty of any kind',
    'Never share a seed phrase or private key',
    'are operated by third parties and are not controlled by Web3 Radar',
    'is not liable for any loss',
    'loaded at runtime through a public favicon cache (Google)',
    'a generic emblem is shown instead',
  ]) {
    expect(html).toContain(statement);
  }
  expect(html.match(/<li>/g)?.length).toBe(5);
});

test('keeps the disclaimer to plain ASCII punctuation', () => {
  const html = renderFooter();
  const start = html.indexOf('<section class="footer-disclaimer"');
  expect(start).toBeGreaterThan(-1);
  const disclaimer = html.slice(start);
  expect(disclaimer).not.toMatch(/[\u0080-\uFFFF]/);
});
