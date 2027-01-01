import { expect,test } from 'bun:test';
import { collectDashboardContext } from './dashboard-context';
import type { Report } from './audit';
import type { FeedItem } from '../shared/types';
const report=(findings:Report['findings']=[])=>({schema_version:1,revision:'test',observed_at:'2027-01-01T00:00:00.000Z',mode:'read_only',status:'review',findings,checks:[],metrics:{},limitations:[]}) as Report;
const item=(id:string,summary:string,risk='ok')=>({id,project:'Fixture',summary,risk:{level:risk,reasons:[]},score:1,taskTypes:['testnet']}) as unknown as FeedItem;
test('context dedupes observed IDs, strips URLs/obvious credentials and blocks policy findings',()=>{
  const c=collectDashboardContext();c.observe(item('a','Join https://example.test/test. API key: fake-token'));c.observe(item('a','Join https://example.test/test. API key: fake-token'));c.observe(item('b','Gacha raffle'));c.observe(item('c','Risky','risk'));
  const result=c.finish(report([{rule:'policy_candidate',severity:'review',surface:'live:feed:score',key:'b',fingerprint:'fixture',evidence:{}}]));
  expect(result.cards.map(x=>x.id)).toEqual(['a']);expect(result.cards[0]?.summary).not.toContain('https://');expect(result.cards[0]?.summary).not.toContain('fake-token');
});
