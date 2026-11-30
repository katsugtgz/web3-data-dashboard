import { test, expect } from 'bun:test';
import { browse } from '../browse/read';
import { createReader, publicUrl, isPublicV4, ReadError, type Page, type Read } from '../browse/transport';
import { run } from '../radar';
const pub = '93.184.216.34',
  server = 'https://domain.example/';
const page = (url: string, body: string, mime = 'text/html'): Page => ({
  url,
  body,
  status: 200,
  mime,
  retrievedAt: '2026-01-01T12:00:00.000Z',
  bytes: Buffer.byteLength(body),
});
const html =
  (body: string): Read =>
  async (u) => {
    if (u.endsWith('sitemap.xml')) throw new ReadError('not_found', 'HTTP 404', 404);
    return page(u, body);
  };
test('explicit access boundaries are not successful static source evidence', async () => {
  for (const body of [
    '<html><title>Login</title><body><form><input type=password></form></body></html>',
    '<html><head><title>Just a moment...</title></head><body>Checking your browser before accessing</body></html>',
  ]) {
    const r = await run(['browse', server], html(body));
    expect(r.result.status).toBe('blocked');
    expect(r.exit).not.toBe(0);
  }
});
test('JS-only fixture is a checkpoint, no browser nor asset requests', async () => {
  const calls: string[] = [];
  const read: Read = async (u) => {
    calls.push(u);
    return html('<html><body><div id="root"></div><script src="/main.js"></script></body></html>')(u);
  };
  const actual = await run(['browse', server, '--json'], read);
  expect(actual.result.status).toBe('browser_required');
  expect(actual.exit).toBe(3);
  expect(calls).toEqual([server, server + 'sitemap.xml']);
});
test('public URL parsing and conservative routability checks', () => {
  for (const x of [
    'http://domain.example',
    'file:///etc/hosts',
    'https://anonymous@domain.example',
    'https://domain.example:8443',
    'https://127.1',
    'https://[::1]',
    'https://ip6.localhost',
    'https://router.lan',
    'https://169.254.169.254',
  ])
    expect(() => publicUrl(x)).toThrow();
  for (const x of [
    '10.1.1.1',
    '0.0.0.0',
    '127.3.2.1',
    '100.64.0.10',
    '169.254.1.2',
    '172.31.1.1',
    '192.168.1.1',
    '192.0.2.99',
    '198.19.0.1',
    '198.51.100.1',
    '203.0.113.1',
    '225.1.1.1',
    '255.255.255.255',
    '::ffff:127.0.0.1',
  ])
    expect(isPublicV4(x)).toBe(false);
  expect(isPublicV4(pub)).toBe(true);
});
test('pin each hostname, reject redirects to a mixed/private destination before any request', async () => {
  const calls: string[] = [];
  const read = createReader(
    async (h) => (h === 'private.example' ? [pub, '10.0.0.1'] : [pub]),
    async (u, ip) => {
      calls.push(u.hostname + ':' + ip);
      return { status: 302, redirect: 'https://private.example/', body: Buffer.alloc(0), mime: '' };
    },
  );
  await expect(read(server)).rejects.toMatchObject({ code: 'blocked' });
  expect(calls).toEqual(['domain.example:' + pub]);
});
test('redirect success records final URL; sitemap redirects are same-origin only', async () => {
  let calls = 0;
  const read = createReader(
    async () => [pub],
    async (u) => {
      calls++;
      return u.hostname === 'domain.example'
        ? { status: 301, redirect: 'https://other.example/doc', mime: '', body: Buffer.alloc(0) }
        : { status: 200, mime: 'text/plain', body: Buffer.from('OK') };
    },
  );
  expect((await read(server)).url).toBe('https://other.example/doc');
  expect(calls).toBe(2);
  await expect(read(server, { sameOrigin: 'https://domain.example' })).rejects.toMatchObject({
    code: 'blocked',
  });
  expect(calls).toBe(3);
});
test('redirect loop, DNS timeouts, byte limits, rate limit and forbidden all fail closed', async () => {
  let calls = 0;
  const redirect = createReader(
    async () => [pub],
    async () => {
      calls++;
      return { status: 302, redirect: '/loop', mime: '', body: Buffer.alloc(0) };
    },
  );
  await expect(redirect(server)).rejects.toMatchObject({ code: 'blocked' });
  expect(calls).toBe(4);
  const slow = createReader(async () => new Promise(() => {}));
  await expect(slow(server, { signal: AbortSignal.timeout(10) })).rejects.toMatchObject({ code: 'timeout' });
  const big = createReader(
    async () => [pub],
    async () => ({ status: 200, mime: 'text/plain', body: Buffer.alloc(8) }),
  );
  await expect(big(server, { limit: 4 })).rejects.toMatchObject({ code: 'too_large' });
  for (const status of [401, 403, 429]) {
    const r = createReader(
      async () => [pub],
      async () => ({ status, mime: '', body: Buffer.alloc(0) }),
    );
    await expect(r(server)).rejects.toMatchObject({ code: 'blocked' });
  }
});
test('sitemap can suggest at most 8 same-origin HTTPS links, without following them', async () => {
  const calls: string[] = [];
  const read: Read = async (u) => {
    calls.push(u);
    return u.endsWith('sitemap.xml')
      ? page(
          u,
          '<urlset><loc>https://foreign.example/no</loc>' +
            Array.from({ length: 10 }, (_, i) => '<loc>' + server + i + '</loc>').join('') +
            '</urlset>',
          'application/xml',
        )
      : page(u, '<html><body><p>Public record</p></body></html>');
  };
  const r = await browse(server, read);
  expect(r.data.sitemap.urls).toHaveLength(8);
  expect(r.data.sitemap.urls).not.toContain('https://foreign.example/no');
  expect(calls).toHaveLength(2);
});
test('usage fails without network, stable stdout contract on repeated identical calls', async () => {
  const read: Read = async () => {
    throw Error('unexpected read');
  };
  for (const a of [['airdrops', 'list', '--limit', '101'], ['airdrops', 'show'], ['wat']]) {
    const r = await run(a, read);
    expect(r.exit).toBe(2);
    expect(r.result.status).toBe('usage');
  }
  expect(await run(['context', '--json'], read)).toEqual(await run(['context', '--json'], read));
});
test('long sign-in wall is blocked; public docs with incidental login link or hidden modal remain readable', async () => {
  const copy =
    '<p>' + 'Review the privacy notice, terms of use and account recovery options. '.repeat(10) + '</p>';
  const form = '<form><input type="password" name="password"></form>';
  const body = (title: string, content: string) =>
    '<html><head><title>' + title + '</title></head><body>' + content + copy + '</body></html>';
  expect((await run(['browse', server], html(body('Sign in - Member portal', form)))).result.status).toBe(
    'blocked',
  );
  expect(
    (await run(['browse', server], html(body('Getting started', '<a href="/login">Sign in</a>')))).result
      .status,
  ).toBe('ok');
  expect(
    (await run(['browse', server], html(body('Sign in documentation', '<div hidden>' + form + '</div>'))))
      .result.status,
  ).toBe('ok');
});
test('preserves decoded query arguments in HTML links, XML locs, and literal source evidence', async () => {
  const href = 'https://domain.example/details?x=1&amp;y=2';
  const read: Read = async (u) =>
    u.endsWith('sitemap.xml')
      ? page(u, '<urlset><loc>' + href + '</loc></urlset>', 'application/xml')
      : page(u, '<html><body><p>A &amp; B</p><a href="' + href + '">Details</a></body></html>');
  const { data } = await browse(server, read);
  const decoded = 'https://domain.example/details?x=1&y=2';
  expect(data.links).toContain(decoded);
  expect(data.sitemap.urls).toContain(decoded);
  expect(data.evidence.map((x) => x.excerpt)).toContain('A & B');
});
test('keeps main content evidence even when navigation exhausts the excerpt budget', async () => {
  const nav = Array.from({ length: 30 }, (_, i) => '<li>Navigation ' + i + '</li>').join('');
  const { data } = await browse(
    server,
    html(
      '<html><body><nav><ul>' +
        nav +
        '</ul></nav><main><h1>Source content</h1><p>Eligibility rules.</p></main></body></html>',
    ),
  );
  expect(data.evidence.map((x) => x.excerpt)).toContain('Eligibility rules.');
});
