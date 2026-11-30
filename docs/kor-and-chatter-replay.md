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
