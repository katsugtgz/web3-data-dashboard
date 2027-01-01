import { expect, test } from 'bun:test';
import { nonOpportunityReason, isPublicDropNoise } from '../../shared/dropNoise';
import { publicDropItems } from '../../shared/publicDrops';
import { selectFeedOutput } from '../../scripts/snapshot.mts';
import { parseDropPost } from '../src/normalize/parse';
import type { FeedItem } from '../../shared/types';
import captured from './fixtures/relevance-2027-01-01.json';

const rows = captured as FeedItem[];
const rejected = new Map([
  ['0f5cc8f28ee2867b17cf1a720daeb6a1a206a465','greeting-only'],
  ['227cf1ee7199e5f2cffbee4cfbf663f817a683d2','consumer-ai-promo'],
  ['c11b03c27408e3f5d086d3e53dc5e859d51f612d','participation-parody'],
  ['59e1416279cfe82dfa4e02844b0e239f870f6fca','greeting-only'],
  ['cdbfbc68600529a086c93d7322b650ed720b264a','consumer-ai-promo'],
]);
const emptyStub = '51e2a2037c3d5afa4f1b98d928c360e88b42aa62';
const stubs = new Set([emptyStub,'4a7e6b8a72e037566fa5a781a8c36cafe8735fa1']);
const good = rows.filter(r=>!rejected.has(r.id)&&!stubs.has(r.id));

for (const [id, reason] of rejected) test('captured published record: '+id, ()=>{
  const row=rows.find(r=>r.id===id)!;
  const urls=row.links.map(l=>l.url);
  expect(nonOpportunityReason(row.summary,urls)).toBe(reason);
  expect(parseDropPost(row.summary,urls).isRelevantDrop).toBe(false);
  expect(isPublicDropNoise(row)).toBe(true);
  expect(publicDropItems([row])).toEqual([]);
});

const otherObserved: ReadonlyArray<readonly [string,string,string[],string]> = [
  ['61891c41196b92aed286b1f19f77a1a371e5935b',
    'GET $200 FREE DEVIN CLOUD CREDITS! Exclusively for ChatGPT Plus users! Claim $200 worth of free Devin Cloud credits by following these simple steps: 1. Visit 2. Sign up for a Devin account. 3. Connect your ChatGPT Plus account. 4. Connect your GitHub account. 5. Follow the activation process.',
    ['https://app.devin.ai/'],'consumer-ai-promo'],
  ['0f5cc8f28ee2867b17cf1a720daeb6a1a206a465',
    "Happy New Year to our crypto family all around the world! 🌍 May 2027 bring you good health, happiness, massive airdrops and bags that absolutely explode (in the right direction). 🚀 Here's to more wins, fewer rugs and a legendary 2027! 🥂",
    [],'greeting-only'],
  ['193789500eb31a1d75c548192da44fc65593d629',
    'Website Resmi: 1. Kemenhut — 2. Kemendikti Saintek — 3. Kemenkes — 4. Kemendikdasmen — 5. Kemenag — 6. BPKP — 7. Badan Gizi Nasional (BGN) — 8. Kementerian Koperasi — 9. Kemenkum — 10. KemenHAM — 11. Kemenimipas — 12. Mahkamah Agung — 13. Kejaksaan — 14. BPS — 15. Bappenas — 16. Kementan — 17. KKP — 18. Badan Pangan…',
    ['https://bsu.kemnaker.go.id/'],'government-directory'],
  ['962ef0bfbd638b07bb29fb95d75729ef4f87bd20',
    'Shaf FCFS Shaf Depan Jumatan 💵 Reward : Pahala For Muslim 🤝 Register : Masjid Mandi, Wudhu, sholat & Claim your Nasi Bungkus',
    [],'participation-parody'],
];
for(const [id,text,urls,reason] of otherObserved)test('additional observed normalized summary: '+id,()=>{
  expect(nonOpportunityReason(text,urls)).toBe(reason);
  expect(parseDropPost(text,urls).isRelevantDrop).toBe(false);
});
test('exact normalized empty stub is suppressed without hiding a meaningful source',()=>{
  const stub=rows.find(r=>r.id===emptyStub)!;
  expect(isPublicDropNoise(stub)).toBe(true);
  expect(isPublicDropNoise({...stub,summary:'Post from @AirdropJacks: other',steps:['Claim testnet tokens']})).toBe(false);
  expect(isPublicDropNoise({...stub,summary:'Post from @AirdropJacks: other',links:[{url:'https://project.example/faucet',known:false}]})).toBe(false);
  expect(isPublicDropNoise({...stub,summary:'Post from @AirdropJacks: other',domain:'project.example'})).toBe(false);
});
test('public projection preserves exact Qubera/RedSeal fixtures and immutable input', async()=>{
  const initial=JSON.stringify(rows);
  expect(publicDropItems(rows)).toEqual(good);
  const snapshot={generatedAt:1798804250000,items:rows};
  expect((await selectFeedOutput(snapshot,0,async()=>snapshot)).items).toEqual(good);
  expect(JSON.stringify(rows)).toBe(initial);
});
const positive: ReadonlyArray<readonly [string,string[]]> = [
  ['Happy New Year! Our public testnet faucet is open; claim test tokens now.', ['https://project.example/faucet']],
  ['Happy New Year, builders. Join the public beta waitlist for our onchain automation app on Base.', ['https://project.example/waitlist']],
  ['Get $100 free coding AI model credits for ERC-4337 builders who join the testnet and request test tokens.', ['https://project.example/testnet']],
  ['Earn software credits by completing onboarding quests on Base and earning protocol points.', ['https://project.example/quests']],
  ['Claim free credits for the AI assistant. Eligible students can activate the student offer.', ['https://example.org/education']],
  ['AIRDROP RESEARCH PROJECT RESULTS BY WINGFO KRATON: project links below.', ['https://t.me/infomindao/42167','https://t.me/infomindao/42168']],
  ['Website Resmi: Kemenhut and Kemenkes publish an onchain pilot. Join the testnet and claim test tokens.', ['https://project.example/faucet']],
  ['Jumatan community launches a public testnet; request tokens from the faucet.', ['https://project.example/faucet']],
];
for (const [text,urls] of positive)test('preserve scoped control: '+text,()=>{
  expect(nonOpportunityReason(text,urls)).toBeNull();
});

