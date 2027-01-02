import { expect, test } from 'bun:test';
import { cleanUrl, extractUrls, getRegistrableDomain, parseDropPost } from '../src/normalize/parse';
import { parseSafeHttpUrl } from '../src/lib/url';
import { publicDropItems } from '../../shared/publicDrops';
import type { FeedItem } from '../../shared/types';

const badAnchor = 'http://UTC%EF%BC%8Cairdrops.io/';
const legacy = {
  "id": "4473869286363b6271cdc8f0456bd35a1712f6fe",
  "project": "Utc,airdrops",
  "chains": [],
  "taskTypes": [
    "social"
  ],
  "summary": "Utc,airdrops: social",
  "summarySource": "rule",
  "links": [
    {
      "url": "http://utc,airdrops.io/",
      "known": false
    },
    {
      "url": "https://voice.cc/",
      "known": false
    }
  ],
  "linkAttribution": "project",
  "sources": [
    {
      "platform": "telegram",
      "handle": "knto_alpha",
      "postUrl": "https://t.me/knto_alpha/206",
      "postedAt": 1798588340000
    }
  ],
  "sourceCount": 1,
  "score": 0.1854,
  "risk": {
    "level": "warn",
    "reasons": [
      "Insecure transport (plain http): http://utc,airdrops.io/"
    ]
  },
  "firstSeen": 1798588340000,
  "lastSeen": 1798588340000,
  "domain": "utc,airdrops.io",
  "verifiedDomain": false
} as FeedItem;

test('reject malformed host and do not infer it as the project', () => {
  expect(cleanUrl(badAnchor)).toBeNull();
  expect(getRegistrableDomain(badAnchor)).toBeUndefined();
  expect(parseSafeHttpUrl(badAnchor)).toBeNull();
  expect(extractUrls('Join the quest', [badAnchor, 'https://voice.cc/'])).toEqual(['https://voice.cc/']);
  const parsed = parseDropPost('Join the social task', [badAnchor, 'https://voice.cc/']);
  expect(parsed.projectDomain).toBe('voice.cc');
});

test('reject malformed DNS labels on both fast and fallback cleaning paths', () => {
  for (const bad of ['https://foo,bar.io/', 'https://bad_.io/', 'https://-bad.io/', 'https://bad-.io/', 'https://bad..io/', 'https://bad;bar.io/']) {
    expect(cleanUrl(bad)).toBeNull();
    expect(getRegistrableDomain(bad)).toBeUndefined();
    expect(parseSafeHttpUrl(bad)).toBeNull();
  }
  expect(cleanUrl('https://foo-bar.io/claim')).toBe('https://foo-bar.io/claim');
  expect(cleanUrl('https://xn--bcher-kva.example/claim')).toBe('https://xn--bcher-kva.example/claim');
  expect(getRegistrableDomain('https://app.example.co.uk./x')).toBe('example.co.uk');
  expect(parseSafeHttpUrl('http://127.0.0.1/')?.hostname).toBe('127.0.0.1');
  expect(parseSafeHttpUrl('http://[::1]/')?.hostname).toBe('[::1]');
  expect(cleanUrl('http://127.0.0.1/')).toBeNull();
});

test('quarantine legacy malformed project while retaining valid independent card', () => {
  const valid: FeedItem = { ...legacy, id:'valid', project:'Voice', domain:'voice.cc', summary:'Voice public testnet', links:[{url:'https://voice.cc/',known:false}] };
  expect(publicDropItems([legacy, valid])).toEqual([valid]);
});
