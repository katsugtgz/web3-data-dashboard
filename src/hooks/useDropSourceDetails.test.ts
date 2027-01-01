import { describe, expect, test } from 'bun:test';
import type { FeedItem, FeedSourceDetailResponse, FeedSourceRef } from '../../shared/types';
import { createHookHarness } from '../components/hookTestHarness';
import type { SourceDetailIdentity } from '../lib/dropSourceDetails';
import { useDropSourceDetails } from './useDropSourceDetails';

const ref: FeedSourceRef = { platform: 'telegram', handle: 'source', postUrl: 'https://t.me/source/123', postedAt: 100 };
const item = (id: string): FeedItem => ({
  id, project: 'Example', chains: [], taskTypes: [], summary: '', links: [],
  sources: [ref], sourceCount: 1, score: 0, risk: { level: 'ok', reasons: [] }, firstSeen: 100, lastSeen: 100,
});
const payload = (id: string): FeedSourceDetailResponse => ({
  schemaVersion: 1, scope: 'displayed-public-references', id,
  sources: [{ ...ref, status: 'captured', text: id, steps: [], stepsTruncated: false }],
});

describe('useDropSourceDetails', () => {
  test('aborts stale drawer requests and never displays their result under a different identity', async () => {
    const a = item('a'.repeat(40)), b = item('b'.repeat(40));
    const harness = createHookHarness();
    const pending: Array<{ signal: AbortSignal; resolve: (response: FeedSourceDetailResponse | null) => void; id: string }> = [];
    const read = (identity: SourceDetailIdentity, signal: AbortSignal) =>
      new Promise<FeedSourceDetailResponse | null>(resolve => pending.push({ signal, resolve, id: identity.id }));
    try {
      const render = (i: FeedItem, base = 'same-origin') => harness.render(() => useDropSourceDetails(i, base, read));
      expect(render(a).status).toBe('loading');
      expect(pending).toHaveLength(1);
      expect(render(a).status).toBe('loading'); // same refs, no extra read
      expect(pending).toHaveLength(1);
      expect(render(b).status).toBe('loading');
      expect(pending[0].signal.aborted).toBe(true);
      pending[0].resolve(payload(a.id));
      await Promise.resolve();
      expect(render(b).status).toBe('loading');
      pending[1].resolve(payload(b.id));
      await Promise.resolve();
      const ready = render(b);
      expect(ready.status).toBe('ready');
      if (ready.status === 'ready') expect(ready.response.id).toBe(b.id);
      expect(render(b, '').status).toBe('unavailable'); // snapshot-only never asks an invented endpoint
      expect(pending).toHaveLength(2);
      expect(pending[1].signal.aborted).toBe(true);
    } finally { harness.unmount(); }
  });
});
