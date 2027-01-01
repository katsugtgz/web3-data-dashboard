import { describe, expect, test } from 'bun:test';
import { parseDropPost } from '../src/normalize/parse';
import { queryFeed } from '../src/normalize/cluster';
import { queryFeedItems } from '../src/normalize/feedItems';
import { createTestD1 } from './helpers';
import { publicDropItems } from '../../shared/publicDrops';
import worker, {bodyEtag, buildCacheKey} from '../src/index';
import type { FeedResponse, FeedItem } from '../../shared/types';
import capturedRows from '../../shared/test-fixtures/variational-numeric-title-2027-01-01.json';

// Exact public API observations from the Jan 1 saved scan, not reconstructed
// raw Telegram/X posts. Separate source references/IDs remain independent rows.
const observed = capturedRows as FeedItem[];
function seedLegacyRows(t: ReturnType<typeof createTestD1>) {
  for(const item of observed){
    const ref=item.sources[0]!;
    const sourceId=ref.platform+':'+ref.handle;
    t.sqlite.query('INSERT INTO sources(id,platform,handle,trust,enabled) VALUES (?,?,?,?,1)').run(sourceId,ref.platform,ref.handle,0.8);
    t.sqlite.query("INSERT INTO clusters(id,project,chains,task_types,summary,summary_source,risk_level,risk_reasons,score,source_count,first_seen,last_seen,is_drop) VALUES (?,?,?,?,?,'rule','ok','[]',?,?,?, ?,1)")
      .run(item.id,item.project,JSON.stringify(item.chains),JSON.stringify(item.taskTypes),item.summary,item.score,item.sourceCount,item.firstSeen,item.lastSeen);
    // Locally seeded fixture body is the observed normalized public summary,
    // not a claim to have recovered the original public source body.
    t.sqlite.query("INSERT INTO posts(id,source_id,post_url,posted_at,text,urls,cluster_id,created_at) VALUES (?,?,?,?,?,'[]',?,?)")
      .run('post:'+item.id,sourceId,ref.postUrl,ref.postedAt,item.summary,item.id,ref.postedAt);
  }
}

describe('numeric project title evidence', () => {
  test('exact live tokenomics summary names Variational, not its 32% allocation', () => {
    for (const row of observed) {
      const parsed = parseDropPost(row.summary, [], {postedAt: row.lastSeen});
      expect(parsed.project).toBe('Variational');
      expect(parsed.eventId).toBeUndefined(); // never pin it to the unrelated registration event
      expect(parsed.projectDomain).toBeUndefined();
    }
  });

  test('bare quantities are not project identities, true numeric titles stay', () => {
    expect(parseDropPost('Airdrop: 32% of supply. Claim eligible points.').project).toBe('Web3 Project');
    expect(parseDropPost('Airdrop: 32 Million tokens. Claim points.').project).toBe('Web3 Project');
    expect(parseDropPost('Airdrop: 32\nPercent of supply. Claim points.').project).toBe('Web3 Project');
    expect(parseDropPost('32\nTokenomics update').project).toBe('Web3 Project');
    expect(parseDropPost('New Waitlist: 1234\nConnect wallet and register for testnet.').project).toBe('1234');
    expect(parseDropPost('1234 testnet is live; claim points', ['https://1234.xyz']).project).toBe('1234');
  });

  test('materialized old rows relabel only the project; both refs and IDs survive unchanged', () => {
    const result = publicDropItems(observed);
    expect(result).toEqual(observed.map(row=>({...row, project:'Variational'})));
    expect(observed.every(row=>row.project==='32')).toBe(true);
    expect(result.map(row=>row.id)).toEqual(observed.map(row=>row.id));
    expect(result.map(row=>row.sources)).toEqual(observed.map(row=>row.sources));
    expect(publicDropItems(result)).toBe(result);
  });

  test('local D1 rendered and already materialized rows both project titles without rewriting cluster IDs/projects', async () => {
    const t=createTestD1();
    try {
      seedLegacyRows(t);
      const opts={nowMs:1798808400000,revision:'numeric-test',loadContext:async()=>({allKnownDomains:new Set<string>(),logoIndex:null})};
      const rendered=await queryFeed(t.db,new Set());
      expect(rendered.items.map(item=>item.project)).toEqual(['Variational','Variational']);
      expect(new Set(rendered.items.map(item=>item.id))).toEqual(new Set(observed.map(item=>item.id)));
      await queryFeedItems(t.db,opts);
      const readModel=t.sqlite.query('SELECT cluster_id,item FROM feed_items ORDER BY cluster_id').all() as {cluster_id:string;item:string}[];
      expect(readModel.every(row=>JSON.parse(row.item).project==='Variational')).toBe(true);
      // Seed the pre-fix materialized body with exact legacy label only.
      for(const row of readModel) t.sqlite.query('UPDATE feed_items SET item=?1 WHERE cluster_id=?2').run(JSON.stringify({...JSON.parse(row.item),project:'32'}),row.cluster_id);
      const startQueries=t.queries.length;
      const stored=await queryFeedItems(t.db,opts);
      expect(t.queries.slice(startQueries).some(q=>/^\s*(UPDATE|INSERT|DELETE)/i.test(q))).toBe(false);
      expect(stored.items.map(item=>item.project)).toEqual(['Variational','Variational']);
      expect(new Set(stored.items.map(item=>item.id))).toEqual(new Set(observed.map(item=>item.id)));
      const originals=t.sqlite.query('SELECT id,project FROM clusters ORDER BY id').all() as {id:string;project:string}[];
      expect(originals).toEqual(observed.map(item=>({id:item.id,project:'32'})).sort((a,b)=>a.id.localeCompare(b.id)));
      expect((t.sqlite.query('SELECT COUNT(*) n FROM posts').get() as {n:number}).n).toBe(2);
    } finally { t.sqlite.close(); }
  });

  test('bounded legacy projection refuses ambiguous issuer, wrong percentage, AI prose and numeric domain brand', () => {
    const item = observed[0]!;
    for (const unchanged of [
      {...item, summary:'Airdrop: 32% of supply. A random later token name.'},
      {...item, summary:item.summary.replace('VAR Tokenomics','ZZZ Tokenomics')},
      {...item, summary:item.summary.replace('Airdrop: 32%','Airdrop: 33%')},
      {...item, summarySource:'ai' as const},
      {...item, domain:'32.xyz', verifiedDomain:true},
      {...item, ticker:'32'},
      {...item, links:[{url:'https://32.xyz',known:false}]},
      {...item, project:'33'},
    ]) expect(publicDropItems([unchanged])[0]).toEqual(unchanged);
  });
});


