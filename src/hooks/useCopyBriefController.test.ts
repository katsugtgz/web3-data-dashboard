import { describe, expect, spyOn, test } from 'bun:test';
import mmixCompact from '../../watchdog/fixtures/mmix-2027-01-01.json';
import { withOpportunities } from '../../shared/opportunities';
import type { AgentProfile, Card, FeedItem } from '../../shared/types';
import { buildBrief } from '../lib/agentBrief';
import { briefCopiedMessage, buildPageBrief, formatCopyBlockedMessage, getRefBaseUrl, resolveLiveBriefTarget } from './useCopyBriefController';

function makeCard(over: Partial<Card> = {}): Card {
  return {
    r: 1,
    n: 'Alpha',
    id: 'surf-1',
    t: 'ALP',
    g: 'A',
    b: ['live'],
    f: '$10M',
    tk: '1/1',
    h: 500,
    u: 'today',
    fit: ['zero'],
    best: { n: 'Do testnet', ty: 'testnet', c: 'Free', m: '5 min' },
    sc: 80,
    sub: [8, 8, null],
    url: 'https://alpha.xyz',
    ...over,
  };
}

function makeFeedItem(over: Partial<FeedItem> = {}): FeedItem {
  return {
    id: 'drop-1',
    project: 'Beta',
    chains: ['Base'],
    taskTypes: ['testnet'],
    summary: 'Run testnet',
    links: [],
    sources: [],
    sourceCount: 1,
    score: 0.7,
    risk: { level: 'ok', reasons: [] },
    firstSeen: 1000,
    lastSeen: 1000,
    ...over,
  };
}

describe('resolveLiveBriefTarget', () => {
  test('resolves live Card by id so live RISK updates take effect and disappears when removed', () => {
    const staleCard = makeCard({ id: 'surf-1', b: ['live'] });
    const updatedRiskCard = makeCard({ id: 'surf-1', b: ['risk'] });

    const resolved = resolveLiveBriefTarget(staleCard, [], [updatedRiskCard]);
    expect(resolved).toEqual(updatedRiskCard);

    // Must not falsely match a different project id that shares the same name.
    const otherSameName = makeCard({ id: 'surf-999', n: 'Alpha', b: ['live'] });
    expect(resolveLiveBriefTarget(staleCard, [], [otherSameName])).toBeNull();
  });

  test('resolves legacy Card without id by project name even after live feed backfills id', () => {
    const legacyCard = makeCard({ id: undefined, n: 'Alpha' });
    const backfilledCard = makeCard({ id: 'surf-1', n: 'Alpha', b: ['risk'] });
    expect(resolveLiveBriefTarget(legacyCard, [], [backfilledCard])).toEqual(backfilledCard);
  });

  test('resolves FeedItem from live visible items', () => {
    const staleItem = makeFeedItem({ id: 'drop-1', risk: { level: 'ok', reasons: [] } });
    const liveRiskItem = makeFeedItem({ id: 'drop-1', risk: { level: 'risk', reasons: ['Drainer'] } });
    expect(resolveLiveBriefTarget(staleItem, [liveRiskItem], [])).toEqual(liveRiskItem);
    expect(resolveLiveBriefTarget(staleItem, [], [])).toBeNull();
  });
});

describe('formatCopyBlockedMessage', () => {
  test('never tells Drops or page-level users to open non-existent Preview in details', () => {
    const feedItem = makeFeedItem();
    const card = makeCard();
    expect(formatCopyBlockedMessage(feedItem, 'page')).toBe(
      'Clipboard blocked — use your browser clipboard permissions and retry.',
    );
    expect(formatCopyBlockedMessage(feedItem, 'profile')).toBe(
      'Clipboard blocked — use your browser clipboard permissions and retry.',
    );
    expect(formatCopyBlockedMessage(card, 'page')).toBe(
      'Clipboard blocked — use your browser clipboard permissions and retry.',
    );
    expect(formatCopyBlockedMessage(card, 'detail')).toBe(
      'Clipboard blocked — open Preview in details to copy.',
    );
  });
});

