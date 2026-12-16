import { describe, expect, test } from 'bun:test';
import { publicAirdrops } from './publicAirdrops';
import type { AirdropFeed, Card } from './types';

const NOW = Date.UTC(2026, 11, 14);

function card(overrides: Partial<Card>): Card {
  return {
    r: 1, n: 'Project', id: 'test:project', t: null, g: 'B', b: ['zero'], f: '—',
    tk: '1/1', h: 0, u: '—', fit: ['zero'],
    best: { n: 'Unverified task', ty: 'mainnet', c: 'Free', m: '—' },
    sc: 42, sub: [0, 0, null], url: 'https://example.com/', source: 'test',
    ...overrides,
  };
}

function feed(cards: Card[]): AirdropFeed {
  return { cards, tge: [], counts: { active: cards.length, preToken: cards.length }, fetchedAt: NOW };
}

// publicAirdrops always injects GIWA + verified opportunities, so assert
// membership and absence rather than exact-list equality.
describe('publicAirdrops url-less card policy', () => {
  test('drops grade S card with no url anywhere, keeps others, renumbers, recomputes counts', () => {
    const dead = card({
      r: 1, n: 'Base', id: 'asso7878:base', g: 'S', b: ['live'],
      url: null,
      tasks: [{ title: 'Claim faucet', type: 'testnet', status: 'Testnet', cost: -1, timeMinutes: null, url: null }],
    });
    const alive = card({ r: 2, n: 'Arc', id: 'asso7878:arc', g: 'S', url: 'https://arc.network/' });
    const result = publicAirdrops(feed([dead, alive]), NOW);
    const ids = result.cards.map(c => c.id);
    expect(ids).not.toContain('asso7878:base');
    expect(ids).toContain('asso7878:arc');
    const arc = result.cards.find(c => c.id === 'asso7878:arc')!;
    expect(arc.r).toBe(result.cards.indexOf(arc) + 1);
    expect(result.counts.active).toBe(result.cards.length);
    expect(result.counts.preToken).toBe(
      result.cards.filter(c => !c.opportunity && !c.b?.includes('token')).length,
    );
  });

  test('keeps card when only a task url exists (card url null, task url present)', () => {
    const taskOnly = card({
      r: 1, n: 'TaskOnly', id: 'test:taskonly', url: null,
      tasks: [{ title: 'Do thing', type: 'mainnet', status: 'OPEN', cost: 0, timeMinutes: null, url: 'https://example.com/task' }],
    });
    const result = publicAirdrops(feed([taskOnly]), NOW);
    expect(result.cards.map(c => c.id)).toContain('test:taskonly');
  });

  test('drops card with empty tasks and null or blank card url', () => {
    const dead = card({ r: 1, n: 'Dead', id: 'test:dead', url: null, tasks: [] });
    const blank = card({ r: 2, n: 'Blank', id: 'test:blank', url: '   ', tasks: [{ title: 'No link', type: 'testnet', status: 'OPEN', cost: 0, timeMinutes: null, url: '  ' }] });
    const result = publicAirdrops(feed([dead, blank]), NOW);
    expect(result.cards.map(c => c.id)).not.toContain('test:dead');
    expect(result.cards.map(c => c.id)).not.toContain('test:blank');
  });
});
