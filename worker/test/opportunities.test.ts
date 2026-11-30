import { isPublicDropNoise } from '../../shared/dropNoise';
import museCluster from './fixtures/issue29-muse-cluster.json';
import { expect, test } from 'bun:test';
import posts from './fixtures/issue29-telegram.json';
import { parseDropPost } from '../src/normalize/parse';
import { TYPES } from '../../shared/constants';

for (const id of ['130117', '100', '46502'])
  test('rejects non-opportunity Telegram post ' + id, () => {
    const p = posts.find((p) => p.postUrl.endsWith('/' + id))!;
    expect(parseDropPost(p.text, p.urls).isRelevantDrop).toBe(false);
  });
test('catalog exposes verified Other, distinct from fallback task type', () => {
  expect(TYPES).toContain('Other');
});

import { spyOn } from 'bun:test';
import { mkdtemp, writeFile, mkdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  CAMPAIGNS,
  discoverObservations,
  observedCampaigns,
  withOpportunities,
  type Campaign,
} from '../../shared/opportunities';
import { TYPE_MAP } from '../../shared/constants';
import { copyAndValidateSnapshots } from '../../scripts/build-pages.mts';
import worker from '../src/index';
import { pollTelegramBatch } from '../src/sources/telegram';
import { readCampaignObservations, recordCampaignPost } from '../src/sources/opportunities';
import { upsertSnapshot } from '../src/lib/db';
import { createTestD1 } from './helpers';
import type { AirdropFeed, FeedResponse } from '../../shared/types';

const NOW = Date.parse('2026-11-30T10:00:00Z');
const empty: AirdropFeed = { cards: [], counts: { active: 0, preToken: 0 }, tge: [], fetchedAt: NOW };
const fixture = (id: string) => posts.find((p) => p.postUrl.endsWith('/' + id))!;
const htmlEscape = (s: string) => s.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('"', '&quot;');
const html = (p: (typeof posts)[number]) =>
  `<div class="tgme_widget_message" data-post="${p.postUrl.replace('https://t.me/', '')}"><div class="tgme_widget_message_text">${htmlEscape(p.text).replaceAll('\n', '<br/>')} ${p.urls.map((u) => `<a href="${htmlEscape(u)}">source</a>`).join(' ')}</div><a class="tgme_widget_message_date"><time datetime="${new Date(p.postedAt).toISOString()}">time</time></a></div>`;

test('real cases: curated identity, untrusted wrappers, and individual digest evidence', () => {
  const z = fixture('110'),
    p = parseDropPost(z.text, z.urls, { postUrl: z.postUrl, sourceLang: 'zh' });
  expect(p.project).toBe('Zest Protocol');
  expect(p.projectDomain).toBe('zestprotocol.com');
  expect(p.urls).toEqual(['https://app.zestprotocol.com/points?wallets=true']);
  expect(observedCampaigns({ ...z, postUrl: 'https://t.me/reposted/123' })).toEqual([]);
  const recap = fixture('12254');
  expect(parseDropPost(recap.text, recap.urls, { postUrl: recap.postUrl }).isRelevantDrop).toBe(false);
  expect(discoverObservations(recap).map((o) => o.campaign)).toEqual(['noya-allocation']);
  expect(discoverObservations({ ...recap, urls: [] })).toEqual([]);
  const moai = fixture('130125');
  expect(discoverObservations(moai).map((o) => o.campaign)).toEqual(['moai-genesis-waitlist']);
  expect(
    parseDropPost('Join the Foo waitlist and mint on https://foocrew.xyz/mint', ['https://foocrew.xyz/mint'])
      .isRelevantDrop,
  ).toBe(true);
});

test('Other needs reviewed issuer terms; preserve unknown vs false, 30-day synthetic stays test-only', () => {
  const trial = CAMPAIGNS.find((c) => c.terms.kind === 'trial')!;
  const synthetic: Campaign = {
    ...trial,
    id: 'test-only-30d',
    title: 'Example Pro',
    signals: /30.day free trial/i,
    terms: {
      ...trial.terms,
      issuer: 'Example',
      officialUrl: 'https://example.org/pricing',
      evidenceUrl: 'https://example.org/pricing',
      durationDays: 30,
      eligibility: 'New users',
      cardRequired: true,
      autoRenews: true,
      postTrialPrice: null,
    },
  };
  const registry = [...CAMPAIGNS, synthetic];
  const p = {
    text: '30-day free trial for new users',
    urls: ['https://example.org/pricing'],
    postUrl: 'https://t.me/public_alpha/300',
    postedAt: NOW,
  };
  expect(discoverObservations(p)).toEqual([]);
  expect(
    discoverObservations({ ...p, urls: ['https://example.org/pricing', 'https://other.test/pay'] }, registry),
  ).toEqual([]);
  const found = discoverObservations(p, registry);
  expect(found.map((o) => o.campaign)).toEqual([synthetic.id]);
  const other = withOpportunities(empty, found, NOW, registry).cards.filter((c) => TYPE_MAP.Other.includes(c.best.ty));
  expect(other.map((c) => c.opportunity?.kind).sort()).toEqual(['freemium', 'student', 'trial', 'trial', 'trial']);
  const terms = other.find((c) => c.n === 'Example Pro')!.opportunity!;
  expect(terms).toMatchObject({ autoRenews: true, cardRequired: true, durationDays: 30, postTrialPrice: null });
  expect(withOpportunities(empty, [], NOW).cards.some((c) => c.n === 'Example Pro')).toBe(false);
  expect(withOpportunities(empty, [], Date.parse('2027-01-01')).cards).toEqual([]);
});

