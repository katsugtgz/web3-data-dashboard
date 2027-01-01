import { expect,test } from 'bun:test';
import { collectDashboardContext } from './dashboard-context';
import type { Report } from './audit';
import type { FeedItem } from '../shared/types';
const report=(findings:Report['findings']=[])=>({schema_version:1,revision:'test',observed_at:'2027-01-01T00:00:00.000Z',mode:'read_only',status:'review',findings,checks:[],metrics:{},limitations:[]}) as Report;
const item=(id:string,summary:string,risk='ok')=>({id,project:'Fixture',summary,risk:{level:risk,reasons:[]},score:1,taskTypes:['testnet']}) as unknown as FeedItem;
test('context dedupes observed IDs, omits URLs/obvious credentials and blocks policy findings',()=>{
  const c=collectDashboardContext();c.observe(item('a','Join the free testnet.'));c.observe(item('a','Join the free testnet.'));c.observe(item('unsafe','Join https://example.test/test. API key: fake-token'));c.observe(item('b','Gacha raffle'));c.observe(item('c','Risky','risk'));
  const result=c.finish(report([{rule:'policy_candidate',severity:'review',surface:'live:feed:score',key:'b',fingerprint:'fixture',evidence:{}}]));
  expect(result.cards.map(x=>x.id)).toEqual(['a']);expect(result.cards[0]?.summary).not.toContain('https://');expect(result.cards[0]?.summary).not.toContain('fake-token');
});

test('uploaded context rejects rather than retains sensitive data in public source strings',()=>{
 const c=collectDashboardContext();
 c.observe(item('safe','Join the free testnet.'));
 for(const [i,summary] of ['Bearer fake_token_fixture_secret','API token fake_token_fixture_secret',
  'Contact fixture@example.invalid','Private key 0x'+'f'.repeat(64),'Coupon ghp_'+'a'.repeat(32),
  'Seed phrase example only','Open https://example.test/?token=synthetic','Referral code SAMPLE'].entries())
   c.observe(item('risky:'+i,summary));
 const r=c.finish(report());
 expect(r.cards.map(x=>x.id)).toEqual(['safe']);
});

test('context carries safe names of omitted provided cost/deadline fields, never rejected raw values',()=>{
 const c=collectDashboardContext();
 c.observe({...item('both','Register for access.'),cost:'API token example',deadline:'https://example.test/deadline'});
 c.observe({...item('one','Join the testnet.'),cost:'Free',deadline:'https://example.test/deadline'});
 c.observe(item('absent','Learn more.'));
 const r=c.finish(report());
 expect(r.cards[0]).toMatchObject({omitted_feed_terms:['cost','deadline']});
 expect(r.cards[1]).toMatchObject({cost:'Free',omitted_feed_terms:['deadline']});
 expect(r.cards[2]).not.toHaveProperty('omitted_feed_terms');
 expect(JSON.stringify(r)).not.toContain('API token example');
 expect(JSON.stringify(r)).not.toContain('https://example.test');
});

test('context does not silently choose the last conflicting same-id observation',()=>{
 for(const inverted of [false,true]){
   const c=collectDashboardContext();
   const a={...item('a','Join the free testnet.'),cost:'Free',score:0.9};
   const b={...a,cost:'Required deposit $5',score:0.1};
   c.observe(inverted?a:b);c.observe(inverted?b:a);
   c.observe(item('b','Separate free testnet.'));
   expect(c.finish(report()).cards.map(x=>x.id)).toEqual(['b']);
 }
});
