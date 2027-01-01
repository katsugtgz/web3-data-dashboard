import { expect, test } from 'bun:test';
import type { FeedItem, FeedSourceRef } from '../shared/types';
import mmix from './fixtures/mmix-2027-01-01.json';
import redseal from './fixtures/redseal-2027-01-01.json';
import { collectCrossSortMaterial, inspectCardFidelity, orderedStepCount } from './card-quality';

// Actual public fallback observation from revision 8f27d17, not original Telegram text.
const observed = mmix as FeedItem;
const now = 1798804250000;
const ref: FeedSourceRef = { platform:'telegram', handle:'fixture', postUrl:'https://t.me/fixture/42', postedAt:now };
const steps = ['Open Website','Connect your X','Follow Twitter','Retweet Tweet post','Complete the Survey','Submit BSC Address','Complete the points evaluation'];
const sourceText = steps.map((s,i)=>`${i+1}. ${s}`).join('\n');
const item = (overrides:Partial<FeedItem>={}):FeedItem => ({...observed,id:'fixture',summary:'Join this testnet.',sources:[ref],sourceCount:1,steps:steps.slice(0,4),...overrides});
const sourceDetails = (overrides:Record<string,unknown>={}) => ({schemaVersion:1,id:'fixture',scope:'displayed-public-references',sources:[{...ref,status:'captured',text:sourceText,steps:steps.slice(0,4),stepsTruncated:false,...overrides}]});

test('MMIX visible count is a lower bound; legacy cannot prove original source completeness',()=>{
  const r=inspectCardFidelity(observed);
  expect(r.visibleOrderedSteps).toBe(7);
  expect(r.extractedSteps).toBe(4);
  expect(r.sourceCoverage).toBe('unknown');
  expect(r.summaryTailEllipsis).toBe(true);
  expect(r.issues).toContain('summary_ordered_step_gap');
  expect(r.issues).toContain('summary_tail_ellipsis');
  expect(r.issues).not.toContain('captured_ordered_step_gap');
});
test('four-step saturation alone and arbitrary numbers are not loss findings',()=>{
  expect(inspectCardFidelity(item()).issues).toEqual([]);
  expect(inspectCardFidelity(item()).fourStepRows).toBe(true);
  for(const t of [
    'Release 1. Mainnet 2. Protocol 3. Roadmap',
    'Open 1.5 ETH and submit 2.4 tokens',
    '1. Open link 3. Connect wallet 4. Register',
    '1. Open link 1. Connect wallet 2. Register',
    '1. Open link 2. Decentralized architecture 3. Register',
    '3. Open Website 4. Connect your X 5. Follow Twitter',
  ])expect(orderedStepCount(t)).toBeNull();
  expect(orderedStepCount(sourceText)).toBe(7);
  expect(orderedStepCount('1. 🔥 Open Website\n2. ✅ Connect your X')).toBe(2);
  expect(orderedStepCount(steps.map((s,i)=>`${i+1}. ${s}`).join(' '))).toBe(7);
});
test('exact captured per-source mismatch can be counted, never claims canonical truth or changes cluster',()=>{
  const r=inspectCardFidelity(item(),sourceDetails());
  expect(r.sourceCoverage).toBe('captured_displayed_refs');
  expect(r.issues).toContain('captured_ordered_step_gap');
  expect(r.sourceCounts).toEqual([expect.objectContaining({ordered_steps:7,extracted_steps:4,steps_truncated:false})]);
  expect(JSON.stringify(r)).not.toContain(ref.postUrl);
  expect(JSON.stringify(r)).not.toContain('Complete the points evaluation');
  const ok=inspectCardFidelity(item(),sourceDetails({steps}));
  expect(ok.issues).toEqual([]);
  expect(ok.sourceCounts[0]?.extracted_steps).toBe(7);
});
test('partial, unavailable, nonmatching and legacy never assert exact captured step counts',()=>{
  const partial=inspectCardFidelity(item(),sourceDetails({status:'partial',stepsTruncated:true}));
  expect(partial.sourceCoverage).toBe('partial');
  expect(partial.issues).toContain('source_details_incomplete');
  expect(partial.issues).toContain('source_steps_truncated');
  expect(partial.issues).not.toContain('captured_ordered_step_gap');
  expect(partial.sourceCounts[0]?.ordered_steps).toBeNull();
  const unavailable=inspectCardFidelity(item(),sourceDetails({status:'unavailable',steps:[],text:undefined}));
  expect(unavailable.sourceCoverage).toBe('unavailable');
  expect(unavailable.sourceCounts).toEqual([]);
  expect(unavailable.issues).not.toContain('captured_ordered_step_gap');
  const mismatch=inspectCardFidelity(item(),sourceDetails({postedAt:now+1}));
  expect(mismatch.sourceCoverage).toBe('unknown');
  expect(mismatch.issues).toContain('source_details_incomplete');
});
test('identical overlap ignores ranking and cosmetic text/array order in either arrival order',()=>{
  const a=item({score:1, chains:['BNB','Ethereum'],summary:'Join   this testnet.',risk:{level:'ok',reasons:['a','b']},links:[{url:'https://a.example',known:false},{url:'https://b.example',known:true}]});
  const b={...a,score:0.1,chains:[...a.chains].reverse(),summary:'Join this testnet.',risk:{level:'ok' as const,reasons:['b','a']},links:[...a.links].reverse()};
  for(const mode of ['score','new'] as const){
    const c=collectCrossSortMaterial();c.observe(mode,a);c.observe(mode==='score'?'new':'score',b);
    expect(c.finish()).toMatchObject({overlap:1,conflicts:[],agree:1,scoreOnly:0,newOnly:0});
  }
});
test('same-ID material conflicts are deterministic across observation order and no absent counterpart is called agreement',()=>{
  const a=item({cost:'Free',deadline:'Jan 2',rewardPool:'$100',steps:['Open Website']});
  const b={...a,cost:'Required deposit $5',deadline:'Jan 3',steps:['Connect Wallet'],risk:{level:'warn' as const,reasons:['fee']}};
  const left=collectCrossSortMaterial();left.observe('score',a);left.observe('new',b);left.observe('score',item({id:'only-score'}));
  const right=collectCrossSortMaterial();right.observe('new',b);right.observe('score',item({id:'only-score'}));right.observe('score',a);
  expect(left.finish()).toEqual(right.finish());
  const result=left.finish();
  expect(result).toMatchObject({overlap:1,agree:0,scoreOnly:1,newOnly:0,conflicts:[{id:'fixture',fields:['cost','deadline','risk','steps']}]});
  expect(JSON.stringify(result)).not.toContain('Required deposit $5');
});

