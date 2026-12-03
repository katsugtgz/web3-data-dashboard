import { expect,test } from 'bun:test';
import { cardContentChanged } from './radar-ai-pilot-metrics';

test('formatter counts content changes, not returned object identity', () => {
  const base = {summary:'Student promo',steps:['Apply','Verify']};
  expect(cardContentChanged(base,{...base,steps:[...base.steps]})).toBe(false);
  expect(cardContentChanged(base,{...base,summary:'Student promo (eligibility required)'})).toBe(true);
  expect(cardContentChanged(base,{...base,steps:['Verify','Apply']})).toBe(true);
  expect(cardContentChanged(base,{...base,steps:['Apply']})).toBe(true);
});
