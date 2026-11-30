import { expect, test } from 'bun:test';
import { renderToStaticMarkup } from 'react-dom/server';
import { CAMPAIGNS } from '../../shared/opportunities';
import { OpportunityTerms } from './OpportunityTerms';
test('offer drawer exposes terms, no vs unknown, and source provenance', () => {
  const terms = CAMPAIGNS.find((c) => c.id === 'ai-grammatic-seven-days')!.terms;
  const live = renderToStaticMarkup(
    <OpportunityTerms value={{ ...terms, sourcePost: 'https://t.me/public_alpha/300' }} />,
  );
  expect(live).toContain('USD 7.99/month');
  expect(live).toContain('7 days');
  expect(live).toContain(terms.evidenceUrl);
  expect(live).toContain('https://t.me/public_alpha/300');
  const synthetic = renderToStaticMarkup(
    <OpportunityTerms
      value={{ ...terms, durationDays: 30, cardRequired: false, autoRenews: null, sourcePost: null }}
    />,
  );
  expect(synthetic).toContain('30 days');
  expect(synthetic).toMatch(/Card required<\/dt><dd>No<\/dd>.*Auto-renews<\/dt><dd>Unknown/s);
  expect(synthetic).not.toContain('Discovery post');
});
