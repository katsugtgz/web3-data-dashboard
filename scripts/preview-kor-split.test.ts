import { expect, test } from 'bun:test';
import { Database } from 'bun:sqlite';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { applyMigrations } from '../worker/test/helpers';
import fixtures from '../worker/test/fixtures/kor-chatter.json';
import { LEGACY, previewKorSplit } from './preview-kor-split.mts';

const when = Date.parse('2026-12-01T00:00:00Z'),
  cutoff = Date.parse('2026-12-04T14:00:00Z');
function fixture(file = ':memory:') {
  const db = new Database(file);
  applyMigrations(db);
  db.exec(
    "INSERT INTO sources(id,platform,handle,lang,trust) VALUES ('telegram:knto_alpha','telegram','knto_alpha','zh',0.65)",
  );
  db.query(`INSERT INTO clusters(id,project,domain,chains,task_types,summary,summary_source,risk_level,risk_reasons,
    score,source_count,first_seen,last_seen,is_drop) VALUES(?,'Knto','knto.cc','[]','["other"]','Knto: other','rule','ok','[]',1,1,1,2,1)`).run(
    LEGACY,
  );
  for (const [i, text, urls, postedAt] of [
    [
      113,
      'Independent testnet quest: claim your faucet and test the bridge.',
      ['https://example.org/faucet'],
      1795934961000,
    ],
    [114, fixtures[0].text, fixtures[0].urls, 1795962897000],
  ] as const)
    db.query(`INSERT INTO posts(id,source_id,cluster_id,post_url,posted_at,text,urls,created_at)
    VALUES(?,'telegram:knto_alpha',?,?,?,?,?,?)`).run(
      'telegram:knto_alpha:' + i,
      LEGACY,
      'https://t.me/knto_alpha/' + i,
      postedAt,
      text,
      JSON.stringify(urls),
      postedAt,
    );
  return db;
}
test('offline CLI preserves the SQLite file; both public sorts contain one correct KOR and the sibling', () => {
  const dir = mkdtempSync(join(tmpdir(), 'kor-replay-')),
    path = join(dir, 'input.sqlite');
  try {
    fixture(path).close();
    const before = readFileSync(path);
    const run = Bun.spawnSync([
      process.execPath,
      'scripts/preview-kor-split.mts',
      path,
      new Date(when).toISOString(),
    ]);
    expect(run.exitCode, run.stderr.toString()).toBe(0);
    expect(readFileSync(path)).toEqual(before);
    const preview = JSON.parse(run.stdout.toString());
    expect(preview).toMatchObject({
      status: 'previewed',
      scope: 'isolated-slice-not-live-parity',
      originalPosts: 2,
      preservedNeighbors: 1,
      writesToInput: 0,
      legacyAfter: { sourceRefs: ['https://t.me/knto_alpha/113'], lastSeen: 1795934961000 },
      canonicalCard: {
        project: 'KOR Protocol',
        sources: [{ postUrl: fixtures[0].postUrl, postedAt: 1795962897000 }],
        links: [{ url: 'https://www.gate.com/help/annlist/others/102569' }],
      },
    });
    for (const ids of Object.values(preview.publicSorts) as string[][])
      expect(ids.sort()).toEqual([LEGACY, preview.to].sort());
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
test('a singleton old cluster is omitted rather than resurfacing alongside the canonical card', async () => {
  const db = fixture();
  try {
    db.exec("DELETE FROM posts WHERE id LIKE '%:113'");
    const preview = await previewKorSplit(db, when);
    expect(preview).toMatchObject({ status: 'previewed', legacyAfter: null, preservedNeighbors: 0 });
    if (preview.status !== 'previewed' || !('to' in preview)) throw Error('expected staged replay');
    expect(preview.publicSorts.score).toEqual([preview.to]);
    expect(preview.publicSorts.new).toEqual([preview.to]);
  } finally {
    db.close();
  }
});
test('a preserved non-actionable neighbor can leave no public legacy card', async () => {
  const db = fixture();
  try {
    db.exec(`UPDATE posts SET text='Hello everyone', urls='[]' WHERE id LIKE '%:113'`);
    const preview = await previewKorSplit(db, when);
    expect(preview).toMatchObject({ status: 'previewed', legacyAfter: null, preservedNeighbors: 1 });
    if (preview.status !== 'previewed' || !('to' in preview)) throw Error('expected staged replay');
    expect(preview.publicSorts.score).toEqual([preview.to]);
    expect(preview.publicSorts.new).toEqual([preview.to]);
  } finally {
    db.close();
  }
});
test('member budget accepts 512 donor members and refuses the 513th', async () => {
  const db = fixture();
  try {
    db.query(`WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < ?)
      INSERT INTO posts (id,source_id,cluster_id,post_url,posted_at,text,urls,created_at)
      SELECT 'synthetic-' || i, 'telegram:knto_alpha', ?, 'https://t.me/knto_alpha/' || (1000+i),
        1795930000000, 'Hello everyone', '[]', 1795930000000 FROM n`).run(510, LEGACY);
    expect(await previewKorSplit(db, when)).toMatchObject({
      status: 'previewed',
      originalPosts: 512,
      preservedNeighbors: 511,
    });
    db.exec(`INSERT INTO posts (id,source_id,post_url,posted_at,text,urls,forwarded_from,cluster_id,created_at)
      SELECT 'synthetic-extra',source_id,'https://t.me/knto_alpha/2000',
      posted_at,text,urls,forwarded_from,cluster_id,created_at FROM posts WHERE id='synthetic-1'`);
    expect(await previewKorSplit(db, when)).toMatchObject({
      status: 'skipped',
      reason: 'too-many-donor-members',
    });
  } finally {
    db.close();
  }
});
test('historical replay refuses donor neighbors outside the as-of snapshot', async () => {
  const db = fixture();
  try {
    for (const timestamp of [when + 1, 'invalid-timestamp']) {
      db.query(`UPDATE posts SET posted_at=? WHERE id LIKE '%:113'`).run(timestamp);
      const preview = await previewKorSplit(db, when);
      expect(preview).toMatchObject({ status: 'skipped', reason: 'invalid-or-future-donor-timestamp' });
      expect(db.query(`SELECT posted_at FROM posts WHERE id LIKE '%:113'`).get()).toEqual({
        posted_at: timestamp,
      });
    }
  } finally {
    db.close();
  }
});
test('missing, edited, disabled and expired sources do not produce a new card', async () => {
  for (const [sql, reason] of [
    ["DELETE FROM posts WHERE id LIKE '%:114'", 'missing-or-ambiguous-source'],
    ["UPDATE posts SET text='Different offer' WHERE id LIKE '%:114'", 'unreviewed-or-future-source'],
    ['UPDATE sources SET enabled=0', 'disabled-or-missing-source'],
    ["UPDATE posts SET cluster_id='unrelated' WHERE id LIKE '%:114'", 'unexpected-source-cluster'],
  ]) {
    const db = fixture();
    try {
      db.exec(sql);
      expect(await previewKorSplit(db, when)).toMatchObject({ status: 'skipped', reason });
    } finally {
      db.close();
    }
  }
  const db = fixture();
  try {
    const preview = await previewKorSplit(db, cutoff);
    expect(preview).toMatchObject({ status: 'skipped', reason: 'expired-no-replay' });
    expect(preview).not.toHaveProperty('canonicalCard');
    const first = await previewKorSplit(db, when);
    if (first.status !== 'previewed' || !('to' in first)) throw Error('expected first preview');
    db.query("UPDATE posts SET cluster_id=? WHERE id LIKE '%:113'").run(first.to);
    expect(await previewKorSplit(db, when)).toMatchObject({ reason: 'destination-occupied-review-required' });
    db.query("UPDATE posts SET cluster_id=? WHERE id LIKE '%:114'").run(first.to);
    expect(await previewKorSplit(db, when)).toMatchObject({ reason: 'already-assigned' });
  } finally {
    db.close();
  }
});
