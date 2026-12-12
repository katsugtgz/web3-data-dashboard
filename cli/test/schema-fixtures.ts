// Emit offline fixtures from the production command router to a JSONL stream
// for any JSON Schema 2020-12 validator. Not a public CLI mode.
import { run } from '../radar';
import { ReadError, type Read } from '../browse/transport';
import { LIVE } from '../catalog';
import type { AirdropFeed } from '../../shared/types';
const time = '2026-11-30T00:00:00.000Z';
const fixtureId = 'schema-fixture:project';
const feed = JSON.stringify({
  fetchedAt: Date.parse(time),
  counts: { active: 1, preToken: 1 },
  tge: [],
  cards: [{
    id: fixtureId, r: 1, n: 'Fixture Project', t: null, g: 'C', b: ['zero'], img: '', f: 'Unknown',
    tk: '1/1', h: 0, u: 'today', fit: [], sc: 10, sub: [1, 1, null],
    url: 'https://domain.example/docs', source: 'Fixture',
    best: { n: 'Read testnet docs', ty: 'testnet', c: 'Free', m: 'Unknown' },
    taskTypes: ['testnet'],
    tasks: [{
      title: 'Read testnet docs', type: 'testnet', status: 'OPEN', cost: 0, timeMinutes: null,
      url: 'https://domain.example/docs',
    }],
  }],
} satisfies AirdropFeed);
const read: Read = async (u) => {
  const json = u === LIVE;
  const body = json
    ? feed
    : u.endsWith('sitemap.xml')
      ? '<urlset/>'
      : u.endsWith('/js')
        ? '<html><body><div id="root"></div><script src="a.js"></script></body></html>'
        : '<html><head><title>Project docs</title></head><body><p>Testnet only.</p></body></html>';
  return {
    url: u,
    status: 200,
    mime: json ? 'application/json' : 'text/html',
    body,
    bytes: Buffer.byteLength(body),
    retrievedAt: time,
  };
};
for (const argv of [
  ['--help'],
  ['context'],
  ['airdrops', 'list', '--limit', '100'],
  ['airdrops', 'show', fixtureId],
  ['browse', 'https://domain.example/'],
  ['browse', 'https://domain.example/js'],
  ['airdrops', 'show', 'id-not-present'],
  ['oops'],
]) {
  const r = await run(argv, read, () => Date.parse(time));
  console.log(JSON.stringify(r.result));
}
const blocked = await run(['browse', 'https://domain.example/'], async () => {
  throw new ReadError('blocked', 'HTTP 403', 403);
});
console.log(JSON.stringify(blocked.result));
