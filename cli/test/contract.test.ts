import { CAMPAIGNS, withOpportunities } from '../../shared/opportunities';
import { beep, canopy } from '../../shared/test/legacyCatalog';
import { expect, test } from 'bun:test';
import assert from 'node:assert/strict';
import { run } from '../radar';
import { LIVE, SNAPSHOT } from '../catalog';
import { type Page, type Read, ReadError } from '../browse/transport';

const t = '2026-11-25T00:00:00.000Z';
const now = () => Date.parse(t);
const card = {
  id: 'sample-1',
  n: 'Sample',
  url: 'https://example.com/',
  source: 'fixture',
  b: ['zero'],
  taskTypes: ['testnet'],
  tasks: [],
};
const make = (cards: unknown[] = [card], ms = now()) =>
  JSON.stringify({ cards, tge: [], counts: { active: cards.length, preToken: cards.length }, fetchedAt: ms });
const page = (url: string, body: string, mime = 'application/json'): Page => ({
  url,
  body,
  mime,
  status: 200,
  retrievedAt: t,
  bytes: Buffer.byteLength(body),
});
const fixture: Read = async (url) => page(url, make());

test('catalog context covers list, detail and shipped snapshot task types', async () => {
  const output = await run(['context'], fixture, now);
  const vocab = output.result.data as { task_types: string[] };
  const shipped = await Bun.file(new URL('../../data/snapshot/airdrops.json', import.meta.url)).json();
  const observed: string[] = shipped.cards.flatMap((c: { taskTypes?: string[] }) => c.taskTypes ?? []);
  expect(vocab.task_types).toEqual(expect.arrayContaining([...new Set(observed)]));
  const row = { ...card, best: { n: 'Stake', ty: 'staking', c: 'Free', m: 'Unknown' }, taskTypes: ['mainnet', 'staking'], tasks: [
    { title: 'Stake', status: 'OPEN', type: 'staking', cost: 0, url: 'https://example.com/stake' },
  ] };
  const read: Read = async url => page(url, make([row]));
  const listed = await run(['airdrops', 'list'], read, now);
  const shown = await run(['airdrops', 'show', row.id], read, now);
  expect(listed.result.data).toMatchObject({ items: expect.arrayContaining([expect.objectContaining({
    id: row.id, name: row.n, chain: null, badges: row.b, source_url: row.url,
    task_types: row.taskTypes, updated_at: null,
  })]) });
  expect(shown.result.data).toMatchObject({ card: { id: row.id, task_types: row.taskTypes,
    tasks: [{ title: 'Stake', type: 'staking' }],
  } });
});

test('legacy ASSO7878 catalog rows expose corrected network types with their original IDs', async () => {
  const read: Read = async url => page(url, make([canopy]));
  const shown = await run(['airdrops', 'show', canopy.id], read, now);
  expect(shown.result.data).toMatchObject({ card: { id: canopy.id, task_types: ['testnet'] } });
  const listed = await run(['airdrops', 'list'], read, now);
  expect(listed.result.data).toMatchObject({
    items: expect.arrayContaining([expect.objectContaining({ id: canopy.id, task_types: ['testnet'] })]),
  });
});

test('CLI preserves newer upstream offers without synthesizing absent ones', async () => {
  const offer = { ...card, id: 'opportunity:future-offer', n: 'Upstream offer' };
  const expired = { ...offer, id: 'opportunity:unknown-expired', deadline: '2026-12-11' };
  const read: Read = async url => page(url, make([offer, expired]));
  const clock = () => Date.parse('2026-12-12T00:00:00Z');
  const listed = await run(['airdrops', 'list'], read, clock);
  const { items } = listed.result.data as { items: { id: string }[] };
  expect(items.filter(i => i.id.startsWith('opportunity:')).map(i => i.id)).toEqual([offer.id]);
  const shown = await run(['airdrops', 'show', offer.id], read, clock);
  expect(shown.result.data).toMatchObject({ card: { id: offer.id, name: offer.n, source_url: offer.url } });
});

