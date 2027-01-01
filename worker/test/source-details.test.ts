import { afterEach,beforeEach,describe,expect,test } from 'bun:test';
import worker from '../src/index';
import {createTestD1} from './helpers';
import type {FeedSourceDetailResponse} from '../../shared/types';

const first='a'.repeat(40), other='b'.repeat(40);
const ctx={waitUntil(){},passThroughOnException(){}} as unknown as ExecutionContext;
const lines=['Open the website','Connect your X account','Follow the account','Retweet the project post','Complete the survey','Submit the test address','Finish the evaluation'].map((s,i)=>`${i+1}. ${s}`);
const raw=['Synthetic MMIX practice announcement',...lines,'Check the source for the terms.'].join('\n');
describe('read-only on-demand public source evidence',()=>{
  let t:ReturnType<typeof createTestD1>;
  beforeEach(()=>{t=createTestD1();});
  afterEach(()=>{t.sqlite.close();});
  function seed(id=first,body=raw,handle='publicchan',post=11,stamp=1798790000000){
    const src='telegram:'+handle,url='https://t.me/'+handle+'/'+post;
    t.sqlite.query("INSERT OR IGNORE INTO sources(id,platform,handle,trust,enabled) VALUES(?,'telegram',?,0.8,1)").run(src,handle);
    t.sqlite.query("INSERT OR IGNORE INTO clusters(id,project,domain,chains,task_types,summary,summary_source,risk_level,risk_reasons,score,source_count,first_seen,last_seen,is_drop,steps) VALUES(?, 'MMIX','mmix.io','[]','[]','MMIX pre-token steps: 1. Open 2. Connect…','rule','ok','[]',80,1,?,?,1,'[\"Cluster-only action\"]')").run(id,stamp,stamp);
    t.sqlite.query("INSERT INTO posts(id,source_id,post_url,posted_at,text,urls,cluster_id,created_at,is_roundup) VALUES(?,?,?,?,?,'[\"https://mmix.io\"]',?,?,0)").run(src+post,src,url,stamp,body,id,stamp);
  }
  const request=(id=first,opts?:RequestInit)=>worker.fetch(new Request('https://radar.test/drops/'+id+'/sources.json',opts),{DB:t.db},ctx);
  test('separate captured sources and all seven ordered actions, not truncated preview or merged actions',async()=>{
    seed();seed(first,'Other publisher, no numbered steps.','otherchan',12,1798780000000);
    const res=await request();expect(res.status).toBe(200);
    const out=await res.json() as FeedSourceDetailResponse;
    expect(out.id).toBe(first);expect(out.sources).toHaveLength(2);
    expect(out.sources[0].status).toBe('captured');expect(out.sources[0].text).toBe(raw);
    expect(out.sources[0].steps).toHaveLength(7);
    expect(out.sources[0].steps.join(' ')).toContain('Finish the evaluation');
    expect(out.sources[1].steps).toEqual([]);expect(out.sources[1].text).not.toContain('evaluation');
    expect(t.queries.some(q=>/^\s*(UPDATE|INSERT|DELETE)/i.test(q))).toBe(false);
  });
  test('public policy checked before conditional GET; etags cannot cross ids; HEAD without body',async()=>{
    seed();seed(other,'Another source post','otherchan',12);
    const res=await request();const etag=res.headers.get('etag')!;
    expect(res.headers.get('cache-control')).toBe('no-store');expect(etag).toBeTruthy();
    const headers={'If-None-Match':etag};
    expect((await request(first,{headers})).status).toBe(304);
    expect((await request(other,{headers})).status).toBe(200);
    expect(await (await request(first,{method:'HEAD'})).text()).toBe('');
    t.sqlite.exec("UPDATE sources SET enabled=0 WHERE handle='publicchan'");
    expect((await request(first,{headers})).status).toBe(404);
    t.sqlite.exec("UPDATE clusters SET is_drop=0");
    expect((await request(other)).status).toBe(404);
    expect((await request('zz')).status).toBe(404);
  });
  test('partial single-line capture retains completed steps, not the final clipped instruction',async()=>{
    seed(first,lines.slice(0,-1).join(' ')+' 7. Finish the evalu…');
    const out=await (await request()).json() as FeedSourceDetailResponse;
    expect(out.sources[0].status).toBe('partial');expect(out.sources[0].steps).toHaveLength(6);
    expect(out.sources[0].stepsTruncated).toBe(true);expect(out.sources[0].text).toEndWith('evalu…');
  });
  test('withholds source secrets, injected markup, and raw gambling content on eligible cluster',async()=>{
    seed();
    for(const text of ['API key: synthetic-test-token-do-not-use', '<script>exampleMarkup()</script>', 'Join our betting casino','Recovery phrase is SYNTHETIC PLACEHOLDER ONLY', 'pri\u200bvate key is FAKE-FOR-TEST-ONLY', 'API\u0000 key = DEMO-ONLY','Authorization: Bearer DEMO-ONLY']){
      t.sqlite.query('UPDATE posts SET text=?').run(text);
      const res=await request();expect(res.status).toBe(200);
      const record=(await res.json() as FeedSourceDetailResponse).sources[0];
      expect(record.status).toBe('unavailable');expect(record.text).toBeUndefined();
    }
  });
  test('never emits split UTF-8 tails and withholds an unscannably large capture',async()=>{
    seed(first,'🙂'.repeat(2200));const r=await request();
    const evidence=(await r.json() as FeedSourceDetailResponse).sources[0];
    expect(evidence.status).toBe('partial');expect(evidence.text).not.toContain('�');
    expect(new TextEncoder().encode(evidence.text).length).toBeLessThanOrEqual(8192);
    t.sqlite.query('UPDATE posts SET text=?').run('z'.repeat(32769));
    expect((await (await request()).json() as FeedSourceDetailResponse).sources[0].status).toBe('unavailable');
  });
  test('registered public feed permalinks support article parameters but never publish signed query values',async()=>{
    seed();
    t.sqlite.exec("UPDATE sources SET platform='feed',handle='airdroptracker_rss';UPDATE posts SET post_url='https://www.airdroptracker.io/megaeth-guide?id=12#article'");
    const get=async()=>(await (await request()).json() as FeedSourceDetailResponse).sources;
    const refs=await get();expect(refs).toHaveLength(1);expect(refs[0].text).toBe(raw);
    for(const q of ['id=Bearer%20synthetic.placeholder','slug=eyJfake.scope.fake','ref=opaque-bearer-fixture','id=1&id=2']) {
      t.sqlite.query('UPDATE posts SET post_url=?').run('https://www.airdroptracker.io/megaeth-guide?'+q);
      expect(await get()).toEqual([]);
    }
    for(const unsafe of ['https://www.airdroptracker.io/private/fixture-only-bearer','https://www.airdroptracker.io/fixtureOnlyOpaqueValue1234567890', 'https://www.airdroptracker.io/private/../megaeth-guide','https://wrong.example/megaeth-guide']) {
      t.sqlite.query('UPDATE posts SET post_url=?').run(unsafe);expect(await get()).toEqual([]);
    }
    t.sqlite.exec("UPDATE sources SET handle='definvestor_substack';UPDATE posts SET post_url='https://www.thedefinvestor.com/p/top-airdrops'");
    expect((await get())[0].text).toBe(raw);
    // Other configured drops publishers: observed RSS/Galxe fixture routes,
    // plus a representative article on the registered second Substack origin.
    for(const [handle,url] of [
      ['airdrops_io_rss','https://airdrops.io/ondo-perps'],
      ['threading_substack','https://threadingontheedge.substack.com/p/top-airdrops'],
      ['galxe_trending','https://app.galxe.com/quest/Overlayer/GCAfktZwyH'],
    ]){
      t.sqlite.query('UPDATE sources SET handle=?').run(handle);
      t.sqlite.query('UPDATE posts SET post_url=?').run(url);
      expect((await get())[0]?.text).toBe(raw);
    }
    t.sqlite.exec("UPDATE sources SET handle='airdropalert_calendar';UPDATE posts SET post_url='https://airdropalert.com/?aa_calendar_event=river-season-7-ends'");
    expect((await get())[0].text).toBe(raw);
    for(const url of ['https://airdropalert.com/calendar/treehouse-s2-claim/', 'https://airdropalert.com/calendar/nado', 'https://airdropalert.com/?aa_calendar_event=fresh']){
      t.sqlite.query('UPDATE posts SET post_url=?').run(url);expect((await get())[0]?.text).toBe(raw);
    }
    for(const url of ['https://airdropalert.com/calendar/treehouse/extra','https://other.example/calendar/treehouse','https://airdropalert.com/other/treehouse','https://airdropalert.com/calendar/fixtureOnlyOpaqueValue']){
      t.sqlite.query('UPDATE posts SET post_url=?').run(url);expect(await get()).toEqual([]);
    }
    t.sqlite.exec("UPDATE posts SET post_url='https://news.example/item?signature=synthetic-not-a-token'");
    expect(await get()).toEqual([]);
  });
  test('the citation is not an action link when applying captured-source policy',async()=>{
    seed(first,'Happy New Year to our community!');
    t.sqlite.exec("UPDATE posts SET urls='[\"https://t.me/s/publicchan/11\"]'");
    const rec=(await (await request()).json() as FeedSourceDetailResponse).sources[0];
    expect(rec.status).toBe('unavailable');expect(rec.reason).toBe('source-policy');
  });
  test('aggregate scan budget yields explicit unavailability instead of classifying an unchecked prefix',async()=>{
    // 32 KiB is the per-source ceiling. Three 20,000-byte bodies plus URL metadata
    // fit the separate 64 KiB item budget; a fourth crosses it.
    for(let i=0;i<5;i++) seed(first,'Bounded capture '+('a'.repeat(20000)), 'publicchan'+i,31+i,1798790000000-i);
    const out=await (await request()).json() as FeedSourceDetailResponse;
    expect(out.sources).toHaveLength(5);
    expect(out.sources.slice(0,3).every(s=>s.status==='partial' && s.text?.length===8192)).toBe(true);
    expect(out.sources.slice(3).every(s=>s.status==='unavailable' && s.reason==='scan-budget-limit' && !s.text)).toBe(true);
  });
  test('hidden public-policy cluster or display-only evidence never leaks raw',async()=>{
    seed();t.sqlite.exec("UPDATE clusters SET domain='polymarket.com'");
    expect((await request()).status).toBe(404);
  });
  test('marked roundups and duplicate post identities are withheld, bounded without silent clipping',async()=>{
    seed();t.sqlite.exec('UPDATE posts SET is_roundup=1');
    const get=async()=>(await (await request()).json() as FeedSourceDetailResponse).sources[0];
    expect((await get()).text).toBeUndefined();
    t.sqlite.exec('UPDATE posts SET is_roundup=0');
    t.sqlite.query('UPDATE posts SET text=?').run('a'.repeat(8250));
    const cut=await get();expect(cut.status).toBe('partial');expect(cut.text!.length).toBeLessThanOrEqual(8192);
    t.sqlite.exec("INSERT INTO posts SELECT 'duplicate',source_id,post_url,posted_at,'PRIVATE MARKER',urls,forwarded_from,cluster_id,created_at,is_roundup FROM posts LIMIT 1");
    const dup=await get();expect(dup.status).toBe('unavailable');expect(dup.text).toBeUndefined();expect(dup.steps).toEqual([]);
  });
});
