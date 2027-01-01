import { describe, expect, test } from 'bun:test';
import { renderToStaticMarkup } from 'react-dom/server';
import type { FeedSourceRef } from '../../shared/types';
import { DropsSourceEvidence } from './DropsSourceEvidence';

const tg: FeedSourceRef = { platform: 'telegram', handle: 'infomindao', postUrl: 'https://t.me/infomindao/42619', postedAt: 1000 };
const other: FeedSourceRef = { ...tg, postUrl: 'https://t.me/infomindao/42618', postedAt: 999 };
const long = 'Read the eligibility conditions carefully. '.repeat(7);
const seven = [long + 'FIRST END', long + 'SECOND END', 'Step C', 'Repeated', 'Step E', 'Repeated', 'Final'];
const text = 'MMIX post\n<script>alert(1)</script>\nhttps://example.test/never-autolink\nFull source tail';

describe('DropsSourceEvidence', () => {
  test('shows all 7 ordered source-specific steps, literal escaped text, and exact citation', () => {
    const html = renderToStaticMarkup(<DropsSourceEvidence state={{ status: 'ready', refs: [tg, other], response: {
      schemaVersion: 1, scope: 'displayed-public-references', id: 'a'.repeat(40),
      sources: [{ ...tg, status: 'captured', text, steps: seven, stepsTruncated: false }],
    } }} />);
    expect(html).toContain('7 extracted source actions');
    expect(html).toContain('May not include every original step');
    expect(html.match(/drop-source-step-text/g)).toHaveLength(7);
    expect(html.match(/>Repeated</g)).toHaveLength(2);
    expect(html).toContain('FIRST END');
    expect(html).toContain('SECOND END');
    expect(html).toContain('Full source tail');
    expect(html).toContain('&lt;script&gt;alert(1)&lt;/script&gt;');
    expect(html).not.toContain('<script>');
    expect(html).not.toContain('href="https://example.test/never-autolink"');
    expect(html).toContain('href="https://t.me/infomindao/42619"');
    expect(html).toContain('Source text unavailable');
  });

  test('retains exact step order and associates actions only with their original cited post', () => {
    const siblingSteps = ['Sibling last', 'Sibling first'];
    const html = renderToStaticMarkup(<DropsSourceEvidence state={{ status: 'ready', refs: [tg, other], response: {
      schemaVersion: 1, scope: 'displayed-public-references', id: 'a'.repeat(40),
      sources: [
        { ...other, status: 'captured', text: 'Sibling post body', steps: siblingSteps, stepsTruncated: false },
        { ...tg, status: 'captured', text, steps: seven, stepsTruncated: false },
      ],
    } }} />);
    const entries = html.split('class="drop-source-entry"').slice(1);
    const stepsIn = (entry: string) => [...entry.matchAll(/<span class="drop-step-text drop-source-step-text" dir="auto">([^<]*)<\/span>/g)].map(match => match[1]);
    expect(entries).toHaveLength(2);
    expect(entries[0]).toContain(tg.postUrl);
    expect(entries[0]).not.toContain(other.postUrl);
    expect(entries[1]).toContain(other.postUrl);
    expect(entries[1]).not.toContain(tg.postUrl);
    expect(stepsIn(entries[0])).toEqual(seven);
    expect(stepsIn(entries[1])).toEqual(siblingSteps);
  });

  test('partial capture, incomplete steps and withheld evidence are explicit', () => {
    const html = renderToStaticMarkup(<DropsSourceEvidence state={{ status: 'ready', refs: [tg, other], response: {
      schemaVersion: 1, scope: 'displayed-public-references', id: 'a'.repeat(40),
      sources: [
        { ...tg, status: 'partial', text: 'Partial source', steps: ['One'], stepsTruncated: true, reason: 'capture-ends-in-ellipsis' },
        { ...other, status: 'unavailable', steps: [], stepsTruncated: false, reason: 'source-policy' },
      ],
    } }} />);
    expect(html).toContain('Partial capture');
    expect(html).toContain('Partial step list');
    expect(html).toContain('stored capture ends in an ellipsis');
    expect(html).toContain('withheld by publication policy');
    expect(html).toContain('Source text unavailable');
  });

  test('pending and unavailable states do not invent source content; unsafe refs are not links', () => {
    const pending = renderToStaticMarkup(<DropsSourceEvidence state={{ status: 'loading', refs: [tg] }} />);
    expect(pending).toContain('Loading captured source content');
    expect(pending).not.toContain('Source text unavailable');
    const unavailable = renderToStaticMarkup(<DropsSourceEvidence state={{ status: 'unavailable', refs: [{ ...tg, postUrl: 'javascript:alert(1)' }] }} />);
    expect(unavailable).toContain('may be incomplete');
    expect(unavailable).not.toContain('javascript:');
    expect(unavailable).toContain('class="drop-source-name"');
    const longHandle = 'publisher_'.repeat(18);
    const longUnlinked = renderToStaticMarkup(<DropsSourceEvidence state={{ status: 'unavailable', refs: [{...tg, handle: longHandle, postUrl: 'invalid'}] }} />);
    expect(longUnlinked).toContain(`class="drop-source-name">@${longHandle}</span>`);
    expect(unavailable).not.toContain('extracted source actions');
  });
});