test('truncated structured steps and material term labels are counted as review signals, not proof of original loss',()=>{
  const r=inspectCardFidelity(item({steps:['Open Website…','Connect your X'],cost:'Free if qualified…',deadline:'Jan 2',rewardPool:'$100…'}));
  expect(r.stepTailEllipsisCount).toBe(1);expect(r.termTailEllipsis).toEqual(['cost','rewardPool']);
  expect(r.issues).toEqual(['step_tail_ellipsis','term_tail_ellipsis']);
});

test('RedSeal explicit fifth action is distinct from its trailing evaluation label',()=>{
  const r=inspectCardFidelity(redseal as FeedItem);
  expect(r.visibleOrderedSteps).toBe(5);
  expect(r.extractedSteps).toBe(4);
  expect(r.issues).toEqual(['summary_ordered_step_gap']);
});

test('a claimed complete detail response whose text ends in ellipsis is still partial evidence',()=>{
  const r=inspectCardFidelity(item(),sourceDetails({text:sourceText+'…',status:'captured',stepsTruncated:false}));
  expect(r.sourceCoverage).toBe('partial');
  expect(r.issues).toContain('source_text_tail_ellipsis');
  expect(r.issues).toContain('source_details_incomplete');
  expect(r.issues).not.toContain('captured_ordered_step_gap');
  expect(r.sourceCounts[0]?.ordered_steps).toBeNull();
});
test('ordered gap checks recognize source-detail parser action verbs but not descriptive headings',()=>{
  expect(orderedStepCount('1. Stake test tokens\n2. Confirm the amount\n3. Continue')).toBe(3);
  expect(orderedStepCount('1. Delegate tokens\n2. Restake the rewards\n3. Copy the identifier')).toBe(3);
  expect(orderedStepCount('1. Koneksikan akun\n2. Konfirmasi pilihan\n3. Pilih jaringan')).toBe(3);
  expect(orderedStepCount('1. Stake is a protocol concept\n2. Confirm your network\n3. Submit the form')).toBeNull();
});
