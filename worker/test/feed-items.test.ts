import { describe, expect, test } from 'bun:test';
import type { AirdropFeed, Card, FeedItem, FeedResponse, MarketSection } from '../../shared/types';
import worker, { runFiveMinCron, type Env } from '../src/index';
import { upsertSnapshot } from '../src/lib/db';
import { buildFeedLogoIndex, queryFeed, type FeedQueryOptions } from '../src/normalize/cluster';
import { queryFeedItems, syncFeedContext, type FeedContext } from '../src/normalize/feedItems';
import { decayClusterScores } from '../src/normalize/score';
import { pruneOldPosts } from '../src/sources/telegram';
import { createTestD1, type TestD1 } from './helpers';

const HOUR = 3_600_000;
const NOW = Date.now();
const REV = 'rev-1';

/** Deterministic PRNG, so a failing seed reproduces exactly. */
function rng(seed: number): () => number {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4_294_967_296;
  };
}

const emptyContext = (): FeedContext => ({ allKnownDomains: new Set(), logoIndex: null });

/** The live renderer is the reference; the stored feed must equal it exactly. */
class Harness {
  readonly d1: TestD1 = createTestD1();
  readonly db = this.d1.db;
  context = emptyContext();
  contextLoads = 0;
  revision = REV;

  stored(opts: FeedQueryOptions = {}): Promise<FeedResponse> {
    return queryFeedItems(this.db, {
      ...opts,
      revision: this.revision,
      loadContext: async () => {
        this.contextLoads++;
        return this.context;
      },
    });
  }

  live(opts: FeedQueryOptions = {}): Promise<FeedResponse> {
    return queryFeed(this.db, new Set(this.context.allKnownDomains), { ...opts, logoIndex: this.context.logoIndex });
  }

  async expectSame(opts: FeedQueryOptions, label: string): Promise<FeedResponse> {
    const [live, stored] = [await this.live(opts), await this.stored(opts)];
    // Serialized: the response bytes, key order included, are the contract.
    if (JSON.stringify(stored) !== JSON.stringify(live)) {
      expect(stored, label).toEqual(live);
      expect(JSON.stringify(stored), label).toBe(JSON.stringify(live));
    }
    return stored;
  }

  /** Every page of every sort and risk mode. */
  async expectSameEverywhere(label: string, limit = 7): Promise<void> {
    for (const sort of ['new', 'score'] as const) {
      for (const risk of ['include', 'exclude'] as const) {
        let cursor: string | undefined;
        let pages = 0;
        do {
          const page = await this.expectSame({ sort, risk, limit, cursor }, `${label} ${sort}/${risk} page ${pages}`);
          cursor = page.cursor;
        } while (cursor && ++pages < 60);
        expect(pages).toBeLessThan(60);
      }
    }
  }

  run(sql: string, ...params: (string | number | null)[]): void {
    this.d1.sqlite.query(sql).run(...params);
  }

  one<T>(sql: string, ...params: (string | number | null)[]): T {
    return this.d1.sqlite.query(sql).get(...params) as T;
  }

  source(id: string, platform = 'telegram', enabled = 1): void {
    this.run('INSERT INTO sources (id, platform, handle, trust, enabled) VALUES (?1, ?2, ?3, 0.8, ?4)', id, platform, id.split(':')[1], enabled);
  }

  cluster(id: string, over: Record<string, string | number | null> = {}): void {
    const row = {
      id, project: `Project ${id}`, ticker: null, domain: `${id}.xyz`, chains: '["Base"]', task_types: '["testnet"]',
      summary: `Project ${id} testnet is live, bridge and swap to qualify`, summary_source: 'rule', risk_level: 'ok',
      risk_reasons: '[]', score: 0.5, source_count: 1, first_seen: NOW - 5 * HOUR, last_seen: NOW, is_drop: 1, ...over,
    };
    const keys = Object.keys(row);
    this.run(`INSERT INTO clusters (${keys.join(',')}) VALUES (${keys.map((_, i) => `?${i + 1}`).join(',')})`, ...Object.values(row));
  }