test('CLI honors a renewed catalog offer until its published cutoff, even with an older registry', async () => {
  const original = CAMPAIGNS.find(c => c.id === 'gemini-free')!;
  const start = Date.parse(original.reviewBy) + 86_400_000;
  const cutoff = start + 30 * 86_400_000;
  const renewed = { ...original, reviewBy: new Date(cutoff).toISOString(),
    terms: { ...original.terms, reviewedAt: new Date(start).toISOString() } };
  const feed = withOpportunities(JSON.parse(make([], start)), [], start, [renewed]);
  const read: Read = async url => page(url, JSON.stringify(feed));
  const args = ['airdrops', 'show', 'opportunity:gemini-free'];
  expect((await run(args, read, () => cutoff - 1)).result.data).toMatchObject({ card: { name: renewed.title } });
  expect((await run(args, read, () => cutoff)).result.status).toBe('not_found');
});

test('CLI drops expired bundled offers at read time and preserves ordinary card IDs', async () => {
  const data = make([beep, { ...card, id: 'opportunity:ai-grammatic-seven-days' }]);
  const clock = () => Date.parse('2026-12-30T00:00:00Z');
  const read: Read = async (url) => page(url, data);
  const expired = await run(['airdrops', 'show', 'opportunity:ai-grammatic-seven-days'], read, clock);
  expect(expired.result.status).toBe('not_found');
  const ordinary = await run(['airdrops', 'show', 'asso7878:beep'], read, clock);
  expect(ordinary.result.data).toMatchObject({ card: {
    id: 'asso7878:beep', tasks: [{ status: 'CLOSED' }],
  } });
});

