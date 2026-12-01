# Drops parser replay: KOR and casual airdrop chatter

## Evidence
- [KOR source](https://t.me/knto_alpha/114) and [chatter source](https://t.me/airdropalphs/2768) are real public Telegram posts. Fixture contains excerpts, not previous AI-generated summaries.
- The read-only Worker capture `generatedAt=1796033713000` returned both stale cards in **Drops**, across score and newest sorts: `90dd35d72250eaebfb53779ad6b6670815ac7c35` (Knto/KOR mixed with other announcements) and `b8772664d47e161d228331be2c08e8b0fe1c4206` (Web3 Project / chatter). Neither is a missing Airdrops catalog entry.
- [Official Gate announcement](https://www.gate.com/help/annlist/others/102569) corroborates KOR Protocol, Launchpool #385, 36,000,000 KOR pool, capital needed (USDT/GT/KOR), and the deadline 4 Dec 2026 at 14:00 UTC. The public Drops output uses the reviewed announcement, not an affiliate wrapper; staking capital is not an entry fee or a free claim.

## Verify the patch
```sh
bun test worker/test/kor-chatter.test.ts
bun run typecheck && bun test
bun run check:cjk && bun run check:gambling && bun run check:tasks && bun run build:pages
```

The read-time filter also drops the known old chatter row after normalization or an AI summary rewrite, but does not delete rows from D1. The original source link remains attached to a newly indexed KOR item; no claim, wallet connection, crawler or external redirect is involved.

## Historical Knto row
This patch deliberately does not rename or rewrite a mixed legacy cluster. Existing Telegram cursors are not rewound and the worker intentionally retains a post's existing cluster during an idempotent replay. If historical repair is still needed, inspect the old Knto cluster and the pinned #114 row first; dry-run re-indexing #114 to the canonical issuer in an isolated copy. Preserve unrelated posts and their evidence, recalculate both affected aggregates (or remove only the empty one), then compare the public score/new sorts and snapshot. A skipped or already-ended promotion is not a reason to reactivate the campaign. A production operation requires explicit approval and rollback records. None was executed here.

### Rehearse the #114 split offline

A read-only Dec 1 Worker capture (`/feed.json?sort=new&limit=100`,
`generatedAt=1796131268000`) still listed #114 **and** #113 under the old Knto
ID above. A feed response exposes only selected source links; it is **not** an
authoritative list of the cluster's members. Do not reconstruct from the card.

From the repository root, use an **existing, trusted local SQLite backup** with
the `posts`, `clusters` and `sources` tables. No live export or D1 credentials
are needed by the command. With no backup, run the synthetic test instead:

```sh
bun scripts/preview-kor-split.mts /path/to/local-backup.sqlite
bun test scripts/preview-kor-split.test.ts worker/test/kor-chatter.test.ts
```

The command opens the file **read-only**; it never opens a remote connection,
writes SQL for production, or rewinds a Telegram cursor. It matches the exact source URL and stored identity, and checks the event
and staking markers in the text. It does not require a byte-exact text hash. It reads up to 513 old
cluster members (including a sentinel) and refuses more than 512 with
`too-many-donor-members`. It stages at most 512 in temporary **memory**, rebuilds the legacy aggregate from
the remaining neighbors while retaining their original source records, and
runs the normal Worker ingestion and feed query on #114. Look for
`status: previewed`, `originalPosts = preservedNeighbors + 1`, a single
canonical card with the Gate announcement, staking requirement and original
timestamp, and the canonical ID once in each public sort. If #113 is the newest remaining source and the legacy aggregate still passes
public filtering, it becomes that card's newest evidence. `legacyAfter`
is the filtered public view and can be null even with preserved neighbors.
The regression uses synthetic actionable and non-actionable #113 text,
not the original #113 body.
The output marks `scope: isolated-slice-not-live-parity`. The preview neither
loads live known-domain, platform or Surf inputs nor ranks against unrelated
cards. Safety verdicts, `verifiedDomain`, enrichment and rank may therefore
differ from production.

The preview refuses an occupied destination, ambiguous source or changed event/staking markers,
disabled source or unexpected cluster. At or after 4 Dec 2026 14:00 UTC
it reports `expired-no-replay` instead of staging a new card. An optional ISO
timestamp is for historical reproduction only, not for authorizing late replay.
This is **not** a live data fix: deploying the code or merging the PR alone
does not move any D1 row. Never use a synthetic fixture as a production patch.

Historical previews also refuse invalid donor timestamps or any donor post
later than the selected instant; they do not silently drop that evidence.