for (const mode of ['fresh stored','cold render']) test(mode+' D1 read projection excludes audited noise without deleting records',async()=>{
  const {createTestD1}=await import('./helpers');
  const {default:worker}=await import('../src/index');
  const {db,sqlite}=createTestD1();
  const now=Date.now();
  try{
    for(const r of rows){
      // Keep immutable source fixture assertions above; relative timestamps here
      // prevent the feed retention filter from expiring the test on a later date.
      const it:FeedItem={...r,firstSeen:now-2_000,lastSeen:now-1_000,
        sources:r.sources.map(s=>({...s,postedAt:now-1_000}))};
      sqlite.query(`INSERT INTO clusters (id,project,ticker,domain,chains,task_types,summary,summary_source,risk_level,risk_reasons,score,source_count,first_seen,last_seen,is_drop,steps)
        VALUES(?,?,?,?,?,?,?,'rule',?,?,?,?,?,?,1,?)`)
        .run(it.id,it.project,it.ticker??null,it.domain??null,JSON.stringify(it.chains),JSON.stringify(it.taskTypes),it.summary,it.risk.level,JSON.stringify(it.risk.reasons),it.score,it.sourceCount,it.firstSeen,it.lastSeen,it.steps?JSON.stringify(it.steps):null);
      for(const [index,src] of it.sources.entries()){
        const sid=src.platform+':'+src.handle;
        sqlite.query("INSERT OR IGNORE INTO sources(id,platform,handle,lang,trust,enabled) VALUES(?,?,?,'en',.8,1)").run(sid,src.platform,src.handle);
        sqlite.query("INSERT INTO posts (id,source_id,cluster_id,post_url,posted_at,text,urls,created_at) VALUES (?,?,?,?,?,?,?,?)")
          .run(it.id+':'+index,sid,it.id,src.postUrl,src.postedAt,it.summary,JSON.stringify(it.links.map(l=>l.url)),src.postedAt);
      }
      if(mode==='fresh stored')sqlite.query("UPDATE feed_items SET rev='known-rev',item=? WHERE cluster_id=?").run(JSON.stringify(it),it.id);
    }
    for(const sort of ['new','score'])for(const risk of ['include','exclude']){
      const res=await worker.fetch(new Request(`https://radar.test/feed.json?sort=${sort}&risk=${risk}`),{DB:db,CF_VERSION_METADATA:{id:'known-rev'}},{waitUntil(){}} as unknown as ExecutionContext);
      expect(res.status).toBe(200);
      expect((await res.json() as {items:FeedItem[]}).items.map(i=>i.id).sort()).toEqual(good.map(i=>i.id).sort());
    }
    expect((sqlite.query('SELECT COUNT(*) as n FROM clusters').get() as {n:number}).n).toBe(rows.length);
  } finally {sqlite.close();}
});

test('truncated greeting cannot establish absence of an actionable tail',()=>{
  expect(nonOpportunityReason('Happy New Year! Our next announcement…', [], ['Check the announcement'])).toBeNull();
  expect(nonOpportunityReason('Happy New Year, everyone...', [])).toBeNull();
});
