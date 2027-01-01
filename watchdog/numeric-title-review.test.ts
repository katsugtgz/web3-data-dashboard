import { createHash } from 'node:crypto';
import { describe, expect, test } from 'bun:test';
import { audit, type Read } from './audit';
import type { FeedItem } from '../shared/types';
import rows from '../shared/test-fixtures/variational-numeric-title-2027-01-01.json';

const observed=rows as FeedItem[];
const now=1798808400000;
function mockFeed(items: FeedItem[]): Read {
  // Feed-only offline fixture; unrelated surfaces intentionally unavailable.
  return async (url)=>{
    if(!url.pathname.endsWith('/feed.json')) throw new Error('unrelated surface omitted in this fixture');
    const value={generatedAt:now-1,items};
    const bytes=Buffer.from(JSON.stringify(value));
    return {value,bytes:bytes.length,sha256:createHash('sha256').update(bytes).digest('hex')};
  };
}
describe('review-only same-publisher tokenomics cross-post',()=>{
  test('both observed IDs are flagged as a candidate even after their titles are projected',async()=>{
    for(const items of [observed,observed.map(i=>({...i,project:'Variational'}))]) {
      const report=await audit(mockFeed(items),now);
      const findings=report.findings.filter(f=>f.rule==='tokenomics_crosspost_review');
      expect(findings.map(f=>f.surface).sort()).toEqual(['live:feed:new','live:feed:score','snapshot:feed']);
      expect(findings.every(f=>f.severity==='review')).toBe(true);
      expect(findings[0].evidence.cluster_ids).toEqual(observed.map(i=>i.id).sort());
    }
  });
  test('different publishers, changed source text, and repeated same ID are not this exact review group',async()=>{
    const [a,b]=observed;
    for(const items of [[a,{...b,sources:[{...b.sources[0],handle:'differentpublisher',postUrl:'https://x.com/differentpublisher/status/123456'}]}],[a,{...b,summary:b.summary+' New qualification date.'}],[a,{...a}]]) {
      const report=await audit(mockFeed(items),now);
      expect(report.findings.some(f=>f.rule==='tokenomics_crosspost_review')).toBe(false);
    }
  });
});