test('one URL onboarding: index links → actual CLI → stable ID → public source evidence', async () => {
  const index = await Bun.file(new URL('../../public/llms.txt', import.meta.url)).text();
  for (const path of ['agent/cli.md', 'agent/radar-v1.schema.json', 'sitemap.xml']) {
    expect(index).toContain('https://katsugtgz.github.io/web3-data-dashboard/' + path);
    expect(await Bun.file(new URL('../../public/' + path, import.meta.url)).exists()).toBe(true);
  }
  let reads = 0;
  const context = await run(
    ['context', '--json'],
    async () => {
      reads++;
      throw Error();
    },
    now,
  );
  expect(context.result.status).toBe('ok');
  expect(reads).toBe(0);
  const listed = await run(['airdrops', 'list', '--limit', '1', '--json'], fixture, now);
  const data = listed.result.data;
  assert(data && typeof data === 'object' && 'items' in data && Array.isArray(data.items));
  const id = data.items[0]?.id;
  assert(typeof id === 'string');
  expect(id).toBe('sample-1');
  expect(data).toMatchObject({ next_offset: 1 });
  const shown = await run(['airdrops', 'show', id, '--json'], fixture, now);
  const detail = shown.result.data;
  expect(detail).toMatchObject({ provenance: { source: 'live' } });
  assert(detail && typeof detail === 'object' && 'card' in detail);
  const returnedCard = detail.card;
  assert(returnedCard && typeof returnedCard === 'object' && 'source_url' in returnedCard);
  const url = returnedCard.source_url;
  assert(typeof url === 'string');
  const read: Read = async (u) =>
    u.endsWith('/sitemap.xml')
      ? page(u, '<urlset><url><loc>https://example.com/docs</loc></url></urlset>', 'application/xml')
      : page(
          u,
          '<html><head><title>Ex</title></head><body><h1>Eligibility</h1><p>Read testnet docs.</p><script>never execute me</script></body></html>',
          'text/html',
        );
  const out = await run(['browse', url, '--json'], read, now);
  expect(out.result.status).toBe('ok');
  expect(out.result.schema_version).toBe(1);
  expect(out.result.data).toMatchObject({
    evidence: expect.arrayContaining([expect.objectContaining({ excerpt: 'Read testnet docs.' })]),
    sitemap: { urls: ['https://example.com/docs'] },
  });
  expect(JSON.stringify(out.result.data)).not.toContain('never execute me');
});
test('snapshot is labeled and stale, blocked live is not bypassed', async () => {
  const read: Read = async (url) => {
    if (url === LIVE) throw new ReadError('unavailable', 'Service unavailable', 503);
    expect(url).toBe(SNAPSHOT);
    const dirtySnapshot = [
      card,
      { ...card, id: 'asso7878:polymarket', n: 'Polymarket', url: 'https://polymarket.com/' },
    ];
    return page(url, make(dirtySnapshot, now() - 86400000));
  };
  const res = await run(['airdrops', 'list'], read, now);
  expect(res.result.data).toMatchObject({
    provenance: { source: 'snapshot', url: SNAPSHOT, stale: true, fallback_reason: 'unavailable' },
    items: expect.arrayContaining([expect.objectContaining({ id: card.id })]),
  });
  expect(JSON.stringify(res.result.data)).not.toContain('asso7878:polymarket');
  let n = 0;
  const denied = await run(
    ['airdrops', 'list'],
    async () => {
      n++;
      throw new ReadError('blocked', 'Denied', 403);
    },
    now,
  );
  expect(n).toBe(1);
  expect(denied.result.status).toBe('blocked');
  expect(denied.exit).not.toBe(0);
});
test('regression: same gambling filter and url-less card policy as UI, bad id never silently picks another drop', async () => {
  const read: Read = async (u) =>
    page(
      u,
      make([
        card,
        { ...card, id: 'casino', n: 'Polymarket', url: 'https://polymarket.com/' },
        { ...card, id: 'worm', n: 'Worm', url: 'https://worm.wtf/waitlist' },
        { ...card, id: 'urlless', n: 'NoDestination', url: null, tasks: [] },
      ]),
    );
  const out = await run(['airdrops', 'list'], read, now);
  const serialized = JSON.stringify(out.result.data);
  expect(serialized).not.toContain('Polymarket');
  expect(serialized).not.toContain('worm.wtf');
  expect(serialized).not.toContain('NoDestination');
  expect((await run(['airdrops', 'show', 'missing'], read, now)).result.status).toBe('not_found');
  expect((await run(['airdrops', 'show', 'urlless'], read, now)).result.status).toBe('not_found');
});
test('invalid public feed is not silently replaced or mislabeled live', async () => {
  const malformed = [
    'not JSON',
    make([{ ...card, taskTypes: ['testnet', 17] }]),
    make([{ ...card, chain: { malformed: true } }]),
    make([
      {
        ...card,
        tasks: [{ title: 'Read', status: 'open', type: 'testnet', cost: 'cost-malformed' }],
        best: { n: 'Read', ty: 'testnet' },
      },
    ]),
  ];
  for (const body of malformed) {
    let requests = 0;
    const bad = await run(
      ['airdrops', 'list'],
      async (u) => {
        requests++;
        return page(u, body);
      },
      now,
    );
    expect(bad.result.status).toBe('invalid_data');
    expect(requests).toBe(1);
  }
});
test('stale live data is not labeled fresh and output IDs stay stable', async () => {
  const cards = [card, { ...card, id: null }, { ...card, id: 'sample-1' }];
  const read: Read = async (u) => page(u, make(cards, now() - 7 * 3600000));
  const r = await run(['airdrops', 'list'], read, now);
  expect(r.result.data).toMatchObject({
    provenance: { source: 'live', stale: true, skipped_without_unique_id: 2 },
    total: 2,
  });
});

test('public onboarding promotes filtered CLI and dashboard, never raw catalog JSON', async () => {
  const base = 'https://katsugtgz.github.io/web3-data-dashboard/';
  const dashboard = base + '#drops';
  const pub = (path: string) => Bun.file(new URL('../../public/' + path, import.meta.url)).text();
  const index = await pub('llms.txt');
  const guide = await pub('agent/cli.md');
  const result = (await run(['context', '--json'])).result;
  for (const surface of [index, guide, JSON.stringify(result)]) {
    expect(surface).not.toContain('/airdrops.json');
    expect(surface).toContain(dashboard);
  }
  expect(index).toContain('radar airdrops list --json');
  expect(result.data).toMatchObject({ discovery: { dashboard, index: base + 'llms.txt' } });
});
