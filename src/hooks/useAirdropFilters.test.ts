import { canopy } from '../../shared/test/legacyCatalog';
import { withOpportunities } from '../../shared/opportunities';
import { describe, expect, test } from 'bun:test';
import { TYPE_MAP } from '../../shared/constants';
import type { Card } from '../../shared/types';
import { createHookHarness } from '../components/hookTestHarness';
import { countPreTokenCards, isPreTokenCard, useAirdropFilters } from './useAirdropFilters';

function makeCard(over: Partial<Card> & Pick<Card, 'r' | 'n'>): Card {
  return {
    t: null,
    g: 'A',
    b: ['live'],
    f: '$10M',
    tk: '1/1',
    h: 100,
    u: 'today',
    fit: ['zero'],
    best: { n: 'Task', ty: 'test', c: 'Free', m: '5 min' },
    sc: 80,
    sub: [8, 8, null],
    url: null,
    ...over,
  };
}

describe('countPreTokenCards', () => {
  const cards: Card[] = [
    makeCard({ r: 1, n: 'PreOne', b: ['live'] }),
    makeCard({ r: 2, n: 'PreTwo', b: [] }),
    makeCard({ r: 3, n: 'Launched', b: ['token'] }),
    makeCard({
      r: 4,
      n: 'Opportunity',
      b: ['live'],
      opportunity: {
        kind: 'waitlist',
        category: 'other',
        issuer: 'Example',
        officialUrl: 'https://example.com',
        evidenceUrl: 'https://example.com/blog',
        sourcePost: null,
        reviewedAt: '2026-11-30',
        eligibility: null,
        region: null,
        durationDays: null,
        deadline: null,
        cardRequired: null,
        autoRenews: null,
        postTrialPrice: null,
      },
    }),
  ];

  test('counts cards without a token badge or opportunity flag and matches useAirdropFilters.counts.pre', () => {
    expect(cards.map(c => isPreTokenCard(c))).toEqual([true, true, false, false]);
    expect(countPreTokenCards(cards)).toBe(2);

    const harness = createHookHarness();
    const state = harness.render(() => useAirdropFilters(cards, new Set(), TYPE_MAP));
    expect(state.counts.pre).toBe(countPreTokenCards(cards));
    expect(state.counts.launched).toBe(1);
    harness.unmount();
  });

  test('returns the full pre-token count even when filter inputs are gated to an empty list', () => {
    const harness = createHookHarness();
    const gated = harness.render(() => useAirdropFilters([], new Set(), TYPE_MAP));
    expect(gated.counts.pre).toBe(0);
    expect(countPreTokenCards(cards)).toBe(2);
    harness.unmount();
  });
});


test('the Testnet filter reaches a legacy ASSO7878 card omitted by the Mainnet filter', () => {
  const { cards } = withOpportunities({
    cards: [canopy], counts: { active: 1, preToken: 1 }, tge: [], fetchedAt: 1,
  }, [], Date.UTC(2026, 11, 12));
  const saved = new Set<string>();
  const harness = createHookHarness();
  const render = () => harness.render(() => useAirdropFilters(cards, saved, TYPE_MAP));
  try {
    render().setType('Testnet');
    expect(render().visible.map(card => card.id)).toEqual([canopy.id]);
    render().setType('Mainnet');
    expect(render().visible).toEqual([]);
  } finally {
    harness.unmount();
  }
});
