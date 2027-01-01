import type { FeedItem } from '../shared/types';
import type { Report } from './audit';
import { cleanPublicText as clean, sanitizeFeedTerms, type FeedTermName } from './public-text';

const MAX = 1600;
type ContextCard={id:string;project:string;summary:string;cost?:string;deadline?:string;rewardPool?:string;omitted_feed_terms?:FeedTermName[];taskTypes?:string[];score?:number};
export function collectDashboardContext(){
  const cards=new Map<string,ContextCard>();
  // Never silently choose one conflicting context row, including an unusable
  // variant. Score is ranking metadata, not material editorial evidence.
  const signatures=new Map<string,string|null>(),conflicts=new Set<string>();
  const remember=(id:string,signature:string|null)=>{
    if(signatures.has(id)&&signatures.get(id)!==signature)conflicts.add(id);
    else signatures.set(id,signature);
  };
  const observe=(item:FeedItem)=>{
    if(signatures.size>=MAX&&!signatures.has(item.id))return;
    if(!/^[a-zA-Z0-9:_-]{1,160}$/.test(item.id))return;
    const summary=clean(item.summary,1200),project=clean(item.project,100);
    if(!project||!summary||item.risk?.level!=='ok'){remember(item.id,null);return;}
    const {feed_terms,omitted_feed_terms}=sanitizeFeedTerms(item),rewardPool=clean(item.rewardPool,80);
    const row:ContextCard={id:item.id,project,summary,
      ...feed_terms,
      ...(omitted_feed_terms.length?{omitted_feed_terms}:{}),
      ...(rewardPool?{rewardPool}:{}),
      ...(Array.isArray(item.taskTypes)?{taskTypes:item.taskTypes.filter(x=>typeof x==='string'&&/^[a-z-]{1,24}$/.test(x)).slice(0,12)}:{}),
      ...(Number.isFinite(item.score)?{score:item.score}:{})};
    const {score:_,taskTypes,...terms}=row;
    remember(item.id,JSON.stringify({...terms,taskTypes:taskTypes?[...new Set(taskTypes)].sort():undefined}));
    if(!cards.has(item.id))cards.set(item.id,row);
  };
  const finish=(report:Report)=>{
    const blocked=new Set(report.findings.filter(f=>f.surface.startsWith('live:feed:')&&(f.severity==='fail'||['policy_candidate','free_fee_conflict','historical_policy_review','cross_sort_material_conflict','feed_fidelity_review','public_drop_noise_candidate'].includes(f.rule))).map(f=>f.key));
    return {schema_version:1,revision:report.revision,observed_at:report.observed_at,audit_status:report.status,cards:[...cards.values()].filter(c=>!blocked.has(c.id)&&!conflicts.has(c.id)),
      market_metrics:report.metrics['live:markets']??{},source_metrics:report.metrics['live:sources']??{},
      limitations:['Live public observations only; bounded, untrusted, not independently verified.', 'Never change original prices, deadlines, reward or ranking using AI.']};
  };
  return {observe,finish};
}
