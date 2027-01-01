import { describe, expect, test } from 'bun:test';
import { renderToStaticMarkup } from 'react-dom/server';
import { RecapContext } from './RecapContext';
import { prepareRecapContext } from '../lib/recapContext';

const source = { platform: 'telegram', postUrl: 'https://t.me/project_news/108', postedAt: 1798675200000 };
const recap = {
  parent: 'https://t.me/project_news/112',
  parentPostedAt: source.postedAt + 1000,
  children: [
    { msgId: '108', label: 'Alpha', section: 'new', source: 'https://t.me/project_news/108', postedAt: source.postedAt, status: 'candidate' },
    { msgId: '107', label: 'Beta', section: 'update', status: 'missing_from_capture' },
    { msgId: '106', label: 'Gamma', section: 'listed', source: 'https://t.me/project_news/106', postedAt: 1798675000000, status: 'not_supported' },
  ],
};
const render = (input: unknown = recap, sources: readonly unknown[] = [source]) =>
  renderToStaticMarkup(<RecapContext report={input} itemSources={sources} />);

describe('RecapContext', () => {
  test('no data, absent source, or time disagreement yields no context', () => {
    expect(render(null)).toBe('');
    expect(render(recap, [])).toBe('');
    expect(render(recap, [{ ...source, postedAt: 2 }])).toBe('');
    expect(render(recap, [{ ...source, platform: 'x' }])).toBe('');
  });
  test('renders a native collapsed disclosure, not a feed action', () => {
    const out = render();
    expect(out).toMatch(/<details class="recap-context"/);
    expect(out).not.toMatch(/<details[^>]*\bopen(?:=|\s|>)/);
    expect(out).toContain('<summary');
    expect(out).toContain('3 referenced posts');
    expect(out).toContain('Reference only');
    expect(out).not.toContain('Copy brief');
    expect(out).not.toContain('Open quest');
    expect(out).toContain('Original captured');
    expect(out).toContain('Source not captured');
    expect(out).toContain('Not actionable');
    expect(out).toContain('Current drop');
    expect(out).toContain('https://t.me/project_news/112');
    expect(out).toContain('https://t.me/project_news/108');
    expect(out).toContain('rel="noopener noreferrer"');
    expect(out).toMatch(/<time[^>]*dateTime=/);
  });
  test('missing original dates are identified, never inferred from parent or current time', () => {
    expect(render()).toContain('Original date unknown');
    const d = prepareRecapContext(recap, [source])!;
    expect(d.children[1]?.postedAt).toBeUndefined();
    expect(d.children[0]?.postedAt).toBe(source.postedAt);
  });
  test('duplicates collapse to one row; conflicting repeats do not qualify as current lineage', () => {
    const duplicate = { ...recap, children: [...recap.children, recap.children[1]!] };
    const d = prepareRecapContext(duplicate, [source])!;
    expect(d.children).toHaveLength(3);
    expect(d.children[1]?.duplicates).toBe(1);
    expect(render(duplicate)).toContain('1 duplicate reference');
    expect(render({ ...recap, children: [...recap.children, { ...recap.children[0]!, label: 'Imposter' }] })).toBe('');
  });
  test('non-Telegram, deceptive, trailing query, unrelated channel, and parent-link data rejected', () => {
    for (const parent of ['https://t.me.evil/project_news/112','https://t.me/project_news/112?x=1', 'http://t.me/project_news/112', 'javascript:alert(1)', 'https://t.me/other_channel/112']) {
      expect(render({ ...recap, parent })).toBe('');
    }
    for (const bad of ['https://t.me/other_channel/108','https://evil.test/project_news/108','https://t.me/project_news/112']) {
      const report = { ...recap, children: [{ ...recap.children[0]!, source: bad }, ...recap.children.slice(1)] };
      expect(render(report)).toBe('');
    }
  });

  test('future IDs, overlarge artifacts, and unconfirmed dates are refused', () => {
    expect(render({ ...recap, children: [recap.children[0]!, { ...recap.children[1]!, msgId: '113' }] })).toBe('');
    expect(render({ ...recap, children: Array(21).fill(recap.children[0]) })).toBe('');
    expect(render({ ...recap, children: [{ ...recap.children[0]!, postedAt: undefined }] })).toBe('');
    const alternate = { ...recap, children: [...recap.children, { ...recap.children[1]!, label: 'Other Beta' }] };
    expect(render(alternate)).toContain('Conflicting evidence');
  });

  test('requires parent timestamp and refuses any child reported later than its parent', () => {
    for (const bad of [undefined, null, NaN, 0, -1, '2026-12-31']) {
      expect(render({ ...recap, parentPostedAt: bad })).toBe('');
    }
    expect(render({ ...recap, parentPostedAt: source.postedAt - 1 })).toBe('');
    expect(render({ ...recap, children: [recap.children[0]!, { ...recap.children[2]!, postedAt: recap.parentPostedAt + 1 }] })).toBe('');
    expect(render({ ...recap, partial: true })).toBe('');
    expect(render({ ...recap, parent: 'HTTPS://T.ME/s/PROJECT_NEWS/112/' })).toContain('https://t.me/project_news/112');
    expect(render()).toContain('Roundup posted:');
  });
  test('canonical /s references normalize to original public message and labels are escaped', () => {
    const report = { ...recap, parent: 'https://t.me/s/PROJECT_NEWS/112', children: [recap.children[0]!, { ...recap.children[1]!, label:'<img onerror="alert(1)">' }] };
    const out = render(report, [{ ...source, postUrl: 'https://t.me/s/project_news/108' }]);
    expect(out).toContain('href="https://t.me/project_news/112"');
    expect(out).toContain('&lt;img');
    expect(out).not.toContain('<img');
  });
});