  post(id: string, cluster: string | null, over: Record<string, string | number | null> = {}): void {
    const row = {
      id, source_id: 'telegram:a', post_url: `https://t.me/a/${id.replace(/\D/g, '') || 1}`, posted_at: NOW - HOUR,
      text: 'Testnet is live', urls: JSON.stringify([`https://${cluster}.xyz/testnet`]), cluster_id: cluster, created_at: NOW, ...over,
    };
    const keys = Object.keys(row);
    this.run(`INSERT INTO posts (${keys.join(',')}) VALUES (${keys.map((_, i) => `?${i + 1}`).join(',')})`, ...Object.values(row));
  }

  isStored(id: string): boolean {
    return this.one<{ rev: string | null }>('SELECT rev FROM feed_items WHERE cluster_id = ?1', id).rev === this.revision;
  }
}

function basic(): Harness {
  const h = new Harness();
  h.source('telegram:a');
  h.source('x:b', 'x');
  for (const id of ['alpha', 'bravo', 'charlie']) {
    h.cluster(id);
    h.post(`${id}1`, id);
  }
  return h;
}

const logoIndex = (cards: Partial<Card>[]) => buildFeedLogoIndex({ cards, tge: [] } as unknown as AirdropFeed, null);

describe('stored feed equals the live renderer', () => {
  // Each step applies one random write, straight through SQL so that nothing but the
  // triggers can notice it, then compares every page of both implementations.
  for (const seed of [1, 2, 3, 4, 5, 6, 7, 8]) {
    test(`after every one of 60 random writes (seed ${seed})`, async () => {
      const h = new Harness();
      const rand = rng(seed);
      const int = (n: number) => Math.floor(rand() * n);
      const pick = <T,>(list: readonly T[]): T => list[int(list.length)];
      const sources = ['telegram:a', 'telegram:b', 'x:c', 'feed:d'];
      for (const id of sources) h.source(id, id.split(':')[0]);
      let nextId = 0;
      const clusterIds: string[] = [];
      const postIds: string[] = [];
      const urls = () =>
        JSON.stringify(
          Array.from({ length: int(4) }, () =>
            pick([
              `https://${pick(clusterIds)}.xyz/claim`, 'https://app.galxe.com/quest/abc', 'https://x.com/someproject',
              'https://partner.io/quest', 'https://bit.ly/abc', 'https://stake.com/casino', 'https://t.me/a/99',
            ]),
          ),
        );
      const addPost = () => {
        const id = `p${nextId++}`;
        const src = pick([...sources, 'telegram:unregistered']);
        h.post(id, rand() < 0.05 ? null : pick(clusterIds), {
          source_id: src, urls: urls(), posted_at: NOW - int(40 * 24) * HOUR, is_roundup: pick([null, 0, 1]),
          post_url: src.startsWith('x:') ? `https://x.com/c/status/${1000 + int(20)}` : `https://t.me/a/${nextId}`,
        });
        postIds.push(id);
      };
      const addCluster = () => {
        const id = `c${nextId++}`;
        clusterIds.push(id);
        h.cluster(id, {
          domain: pick([`${id}.xyz`, `${id}.xyz`, null, 'whale-alert.io', 'galxe.com']), ticker: pick([null, 'BTC', `T${id}`]),
          risk_level: pick(['ok', 'ok', 'warn', 'risk']), risk_reasons: pick(['[]', '["Single low-trust source"]']),
          score: int(5) / 10, is_drop: pick([1, 1, 1, null, 0]), summary_source: pick(['rule', 'ai']),
          summary: pick(['Testnet is live, claim points', 'Bet on sports at our casino', 'Quest campaign with rewards']),
        });
        addPost();
      };
      for (let i = 0; i < 25; i++) addCluster();
      for (let i = 0; i < 40; i++) addPost();

      const writes: Record<string, () => void | Promise<unknown>> = {
        addCluster,
        addPost,
        editCluster: () => {
          const [column, value] = pick<[string, string | number | null]>([
            ['project', pick([`Renamed ${int(9)}`, 'Please', 'Web3 Project'])], ['summary', `Season ${int(9)} airdrop claim is open`], ['risk_level', pick(['ok', 'warn', 'risk'])],
            ['ticker', pick([null, 'NEW'])], ['domain', pick([null, 'partner.io', 'other.xyz'])], ['chains', '["Solana"]'],
            ['task_types', '["claim"]'], ['is_drop', pick([0, 1, null])], ['deadline', pick(['Jan 5', '24 hours'])], ['deadline_updated_at', NOW - int(90) * HOUR], ['reward_pool', '$1M'],
            ['cost', 'Free'], ['steps', '["Bridge","Swap"]'], ['surf_tier', pick([null, 'S'])], ['surf_rank', int(9)],
            ['risk_reasons', '["Lookalike domain"]'], ['summary_source', pick(['rule', 'ai'])],
          ]);
          h.run(`UPDATE clusters SET ${column} = ?1 WHERE id = ?2`, value, pick(clusterIds));
        },
        rescore: () => h.run('UPDATE clusters SET score = ?1 WHERE id = ?2', int(9) / 10, pick(clusterIds)),
        decay: () => decayClusterScores(h.db, NOW + int(50) * HOUR),
        movePost: () => h.run('UPDATE posts SET cluster_id = ?1 WHERE id = ?2', pick(clusterIds), pick(postIds)),
        editPost: () => h.run('UPDATE posts SET urls = ?1, posted_at = ?2 WHERE id = ?3', urls(), NOW - int(800) * HOUR, pick(postIds)),
        deletePost: () => h.run('DELETE FROM posts WHERE id = ?1', pick(postIds)),
        deleteCluster: () => h.run('DELETE FROM clusters WHERE id = ?1', pick(clusterIds)),
        prune: () => pruneOldPosts(h.db, NOW),
        toggleSource: () => h.run('UPDATE sources SET enabled = 1 - enabled WHERE id = ?1', pick(sources)),
        renameSource: () => h.run('UPDATE sources SET handle = ?1 WHERE id = ?2', `renamed${int(9)}`, pick(sources)),
        registerSource: () => h.run("INSERT OR IGNORE INTO sources (id, platform, handle, trust, enabled) VALUES ('telegram:unregistered', 'telegram', 'late', 0.5, ?1)", int(2)),
        dropSource: () => h.run("DELETE FROM sources WHERE id = 'telegram:unregistered'"),
        domainMeta: () =>
          h.run(
            `INSERT INTO domain_meta (domain, og_title, og_image, logo_url, tvl_usd, fetched_at, expires_at) VALUES (?1, ?2, ?3, ?3, ?4, ?5, ?6)
             ON CONFLICT(domain) DO UPDATE SET og_title = excluded.og_title, tvl_usd = excluded.tvl_usd, expires_at = excluded.expires_at`,
            `${pick(clusterIds)}.xyz`, `Title ${int(99)}`, 'https://cdn.example.com/a.png', int(1e6), NOW, NOW + pick([-HOUR, 24 * HOUR]),
          ),
        dropDomainMeta: () => h.run('DELETE FROM domain_meta WHERE domain = ?1', `${pick(clusterIds)}.xyz`),
        context: async () => {
          h.context = {
            allKnownDomains: new Set(['partner.io', 'galxe.com', ...clusterIds.map(id => `${id}.xyz`)].filter(() => rand() < 0.5)),
            logoIndex: logoIndex(
              clusterIds.filter(() => rand() < 0.3).map(id => ({
                n: `Project ${id}`, id: `card-${id}`, img: `https://${pick(['cdn.example.com', 'cdn.example.com', 'stake.com'])}/${id}-${int(3)}.png`, url: `https://${id}.xyz`, f: '$5M', tvlUsd: int(1e6) + 0.25, b: [],
              })),
            ),
          };
          await syncFeedContext(h.db, h.context, NOW);
        },
        deploy: () => { h.revision = `rev-${int(3)}`; },
      };
      await h.expectSameEverywhere('initial');
      const names = Object.keys(writes);
      for (let step = 0; step < 60; step++) {
        // Every kind of write runs at least once, then at random.
        const name = names[step] ?? pick(names);
        await writes[name]();
        await h.expectSameEverywhere(`step ${step} (${name})`, 5 + int(20));
      }
    }, 60_000);
  }

  test('across the 100-row batch and scan-budget boundaries, with since', async () => {
    const h = new Harness();
    h.source('telegram:a');
    for (let i = 0; i < 640; i++) {
      // Rows 60-619 are hidden by policy, enough to exhaust the 5-batch scan budget.
      h.cluster(`c${i}`, { score: 1 - i / 1000, summary: i >= 60 && i < 620 ? 'Crypto casino jackpot, place your bets' : 'Testnet is live' });
      h.post(`p${i}`, `c${i}`, { posted_at: NOW - i * 60_000 });
    }
    const first = await h.expectSame({ sort: 'new', limit: 100 }, 'budget');
    expect(first.items).toHaveLength(60);
    expect(first.cursor).toBeDefined();
    for (const limit of [1, 59, 60, 61, 100]) await h.expectSameEverywhere(`limit ${limit}`, Math.max(limit, 20));
    await h.expectSame({ sort: 'new', since: NOW - 30 * 60_000 }, 'since new');
    await h.expectSame({ sort: 'score', since: NOW - 30 * 60_000 }, 'since score');
    await h.expectSame({ sort: 'score', cursor: 'new|1|1|x' }, 'foreign cursor');
  });
});

