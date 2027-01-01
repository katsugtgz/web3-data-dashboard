import type { FeedItem } from '../shared/types';
import type { Report } from './audit';

const MAX = 1600;
const clean=(value:unknown,max:number)=>{
  if(typeof value!=='string')return '';
  const result=value.replace(/[\x00-\x1f\x7f]/g,' ').replace(/https?:\/\/[^\s]+/gi,'[link omitted]')
    .replace(/\b(?:bearer|api[_ -]?key|password|seed phrase|private key)\s*[:=]\s*.+/gi,'[redacted]').replace(/\b0x[a-f0-9]{64}\b/gi,'[long hex omitted]')
    .replace(/\b(?:referral|ref)\s+code\s*[:=]?\s*\S+/gi,'[referral omitted]').trim();
  return result.length<=max?result:'';
};
type ContextCard={id:string;project:string;summary:string;cost?:string;deadline?:string;rewardPool?:string;taskTypes?:string[];score?:number};
export function collectDashboardContext(){
  const cards=new Map<string,ContextCard>();
  const observe=(item:FeedItem)=>{
    if(cards.size>=MAX&&!cards.has(item.id))return;
    if(!/^[a-zA-Z0-9:_-]{1,160}$/.test(item.id))return;
    const summary=clean(item.summary,1200),project=clean(item.project,100);
    if(!project||!summary||item.risk?.level!=='ok')return;
    cards.set(item.id,{id:item.id,project,summary,
      ...(clean(item.cost,80)?{cost:clean(item.cost,80)}:{}),
      ...(clean(item.deadline,80)?{deadline:clean(item.deadline,80)}:{}),
      ...(clean(item.rewardPool,80)?{rewardPool:clean(item.rewardPool,80)}:{}),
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
