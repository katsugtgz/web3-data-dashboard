import type { Card, FeedItem } from '../types';

// Minimal legacy rows. The weekly snapshot can rotate these projects out.
export const canopy: Card & { id: string } = {
  r: 1, id: 'asso7878:canopy', n: 'Canopy', source: 'ASSO7878', t: null, g: 'B', b: ['zero'],
  img: '', f: 'Unknown', tk: '1/1', h: 0, u: 'today', fit: [], sc: 52, sub: [9, 8, 4], url: 'https://canopy.example/',
  best: { n: 'Wallet setup', ty: 'mainnet', c: 'Free', m: 'Unknown' }, taskTypes: ['mainnet'],
  tasks: [{ title: 'Wallet setup', type: 'mainnet', status: 'Testnet', cost: 0, timeMinutes: null, url: 'https://canopy.example/setup' }],
};

export const beep: Card = {
  ...canopy, id: 'asso7878:beep', n: 'Beep', taskTypes: ['bounty'],
  url: 'https://app.galxe.com/quest/sample/GC123',
  best: { ...canopy.best, n: 'Quest', ty: 'bounty' },
  tasks: [{ title: 'Quest', type: 'bounty', status: 'Ongoing', cost: 0, timeMinutes: null,
    url: 'https://app.galxe.com/quest/sample/GC123' }],
};

export const ondo: FeedItem = {
  id: 'ondo', domain: 'ondo.foundation', project: 'Ondo', summary: 'Claim Ondo points',
  chains: [], taskTypes: ['points'], firstSeen: 1, lastSeen: 1, score: 0.5,
  sourceCount: 1, risk: { level: 'ok', reasons: [] },
  sources: [{ platform: 'telegram', handle: 'example', postUrl: 'https://t.me/example/1', postedAt: 1 }],
  links: [
    { url: 'https://ondo.foundation/claim', known: true },
    { url: 'https://ondo.foundation/points/campaigns', known: true },
    { url: 'https://airdrop.bluwhale.com/', known: true },
    { url: 'https://pro.edgex.exchange/', known: false },
    { url: 'https://airdrops.io/ondo-perps', known: false },
  ],
};
