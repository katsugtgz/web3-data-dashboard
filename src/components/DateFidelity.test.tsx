import { expect, spyOn, test } from 'bun:test';
import { renderToStaticMarkup } from 'react-dom/server';
import type { AgentProfile, Card, Tge } from '../../shared/types';
import { FIT } from '../../shared/constants';
import { DetailDialog } from './DetailDialog';
import { ProjectCard } from './ProjectCard';
import { TgeCarousel } from './TgeCarousel';
import { createHookHarness } from './hookTestHarness';

const NOW = Date.parse('2027-01-01T13:00:00Z');
const noop = () => {};
const PROFILE: AgentProfile = {
  agent: 'hermes', host: 'vps', os: 'linux', browserMode: 'headed',
  residentialIp: true, wallet: 'burner-extension', budgetUsd: 15,
  maxMinutes: 25, language: 'en',
};
const LEGACY_CARD: Card = {
  r: 1, id: 'asso7878:arc', n: 'Arc', t: null, g: 'S', b: ['live'],
  f: '$420.00M', tk: '5/5', h: 600, u: 'today',
  updatedTs: Date.UTC(2027, 2, 4) / 1000, source: 'ASSO7878',
  fit: ['small'], best: { n: 'Claim faucet', ty: 'testnet', c: 'Unknown', m: '—' },
  sc: 95, sub: [10,7,10], url: 'https://arc.network/',
};

test('both Airdrop card and Details mark the observed Jan-1 future-date regression for Review', () => {
  const clock = spyOn(Date, 'now').mockReturnValue(NOW);
  try {
    const compact = renderToStaticMarkup(<ProjectCard card={LEGACY_CARD} fit={FIT}
      saved={false} doneTasks={new Set()} onToggleSaved={noop}
      onDetails={noop} onCopyBrief={noop} />);
    const details = renderToStaticMarkup(<DetailDialog card={LEGACY_CARD} fit={FIT} profile={PROFILE}
      saved={false} doneTasks={new Set()} onToggleSaved={noop} onToggleTask={noop}
      onCopyBrief={noop} onClose={noop} copyStatus={null} />);
    expect(compact).toContain('Future date · Review');
    expect(details).toContain('Future date · Review');
    expect(compact).not.toContain('>Today<');
    expect(details).not.toContain('>Today<');
  } finally {
    clock.mockRestore();
  }
});

test('TGE stale snapshot preserves the reported historical status/date conflict and does not relabel announced dates', () => {
  const clock = spyOn(Date, 'now').mockReturnValue(NOW);
  try {
    const entries: Tge[] = [
      { n:'deBridge', t:'DBR', s:'Token live', d:'2027-05-20', source:'ASSO7878' },
      { n:'Canton Network', t:'', s:'Token live', d:'2027-02', source:'ASSO7878' },
      { n:'Announced Future Event', t:'', s:'Upcoming', d:'2027-01-05', source:'AirdropAlert' },
      { n:'Historical Launch', t:'', s:'Token live', d:'2026-05-20', source:'ASSO7878' },
    ];
    const html = renderToStaticMarkup(<TgeCarousel items={entries}/>);
    expect(html.match(/Token live · date conflict/g)?.length).toBe(2);
    expect(html).toContain('2027-05-20');
    expect(html).toContain('2027-02');
    expect(html).toContain('Jan 5');
    expect(html).toContain('>Upcoming<');
    expect(html).toContain('May 20, 2026');
  } finally {
    clock.mockRestore();
  }
});


test('same mounted TGE items recompute date conflict and ordering when the UTC day rolls over', () => {
  const clock = spyOn(Date, 'now').mockReturnValue(Date.parse('2027-01-01T23:59:59Z'));
  const harness = createHookHarness();
  const entries: Tge[] = [
    { n: 'Live Tomorrow', t: '', s: 'Token live', d: '2027-01-02' },
    { n: 'Scheduled Later', t: '', s: 'Upcoming', d: '2027-01-03' },
  ];
  try {
    const before = harness.renderTree(TgeCarousel, {items: entries});
    expect(before.elements.some(el => el.text === 'Token live · date conflict')).toBe(true);
    const beforeNames = before.elements.filter(el => el.text === 'Live Tomorrow' || el.text === 'Scheduled Later');
    expect(beforeNames[0]?.text).toBe('Scheduled Later');
    clock.mockReturnValue(Date.parse('2027-01-02T00:00:01Z'));
    const after = harness.renderTree(TgeCarousel, {items: entries});
    expect(after.elements.some(el => el.text === 'Token live · date conflict')).toBe(false);
    const afterNames = after.elements.filter(el => el.text === 'Live Tomorrow' || el.text === 'Scheduled Later');
    expect(afterNames[0]?.text).toBe('Live Tomorrow');
  } finally {
    harness.unmount();
    clock.mockRestore();
  }
});