describe('stored feed cost', () => {
  test('a clean page is one indexed query and never loads the shared context', async () => {
    const h = basic();
    await h.stored({ sort: 'new' });
    for (const sort of ['new', 'score'] as const) {
      const queriesBefore = h.d1.queries.length;
      const loadsBefore = h.contextLoads;
      const page = await h.stored({ sort, limit: 2 });
      expect(h.contextLoads).toBe(loadsBefore);
      const [sql, ...rest] = h.d1.queries.slice(queriesBefore);
      expect(rest).toEqual([]);
      const plan = (query: string, binds: unknown[]) => h.d1.explain(query, binds).map(p => p.detail).join('\n');
      expect(plan(sql, [0, 100, REV, NOW])).toContain(`USING INDEX clusters_public_${sort}`);
      expect(plan(sql, [0, 100, REV, NOW])).not.toContain('TEMP B-TREE');

      const beforeNext = h.d1.queries.length;
      await h.stored({ sort, limit: 2, cursor: page.cursor });
      const nextPlan = plan(h.d1.queries[beforeNext], [0, 100, REV, NOW, 1, 1, 'a']);
      expect(nextPlan).toMatch(new RegExp(`SEARCH c USING INDEX clusters_public_${sort}`));
      expect(nextPlan).not.toContain('TEMP B-TREE');
    }
  });

  test('a write re-renders only the drop it touched, and score decay re-renders none', async () => {
    const h = basic();
    await h.stored();
    h.post('alpha2', 'alpha', { posted_at: NOW });
    expect(['alpha', 'bravo', 'charlie'].map(id => h.isStored(id))).toEqual([false, true, true]);
    await h.stored();
    expect(h.isStored('alpha')).toBe(true);
    await decayClusterScores(h.db, NOW + 90 * HOUR);
    expect(['alpha', 'bravo', 'charlie'].map(id => h.isStored(id))).toEqual([true, true, true]);
    await h.expectSameEverywhere('after decay');
  });

  test('a new context clears only drops whose lookups changed', async () => {
    const h = basic();
    await h.stored();
    h.context = { allKnownDomains: new Set(['alpha.xyz']), logoIndex: logoIndex([{ n: 'Project bravo', id: 'b', img: 'https://cdn.example.com/b.png', b: [] }]) };
    expect(await syncFeedContext(h.db, h.context, NOW)).toBe(2);
    expect(h.isStored('charlie')).toBe(true);
    const byId = new Map((await h.stored()).items.map(it => [it.id, it]));
    expect(byId.get('alpha')?.verifiedDomain).toBe(true);
    expect(byId.get('bravo')?.logo).toBe('https://cdn.example.com/b.png');
    expect(await syncFeedContext(h.db, h.context, NOW)).toBe(0);
  });
});