describe('briefCopiedMessage', () => {
  // The bundled manifest binds this feed id to the live FLOP reference.
  const boundItem = makeFeedItem({ id: '7331604250321743f7293ccd2a8740720b4df8b1', project: 'FLOP' });

  test('keeps the wording for a brief built from item data', () => {
    expect(briefCopiedMessage(makeFeedItem(), 'Beta', false)).toBe('Copied Beta research notes to clipboard.');
    expect(briefCopiedMessage(makeFeedItem(), 'Beta', true)).toBe('Copied Beta research notes (WARN item: for reference only).');
    expect(briefCopiedMessage(makeCard(), 'Alpha', false)).toBe('Copied Alpha research notes to clipboard.');
  });

  test('names the verified playbook and its revision for an item bound to a reviewed task', () => {
    expect(briefCopiedMessage(boundItem, 'FLOP', false)).toBe('Copied FLOP verified playbook v1 to clipboard.');
    expect(briefCopiedMessage(boundItem, 'FLOP', true)).toBe(
      'Copied FLOP verified playbook v1 (WARN item: brief holds the reviewed playbook only).',
    );
  });
});

describe('getRefBaseUrl', () => {
  test('is undefined where there is no window', () => {
    expect(getRefBaseUrl()).toBeUndefined();
  });

  test('resolves data/tasks/ on the page origin once a window exists', () => {
    const scope = globalThis as { window?: { location: { href: string } } };
    const previous = scope.window;
    scope.window = { location: { href: 'https://example.github.io/web3-data-dashboard/?tab=drops' } };
    try {
      const base = new URL(getRefBaseUrl()!);
      expect(base.origin).toBe('https://example.github.io');
      expect(base.pathname.endsWith('data/tasks/')).toBe(true);
      expect(new URL('flop-testnet-voucher.v1.json', base).pathname.endsWith('/data/tasks/flop-testnet-voucher.v1.json')).toBe(true);
    } finally {
      scope.window = previous;
    }
  });

  test('resolves data/tasks/ on a non-localhost http origin and emits the Reference file line', () => {
    const scope = globalThis as { window?: { location: { href: string } } };
    const previous = scope.window;
    scope.window = { location: { href: 'http://192.168.1.10:3000/' } };
    const profile: AgentProfile = {
      agent: 'hermes',
      agentNote: '',
      host: 'vps',
      os: 'linux',
      specs: '4 vCPU',
      browserMode: 'headed',
      residentialIp: true,
      wallet: 'burner-extension',
      walletNote: '',
      budgetUsd: 15,
      maxMinutes: 25,
      language: 'en',
    };
    const boundItem = makeFeedItem({ id: '7331604250321743f7293ccd2a8740720b4df8b1', project: 'FLOP' });
    try {
      const refBaseUrl = getRefBaseUrl();
      expect(refBaseUrl).toBe('http://192.168.1.10:3000/data/tasks/');
      const md = buildBrief(boundItem, profile, { refBaseUrl })!;
      expect(md).toContain('http://192.168.1.10:3000/data/tasks/flop-testnet-voucher.v1.json');
      expect(buildPageBrief(boundItem, profile)).toBe(md);
      // Copy, Preview and Download use this same page builder. Unverified
      // notes cannot pick up a source request or a different reference base.
      const compact = mmixCompact as FeedItem;
      const notes = buildBrief(compact, profile)!;
      expect(buildPageBrief(compact, profile)).toBe(notes);
      expect(notes).toContain('Collected feed steps may be incomplete');

    } finally {
      scope.window = previous;
    }
  });
});

test('a stale retained list cannot supply a brief after its issuer cutoff', () => {
  const cutoff = Date.parse('2026-12-10T12:00:00Z');
  const normal = makeCard();
  const feed = withOpportunities({
    cards: [normal], tge: [], counts: { active: 1, preToken: 1 }, fetchedAt: cutoff - 1_000,
  }, [{ campaign: 'zest-season-1', postUrl: 'https://t.me/knto_alpha/110', postedAt: cutoff - 2_000 }], cutoff - 1_000);
  const zest = feed.cards.find(c => c.n === 'Zest Protocol')!;
  const clock = spyOn(Date, 'now').mockReturnValue(cutoff - 1);
  try {
    expect(resolveLiveBriefTarget(zest, [], feed.cards)).toBe(zest);
    clock.mockReturnValue(cutoff);
    expect(resolveLiveBriefTarget(zest, [], feed.cards)).toBeNull();
    expect(resolveLiveBriefTarget(normal, [], feed.cards)).toBe(normal);
  } finally { clock.mockRestore(); }
});
