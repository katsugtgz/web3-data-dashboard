import { describe, expect, test } from 'bun:test';
import type { FeedSourceDetailResponse, FeedSourceRef } from '../../shared/types';
import { fetchDropSourceDetails, sourceDetailIdentity, validateSourceDetails } from './dropSourceDetails';

const ID = 'a'.repeat(40);
const first: FeedSourceRef = { platform: 'telegram', handle: 'infomindao', postUrl: 'https://t.me/infomindao/42619', postedAt: 1000 };
const second: FeedSourceRef = { platform: 'telegram', handle: 'airdropfind', postUrl: 'https://t.me/airdropfind/131093', postedAt: 999 };
const identity = sourceDetailIdentity({ id: ID, sources: [second, first, first] });
const prefix = 'A very long condition '.repeat(14);
const steps = Array.from({ length: 7 }, (_, i) => prefix + ' Step ' + (i + 1));
const payload: FeedSourceDetailResponse = {
  schemaVersion: 1, id: ID, scope: 'displayed-public-references',
  sources: [{ ...first, status: 'captured', text: 'MMIX post\n' + steps.join('\n'), steps, stepsTruncated: false }],
};
const response = (value: unknown): Response => Response.json(value);

describe('source-details response and fetch', () => {
  test('sorts and deduplicates cited identities while preserving payload text and all steps', () => {
    expect(identity.refs).toEqual([first, second]);
    expect(validateSourceDetails(payload, identity)).toEqual(payload);
  });

  test('wrong identity/schema or foreign source identity fail closed', () => {
    for (const raw of [
      { ...payload, id: 'b'.repeat(40) }, { ...payload, schemaVersion: 2 }, { ...payload, scope: 'all' },
      ...(['postUrl', 'handle', 'platform'] as const).map(key => ({
        ...payload, sources: [{ ...payload.sources[0], [key]: 'other' }],
      })),
      { ...payload, sources: [{ ...payload.sources[0], postedAt: first.postedAt + 1 }] },
      { ...payload, sources: [payload.sources[0], payload.sources[0]] },
      { ...payload, sources: [{ ...payload.sources[0], text: '<should never render>', status: 'unavailable' }] },
    ]) expect(validateSourceDetails(raw, identity)).toBeNull();
  });

  test('step limit uses Unicode codepoints and only known status-specific reasons are retained', () => {
    const longAstral = 'Read ' + '🦊'.repeat(300);
    const partial = { ...payload.sources[0], steps: [longAstral], status: 'partial' as const, reason: 'capture-ends-in-ellipsis' };
    expect(validateSourceDetails({ ...payload, sources: [partial] }, identity)?.sources[0]).toEqual(partial);
    const unknown = validateSourceDetails({ ...payload, sources: [{ ...partial, reason: '<untrusted reason>' }] }, identity);
    expect(unknown?.sources[0].reason).toBeUndefined();
    const wrongStatus = validateSourceDetails({ ...payload, sources: [{ ...partial, reason: 'source-policy' }] }, identity);
    expect(wrongStatus?.sources[0].reason).toBeUndefined();
    expect(validateSourceDetails({ ...payload, sources: [{ ...partial, steps: ['🦊'.repeat(513)] }] }, identity)).toBeNull();
  });

  test('rejects oversized evidence instead of silently clipping or hiding it', () => {
    for (const patch of [
      { text: '🦊'.repeat(2500) },
      { steps: ['a'.repeat(513)] },
      { steps: Array.from({ length: 25 }, () => 'test') },
      { steps: [''] },
      { steps: [123] },
      { stepsTruncated: 'no' },
      { text: undefined, status: 'captured' },
    ]) expect(validateSourceDetails({ ...payload, sources: [{ ...payload.sources[0], ...patch }] }, identity)).toBeNull();
  });

  test('the endpoint is a credential-free, non-redirecting GET and snapshots do not fetch', async () => {
    const calls: Array<{ url: string; init?: RequestInit }> = [];
    const fetchMock = (async (url: RequestInfo | URL, init?: RequestInit) => {
      calls.push({ url: String(url), init }); return response(payload);
    });
    const signal = new AbortController().signal;
    expect(await fetchDropSourceDetails(identity, signal, '', fetchMock)).toBeNull();
    expect(await fetchDropSourceDetails({ ...identity, id: 'bad/id' }, signal, 'same-origin', fetchMock)).toBeNull();
    expect(calls).toHaveLength(0);
    expect(await fetchDropSourceDetails(identity, signal, 'same-origin', fetchMock)).toEqual(payload);
    expect(calls).toHaveLength(1);
    expect(calls[0].url).toBe(`/drops/${ID}/sources.json`);
    expect(calls[0].init?.method).toBe('GET');
    expect(calls[0].init?.credentials).toBe('omit');
    expect(calls[0].init?.redirect).toBe('error');
  });

  test('rejects oversize response bodies, aborted requests, and HTTP errors', async () => {
    const signal = new AbortController().signal;
    const oversized = async () => new Response(' '.repeat(512 * 1024 + 1));
    const failed = async () => new Response('', { status: 503 });
    await expect(fetchDropSourceDetails(identity, signal, 'same-origin', oversized)).rejects.toThrow('too large');
    await expect(fetchDropSourceDetails(identity, signal, 'same-origin', failed)).rejects.toThrow('HTTP 503');
    const ctrl = new AbortController(); ctrl.abort();
    await expect(fetchDropSourceDetails(identity, ctrl.signal, 'same-origin', failed)).rejects.toThrow();
  });
});
