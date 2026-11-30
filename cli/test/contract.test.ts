import { expect, test } from 'bun:test';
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
  const data = JSON.parse(JSON.stringify(listed.result.data));
  expect(data.items[0].id).toBe('sample-1');
  expect(data.next_offset).toBe(1);
  const shown = await run(['airdrops', 'show', data.items[0].id, '--json'], fixture, now);
  const detail = JSON.parse(JSON.stringify(shown.result.data));
  expect(detail.provenance.source).toBe('live');
  const url = detail.card.source_url;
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
  const evidence = JSON.parse(JSON.stringify(out.result.data));
  expect(evidence.evidence.map((x: { excerpt: string }) => x.excerpt)).toContain('Read testnet docs.');
  expect(evidence.sitemap.urls).toEqual(['https://example.com/docs']);
  expect(JSON.stringify(evidence)).not.toContain('never execute me');
});
test('snapshot is labeled and stale, blocked live is not bypassed', async () => {
  const read: Read = async (url) => {
    if (url === LIVE) throw new ReadError('unavailable', 'Service unavailable', 503);
    expect(url).toBe(SNAPSHOT);
    return page(url, make([card], now() - 86400000));
  };
  const res = await run(['airdrops', 'list'], read, now);
  expect(res.result.data).toMatchObject({
    provenance: { source: 'snapshot', stale: true, fallback_reason: 'unavailable' },
  });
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
test('regression: same gambling filter as UI, bad id never silently picks another drop', async () => {
  const read: Read = async (u) =>
    page(u, make([card, { ...card, id: 'casino', n: 'Polymarket', url: 'https://polymarket.com/' }]));
  const out = await run(['airdrops', 'list'], read, now);
  expect(JSON.stringify(out.result.data)).not.toContain('Polymarket');
  expect((await run(['airdrops', 'show', 'missing'], read, now)).result.status).toBe('not_found');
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
