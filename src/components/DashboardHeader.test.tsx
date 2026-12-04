import { describe, expect, test } from 'bun:test';
import type { ComponentProps } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { DashboardHeader } from './DashboardHeader';

const noop = () => {};

function render(overrides: Partial<ComponentProps<typeof DashboardHeader>> = {}): string {
  return renderToStaticMarkup(
    <DashboardHeader
      activeTabLabel="Tracker"
      activeSectionGroup="RADAR"
      cardCount={3}
      fetchedAt={null}
      loading={false}
      failed={false}
      isLiveApi={false}
      isStale={false}
      isMarketTab={false}
      resolvedTheme="dark"
      onRefresh={noop}
      onOpenContribution={noop}
      onOpenProfile={noop}
      onToggleTheme={noop}
      {...overrides}
    />,
  );
}

describe('DashboardHeader', () => {
  test('Tracker tab shows the tracked count instead of a feed status', () => {
    const html = render({ localOnly: true });
    expect(html).toContain('3 tracked');
    expect(html).not.toContain('Unavailable');
    expect(html).not.toContain('is-warn');
    // The Refresh button stays available for the feeds the tracker reads.
    expect(html).toContain('Refresh feeds');
  });

  test('feed tabs keep the live status pill', () => {
    const html = render({ activeTabLabel: 'Airdrops', fetchedAt: 1_750_000_000_000, cardCount: 120 });
    expect(html).toContain('Fallback · Fresh');
    expect(html).toContain('120 items');
    expect(html).not.toContain('tracked');
  });
});
