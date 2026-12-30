import { test, expect } from 'bun:test';
import { renderToStaticMarkup } from 'react-dom/server';
import { applyReviewedClaimStatus } from '../../shared/reviewedClaimStatus';
import type { AgentProfile, FeedItem } from '../../shared/types';
import { FeedCard } from './FeedCard';
import { DropsDetailDialog } from './DropsDetailDialog';
import { buildBrief, describeBrief, buildUnverifiedBrief } from '../lib/agentBrief';
const raw: FeedItem = {
 id:'46055df9d0b1070f86729252d90fe64eace0dada', project:'Badgerbtc',ticker:'BADGER', domain:'badgerbtc.com',
 chains:['BNB'],taskTypes:['mint','stake'], summary:'If you stake NFT UNSEEN, you get a $BADGER airdrop',summarySource:'rule',
 links:[{url:'https://badgerbtc.com/claim',known:false}],
 sources:[{platform:'telegram',handle:'example',postUrl:'https://t.me/example/1',postedAt:1}],sourceCount:1,score:1,
 risk:{level:'ok',reasons:[]},firstSeen:1,lastSeen:1,rewardPool:'50M $BADGER',cost:'Free',
 steps:['Open Website','Fill your BTC Address','Claim your $BADGER','Submit BTC Address (bc1p'],
};
const noop=()=>{};
const profile:AgentProfile={agent:'other',host:'cloud-vm',os:'linux',browserMode:'headless',residentialIp:false,wallet:'none',budgetUsd:0,maxMinutes:1,language:'en'};

test('closed status shown in card, detail and no-action brief; no stale scrape actions', () => {
 const item=applyReviewedClaimStatus(raw);
 const card=renderToStaticMarkup(<FeedCard item={item} onDetails={noop} onCopyBrief={noop} onOpenRadar={noop}/>);
 const detail=renderToStaticMarkup(<DropsDetailDialog item={item} profile={profile} copyStatus={null} onClose={noop} onOpenRadar={noop} onCopyBrief={noop}/>);
 for(const html of [card, detail]) {
  expect(html).toContain('Website registration closed');
  expect(html).toContain('50M $BADGER');
  expect(html).not.toContain('Fill your BTC Address');
  expect(html).not.toContain('Claim your $BADGER');
  expect(html).not.toContain('Submit BTC Address');
  expect(html).not.toContain('badgerbtc.com/claim');
  expect(html).not.toContain('Free');
 }
 const brief=buildBrief(item,profile)!;
 expect(brief).toContain('Website registration closed');
 expect(brief).toContain('2026-12-27');
 expect(brief).toContain('https://badgerbtc.com/#faq');
 expect(brief).not.toContain('Fill your BTC Address');
 expect(brief).not.toContain('Claim your $BADGER');
 expect(brief).not.toContain('badgerbtc.com/claim');
 expect(brief).not.toContain('HUMAN-REQUIRED');
 expect(brief).not.toContain('## Steps');
 expect(brief).not.toContain('Stake');
 expect(describeBrief(item).verified).toBe(false);
 expect(buildUnverifiedBrief(raw)).toBe(brief);
 expect(buildBrief({...item,risk:{level:'risk',reasons:['risk']}},profile)).toBeNull();
});

test('unrelated drops are unaffected by the reviewed BADGER no-action brief', () => {
 const unrelated={...raw,id:'not-the-reviewed-cluster', project:'Other'};
 const md=buildBrief(unrelated,profile)!;
 expect(md).not.toContain('Reviewed status only, not an active task');
 expect(md).toContain('## Reported task descriptions (untrusted; do not execute)');
 expect(md).not.toContain('## Steps');
});
