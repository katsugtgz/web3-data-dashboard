import { beep } from '../../shared/test/legacyCatalog';
import { publicAirdrops } from '../../shared/publicAirdrops';
import { expect, test } from 'bun:test';
import { renderToStaticMarkup } from 'react-dom/server';
import legacy from '../../worker/test/fixtures/participation/solana-mobile-legacy.json';
import { withOpportunities } from '../../shared/opportunities';
import { FIT } from '../../shared/constants';
import { DEFAULT_AGENT_PROFILE } from '../hooks/useAgentProfile';
import { ProjectCard } from './ProjectCard';
import { CompactProjectsTable } from './CompactProjectRow';
import { DetailDialog } from './DetailDialog';

import type { Card } from '../../shared/types';
const noop = () => {};
const common = {
  fit: FIT,
  saved: false,
  doneTasks: new Set<string>(),
  onToggleSaved: noop,
  onDetails: noop,
  onCopyBrief: noop,
};
test('Cards, compact and detail show identical decision facts for the historical device', () => {
  const card = withOpportunities(
    { cards: [legacy as Card], tge: [], counts: { active: 1, preToken: 1 }, fetchedAt: 1 },
    [],
    1,
  ).cards[0];
  for (const view of [
    <ProjectCard key="card" {...common} card={card} />,
    <CompactProjectsTable key="compact" {...common} saved={new Set()} cards={[card]} />,
    <DetailDialog
      key="detail"
      {...common}
      card={card}
      profile={DEFAULT_AGENT_PROFILE}
      onToggleTask={noop}
      onClose={noop}
      copyStatus={null}
    />,
  ]) {
    const html = renderToStaticMarkup(view);
    for (const text of ['Tidak diketahui', 'Device', 'Solana Seeker', 'arndxt', 'Open'])
      expect(html).toContain(text);
    expect(html).not.toContain('$10');
  }
});

test('an ended Galxe quest cannot be opened as the primary task', () => {
  const feed = { cards: [beep], tge: [], counts: { active: 1, preToken: 1 }, fetchedAt: 1 };
  const card = publicAirdrops(feed, Date.UTC(2026, 11, 6)).cards.find(c => c.id === beep.id)!;
  const html = renderToStaticMarkup(<ProjectCard {...common} card={card} />);
  expect(html).not.toContain('Open task');
  expect(html).toContain('Details');
});
