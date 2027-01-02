// This is a review signal, never a cluster merge or public projection.
// Distinct cluster IDs remain addressable by their own source-detail endpoint.
import { createHash } from 'node:crypto';
import { publisherOf } from '../shared/publishers';
import type { FeedItem } from '../shared/types';

const digest=(v:string)=>createHash('sha256').update(v).digest('hex').slice(0,24);
const normalized=(v:string)=>v.trim().replace(/\s+/g,' ');
const validMessage=(u:string)=>/^https:\/\/discord\.com\/channels\/\d{10,22}\/\d{10,22}\/\d{10,22}$/.test(u);
const MAX_GROUP=32, MAX_SCAN=2_000, MAX_FINDINGS=64, MAX_FIELD=1_200;
const near=(x:number,y:number)=>Number.isFinite(x)&&Number.isFinite(y)&&x>0&&y>0&&Math.abs(x-y)<=30*60_000;
const distinct=(a:FeedItem,b:FeedItem)=>a.id!==b.id && a.sources[0].postUrl!==b.sources[0].postUrl;
function sameContent(a:FeedItem,b:FeedItem){
  const summary=normalized(a.summary);
  if(summary.length<30||summary.length>MAX_FIELD||/(?:…|\.\.\.)$/.test(summary)||summary!==normalized(b.summary))return false;
  const fields=(x:FeedItem)=>JSON.stringify([x.domain,x.ticker,x.chains,x.taskTypes,x.cost,x.rewardPool,x.deadline,x.deadlineAt,x.steps,x.links,
    x.linkAttribution,x.risk,x.ogTitle,x.ogDescription,x.ogImage]);
  return fields(a)===fields(b);
}
function basis(a:FeedItem,b:FeedItem):'exact_crosspost'|'same_message_deadline'|undefined {
  if(a.sources.length!==1||b.sources.length!==1||a.sourceCount!==1||b.sourceCount!==1||!distinct(a,b))return;
  const x=a.sources[0],y=b.sources[0];
  if(!near(x.postedAt,y.postedAt))return;
  if(a.summarySource==='rule'&&b.summarySource==='rule'&&x.platform!==y.platform&&
    publisherOf(x.platform+':'+x.handle)===publisherOf(y.platform+':'+y.handle)&&sameContent(a,b))return 'exact_crosspost';
  // A particular message permalink, not Discord server/channel/invite. Even
  // with a matching deadline, translation may obscure material differences.
  if(a.linkAttribution==='project'&&b.linkAttribution==='project'&&
    typeof a.deadlineAt==='number'&&Number.isSafeInteger(a.deadlineAt)&&a.deadlineAt>0&&a.deadlineAt===b.deadlineAt&&
    a.links.some(l=>validMessage(l.url)&&b.links.some(m=>m.url===l.url)))return 'same_message_deadline';
}
export function duplicateFeedCandidates(items:readonly FeedItem[]){
  const findings:{key:string;basis:'exact_crosspost'|'same_message_deadline';cluster_ids:string[]}[]=[];
  if(items.length>MAX_SCAN)return findings;
  const groups=new Map<string,FeedItem[]>();
  for(const item of items){
    // Skip oversized/ambiguous candidates rather than truncate evidence.
    if(item.id.length>160||item.project.length>160||item.summary.length>MAX_FIELD||item.links.length>20||
      (item.steps?.length??0)>20||item.sources.length!==1||item.sources[0].postUrl.length>2_048)continue;
    const project=normalized(item.project).toLowerCase();
    if(!project)continue;
    const group=groups.get(project)??[];
    if(group.length<=MAX_GROUP)group.push(item);
    groups.set(project,group);
  }
  for(const project of [...groups.keys()].sort()){
    const group=groups.get(project)!;
    if(group.length>MAX_GROUP)continue;
    group.sort((a,b)=>a.id.localeCompare(b.id));
    for(let i=0;i<group.length;i++)for(let j=i+1;j<group.length;j++){
      const a=group[i],b=group[j],why=basis(a,b);
      if(!why)continue;
      const ids=[a.id,b.id].sort(),key=digest(JSON.stringify(ids));
      if(findings.some(f=>f.key===key))continue;
      findings.push({key,basis:why,cluster_ids:ids});
      if(findings.length>=MAX_FINDINGS)return findings;
    }
  }
  return findings;
}
