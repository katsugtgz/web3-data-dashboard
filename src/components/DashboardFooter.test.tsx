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