test('old edge numeric-title body and its ETag cannot survive the projection revision', async () => {
  const t = createTestD1();
  const url = new URL('https://radar.test/feed.json');
  const oldKey = url.href + '?__radar_public=13';
  const oldBody = JSON.stringify({generatedAt: observed[0]!.lastSeen, items: observed});
  const oldEtag = await bodyEtag(oldBody);
  const store = new Map([[oldKey, new Response(oldBody, {headers:{ETag:oldEtag}})]]);
  const keys: string[] = [];
  const pending: Promise<unknown>[] = [];
  const ctx = {waitUntil(work: Promise<unknown>) {pending.push(work);}} as unknown as ExecutionContext;
  const target = globalThis as unknown as {caches?: unknown};
  const previous = target.caches;
  const hadCaches = 'caches' in target;
  const revision = 'numeric-edge-regression';
  try {
    seedLegacyRows(t);
    await queryFeedItems(t.db,{nowMs:Date.now(),revision,loadContext:async()=>({allKnownDomains:new Set<string>(),logoIndex:null})});
    const stored = t.sqlite.query('SELECT cluster_id,item FROM feed_items').all() as {cluster_id:string;item:string}[];
    expect(stored).toHaveLength(2);
    for (const row of stored) {
      t.sqlite.query('UPDATE feed_items SET item=?1,stale_at=NULL WHERE cluster_id=?2').run(JSON.stringify({...JSON.parse(row.item),project:'32'}),row.cluster_id);
    }
    target.caches = {default: {
      async match(key: Request) {keys.push(key.url); return store.get(key.url)?.clone();},
      async put(key: Request, value: Response) {store.set(key.url,value);},
    }};
    const env = {DB:t.db,CF_VERSION_METADATA:{id:revision}};
    const before = t.queries.length;
    const res = await worker.fetch(new Request(url.href,{headers:{'If-None-Match':oldEtag}}),env,ctx);
    await Promise.all(pending.splice(0));
    expect(res.status).toBe(200);
    const body = await res.json() as FeedResponse;
    expect(body.items).toHaveLength(2);
    expect(body.items.map(x=>x.project)).toEqual(['Variational','Variational']);
    expect(new Set(body.items.map(x=>x.id))).toEqual(new Set(observed.map(x=>x.id)));
    expect(body.items.map(x=>x.sources)).toEqual(observed.map(x=>x.sources));
    const newEtag = res.headers.get('ETag')!;
    expect(newEtag).toBeTruthy();
    expect(newEtag).not.toBe(oldEtag);
    expect(keys).toEqual([buildCacheKey(url).url]);
    expect(keys).not.toContain(oldKey);
    expect(store.has(oldKey)).toBe(true);
    expect(store.has(buildCacheKey(url).url)).toBe(true);
    expect(t.queries.slice(before).some(q=>/^\s*(UPDATE|INSERT|DELETE)/i.test(q))).toBe(false);
    const revalidation = await worker.fetch(new Request(url.href,{headers:{'If-None-Match':newEtag}}),env,ctx);
    await Promise.all(pending.splice(0));
    expect(revalidation.status).toBe(304);
    expect((t.sqlite.query('SELECT project FROM clusters').all() as {project:string}[]).map(x=>x.project)).toEqual(['32','32']);
  } finally {
    await Promise.all(pending);
    if(hadCaches) target.caches=previous;
    else delete target.caches;
    t.sqlite.close();
  }
});

test('title case And tokenomics heading repairs exact numeric allocation without guessing issuer', () => {
  const item = {...observed[0]!, summary: observed[0]!.summary.replace('Tokenomics & TGE', 'Tokenomics And TGE')};
  expect(parseDropPost(item.summary).project).toBe('Variational');
  expect(publicDropItems([item])[0]?.project).toBe('Variational');
});

test('numeric project header followed by parenthesized allocation is not an issuer', () => {
  expect(parseDropPost('New Airdrops: 32\n(320 million tokens)\nClaim eligible points.').project).toBe('Web3 Project');
  expect(parseDropPost('New Airdrops: 32\n(32% of supply)\nClaim eligible points.').project).toBe('Web3 Project');
  expect(parseDropPost('New Waitlist: 1234\n(Registration opens today)\nConnect wallet and register for testnet.').project).toBe('1234');
  expect(parseDropPost('New Waitlist: 1234\nConnect wallet and register for testnet.').project).toBe('1234');
});
