import { beep, canopy, ondo } from '../shared/test/legacyCatalog';
import { afterEach, describe, expect, test } from 'bun:test';
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { assertTaskRefsIntact, copyAndValidateSnapshots, copyTaskRefs, validatePagesDataDir } from './build-pages.mts';
import { selectFeedOutput } from './snapshot.mts';
import packPaidDraw from '../shared/test-fixtures/pack-paid-draw-2026-12-31.json';
import type { FeedItem, FeedResponse } from '../shared/types';

const REPO = join(import.meta.dir, '..');
const TASKS = 'data/tasks';

const tempDirs: string[] = [];

async function makeTempDir(): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), 'build-pages-test-'));
  tempDirs.push(dir);
  return dir;
}

async function seedValidSnapshots(dir: string): Promise<void> {
  await writeFile(join(dir, 'airdrops.json'), JSON.stringify({ cards: [{ r: 1 }], tge: [], counts: { active: 1, preToken: 1 }, fetchedAt: 1 }));
  await writeFile(join(dir, 'markets.json'), JSON.stringify({ generatedAt: 1, sections: [{ id: 'crypto', rows: [{ cells: ['Bitcoin'] }] }], sectors: [] }));
  await writeFile(join(dir, 'feed.json'), JSON.stringify({ generatedAt: 1, items: [{ id: '1' }] }));
  await writeFile(join(dir, 'sources.json'), JSON.stringify([{ id: 'telegram:alpha', status: 'ok' }]));
}

afterEach(async () => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()!;
    await rm(dir, { recursive: true, force: true });
  }
});

// Saved verbatim from feed snapshot blob 8d87b488c7042cea4f87ae7d8c973c22ce0e8a4e.
// `Free` refers to redemption, not the qualifying paid random draws.
const packPaidDrawItem = packPaidDraw as FeedItem;
const controlItem: FeedItem = {
  id: 'control', project: 'Community Network', chains: [], taskTypes: ['quest'],
  summary: '', links: [], sources: [], sourceCount: 1, score: 0.5,
  risk: { level: 'ok', reasons: [] }, firstSeen: 1, lastSeen: 1,
};
const legitimatePackControls: FeedItem[] = [
  { ...controlItem, id: 'free-raffle-reward-pool', project: 'Free Raffle', cost: 'Free',
    summary: 'Enter a free raffle for testnet users. A $50,000 prize pool is provided by the sponsor.', steps: ['Claim a faucet token, then enter for free.'] },
  { ...controlItem, id: 'free-testnet-quest', project: 'Quest Network', cost: 'Free',
    summary: 'Complete free testnet quests and earn protocol points.', taskTypes: ['testnet', 'quest', 'points'], steps: ['Claim test assets from the faucet.'] },
  { ...controlItem, id: 'fixed-voucher-redemption', project: 'Voucher Network', cost: 'Free',
    summary: 'Redeem a $4.44 voucher for a fixed merchandise item.', steps: ['Every eligible holder receives the same item.'] },
  { ...controlItem, id: 'unrelated-price-free-raffle', project: 'Community Network', cost: 'Free',
    summary: 'Merchandise costs $4.44. Separately, enter our free community raffle for a sponsor prize.', steps: ['No merchandise purchase is required to enter.'] },
];

async function assertEmittedPackPolicy(feed: FeedResponse): Promise<void> {
  const src = await makeTempDir();
  const dest = await makeTempDir();
  await seedValidSnapshots(src);
  const raw = JSON.stringify(feed);
  await writeFile(join(src, 'feed.json'), raw);
  await copyAndValidateSnapshots(src, dest, Date.UTC(2027, 0, 1));
  const emitted = await Bun.file(join(dest, 'feed.json')).json() as FeedResponse;
  expect(emitted.items.map(item => item.id)).toEqual(legitimatePackControls.map(item => item.id));
  expect(emitted.items.some(item => item.id === packPaidDrawItem.id)).toBe(false);
  expect(emitted.generatedAt).toBe(feed.generatedAt);
  // Publishing must not mutate the original source snapshot.
  expect(await Bun.file(join(src, 'feed.json')).text()).toBe(raw);
}

