import { expect, test } from 'bun:test';
import type { FeedItem, FeedResponse } from '../../shared/types';
import type { JsonFetchResult } from '../lib/api';
import { createFeedSession } from '../lib/feedFetch';
import { mergeFullFeed, readFullFeed } from './useFullFeed';

function drop(id: string, summary = 'Testnet live.'): FeedItem {
  return {
    id, project: `Project ${id}`, chains: [], taskTypes: ['testnet'], summary,
    links: [{ url: `https://${id}.xyz/`, known: true }],
    sources: [{ platform: 'telegram', handle: 'ch1', postUrl: `https://t.me/ch1/${id}`, postedAt: 1000 }],
    sourceCount: 1, score: 0.5, risk: { level: 'ok', reasons: [] }, firstSeen: 1000, lastSeen: 1000,
  };
}

/** A server with `total` drops that, like the Worker, never returns more than 100 at once. */
function server(total: number) {
  const all = Array.from({ length: total }, (_, i) => drop(`d${i}`));
  const paths: string[] = [];
  const state = { failAt: -1 };
  const fetcher = async (path: string, etag?: string | null): Promise<JsonFetchResult<FeedResponse>> => {
    paths.push(path);
    const url = new URL(path, 'https://radar.test');
    const limit = Number(url.searchParams.get('limit'));
    expect(limit).toBeLessThanOrEqual(100);
    const start = Number(url.searchParams.get('cursor') ?? 0);
    if (start === state.failAt) return { status: 200, body: { generatedAt: 1, items: [] }, etag: null, source: 'snapshot' };
    const tag = `"${start}"`;
    if (etag === tag) return { status: 304 };
    const end = start + limit;
    return {
      status: 200, source: 'api', etag: tag,
      body: { generatedAt: 1, items: all.slice(start, end), ...(end < total ? { cursor: String(end) } : {}) },
    };
  };
  return { fetcher, paths, state };
}

const signal = new AbortController().signal;

test('the full feed reaches every drop in pages of 100, then revalidates with ETags', async () => {
  const { fetcher, paths } = server(1017);
  const session = createFeedSession(fetcher, { sort: 'new', limit: 5000 });
  const items = await readFullFeed(session, signal);
  expect(new Set(items!.map(item => item.id)).size).toBe(1017);
  expect(paths).toHaveLength(11);
  expect(await readFullFeed(session, signal)).toBeNull();
});

test('a broken page fails the read instead of passing off part of the feed as all of it', async () => {
  const { fetcher, state } = server(250);
  state.failAt = 200;
  await expect(readFullFeed(createFeedSession(fetcher, { limit: 5000 }), signal)).rejects.toThrow();
});

test('the first page says whether the server has more', async () => {
  const more = await createFeedSession(server(101).fetcher).fetch();
  const complete = await createFeedSession(server(100).fetcher).fetch();
  expect(more.status === 200 && more.body.hasMore).toBe(true);
  expect(complete.status === 200 && complete.body.hasMore).toBeUndefined();
});

test('the polled copy wins and queued drops stay behind the button', () => {
  const fresh = drop('a', 'fresh');
  const merged = mergeFullFeed([fresh], [drop('a', 'old'), drop('new'), drop('b')], [drop('new')]);
  expect(merged.map(item => item.id)).toEqual(['a', 'b']);
  expect(merged[0]).toBe(fresh);
  const head = [fresh];
  expect(mergeFullFeed(head, [])).toBe(head);
});
