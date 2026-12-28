import { describe, expect, test } from 'bun:test';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import fixtures from '../../shared/test-fixtures/x1-last-epoch-live-2026-12-28.json';
import type { FeedItem, FeedResponse } from '../../shared/types';
import { X1_LAST_EPOCH_BULLETIN, X1_LAST_EPOCH_STATUS } from '../../shared/reviewedX1Status';
import { copyAndValidateSnapshots } from '../../scripts/build-pages.mts';
import { selectFeedOutput } from '../../scripts/snapshot.mts';
import worker, { type Env } from '../src/index';
import { createTestD1 } from './helpers';

const now = Date.UTC(2026,11,28,6);
const prior: FeedResponse = { generatedAt: now, items: fixtures as FeedItem[] };
function assertClosed(items: FeedItem[]) {
  expect(items).toHaveLength(3);
  for (const item of items) {
    expect(item.summary).toBe(X1_LAST_EPOCH_STATUS);
    expect(item.links).toEqual([{url:X1_LAST_EPOCH_BULLETIN,known:false}]);
    expect(item.taskTypes).toEqual(['other']);
    expect(item.steps).toBeUndefined();
    expect(item.deadlineAt).toBeUndefined();
    expect(item.deadline).toBeUndefined();
    expect(item.sources.length).toBeGreaterThan(0);
  }
}
function seedLegacy() {
  const {sqlite,db}=createTestD1();
  for (const [idx,item] of prior.items.entries()) {
    const handle='x1-fixture-'+idx, src='telegram:'+handle;
    sqlite.query(`INSERT INTO sources (id, platform, handle, lang, trust, enabled)
      VALUES (?1, 'telegram', ?2, 'en', 0.8, 1)`).run(src, handle);
    sqlite.query(`INSERT INTO clusters (
      id, project, ticker, domain, chains, task_types, summary, summary_source,
      risk_level, risk_reasons, score, source_count, first_seen, last_seen, is_drop, deadline, steps
    ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, 'rule', ?8, ?9, ?10, 1, ?11, ?11, 1, ?12, ?13)`).run(
      item.id,item.project,item.ticker ?? null,item.domain ?? null,JSON.stringify(item.chains),
      JSON.stringify(item.taskTypes),item.summary,item.risk.level,JSON.stringify(item.risk.reasons),
      item.score,now,item.deadline??null,JSON.stringify(item.steps??[]));
    sqlite.query(`INSERT INTO posts (
      id, source_id, post_url, posted_at, text, urls, cluster_id, created_at
    ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?4)`).run(
      `post-${item.id}`,src,`https://t.me/${handle}/1`,now,item.summary,JSON.stringify(item.links.map(l=>l.url)),item.id);
    sqlite.query(`UPDATE feed_items SET item = ?1, rev = 'old-policy' WHERE cluster_id = ?2`).run(JSON.stringify(item),item.id);
  }
  return {sqlite,db};
}
async function fetchFeed(env:Env): Promise<FeedResponse> {
  const work:Promise<unknown>[]=[];
  const ctx={waitUntil:(p:Promise<unknown>)=>work.push(p),passThroughOnException(){}} as unknown as ExecutionContext;
  const res=await worker.fetch(new Request('https://radar.test/feed.json?sort=new'),env,ctx);
  expect(res.status).toBe(200);
  const json=await res.json() as FeedResponse;
  await Promise.all(work);
  return json;
}
describe('X1 status on public Worker and Pages feed', () => {
  test('Worker serves corrected status for cold, cached and migration fallback rows',async()=>{
    const {sqlite,db}=seedLegacy();
    try {
      const env:Env={DB:db,CF_VERSION_METADATA:{id:'new-policy'}};
      const cold=await fetchFeed(env), warm=await fetchFeed(env);
      expect(warm).toEqual(cold);
      sqlite.exec('DROP TABLE feed_items');
      const migration=await fetchFeed(env);
      for(const feed of [cold,warm,migration]) assertClosed(feed.items);
    } finally { sqlite.close(); }
  });
  test('Pages cleans retained snapshot and validates generated snapshot without mutating source',async()=>{
    const dir=await mkdtemp(join(tmpdir(),'radar-x1-qa-'));
    try {
      const raw=JSON.stringify(prior);
      await Promise.all([
        writeFile(join(dir,'feed.json'),raw),
        writeFile(join(dir,'airdrops.json'),JSON.stringify({cards:[{r:1}],tge:[],counts:{active:1,preToken:1},fetchedAt:now})),
        writeFile(join(dir,'markets.json'),JSON.stringify({generatedAt:now,sections:[{id:'crypto',rows:[{cells:['Bitcoin']}]}],sectors:[]})),
        writeFile(join(dir,'sources.json'),JSON.stringify([{id:'telegram:x1-fixture',status:'ok'}])),
      ]);
      const dest=join(dir,'dist');
      const retained=await selectFeedOutput({generatedAt:now,items:[]},0,async()=>JSON.parse(raw));
      await copyAndValidateSnapshots(dir,dest,now);
      const published=JSON.parse(await readFile(join(dest,'feed.json'),'utf8')) as FeedResponse;
      expect(await readFile(join(dir,'feed.json'),'utf8')).toBe(raw);
      for(const feed of [retained,published]) assertClosed(feed.items);
    } finally { await rm(dir,{recursive:true,force:true}); }
  });
});
