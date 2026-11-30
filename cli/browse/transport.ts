// Transport shared by the catalog, source-page and sitemap readers. No shell,
// browser, credentials, automatic redirects, arbitrary ports, or proxy options.
import { lookup } from 'node:dns/promises';
import { request } from 'node:https';
import { isIPv4, isIP } from 'node:net';
import { checkServerIdentity } from 'node:tls';

export class ReadError extends Error {
  constructor(
    public readonly code: 'blocked' | 'invalid_data' | 'too_large' | 'timeout' | 'unavailable' | 'not_found',
    message: string,
    public readonly status?: number,
    public readonly observation?: { final_url: string; retrieved_at: string; http_status: number },
  ) {
    super(message);
  }
}

export function publicUrl(value: string, base?: string): URL {
  let u: URL;
  try {
    u = new URL(value, base);
  } catch {
    throw new ReadError('blocked', 'Invalid URL');
  }
  const h = u.hostname;
  if (
    u.href.length > 4096 ||
    u.protocol !== 'https:' ||
    u.username ||
    u.password ||
    u.port ||
    isIP(h) ||
    !/^(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+[a-z][a-z0-9-]*$/i.test(h) ||
    /(?:^|\.)(?:local|localhost|internal|localdomain|lan|home|test|invalid|onion|arpa)$/i.test(h)
  ) {
    throw new ReadError('blocked', 'Only public HTTPS hostnames on port 443 are permitted');
  }
  u.hash = '';
  return u;
}

// Fail closed for IPv6 (including mapped/transition addresses) until a separate
// IPv6 policy exists. All returned IPv4s must be global before we pin one.
export function isPublicV4(ip: string): boolean {
  if (!isIPv4(ip)) return false;
  const [a, b, c] = ip.split('.').map(Number);
  return !(
    a === 0 ||
    a === 10 ||
    a === 127 ||
    a >= 224 ||
    (a === 100 && b >= 64 && b <= 127) ||
    (a === 169 && b === 254) ||
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 &&
      (b === 168 ||
        (b === 0 && (c === 0 || c === 2)) ||
        (b === 31 && c === 196) ||
        (b === 52 && c === 193) ||
        (b === 88 && c === 99) ||
        (b === 175 && c === 48))) ||
    (a === 198 && (b === 18 || b === 19 || (b === 51 && c === 100))) ||
    (a === 203 && b === 0 && c === 113)
  );
}

export type Page = {
  url: string;
  status: number;
  mime: string;
  body: string;
  retrievedAt: string;
  bytes: number;
};
type Wire = { status: number; mime: string; body: Buffer; redirect?: string };
export type Resolver = (host: string) => Promise<string[]>;
export type WireGet = (url: URL, ip: string, limit: number, signal: AbortSignal) => Promise<Wire>;

const httpsGet: WireGet = (u, ip, limit, signal) =>
  new Promise((resolve, reject) => {
    const req = request(
      {
        protocol: 'https:',
        hostname: ip,
        port: 443,
        servername: u.hostname,
        checkServerIdentity: (_name, cert) => checkServerIdentity(u.hostname, cert),
        method: 'GET',
        path: u.pathname + u.search,
        agent: false,
        rejectUnauthorized: true,
        signal,
        headers: {
          Host: u.host,
          'User-Agent': 'Web3Radar-CLI/1 (public read-only)',
          'Accept-Encoding': 'identity',
        },
      },
      (res) => {
        const status = res.statusCode ?? 0;
        const mime = (res.headers['content-type'] ?? '').split(';')[0].trim().toLowerCase();
        const redirect = res.headers.location;
        if (status < 200 || status >= 300) {
          res.destroy();
          resolve({ status, mime, body: Buffer.alloc(0), redirect });
          return;
        }
        if (res.headers['content-encoding'] && res.headers['content-encoding'] !== 'identity') {
          res.destroy();
          reject(new ReadError('invalid_data', 'Unsupported content encoding'));
          return;
        }
        let bytes = 0;
        if (Number(res.headers['content-length']) > limit) {
          res.destroy();
          reject(new ReadError('too_large', 'Response exceeds byte limit'));
          return;
        }
        const chunks: Buffer[] = [];
        res.on('error', reject);
        res.on('aborted', () => reject(new ReadError('unavailable', 'Response interrupted')));
        res.on('data', (b: Buffer) => {
          bytes += b.length;
          if (bytes > limit) {
            reject(new ReadError('too_large', 'Response exceeds byte limit'));
            res.destroy();
            return;
          }
          chunks.push(b);
        });
        res.on('end', () => resolve({ status, mime, body: Buffer.concat(chunks) }));
      },
    );
    req.on('error', reject);
    req.end();
  });

function deadline<T>(p: Promise<T>, signal: AbortSignal): Promise<T> {
  return new Promise((resolve, reject) => {
    const stop = () => reject(new ReadError('timeout', 'Read deadline exceeded'));
    if (signal.aborted) {
      stop();
      return;
    }
    signal.addEventListener('abort', stop, { once: true });
    p.then(resolve, reject).finally(() => signal.removeEventListener('abort', stop));
  });
}

export type Read = (
  url: string,
  options?: { limit?: number; sameOrigin?: string; signal?: AbortSignal },
) => Promise<Page>;

export function createReader(
  resolveHost: Resolver = async (host) =>
    (await lookup(host, { all: true, family: 4 })).map((r) => r.address),
  get: WireGet = httpsGet,
): Read {
  return async (start, { limit = 1024 * 1024, sameOrigin, signal = AbortSignal.timeout(10000) } = {}) => {
    let u = publicUrl(start);
    for (let hop = 0; hop <= 3; hop++) {
      if (signal.aborted) throw new ReadError('timeout', 'Read deadline exceeded');
      if (sameOrigin && u.origin !== sameOrigin)
        throw new ReadError('blocked', 'Cross-origin discovery redirect');
      const ips = await deadline(resolveHost(u.hostname), signal);
      if (!ips.length || !ips.every(isPublicV4))
        throw new ReadError('blocked', 'Host does not resolve exclusively to allowed public IPv4 addresses');
      const r = await deadline(get(u, ips[0], limit, signal), signal);
      if ([301, 302, 303, 307, 308].includes(r.status) && r.redirect) {
        if (hop === 3) throw new ReadError('blocked', 'Redirect limit reached');
        u = publicUrl(r.redirect, u.href);
        continue;
      }
      if (r.status < 200 || r.status > 299) {
        throw new ReadError(
          [401, 403, 407, 429, 451].includes(r.status)
            ? 'blocked'
            : r.status === 404
              ? 'not_found'
              : 'unavailable',
          `Source returned HTTP ${r.status}`,
          r.status,
          { final_url: u.href, retrieved_at: new Date().toISOString(), http_status: r.status },
        );
      }
      if (r.body.length > limit) throw new ReadError('too_large', 'Response exceeds byte limit');
      return {
        url: u.href,
        status: r.status,
        mime: r.mime,
        body: r.body.toString('utf8'),
        retrievedAt: new Date().toISOString(),
        bytes: r.body.length,
      };
    }
    throw new ReadError('blocked', 'Redirect limit reached');
  };
}
