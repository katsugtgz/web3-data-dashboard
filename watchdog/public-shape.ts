import type { Card, FeedItem, Tge } from '../shared/types';

const obj=(x:unknown):Record<string,unknown>=>{
  if(!x||typeof x!=='object'||Array.isArray(x))throw new Error('invalid public record');
  return x as Record<string,unknown>;
};
const str=(x:unknown):x is string=>typeof x==='string';
const identity=(x:unknown)=>str(x)&&x.trim().length>0;
const strings=(x:unknown)=>Array.isArray(x)&&x.every(str);
const finite=(x:unknown)=>typeof x==='number'&&Number.isFinite(x);
const nullableText=(x:unknown)=>x===null||str(x);
const optionalText=(x:unknown)=>x===undefined||str(x);
const optionalNullableText=(x:unknown)=>x===undefined||nullableText(x);
const oneOf=(x:unknown,values:readonly string[])=>str(x)&&values.includes(x);

// Validate required UI-consumed fields, including nested records, before
// policy evaluation and the optional context snapshot. No URLs are followed.
export function publicFeedItem(raw:unknown):FeedItem {
  const x=obj(raw),risk=obj(x.risk);
  if(!identity(x.id)||!identity(x.project)||!str(x.summary)||!strings(x.chains)||!strings(x.taskTypes)||
    !finite(x.score)||!finite(x.sourceCount)||!finite(x.firstSeen)||!finite(x.lastSeen)||
    !oneOf(risk.level,['ok','warn','risk'])||!strings(risk.reasons)||
    !Array.isArray(x.links)||!Array.isArray(x.sources)||(x.steps!==undefined&&!strings(x.steps))||
    !['ticker','domain','cost','ogTitle','ogDescription','deadline'].every(k=>optionalText(x[k]))||
    !['logo','ogImage'].every(k=>optionalNullableText(x[k])))throw new Error('invalid feed item fields');
  for(const rawLink of x.links){const link=obj(rawLink);if(!str(link.url)||typeof link.known!=='boolean')throw new Error('invalid feed link');}
  for(const rawSource of x.sources){const source=obj(rawSource);if(!oneOf(source.platform,['telegram','x','surf','sheet','feed'])||
    !identity(source.handle)||!str(source.postUrl)||!finite(source.postedAt))throw new Error('invalid feed source');}
  return x as unknown as FeedItem;
}
export function publicCard(raw:unknown):Card {
  const x=obj(raw),best=obj(x.best);
  if(!identity(x.n)||!finite(x.r)||!nullableText(x.t)||!oneOf(x.g,['S','A','B','C'])||
    !strings(x.b)||!str(x.f)||!str(x.tk)||!finite(x.h)||!str(x.u)||!strings(x.fit)||
    !['n','ty','c','m'].every(k=>str(best[k]))||!finite(x.sc)||!nullableText(x.url)||
    !Array.isArray(x.sub)||x.sub.length!==3||!finite(x.sub[0])||!finite(x.sub[1])||!(x.sub[2]===null||finite(x.sub[2]))||
    !['id','x','img','ogImage'].every(k=>optionalNullableText(x[k]))||
    !optionalText(x.description)||(x.taskTypes!==undefined&&!strings(x.taskTypes))||
    (x.chains!==undefined&&!strings(x.chains)))throw new Error('invalid airdrop card');
  if(x.tasks!==undefined){
    if(!Array.isArray(x.tasks))throw new Error('invalid airdrop tasks');
    for(const rawTask of x.tasks){const task=obj(rawTask);if(!['title','type','status'].every(k=>str(task[k]))||
      !finite(task.cost)||!(task.timeMinutes===null||finite(task.timeMinutes))||!nullableText(task.url))throw new Error('invalid airdrop task');}
  }
  return x as unknown as Card;
}
export function publicTge(raw:unknown):Tge{
  const x=obj(raw);if(!['n','t','s','d'].every(k=>str(x[k]))||!['url','logo'].every(k=>optionalNullableText(x[k])))throw new Error('invalid TGE row');
  return x as unknown as Tge;
}
