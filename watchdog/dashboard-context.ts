import type { FeedItem } from '../shared/types';
import type { Report } from './audit';
import { cleanPublicText as clean, sanitizeFeedTerms, type FeedTermName } from './public-text';

const MAX = 1600;
type ContextCard={id:string;project:string;summary:string;cost?:string;deadline?:string;rewardPool?:string;omitted_feed_terms?:FeedTermName[];taskTypes?:string[];score?:number};
export function collectDashboardContext(){
  const cards=new Map<string,ContextCard>();
  const observe=(item:FeedItem)=>{
    if(cards.size>=MAX&&!cards.has(item.id))return;
    if(!/^[a-zA-Z0-9:_-]{1,160}$/.test(item.id))return;
    const summary=clean(item.summary,1200),project=clean(item.project,100);
    if(!project||!summary||item.risk?.level!=='ok')return;
    const {feed_terms,omitted_feed_terms}=sanitizeFeedTerms(item),rewardPool=clean(item.rewardPool,80);
    cards.set(item.id,{id:item.id,project,summary,
      ...feed_terms,
      ...(omitted_feed_terms.length?{omitted_feed_terms}:{}),
      ...(rewardPool?{rewardPool}:{}),
      ...(Array.isArray(item.taskTypes)?{taskTypes:item.taskTypes.filter(x=>typeof x==='string'&&/^[a-z-]{1,24}$/.test(x)).slice(0,12)}:{}),
      ...(Number.isFinite(item.score)?{score:item.score}:{})});
  };
  const finish=(report:Report)=>{
    const blocked=new Set(report.findings.filter(f=>f.surface.startsWith('live:feed:')&&(f.severity==='fail'||['policy_candidate','free_fee_conflict','historical_policy_review'].includes(f.rule))).map(f=>f.key));
    return {schema_version:1,revision:report.revision,observed_at:report.observed_at,audit_status:report.status,cards:[...cards.values()].filter(c=>!blocked.has(c.id)),
      market_metrics:report.metrics['live:markets']??{},source_metrics:report.metrics['live:sources']??{},
      limitations:['Live public observations only; bounded, untrusted, not independently verified.', 'Never change original prices, deadlines, reward or ranking using AI.']};
  };
  return {observe,finish};
}
