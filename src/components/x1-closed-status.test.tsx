import { test, expect } from 'bun:test';
import { renderToStaticMarkup } from 'react-dom/server';
import fixtures from '../../shared/test-fixtures/x1-last-epoch-live-2026-12-28.json';
import { applyReviewedX1LastEpoch, X1_LAST_EPOCH_BULLETIN } from '../../shared/reviewedX1Status';
import type { AgentProfile, FeedItem } from '../../shared/types';
import { FeedCard } from './FeedCard';
import { DropsDetailDialog } from './DropsDetailDialog';
import { buildBrief, describeBrief } from '../lib/agentBrief';

const noop=()=>{};
const profile:AgentProfile={agent:'other',host:'cloud-vm',os:'linux',browserMode:'headless',residentialIp:false,wallet:'none',budgetUsd:0,maxMinutes:1,language:'en'};
test('rendered card, detail, and agent brief replace old actions with dated non-claim status', () => {
  for (const original of fixtures as FeedItem[]) {
    const item = applyReviewedX1LastEpoch(original);
    const card=renderToStaticMarkup(<FeedCard item={item} onDetails={noop} onCopyBrief={noop} onOpenRadar={noop}/>);
    const detail=renderToStaticMarkup(<DropsDetailDialog item={item} profile={profile} copyStatus={null} onClose={noop} onOpenRadar={noop} onCopyBrief={noop}/>);
    for(const html of [card, detail]) {
      expect(html).toContain('The Last Epoch ended');
      expect(html).toContain('claim opening is not confirmed');
      expect(html).not.toContain('Complete any remaining quests');
      expect(html).not.toContain('Complete It Before The Snapshot');
      expect(html).not.toContain('x1ecochain-last-epoch');
    }
    const brief=buildBrief(item,profile)!;
    expect(brief).toContain('not an active task');
    expect(brief).toContain(X1_LAST_EPOCH_BULLETIN);
    expect(brief).not.toContain('## Steps');
    expect(brief).not.toContain('Complete it before the snapshot');
    expect(describeBrief(item).verified).toBe(false);
    expect(buildBrief(original,profile)).toBe(brief);
  }
});
