import { expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { parseArndxtSheet } from '../src/sources/sheets';
import legacy from './fixtures/participation/solana-mobile-legacy.json';
import { createTestD1 } from './helpers';
import worker from '../src/index';
import { upsertSnapshot } from '../src/lib/db';
import { withOpportunities } from '../../shared/opportunities';
import type { AirdropFeed, Card } from '../../shared/types';
const csv = readFileSync(new URL('./fixtures/participation/arndxt.csv', import.meta.url), 'utf8');
const now = Date.UTC(2026, 10, 30);
const parsed = parseArndxtSheet(csv, now);
test('arndxt records an actual fee, never invents a deposit/device price or promotes gas/estimates/rewards to a fee', () => {
  const [device, gas, asset, fee, estimate, unknown] = parsed.cards;
  for (const c of [device, gas, asset, estimate, unknown]) {
    expect(c.costNum).toBeUndefined();
    expect(c.tasks![0].cost).toBe(-1);
    expect(c.b).not.toContain('zero');
    expect(c.fit).not.toContain('zero');
  }
  expect(fee.costNum).toBe(4.5);
  expect(gas.participation?.gas).toBe(true);
  expect(asset.participation?.asset).toBe(true);
  expect(estimate.participation?.fee).toEqual({ kind: 'estimate', usd: 5 });
  expect(device.participation?.device).toBe('Solana Seeker');
});
test('legacy D1 and Pages snapshot → sanitized public payload → cards, compact and detail', async () => {
  const db = createTestD1().db;
  for (const fixture of [parsed, { ...parsed, cards: [legacy as Card] }]) {
    await upsertSnapshot(db, 'airdrops', fixture, now);
    const res = await worker.fetch(new Request('https://radar.test/airdrops.json'), { DB: db }, {
      waitUntil() {},
      passThroughOnException() {},
    } as unknown as ExecutionContext);
    expect(res.status).toBe(200);
    for (const feed of [
      (await res.json()) as AirdropFeed,
      withOpportunities(structuredClone(fixture), [], now),
    ]) {
      const card = feed.cards.find((c) => c.n === 'Solana Mobile')!;
      expect(card.costNum).toBeUndefined();
      expect(card.best.c).toBe('Unknown');
      expect(card.tasks![0].cost).toBe(-1);
    }
  }
});
test('free rewards and free-looking task names do not prove a free entry', () => {
  const title = 'Project,Website,TGE (approx),TGE reasoning (brief),Airdrop tasks,Airdrop score (1-5)';
  const cards = parseArndxtSheet(
    [
      title,
      'A,https://example.com,TBA,,Buy a pass for free points,4',
      'B,https://example.com,TBA,,Join waitlist,4',
      'C,https://example.com,TBA,,Earn free tokens,4',
      'D,https://example.com,TBA,,Complete tasks with no deposit required,4',
    ].join('\n'),
    now,
  ).cards;
  expect(cards.length).toBe(4);
  for (const c of cards) {
    expect(c.b).not.toContain('zero');
    expect(c.costNum).toBeUndefined();
    expect(c.participation?.asset).not.toBe(true);
  }
});

test('Surf missing/null is unknown, explicitly reported numeric zero survives, and old synthesized Free is downgraded', async () => {
  const { normalizeSurf } = await import('../src/sources/surf');
  const { isZeroEntry } = await import('../../shared/participation');
  for (const input of [undefined, null, '', -8, 0, 5]) {
    const task = { title: 'Eligibility', type: 'quest', status: 'OPEN', cost: input };
    const {
      cards: [card],
    } = normalizeSurf({ active: [{ project_name: 'Source test', best_task: task, tasks: [task] }] }, now);
    expect(isZeroEntry(card)).toBe(input === 0);
    expect(card.tasks?.[0].cost).toBe(input === 0 || input === 5 ? input : -1);
  }
  const old = {
    ...(legacy as Card),
    source: 'Surf',
    b: ['zero'] as Card['b'],
    best: { ...legacy.best, c: 'Free' },
    costNum: 0,
  };
  const out = withOpportunities({ ...parsed, cards: [old] }, [], 1).cards[0];
  expect(isZeroEntry(out)).toBe(false);
  expect(out.b).not.toContain('zero');
});

test('only explicit asset negation removes the deposit or staking requirement', async () => {
  const { inferArndxtZeroCost } = await import('../src/sources/sheets');
  const { sheetParticipation } = await import('../../shared/participation');
  for (const statement of ['Free entry. No deposit or stake required.', 'Free entry. Deposit not required.', 'Free entry. Deposit or stake not required.', 'Free entry. No collateral needed.']) {
    expect(inferArndxtZeroCost(statement, '')).toBe(true);
    expect(sheetParticipation(statement, true)).toEqual({ fee: { kind: 'reported', usd: 0 } });
  }
  const negatedWithoutEvidence = 'Deposit not required.';
  expect(inferArndxtZeroCost(negatedWithoutEvidence, '')).toBe(false);
  expect(sheetParticipation(negatedWithoutEvidence, false)).toEqual({ fee: {kind:'unknown'} });
  for (const statement of ['Free entry. No deposit but stake required.', 'Free entry. Deposit required.', 'Free entry. Collateral is required.']) {
    expect(inferArndxtZeroCost(statement, '')).toBe(false);
    expect(sheetParticipation(statement, false)).toEqual({ asset:true, fee: { kind:'unknown' } });
  }
});
