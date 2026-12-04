import { describe, expect, test } from 'bun:test';
import { renderToStaticMarkup } from 'react-dom/server';
import { FIT } from '../../shared/constants';
import type { Card, FeedItem } from '../../shared/types';
import { DEFAULT_AGENT_PROFILE } from '../hooks/useAgentProfile';
import { emptyEntry, snapshotFromCard, snapshotFromDrop, trackerKeyForCard } from '../lib/trackerStorage';
import { DetailDialog } from './DetailDialog';
import { CompactDropsTable } from './CompactDropRow';
import { CompactProjectsTable } from './CompactProjectRow';
import { DropsDetailDialog } from './DropsDetailDialog';
import { FeedCard } from './FeedCard';
import { ProjectCard } from './ProjectCard';
import { TrackerStatusControl } from './TrackerStatusControl';

const render = (node: React.ReactElement) => renderToStaticMarkup(node);
const noop = () => {};
const NOW = 1_700_000_000_000;

const ITEM: FeedItem = {
  id: 'd1',
  project: 'Acme',
  ticker: 'ACME',
  domain: 'acme.xyz',
  chains: ['Base'],
  taskTypes: ['quest'],
  summary: 'Do the quest.',
  links: [{ url: 'https://app.acme.xyz/quest', known: true }],
  sources: [{ platform: 'telegram', handle: 'acme', postUrl: 'https://t.me/acme/12', postedAt: 500 }],
  sourceCount: 1,
  score: 0.8,
  risk: { level: 'ok', reasons: [] },
  firstSeen: 100,
  lastSeen: 900,
  radarId: 'surf-1',
};

const CARD: Card = {
  r: 3,
  id: 'surf-1',
  n: 'Acme',
  chain: 'Base',
  t: 'ACME',
  g: 'S',
  b: ['live'],
  f: '$1.20M',
  tk: '2',
  h: 100,
  u: 'today',
  fit: ['zero'],
  best: { n: 'Do the quest', ty: 'quest', c: 'Free', m: '5 min' },
  sc: 90,
  sub: [9, 9, 1],
  url: 'https://acme.xyz',
  tvlUsd: 2_500_000,
  apy: '12.4%',
  deadline: '2099-12-31',
  rewardPool: '$1M',
  verifiedDomain: true,
};

const trackedEntry = () => emptyEntry(trackerKeyForCard(CARD), 'pending', snapshotFromCard(CARD, NOW), NOW);
const dropEntry = () => emptyEntry('drop:d1', 'pending', snapshotFromDrop(ITEM, NOW), NOW);

describe('TrackerStatusControl', () => {
  test('the track button keeps one label and aria-pressed carries the state', () => {
    const untracked = render(
      <TrackerStatusControl entry={undefined} tracked={false} onToggleTrack={noop} onChangeStatus={noop} name="Acme" />,
    );
    const tracked = render(
      <TrackerStatusControl entry={trackedEntry()} tracked onToggleTrack={noop} onChangeStatus={noop} name="Acme" />,
    );

    expect(untracked).toContain('aria-label="Track Acme"');
    expect(untracked).toContain('aria-pressed="false"');
    expect(tracked).toContain('aria-label="Track Acme"');
    expect(tracked).toContain('aria-pressed="true"');
  });

  test('renders without a variant class', () => {
    const html = render(
      <TrackerStatusControl entry={undefined} tracked={false} onToggleTrack={noop} onChangeStatus={noop} name="Acme" />,
    );

    expect(html).toContain('class="tracker-control"');
  });
});

describe('tracker control needs both callbacks', () => {
  test('FeedCard renders no track control while onStatusChange is missing', () => {
    const common = { item: ITEM, onDetails: noop, onCopyBrief: noop, onOpenRadar: noop, trackerEntry: dropEntry(), onTrackToggle: noop };

    expect(render(<FeedCard {...common} />)).not.toContain('tracker-control');
    expect(render(<FeedCard {...common} onStatusChange={noop} />)).toContain('Status for Acme');
  });

  test('ProjectCard renders no track control while onStatusChange is missing', () => {
    const common = {
      card: CARD,
      fit: FIT,
      saved: false,
      doneTasks: new Set<string>(),
      onToggleSaved: noop,
      onDetails: noop,
      onCopyBrief: noop,
      trackerEntry: trackedEntry(),
      onTrackToggle: noop,
    };

    const unwired = render(<ProjectCard {...common} />);
    expect(unwired).not.toContain('tracker-control');
    expect(unwired).toContain('Save Acme to watchlist');
    expect(render(<ProjectCard {...common} onStatusChange={noop} />)).toContain('Status for Acme');
  });

  test('a wired ProjectCard renders exactly one star control and no watchlist Save button', () => {
    const html = render(
      <ProjectCard
        card={CARD}
        fit={FIT}
        saved={false}
        doneTasks={new Set<string>()}
        onToggleSaved={noop}
        onDetails={noop}
        onCopyBrief={noop}
        trackerEntry={trackedEntry()}
        onTrackToggle={noop}
        onStatusChange={noop}
      />,
    );
    expect(html).not.toContain('to watchlist');
    expect(html.match(/class="iconbtn starbtn( is-tracked)?"/g)).toHaveLength(1);
    expect(html.match(/class="iconbtn starbtn is-tracked"/g)).toHaveLength(1);
    expect(html).toContain('aria-label="Track Acme"');
  });

  test('a tracked card carries the saved highlight even without a saved key', () => {
    const html = render(
      <ProjectCard
        card={CARD}
        fit={FIT}
        saved={false}
        doneTasks={new Set<string>()}
        onToggleSaved={noop}
        onDetails={noop}
        onCopyBrief={noop}
        trackerEntry={trackedEntry()}
        onTrackToggle={noop}
        onStatusChange={noop}
      />,
    );
    expect(html).toContain('is-saved');
  });

  test('detail dialogs render no track control while onStatusChange is missing', () => {    const cardDialog = {
      card: CARD,
      fit: FIT,
      profile: DEFAULT_AGENT_PROFILE,
      saved: false,
      doneTasks: new Set<string>(),
      onToggleSaved: noop,
      onToggleTask: noop,
      onCopyBrief: noop,
      onClose: noop,
      copyStatus: null,
      trackerEntry: trackedEntry(),
      onTrackToggle: noop,
    };
    expect(render(<DetailDialog {...cardDialog} />)).not.toContain('tracker-control');
    expect(render(<DetailDialog {...cardDialog} onStatusChange={noop} />)).toContain('Status for Acme');

    const dropDialog = {
      item: ITEM,
      profile: DEFAULT_AGENT_PROFILE,
      copyStatus: null,
      onCopyBrief: noop,
      onOpenRadar: noop,
      onClose: noop,
      trackerEntry: dropEntry(),
      onTrackToggle: noop,
    };
    expect(render(<DropsDetailDialog {...dropDialog} />)).not.toContain('tracker-control');
    expect(render(<DropsDetailDialog {...dropDialog} onStatusChange={noop} />)).toContain('Status for Acme');
  });
});