describe('stored feed never keeps an outdated drop', () => {
  const META = "INSERT INTO domain_meta (domain, og_title, fetched_at, expires_at) VALUES ('alpha.xyz', 'First', 0, 9e15)";
  const metaWrites: [string, string, string | undefined][] = [
    ['added', META, 'First'],
    ['edited', "UPDATE domain_meta SET og_title = 'Second'", 'Second'],
    ['expired', 'UPDATE domain_meta SET expires_at = 1', undefined],
    ['renewed', 'UPDATE domain_meta SET expires_at = 9e15', 'Second'],
    ['deleted', 'DELETE FROM domain_meta', undefined],
  ];
  test('domain enrichment that is added, edited, expired, renewed or deleted shows at once', async () => {
    const h = basic();
    await h.stored();
    for (const [label, sql, title] of metaWrites) {
      h.run(sql);
      const page = await h.expectSame({}, label);
      expect(page.items.find(it => it.id === 'alpha')?.ogTitle, label).toBe(title);
      expect(h.isStored('bravo'), label).toBe(true);
    }
  });

  test('a stored drop carries the end date of the post that set its deadline', async () => {
    const h = basic();
    h.run("UPDATE clusters SET deadline = '24 hours', deadline_updated_at = ?1 WHERE id = 'alpha'", NOW - 48 * HOUR);
    const at = async (label: string) => (await h.expectSame({}, label)).items.find(it => it.id === 'alpha')?.deadlineAt;
    expect(await at('first post')).toBe(NOW - 24 * HOUR);
    // A repost with the same words moves only the post time.
    h.run("UPDATE clusters SET deadline_updated_at = ?1 WHERE id = 'alpha'", NOW);
    expect(await at('repost')).toBe(NOW + 24 * HOUR);
    h.run("UPDATE clusters SET deadline = 'few days' WHERE id = 'alpha'");
    expect(await at('vague')).toBeUndefined();
  });

  test('a drop stored under an ordinary word is named from its text, or after its source', async () => {
    const h = basic();
    h.run("UPDATE clusters SET project = 'Please', domain = NULL, summary = 'Please claim the Binance Alpha airdrop today' WHERE id = 'alpha'");
    h.run("UPDATE clusters SET project = 'Web3 Project', domain = NULL, summary = 'Web3 Project: quest' WHERE id = 'bravo'");
    // The domain backs this name, however ordinary the word is.
    h.run("UPDATE clusters SET project = 'Please' WHERE id = 'charlie'");
    const items = new Map((await h.expectSame({}, 'names')).items.map(it => [it.id, it]));
    expect(items.get('alpha')?.project).toBe('Binance Alpha');
    expect(items.get('bravo')?.project).toBe('Post from @a');
    expect(items.get('bravo')?.summary).toBe('Post from @a: quest');
    expect(items.get('charlie')?.project).toBe('Please');
  });

  test('deleting a cluster deletes its stored drop', async () => {
    const h = basic();
    await h.stored();
    h.run("DELETE FROM clusters WHERE id = 'alpha'");
    expect(h.one<{ n: number }>('SELECT COUNT(*) AS n FROM feed_items').n).toBe(2);
    await h.expectSameEverywhere('after delete');
  });

  test('a drop hidden for its logo comes back once the logo is replaced', async () => {
    const h = basic();
    const withLogo = (img: string): FeedContext => ({ allKnownDomains: new Set(), logoIndex: logoIndex([{ n: 'Project alpha', id: 'a', img, b: [] }]) });
    h.context = withLogo('https://stake.com/logo.png');
    expect((await h.stored()).items.map(it => it.id)).not.toContain('alpha');
    h.context = withLogo('https://cdn.example.com/a.png');
    await syncFeedContext(h.db, h.context, NOW);
    expect((await h.stored()).items.map(it => it.id)).toContain('alpha');
  });

  /** Runs `interfere` after the page is read and rendered but before it is stored. */
  async function readWithInterference(h: Harness, interfere: () => void | Promise<unknown>): Promise<void> {
    const context = h.context;
    let fired = false;
    const db = new Proxy(h.db, {
      get(target, key) {
        if (key !== 'prepare') return Reflect.get(target, key);
        return (sql: string) => {
          const stmt = target.prepare(sql);
          if (!sql.includes('UPDATE feed_items SET item = r.item')) return stmt;
          return {
            bind: (...args: unknown[]) => ({
              run: async () => {
                fired = true;
                await interfere();
                return stmt.bind(...args).run();
              },
            }),
          };
        };
      },
    });
    await queryFeedItems(db, { revision: h.revision, loadContext: async () => context });
    expect(fired).toBe(true);
  }

  test('a drop turned risky while it was being rendered is not overwritten', async () => {
    const h = basic();
    await readWithInterference(h, () => h.run("UPDATE clusters SET risk_level = 'risk' WHERE id = 'alpha'"));
    expect(h.isStored('alpha')).toBe(false);
    expect(h.isStored('bravo')).toBe(true);
    await h.expectSameEverywhere('after race');
  });

  test('a render holding the previous context cannot store after the new one is published', async () => {
    const h = basic();
    await readWithInterference(h, async () => {
      h.context = { allKnownDomains: new Set(['alpha.xyz']), logoIndex: null };
      await syncFeedContext(h.db, h.context, NOW);
    });
    expect(h.isStored('alpha')).toBe(false);
    await h.expectSameEverywhere('after race');
  });

  test('a new revision ignores everything the old one stored', async () => {
    const h = basic();
    await h.stored();
    h.run("UPDATE feed_items SET item = json_set(item, '$.project', 'Old policy')");
    expect((await h.stored()).items[0].project).toBe('Old policy');
    h.revision = 'rev-2';
    await h.expectSameEverywhere('after deploy');
  });

  test('expired domain enrichment is dropped without any write', async () => {
    const h = basic();
    h.run("INSERT INTO domain_meta (domain, og_title, fetched_at, expires_at) VALUES ('alpha.xyz', 'Alpha title', 0, ?1)", Date.now() + HOUR);
    const title = async () => (await h.stored()).items.find(it => it.id === 'alpha')?.ogTitle;
    expect(await title()).toBe('Alpha title');
    expect(h.one<{ stale_at: number }>("SELECT stale_at FROM feed_items WHERE cluster_id = 'alpha'").stale_at).toBeGreaterThan(Date.now());
    h.run("UPDATE feed_items SET stale_at = 1 WHERE cluster_id = 'alpha'");
    const loads = h.contextLoads;
    await h.stored();
    expect(h.contextLoads).toBe(loads + 1);
  });

  test('a drop rendered without its optional metadata is served but not stored', async () => {
    const h = basic();
    const db = new Proxy(h.db, {
      get: (target, key) =>
        key !== 'prepare'
          ? Reflect.get(target, key)
          : (sql: string) => {
              if (sql.includes('reward_pool, deadline, deadline_updated_at, cost, steps')) throw new Error('D1 is down');
              return target.prepare(sql);
            },
    });
    const page = await queryFeedItems(db, { revision: REV, loadContext: async () => h.context });
    expect(page.items).toHaveLength(3);
    expect(h.isStored('alpha')).toBe(false);
  });
});

