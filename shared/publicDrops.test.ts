import { expect, test } from 'bun:test';
import { projectExactDuplicateDrops, publicDropItems } from './publicDrops';
import type { FeedItem } from './types';

function card(id='project'): FeedItem {
  return {id,project:'Open Project',summary:'Public testnet is open',chains:[],taskTypes:['testnet'],
    links:[],sources:[],sourceCount:0,score:0.4,risk:{level:'ok',reasons:[]},firstSeen:1000,lastSeen:1000};
}

test('exact repeated rows are automatically projected once, original and order preserved',()=>{
  const a=card('a'), b=card('b'), duplicate=JSON.parse(JSON.stringify(a)) as FeedItem;
  // Object key order differs but the same JSON values are present.
  const reordered=Object.fromEntries(Object.entries(duplicate).reverse()) as unknown as FeedItem;
  const input=[a,b,reordered];
  const result=publicDropItems(input);
  expect(result).toEqual([a,b]); expect(result[0]).toBe(a);
  expect(input).toHaveLength(3);expect(publicDropItems(result)).toBe(result);
});
test('same ID conflicting variants preserve the entire ambiguous group',()=>{
  const a=card('a'), b=card('b');
  const input=[a,b,{...a},{...a,summary:'A new source says beta is closed'}];
  expect(publicDropItems(input)).toBe(input);
});
test('identical contents with different IDs, source or ordered evidence are never conflated',()=>{
  const a=card('a'), b=card('b'), c={...a,chains:['Ethereum','Base']}, d={...a,chains:['Base','Ethereum']};
  expect(publicDropItems([a,b])).toEqual([a,b]);expect(publicDropItems([c,d])).toEqual([c,d]);
  expect(publicDropItems([a,{...a,sourceCount:1}])).toHaveLength(2);
});
test('non-JSON or invalid identities stay unchanged rather than guessed equal',()=>{
  const a=card('a'), empty=card(''), unknown={...a,metadata:undefined};
  expect(publicDropItems([empty,{...empty}])).toHaveLength(2);
  expect(publicDropItems([unknown,{...unknown}])).toHaveLength(2);
});

test('projection count and bounded ambiguous groups are reversible and idempotent',()=> {
  const a=card('a'); const x=[a,{...a}];
  const p=projectExactDuplicateDrops(x);
  expect(p.removed).toBe(1);expect(p.items[0]).toBe(a);expect(x).toHaveLength(2);
  expect(projectExactDuplicateDrops(p.items)).toEqual({items:p.items,removed:0});
  const oversized=Array.from({length:33},()=>({...a}));
  expect(projectExactDuplicateDrops(oversized)).toEqual({items:oversized,removed:0});
  const cyclic={...a, extension:{} as {self?:unknown}};cyclic.extension.self=cyclic;
  const ambiguity=[cyclic,cyclic];
  expect(projectExactDuplicateDrops(ambiguity).items).toBe(ambiguity);
});