test('captured Telegram posts → D1 cursor & campaign dedup → Worker → Pages fallback → UI terms', async () => {
  const clock = spyOn(Date, 'now').mockReturnValue(NOW),
    { db, sqlite } = createTestD1();
  const tmp = await mkdtemp(join(tmpdir(), 'radar-op-'));
  try {
    for (const handle of new Set(posts.map((p) => p.handle)))
      await db
        .prepare('INSERT INTO sources(id,platform,handle,lang,trust,enabled) VALUES(?, ?, ?, ?, ?, 1)')
        .bind('telegram:' + handle, 'telegram', handle, handle === 'knto_alpha' ? 'zh' : 'en', 0.8)
        .run();
    const poll = await pollTelegramBatch(db, 20, NOW, undefined, async (handle) =>
      posts
        .filter((p) => p.handle === handle)
        .map(html)
        .join('\n'),
    );
    expect(poll.errors).toBe(0);
    const observations = await readCampaignObservations(db);
    expect(observations.map((o) => o.campaign).sort()).toEqual([
      'moai-genesis-waitlist',
      'noya-allocation',
      'zest-season-1',
    ]);
    const z = fixture('110');
    await recordCampaignPost(db, 'telegram:' + z.handle, z);
    expect(await readCampaignObservations(db)).toHaveLength(3);
    expect(sqlite.query('SELECT last_seen_id FROM sources WHERE handle=?').get('knto_alpha')).toEqual({
      last_seen_id: '110',
    });
    const fakeMarket = {
      ...withOpportunities(empty, [], NOW).cards[0],
      id: 'asso7878:polymarket',
      n: 'Polymarket',
      url: 'https://polymarket.com',
    };
    await upsertSnapshot(db, 'airdrops', { ...empty, cards: [fakeMarket] }, NOW);
    const request = async (path: string) =>
      (
        await worker.fetch(new Request('https://radar.test/' + path), { DB: db }, {
          waitUntil() {},
        } as unknown as ExecutionContext)
      ).json();
    const live = (await request('airdrops.json')) as AirdropFeed;
    const drops = (await request('feed.json')) as FeedResponse;
    expect(drops.items.map((i) => i.project)).toContain('Zest Protocol');
    expect(drops.items.some((i) => i.project === 'MOAI CREW')).toBe(true);
    for (const id of ['100', '130117', '46502', '12254'])
      expect(drops.items.some((i) => i.sources.some((s) => s.postUrl === fixture(id).postUrl))).toBe(false);
    expect(live.cards.some((c) => c.n === 'Polymarket')).toBe(false);
    const moai = live.cards.find((c) => c.opportunity?.kind === 'waitlist')!;
    const noya = live.cards.find((c) => c.opportunity?.kind === 'allocation-check')!;
    expect(moai.description).toContain('Mint date TBA');
    expect(moai.b).not.toContain('live');
    expect(noya.best.n).toContain('read only');
    expect(noya.url).toBe('https://app.noya.ai/allocation');
    const src = join(tmp, 'src'),
      dest = join(tmp, 'public');
    await mkdir(src);
    for (const [name, val] of Object.entries({
      airdrops: live,
      feed: drops,
      sources: [{}],
      markets: { sections: [{ id: 'crypto', rows: [] }] },
    }))
      await writeFile(join(src, name + '.json'), JSON.stringify(val));
    await copyAndValidateSnapshots(src, dest, NOW);
    const published = (await Bun.file(join(dest, 'airdrops.json')).json()) as AirdropFeed;
    expect(published.cards).toEqual(live.cards);
    const visible = published.cards.filter((c) => TYPE_MAP.Other.includes(c.best.ty));
    expect(visible).toHaveLength(4);
    expect(visible.find((c) => c.n === 'Sally AI')?.opportunity).toMatchObject({
      durationDays: 30,
      autoRenews: false,
      cardRequired: false,
    });
    expect(
      withOpportunities(live, observations, Date.parse('2026-12-10T12:00:00Z')).cards.some(
        (c) => c.n === 'Zest Protocol',
      ),
    ).toBe(false);
    await db.prepare('UPDATE sources SET enabled=0 WHERE handle=?').bind(z.handle).run();
    expect(((await request('airdrops.json')) as AirdropFeed).cards.some((c) => c.n === 'Zest Protocol')).toBe(false);
  } finally {
    clock.mockRestore();
    sqlite.close();
    await rm(tmp, { recursive: true, force: true });
  }
});

