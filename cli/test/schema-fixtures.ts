// Emit offline fixtures from the production command router to a JSONL stream
// for any JSON Schema 2020-12 validator. Not a public CLI mode.
import { run } from '../radar';
import { ReadError, type Read } from '../browse/transport';
import { LIVE } from '../catalog';
const time = '2026-11-30T00:00:00.000Z';
const feed = await Bun.file(new URL('../../data/snapshot/airdrops.json', import.meta.url)).text();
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
  ['airdrops', 'show', '021766f0-3b1d-488f-9c0c-0a4c37a92a52'],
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