describe('build-pages snapshot validation', () => {
  test('paid-draw Pack cannot enter emitted Pages JSON through live snapshot selection', async () => {
    let priorReads = 0;
    const live: FeedResponse = { generatedAt: 200, items: [packPaidDrawItem, ...legitimatePackControls] };
    const selected = await selectFeedOutput(live, 1, async () => { priorReads++; return null; });
    expect(selected.items.map(item => item.id)).toEqual(legitimatePackControls.map(item => item.id));
    expect(priorReads).toBe(0);
    await assertEmittedPackPolicy(selected);
    expect(live.items[0]).toEqual(packPaidDrawItem);
  });

  test('paid-draw Pack cannot enter emitted Pages JSON through forced prior fallback', async () => {
    let priorReads = 0;
    const prior: FeedResponse = { generatedAt: 100, items: [packPaidDrawItem, ...legitimatePackControls] };
    const selected = await selectFeedOutput({ generatedAt: 200, items: [] }, 0, async () => { priorReads++; return prior; });
    expect(selected.items.map(item => item.id)).toEqual(legitimatePackControls.map(item => item.id));
    expect(selected.generatedAt).toBe(100); // A fallback cannot acquire a fresh timestamp.
    expect(priorReads).toBe(1);
    await assertEmittedPackPolicy(selected);
    expect(prior.items[0]).toEqual(packPaidDrawItem);
  });

  test('exact duplicate auto-repair is shared by live selection, fallback and emitted Pages JSON', async () => {
    const a = { ...controlItem, id: 'repair-control-a' }, b = { ...controlItem, id: 'repair-control-b' };
    const duplicate = JSON.parse(JSON.stringify(a)) as FeedItem;
    const input = { generatedAt: 123, items: [a, b, duplicate] };
    const live = await selectFeedOutput(input, 1, async () => null);
    const prior = await selectFeedOutput({ generatedAt: 456, items: [] }, 0, async () => input);
    expect(live.items).toEqual([a,b]);
    expect(prior.items).toEqual([a,b]);
    expect(prior.generatedAt).toBe(123);
    expect(input.items).toHaveLength(3);
    const src = await makeTempDir(), dest = await makeTempDir();
    await seedValidSnapshots(src);
    const raw = JSON.stringify(input);
    await writeFile(join(src, 'feed.json'), raw);
    await copyAndValidateSnapshots(src,dest);
    const emitted = await Bun.file(join(dest,'feed.json')).json() as FeedResponse;
    expect(emitted.items).toEqual([a,b]);
    expect(await Bun.file(join(src,'feed.json')).text()).toBe(raw);
  });

  test('a live response containing only paid-draw Pack falls back instead of suppressing safe prior data', async () => {
    const prior: FeedResponse = { generatedAt: 100, items: legitimatePackControls };
    expect(await selectFeedOutput({ generatedAt: 200, items: [packPaidDrawItem] }, 1, async () => prior)).toEqual(prior);
    await expect(selectFeedOutput({ generatedAt: 200, items: [packPaidDrawItem] }, 1, async () => null))
      .rejects.toThrow(/refusing to publish empty/i);
  });

  test('the Pages gate rejects an unfiltered saved Pack snapshot even beside legitimate free controls', async () => {
    const dir = await makeTempDir();
    await seedValidSnapshots(dir);
    await writeFile(join(dir, 'feed.json'), JSON.stringify({ generatedAt: 100, items: [packPaidDrawItem, ...legitimatePackControls] }));
    await expect(validatePagesDataDir(dir)).rejects.toThrow(/gambling\/betting/i);
    const dest = await makeTempDir();
    await expect(copyAndValidateSnapshots(dir, dest)).rejects.toThrow(/gambling\/betting/i);
  });

  test('copies JSON snapshots and accepts valid non-empty payloads', async () => {
    const src = await makeTempDir();
    const dest = await makeTempDir();
    await seedValidSnapshots(src);

    const copied = await copyAndValidateSnapshots(src, dest);
    expect(copied.sort()).toEqual(['airdrops.json', 'feed.json', 'markets.json', 'sources.json']);
    const airdrops = await Bun.file(join(dest, 'airdrops.json')).json();
    expect(airdrops.cards.filter((c: { n: string }) => c.n === 'GIWA')).toHaveLength(1);
  });

  test('sanitizes legacy feed attribution, domain trust and chatter in the published copy', async () => {
    const src = await makeTempDir();
    const dest = await makeTempDir();
    await seedValidSnapshots(src);
    const raw = JSON.stringify({ generatedAt: 1, items: [
      ondo,
      { ...ondo, id: 'unknown', domain: undefined, verifiedDomain: true, links: [] },
      { ...ondo, id: 'workflow', summary: 'Reading List: other', links: [],
        steps: ['Set up a weekly reading routine for me. List my tasks for the week.'] },
      { ...ondo, id: 'chatter', summary: 'hehe 🤣', links: [{ url: 'https://opensea.io', known: true }] },
      { ...ondo, id: 'noise', summary: 'Siap-siap adu cut 😹', links: [] },
    ] });
    await writeFile(join(src, 'feed.json'), raw);
    await copyAndValidateSnapshots(src, dest);
    const result = await Bun.file(join(dest, 'feed.json')).json();
    expect(result.items.map((i: { id: string }) => i.id)).toEqual(['ondo', 'unknown']);
    expect(result.items[0].links).toEqual([ondo.links[0], ondo.links[1], ondo.links[4]]);
    expect(result.items[0].sources).toEqual(ondo.sources);
    expect(result.items[1].verifiedDomain).toBeUndefined();
    expect(await Bun.file(join(src, 'feed.json')).text()).toBe(raw);
  });

  test('deduplicates proven aliases of the same X post while retaining a different status', async () => {
    const src = await makeTempDir();
    const dest = await makeTempDir();
    await seedValidSnapshots(src);
    const item = {
      ...ondo,
      sourceCount: 3,
      sources: [
        { platform: 'x', handle: 'first', postUrl: 'https://x.com/first/status/2129881635290329326', postedAt: 3 },
        { platform: 'x', handle: 'alias', postUrl: 'https://twitter.com/alias/status/2129881635290329326?s=20', postedAt: 2 },
        { platform: 'x', handle: 'other', postUrl: 'https://x.com/other/status/2129881635290329327', postedAt: 1 },
      ],
    };
    await writeFile(join(src, 'feed.json'), JSON.stringify({ generatedAt: 1, items: [item] }));
    await copyAndValidateSnapshots(src, dest);
    const stored = await Bun.file(join(dest, 'feed.json')).json();
    expect(stored.items[0]).toMatchObject({
      sourceCount: 2,
      sources: [item.sources[0], item.sources[2]],
    });
  });

  test('repairs cached Testnet labels and closes Galxe tasks at the cutoff in Pages data', async () => {
    const src = await makeTempDir();
    const dest = await makeTempDir();
    await seedValidSnapshots(src);
    await writeFile(join(src, 'airdrops.json'), JSON.stringify({
      cards: [beep, canopy], tge: [], counts: { active: 2, preToken: 2 }, fetchedAt: 1,
    }));
    const cutoff = Date.UTC(2026, 11, 6);
    await copyAndValidateSnapshots(src, dest, cutoff - 1);
    const card = async (id = beep.id) => {
      const result = await Bun.file(join(dest, 'airdrops.json')).json();
      return result.cards.find((c: { id: string }) => c.id === id);
    };
    expect(await card()).toMatchObject({ tk: '1/1', tasks: [{ status: 'Ongoing' }] });
    await copyAndValidateSnapshots(src, dest, cutoff);
    expect(await card(canopy.id)).toMatchObject({ best: { ty: 'testnet' }, taskTypes: ['testnet'] });
    expect(await card()).toMatchObject({ tk: '0/1', tasks: [{ status: 'CLOSED' }] });
  });

  test('copies task refs byte for byte, JSON files only', async () => {
    const src = await makeTempDir();
    const dest = await makeTempDir();
    const manifest = '{\n  "kind": "task_manifest"\n}\n';
    await writeFile(join(src, 'manifest.json'), manifest);
    await writeFile(join(src, 'voucher-demo.v1.json'), '{\n  "kind": "task_ref"\n}\n');
    await writeFile(join(src, 'notes.txt'), 'skip me');

    const copied = await copyTaskRefs(src, join(dest, 'tasks'));

    expect(copied.sort()).toEqual(['manifest.json', 'voucher-demo.v1.json']);
    // The manifest pins each reference by the hash of its bytes, so nothing may be rewritten.
    expect(await readFile(join(dest, 'tasks', 'manifest.json'), 'utf8')).toBe(manifest);
    expect(await Bun.file(join(dest, 'tasks', 'notes.txt')).exists()).toBe(false);
  });

  test('copies the bundled task manifest and every reference it pins byte for byte', async () => {
    const dest = await makeTempDir();

    const copied = await copyTaskRefs(join(REPO, TASKS), join(dest, 'tasks'));

    const manifest = JSON.parse(await readFile(join(REPO, TASKS, 'manifest.json'), 'utf8'));
    expect(copied.sort()).toEqual(['manifest.json', ...manifest.tasks.map((task: { ref_path: string }) => task.ref_path)].sort());
    for (const name of copied) {
      const source = await readFile(join(REPO, TASKS, name));
      expect((await readFile(join(dest, 'tasks', name))).equals(source), name).toBe(true);
    }
    expect(await readdir(join(dest, 'tasks'))).toHaveLength(copied.length);
  });

  test('rejects when a required snapshot file is missing', async () => {
    const dir = await makeTempDir();
    await seedValidSnapshots(dir);
    await rm(join(dir, 'feed.json'));

    await expect(validatePagesDataDir(dir)).rejects.toThrow(/feed\.json/i);
  });

  test('rejects invalid JSON or empty required collections', async () => {
    const dir = await makeTempDir();
    await seedValidSnapshots(dir);
    await writeFile(join(dir, 'markets.json'), JSON.stringify({ generatedAt: 1, sections: [], sectors: [] }));

    await expect(validatePagesDataDir(dir)).rejects.toThrow(/markets\.json/i);

    await seedValidSnapshots(dir);
    await writeFile(join(dir, 'sources.json'), '{not-json');
    await expect(validatePagesDataDir(dir)).rejects.toThrow(/sources\.json/i);
  });

  test('rejects Pages snapshots containing gambling, casino, or betting airdrops or drops', async () => {
    const dir = await makeTempDir();
    await seedValidSnapshots(dir);
    await writeFile(
      join(dir, 'airdrops.json'),
      JSON.stringify({
        cards: [
          {
            r: 1,
            n: 'Yeet',
            t: null,
            g: 'B',
            b: ['live'],
            f: '$7.75M',
            tk: '1/1',
            h: 100,
            u: 'today',
            fit: ['zero'],
            best: { n: 'Waitlist', ty: 'form', c: 'Free', m: '1 min' },
            taskTypes: ['form'],
            sc: 50,
            sub: [5, 5, null],
            url: 'https://comingsoon.yeet.com/',
          },
        ],
        tge: [],
        counts: { active: 1, preToken: 1 },
        fetchedAt: 1,
      }),
    );
    await expect(validatePagesDataDir(dir)).rejects.toThrow(/gambling\/betting/i);

    await seedValidSnapshots(dir);
    await writeFile(
      join(dir, 'airdrops.json'),
      JSON.stringify({
        cards: [
          {
            r: 1,
            n: 'Base',
            t: null,
            g: 'A',
            b: ['live'],
            f: '—',
            tk: '1/1',
            h: 100,
            u: 'today',
            fit: ['zero'],
            best: { n: 'Basenames', ty: 'mainnet', c: 'Free', m: '3 min' },
            taskTypes: ['mainnet', 'predictions'],
            tasks: [
              { title: 'Coinbase Predict', type: 'predictions', status: 'OPEN', cost: 0, timeMinutes: 5, url: 'https://coinbase.com/predictions' },
            ],
            sc: 70,
            sub: [7, 7, null],
            url: 'https://base.org/',
          },
        ],
        tge: [],
        counts: { active: 1, preToken: 1 },
        fetchedAt: 1,
      }),
    );
    await expect(validatePagesDataDir(dir)).rejects.toThrow(/gambling\/betting/i);

    await seedValidSnapshots(dir);
    await writeFile(
      join(dir, 'feed.json'),
      JSON.stringify({
        generatedAt: 1,
        items: [
          {
            id: 'bet-1',
            project: 'Rollbit',
            domain: 'rollbit.com',
            chains: [],
            taskTypes: ['quest'],
            summary: 'Rollbit crypto casino airdrop live',
            links: [{ url: 'https://rollbit.com/airdrop', known: false }],
            sources: [],
            sourceCount: 1,
            score: 80,
            risk: { level: 'ok', reasons: [] },
            firstSeen: 1,
            lastSeen: 1,
          },
        ],
      }),
    );
    await expect(validatePagesDataDir(dir)).rejects.toThrow(/gambling\/betting/i);

    await seedValidSnapshots(dir);
    await writeFile(
      join(dir, 'feed.json'),
      JSON.stringify({
        generatedAt: 1,
        items: [
          {
            id: '83b3cc44d162f343cfbb2ad82656326b278178dc',
            project: 'Worm',
            domain: 'worm.wtf',
            chains: [],
            taskTypes: ['social', 'waitlist'],
            summary: 'New Waitlist: Worm · Submit email · Done',
            links: [{ url: 'https://worm.wtf/waitlist', known: false }],
            sources: [],
            sourceCount: 1,
            score: 0.9148,
            risk: { level: 'ok', reasons: [] },
            firstSeen: 1,
            lastSeen: 1,
          },
        ],
      }),
    );
    await expect(validatePagesDataDir(dir)).rejects.toThrow(/gambling\/betting/i);
  });
});

describe('build-pages task reference gate', () => {
  test('passes on the repository', async () => {
    await expect(assertTaskRefsIntact(REPO)).resolves.toBeUndefined();
  });

  test('refuses a task directory whose manifest fails the contract', async () => {
    const root = await makeTempDir();
    await mkdir(join(root, TASKS), { recursive: true });
    await writeFile(join(root, TASKS, 'manifest.json'), '{\n  "kind": "task_manifest"\n}\n');

    await expect(assertTaskRefsIntact(root)).rejects.toThrow('data/tasks/manifest.json');
  });
});
