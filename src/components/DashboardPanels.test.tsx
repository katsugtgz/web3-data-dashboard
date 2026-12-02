import { expect, test } from 'bun:test';
import { renderToStaticMarkup } from 'react-dom/server';
import { RADAR_TAB_IDS } from '../hooks/useDashboardTabs';
import { AppSidebarNav } from './DashboardPanels';

const noop = () => {};

test('the sidebar RADAR group is the exported RADAR tab set', () => {
  const html = renderToStaticMarkup(
    <AppSidebarNav
      tab="tracker"
      counts={{ drops: 0, airdrops: 0, tracker: 2 }}
      tabRefs={{ current: {} }}
      tabbarRef={{ current: null }}
      onSelectTab={noop}
      onTabKey={noop}
    />,
  );
  // Every tab button id, in sidebar order; the RADAR group ends where Meta starts.
  const ids = [...html.matchAll(/id="tab-([a-z]+)"/g)].map(match => match[1]);
  const radar = ids.slice(0, ids.indexOf('meta'));
  expect(radar).toEqual(['drops', 'airdrops', 'tracker']);
  expect(radar).toEqual([...RADAR_TAB_IDS]);
  expect(html).toMatch(/id="tab-tracker"[^>]*>.*?tab-count[^>]*>2</);
});