describe('DetailDialog tracker control placement', () => {
  test('wired tracker replaces the header Save chip with one control in the body bar', () => {
    const html = render(
      <DetailDialog
        card={CARD}
        fit={FIT}
        profile={DEFAULT_AGENT_PROFILE}
        saved
        doneTasks={new Set<string>()}
        onToggleSaved={noop}
        onToggleTask={noop}
        onCopyBrief={noop}
        onClose={noop}
        copyStatus={null}
        trackerEntry={trackedEntry()}
        onTrackToggle={noop}
        onStatusChange={noop}
      />,
    );
    expect(html).not.toContain('dlg-save-btn');
    expect(html).toContain('class="dlg-tracker-bar"');
    expect(html.match(/class="tracker-control"/g)).toHaveLength(1);
  });

  test('an unwired DetailDialog still renders the header Save chip', () => {
    const html = render(
      <DetailDialog
        card={CARD}
        fit={FIT}
        profile={DEFAULT_AGENT_PROFILE}
        saved={false}
        doneTasks={new Set<string>()}
        onToggleSaved={noop}
        onToggleTask={noop}
        onCopyBrief={noop}
        onClose={noop}
        copyStatus={null}
      />,
    );
    expect(html).toContain('dlg-save-btn');
    expect(html).not.toContain('tracker-control');
  });
});

describe('compact rows track', () => {
  test('CompactProjectsTable rows render the track control only when the tracker is wired', () => {
    const table = { saved: new Set<string>(), doneTasks: new Set<string>(), onToggleSaved: noop, onDetails: noop, onCopyBrief: noop };
    const wired = { onTrackCard: noop, onUntrack: noop, onSetStatus: noop };

    const unwired = render(<CompactProjectsTable cards={[CARD]} {...table} />);
    expect(unwired).not.toContain('tracker-control');
    expect(unwired).toContain('Save Acme to watchlist');

    const untracked = render(<CompactProjectsTable cards={[CARD]} {...table} {...wired} trackerEntries={{}} />);
    expect(untracked).toContain('aria-label="Track Acme"');
    expect(untracked).not.toContain('<select');
    expect(untracked).not.toContain('to watchlist');
    expect(untracked.match(/class="iconbtn starbtn( is-tracked)?"/g)).toHaveLength(1);
    expect(untracked).not.toContain('is-tracked');

    const tracked = render(
      <CompactProjectsTable cards={[CARD]} {...table} {...wired} trackerEntries={{ [trackerKeyForCard(CARD)]: trackedEntry() }} />,
    );
    expect(tracked).toContain('Status for Acme');
    expect(tracked).not.toContain('to watchlist');
    expect(tracked.match(/class="iconbtn starbtn( is-tracked)?"/g)).toHaveLength(1);
    expect(tracked.match(/class="iconbtn starbtn is-tracked"/g)).toHaveLength(1);
  });

  test('CompactDropsTable rows render the track control only when the tracker is wired', () => {
    const table = { onDetails: noop, onCopyBrief: noop, onOpenRadar: noop };
    const wired = { onTrackDrop: noop, onUntrack: noop, onSetStatus: noop };

    expect(render(<CompactDropsTable items={[ITEM]} {...table} />)).not.toContain('tracker-control');

    const untracked = render(<CompactDropsTable items={[ITEM]} {...table} {...wired} trackerEntries={{}} />);
    expect(untracked).toContain('aria-label="Track Acme"');
    expect(untracked).not.toContain('<select');

    const tracked = render(<CompactDropsTable items={[ITEM]} {...table} {...wired} trackerEntries={{ 'drop:d1': dropEntry() }} />);
    expect(tracked).toContain('Status for Acme');
  });
});
