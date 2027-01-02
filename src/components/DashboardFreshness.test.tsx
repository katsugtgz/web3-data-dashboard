// Legacy live origin, outage with an old Pages fallback, and recovery to a new live payload.
// Use the real request and render code; no live service, wallet, or credentials.
import { expect, test } from 'bun:test';
import { renderToStaticMarkup } from 'react-dom/server';
import { getJson } from '../lib/api';
import { deriveDashboardHeaderState } from '../hooks/useDashboardDerived';
import { DashboardHeader } from './DashboardHeader';
import { SourcesHealthPopover } from './SourcesHealthPopover';
import { createHookHarness } from './hookTestHarness';
import type { MarketsResponse, SourceHealth } from '../../shared/types';

test('transport -> section timestamp -> visible header: live(stale), snapshot on timeout, live recovery', async () => {
  const now = Date.now();
  const snapshotAt = now - 10*86400_000;
  const data = (fetchedAt: number) => ({ generatedAt: now,
    sections:[{ id:'defi', rows:[], stale:false, fetchedAt }] });
  const original = globalThis.fetch;
  let step = 0;
  const responses = [Response.json(data(now-5*86400_000)), null, Response.json(data(snapshotAt)), Response.json(data(now))];
  globalThis.fetch = (async () => {
    const res = responses[step++];
    if (!res) throw new DOMException('deadline', 'TimeoutError');
    return res;
  }) as unknown as typeof fetch;
  try {
    const labels: string[] = [];
    for (let i=0;i<3;i++) {
      const result = await getJson<MarketsResponse>('/markets.json', null, undefined, { apiBase:'same-origin',snapshotBase:'/data' });
      if (result.status!==200) throw Error('Expected a feed');
      const h = deriveDashboardHeaderState({ tab:'defi', now, marketSections:result.body.sections, marketsIsLiveApi:result.source==='api',
        marketsFailed:!!result.liveFailed, dropsCount:0, cardsCount:0, dropsGeneratedAt:null, airdropsFetchedAt:null });
      const noop = () => {};
      const html = renderToStaticMarkup(<DashboardHeader activeTabLabel="DeFi" activeSectionGroup="MARKETS" cardCount={h.totalCount}
        fetchedAt={h.headerFetchedAt} loading={false} failed={h.headerFailed} isLiveApi={h.headerIsLiveApi}
        isStale={h.headerStale} resolvedTheme="light" onRefresh={noop} onOpenContribution={noop} onOpenProfile={noop} onToggleTheme={noop}/>);
      labels.push(html.match(/class="feed-pill-verbose">([^<]+)/)?.[1] ?? 'missing');
    }
    expect(labels).toEqual(['Live · Stale · 0 items · updated 5d ago','Fallback · Stale · Refresh failed · 0 items · updated 10d ago',
      'Live · Fresh · 0 items · updated just now']);
  } finally { globalThis.fetch = original; }
});

test('Sources trigger identifies a failed refresh without relabeling retained live rows', () => {
  const sources: SourceHealth[] = [{ id: 'tg:fixture', platform: 'telegram', handle: 'fixture', status: 'ok', lastOkAt: 1 }];
  const live = renderToStaticMarkup(<SourcesHealthPopover sources={sources} loading={false} isLiveApi failed />);
  expect(live).toContain('Sources (1/1 ok) · Refresh failed');
  expect(live).not.toContain('Sources snapshot');
  const fallback = renderToStaticMarkup(<SourcesHealthPopover sources={sources} loading={false} isLiveApi={false} failed />);
  expect(fallback).toContain('Sources snapshot (1/1 ok) · Refresh failed');
});

test('X degraded labels explain unverified coverage without declaring a confirmed outage', () => {
  const sources: SourceHealth[] = [
    { id: 'x:fixture', platform: 'x', handle: 'fixture', status: 'degraded', lastOkAt: 1,
      xFailureReasons: ['http_403', 'rate_limited'], xLastAttemptAt: Date.now() + 60_000 },
    { id: 'x:old', platform: 'x', handle: 'old', status: 'down', lastOkAt: 1 },
    { id: 'tg:fixture', platform: 'telegram', handle: 'fixture', status: 'ok', lastOkAt: 1 },
  ];
  const harness = createHookHarness();
  const previousDocument = Object.getOwnPropertyDescriptor(globalThis, 'document');
  Object.defineProperty(globalThis, 'document', {
    configurable: true,
    value: { addEventListener() {}, removeEventListener() {} },
  });
  try {
    const props = { sources, loading: false, isLiveApi: true, failed: false };
    let tree = harness.renderTree(SourcesHealthPopover, props);
    const trigger = tree.find(el => el.type === 'button' && el.text.includes('Sources (1/3 ok)'));
    expect(tree.elements.some(el => el.type === 'li' && el.text.includes('not necessarily an upstream outage.'))).toBe(false);
    trigger.props.onClick();
    tree = harness.renderTree(SourcesHealthPopover, props);
    expect(tree.find(el => el.type === 'li' && el.text.includes('Degraded can mean quiet or stale data, not necessarily an upstream outage.'))).toBeDefined();
    const notes = tree.elements.filter(el => el.props.className === 'note source-item-diagnostic');
    expect(notes).toHaveLength(1);
    expect(notes[0].text).toContain('Last attempt');
    expect(notes[0].text).toContain('HTTP 403 forbidden');
    expect(notes[0].text).toContain('HTTP 429 rate limit');
  } finally {
    harness.unmount();
    if (previousDocument) Object.defineProperty(globalThis, 'document', previousDocument);
    else Reflect.deleteProperty(globalThis, 'document');
  }
});