describe('GET /feed.json', () => {
  async function get(env: Env, path = '/feed.json?sort=new'): Promise<{ status: number; items: FeedItem[] }> {
    const pending: Promise<unknown>[] = [];
    const ctx = { waitUntil: (p: Promise<unknown>) => pending.push(p), passThroughOnException() {} } as unknown as ExecutionContext;
    const res = await worker.fetch(new Request(`https://radar.test${path}`), env, ctx);
    const body = (await res.json()) as FeedResponse;
    await Promise.all(pending);
    return { status: res.status, items: body.items };
  }

  test('fills the store, then answers from it with logos and registry flags applied', async () => {
    const h = basic();
    h.run("INSERT INTO known_domains (domain, project, origin) VALUES ('alpha.xyz', 'Alpha', 'surf')");
    const defi = { id: 'defi', cols: ['Name', 'TVL'], rows: [{ cells: ['Bravo', '$2M'], href: 'https://bravo.xyz', icon: 'https://cdn.example.com/b.png', sortValues: ['Bravo', 2_000_000] }] };
    await upsertSnapshot(h.db, 'markets:defi', defi as unknown as MarketSection, NOW);
    const env: Env = { DB: h.db, CF_VERSION_METADATA: { id: REV } };
    const first = await get(env);
    const queriesBefore = h.d1.queries.length;
    const second = await get(env);
    expect(h.d1.queries.length - queriesBefore).toBe(1);
    expect(second).toEqual(first);
    const byId = new Map(second.items.map(it => [it.id, it]));
    expect(byId.get('alpha')?.verifiedDomain).toBe(true);
    expect(byId.get('bravo')).toMatchObject({ logo: 'https://cdn.example.com/b.png', tvlUsd: 2_000_000 });
  });

  test('the cron publishes new logos to stored drops, and retries after a failed attempt', async () => {
    const h = basic();
    // The cron disables sources missing from the registry; posts without a source row stay public.
    h.run('DELETE FROM sources');
    for (const key of ['airdrops', 'markets:crypto', 'markets:github']) await upsertSnapshot(h.db, key, { cards: [], tge: [], rows: [] }, NOW);
    const defi = (img: string) => ({ id: 'defi', cols: ['Name'], rows: [{ cells: ['Bravo'], href: 'https://bravo.xyz', icon: img }] });
    const version = { id: REV };
    let failSync = false;
    const db = new Proxy(h.db, {
      get: (target, key) =>
        key !== 'prepare'
          ? Reflect.get(target, key)
          : (sql: string) => {
              if (failSync && sql.includes('SELECT cluster_id, ctx FROM feed_items')) throw new Error('D1 is down');
              return target.prepare(sql);
            },
    });
    const env: Env = { DB: db, CF_VERSION_METADATA: version, TG_BATCH_SIZE: '0', X_BATCH_SIZE: '0', FEED_BATCH_SIZE: '0' };
    const logo = async () => (await get(env)).items.find(it => it.id === 'bravo')?.logo;
    const realFetch = globalThis.fetch;
    globalThis.fetch = (async () => new Response('offline', { status: 503 })) as unknown as typeof fetch;
    try {
      await upsertSnapshot(h.db, 'markets:defi', defi('https://cdn.example.com/1.png'), NOW);
      await runFiveMinCron(env, NOW);
      expect(await logo()).toBe('https://cdn.example.com/1.png');

      await upsertSnapshot(h.db, 'markets:defi', defi('https://cdn.example.com/2.png'), NOW + 60_000);
      failSync = true;
      await runFiveMinCron(env, NOW + 60_000);
      failSync = false;
      await runFiveMinCron(env, NOW + 120_000);
      expect(await logo()).toBe('https://cdn.example.com/2.png');
    } finally {
      globalThis.fetch = realFetch;
    }
  });

  test('renders live when the store is missing', async () => {
    const h = basic();
    const expected = (await h.live({ sort: 'new' })).items;
    h.d1.sqlite.exec('DROP TABLE feed_items');
    const res = await get({ DB: h.db });
    expect(res.status).toBe(200);
    expect(res.items).toEqual(expected);
  });
});