test('unavailable observation store degrades to a safe curated catalog, not an API outage', async () => {
  const { db, sqlite } = createTestD1();
  try {
    const good = withOpportunities(empty, [], NOW).cards[0];
    await upsertSnapshot(
      db,
      'airdrops',
      {
        ...empty,
        cards: [
          { ...good, opportunity: undefined, id: 'clean', n: 'Good Project' },
          {
            ...good,
            opportunity: undefined,
            id: 'asso7878:polymarket',
            n: 'Polymarket',
            url: 'https://polymarket.com',
          },
        ],
      },
      NOW,
    );
    sqlite.exec('DROP TABLE campaign_observations');
    const res = await worker.fetch(new Request('https://radar.test/airdrops.json'), { DB: db }, {
      waitUntil() {},
    } as unknown as ExecutionContext);
    expect(res.status).toBe(200);
    const body = (await res.json()) as AirdropFeed;
    expect(body.cards.some((c) => c.id === 'clean')).toBe(true);
    expect(body.cards.some((c) => c.n === 'Polymarket')).toBe(false);
    expect(body.cards.some((c) => c.opportunity?.sourcePost)).toBe(false);
  } finally {
    sqlite.close();
  }
});

test('previously skipped IDs stay behind the cursor: preview first, never auto-rewind', async () => {
  const { db, sqlite } = createTestD1();
  try {
    const p = fixture('110');
    await db
      .prepare('INSERT INTO sources(id,platform,handle,lang,trust,enabled,last_seen_id) VALUES(?,?,?,?,?,?,?)')
      .bind('telegram:' + p.handle, 'telegram', p.handle, 'zh', 0.8, 1, '114')
      .run();
    const poll = await pollTelegramBatch(db, 1, NOW, undefined, async () => html(p));
    expect(poll.errors).toBe(0);
    expect(await readCampaignObservations(db)).toEqual([]);
    expect(sqlite.query('SELECT last_seen_id FROM sources').get()).toEqual({ last_seen_id: '114' });
    expect(discoverObservations(p)).toHaveLength(1);
  } finally {
    sqlite.close();
  }
});

test('actual old Worker Muse cluster: extension install page does not prove a reseller credit claim', () => {
  expect(isPublicDropNoise(museCluster as FeedResponse['items'][number])).toBe(true);
  expect(
    isPublicDropNoise({
      ...museCluster,
      summary: 'Join the verified testnet',
      links: [{ url: 'https://project.example/testnet', known: true }],
    } as FeedResponse['items'][number]),
  ).toBe(false);
});

test('Airdrops cache and conditional reads never outlive the earliest displayed campaign cutoff', async () => {
  const { db, sqlite } = createTestD1();
  const deadline = Date.parse('2026-12-10T12:00:00Z');
  const clock = spyOn(Date, 'now').mockReturnValue(deadline - 12_000);
  const cacheMock = new Map<string, Response>();
  const env = globalThis as { caches?: unknown };
  const oldCache = env.caches;
  env.caches = { default: {
    async match(key: Request) { return cacheMock.get(key.url)?.clone(); },
    async put(key: Request, res: Response) { cacheMock.set(key.url, res.clone()); },
  } };
  try {
    await upsertSnapshot(db, 'airdrops', empty, NOW);
    const zest = fixture('110');
    await db.prepare('INSERT INTO sources(id,platform,handle,lang,trust,enabled) VALUES(?,?,?,?,?,1)')
      .bind('telegram:' + zest.handle, 'telegram', zest.handle, 'zh', 0.8).run();
    await recordCampaignPost(db, 'telegram:' + zest.handle, zest);
    const waits: Promise<unknown>[] = [];
    const request = async (etag?: string) => {
      const res = await worker.fetch(new Request('https://radar.test/airdrops.json', {
        headers: etag ? { 'If-None-Match': etag } : {},
      }), { DB: db }, { waitUntil(p: Promise<unknown>) { waits.push(p); } } as ExecutionContext);
      await Promise.all(waits.splice(0));
      return res;
    };
    const before = await request();
    expect((await before.json() as AirdropFeed).cards.some(c => c.n === 'Zest Protocol')).toBe(true);
    expect(before.headers.get('Cache-Control')).toBe('public, max-age=12, s-maxage=12');
    expect(before.headers.has('X-Radar-Opportunity-Cutoff')).toBe(false);
    const etag = before.headers.get('ETag')!;
    clock.mockReturnValue(deadline - 2_000);
    const conditional = await request(etag);
    expect(conditional.status).toBe(304);
    expect(conditional.headers.get('Cache-Control')).toBe('public, max-age=2, s-maxage=2');
    clock.mockReturnValue(deadline - 1);
    expect((await request()).headers.get('Cache-Control')).toBe('no-store');
    clock.mockReturnValue(deadline);
    const at = await request(etag);
    expect(at.status).toBe(200);
    expect(at.headers.get('ETag')).not.toBe(etag);
    expect((await at.json() as AirdropFeed).cards.some(c => c.n === 'Zest Protocol')).toBe(false);
    expect(at.headers.get('Cache-Control')).toBe('public, max-age=60, s-maxage=120');
  } finally {
    if (oldCache === undefined) delete env.caches; else env.caches = oldCache;
    clock.mockRestore();
    sqlite.close();
  }
});
