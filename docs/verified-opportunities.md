# Reviewed campaigns, Other offers, and historical Telegram posts (#29)

## Pipeline and evidentiary boundary

- Raw Telegram HTML → parsed source post → exact-source match in `shared/opportunities.ts` → bounded `campaign_observations` table (one latest post per campaign per channel). A transaction failure leaves that post behind the normal retry cursor. The record is separate from a Drops cluster, its score, and the 100-row display limit.
- New issuer/campaign: add a stable campaign ID, reviewed HTTPS action/evidence URLs, distinguishing signals, honest terms, review date and review-by. Direct evidence or a reviewed post is required. Do **not** resolve untrusted redirects, promote an entire digest, or trust text containing “free.” Unreviewed sources can still appear as normal Drops; they are not automatically certified. The dated catalog is intentionally incomplete.
- The Worker joins observations to enabled sources. Airdrops reconstructs cards from reviewed terms; no scraping of account pages or action execution. The static writer uses the same projection. A missing observation table suppresses Telegram promotion, not the existing catalog; it logs a bounded diagnostic. Cached responses use new keys. Web and old snapshots retain defensive filtering.
- Known issuer offers can appear without Telegram (discovery source is then null). Official evidence: [AI Grammatic](https://aigrammatic.com/pricing), [Sally](https://www.sally.io/pricing), [GitHub Education](https://github.com/education/students), [Gemini Indonesia](https://gemini.google/id/subscriptions/?hl=id). The 30-day Sally trial is real, card-free and opt-in; the separate card-required 30-day Example fixture is synthetic and never shipped as a listing. Dates, availability and charges are not inferred from “free.” Null is unknown, not false. Expired review windows/claim deadlines remove stale entries.
- Reviewed [ZEST Season 1](https://app.zestprotocol.com/points?wallets=true) stops at 10 Dec 2026 12:00 UTC; [NOYA](https://app.noya.ai/allocation) only checks allocations, with automatic distribution. The MOAI **post** said waitlist and TBA, not “mint live.” Current waitlist availability is unconfirmed; do not extend its short review window without fresh issuer evidence. Check D1 before drawing conclusions about old ZEST cluster attribution.

## Offline reproduction

```sh
bun scripts/replay-opportunities.mts worker/test/fixtures/issue29-telegram.json 2026-11-30T05:13:00Z
bun test worker/test/opportunities.test.ts src/components/OpportunityTerms.test.tsx
bun run typecheck && bun test && bun run test:py
bun run check:cjk && bun run check:gambling && bun run check:tasks && bun run build:pages
```

The dry-run reads six attributable public post excerpts; output is three campaign observations (MOAI, ZEST, NOYA) and no other promotions. The captured two-source Muse cluster includes an extension-install URL and a referral shop; neither proves an issuer credit offer. Tests inject the original source, timestamp and relevant links into local Telegram HTML and exercise the poller, cursor, in-memory D1, live HTTP handlers, static Pages copy, term rendering, unknown/false, expiration and disabled channels. No paid API, production D1 or wallet needed.

TDD: at baseline `06e53d5`, the Nodiens, ZetaChain and Muse parser cases returned true; catalog had no Other filter (four red). Against the implementation all four pass. Separate new regressions reproduced missing-table API failure (rather than HTTP 200) and the historical two-source Muse cluster slipping through; both pass after fixes.

## Rollout, risk and rollback

1. Apply additive migration 0010 **before** deploying code. The existing release workflow orders these steps. Verify core catalog and Drops remain accessible without waiting for a poll. Rollback is a code revert; leave the unused additive table in place. Do not drop data or rewind cursors.
2. Existing Telegram cursors intentionally do not rewind. A prior cursor of 114 skips #110 in the regression. A missing public result alone does not identify why. Before any backfill, inspect the affected sources, posts, cluster IDs, evidence rows and cursor in an **authorized read-only environment**. Compare stored event timestamps and current enabled-source flags.
3. Generate the dry-run for a bounded allowlist of source/post IDs; re-fetch/compare original public posts and re-check official identity, current availability and deadline. Review expected inserts/replacements, leave disabled sources/expired offers alone, and export old evidence rows for rollback. For the three historical posts, original IDs: airdropfind/130125, knto_alpha/110, atoms_research/12254. An edited/deleted source requires re-review, not blind replay.
4. Only after separate operator approval: replay reviewed observations using the idempotent recorder, one source at a time; do **not** reset the cursor, replay unrelated posts, rewrite cluster history or run a remote write from the preview script. Compare the public Worker, its ETag, static snapshot and dashboard search. To undo a backfill, restore only its exact previous observation rows.
5. Public endpoints and Pages are separate releases. If stale terms or misclassification are reported, remove/fix the specific reviewed campaign (or expire its review window), rebuild/redeploy normally, then verify both surfaces. If feed filtering would leave an empty snapshot, the build refuses publication instead of overwriting the previous good one.

This change does not claim that production D1 has been queried, backfilled, or deployed.

### Public policy regression checks

- The shared filter recognizes normal encoded paths, SPA hash routes, Telegram preview links and gambling provenance assets. Worker cache revision 4 (Airdrops revision 5) avoids replaying previously cached bodies; frontend hooks still filter old live and fallback data. The Bun host sanitizes its own fallback JSON even if it starts from an older bundle. Pages still validates snapshots before publication.
- The committed Jupiter snapshot had a paid Gacha task; only that task was removed. [Jupiter's 25-USDC pack](https://jup.ag/gacha/packs/ejup_poke_25) confirms paid random packs with a USDC buyback; [GIWATER's docs](https://www.giwater.finance/docs/guide/gacha) describe test USDC and test-only values. Neither “gacha” nor free collectibles alone are blocked.
- Local Chromium exercised both a seeded dirty API and a seeded dirty fallback: Polymarket searches on Drops and Airdrops found no listing; the old Predictions hash/sidebar and seeded legacy crypto row did not render. A normal Bitcoin row and the verified Other offers still rendered. This is not a production deployment check.

- Opportunity expiry is enforced while the browser keeps last-known data: it removes expired cards and any open detail drawer at cutoff even if the refresh failed, and rechecks the brief target at copy time. The Worker caps both browser and edge freshness at the earliest visible campaign review/deadline; a cached ETag cannot keep an expired campaign active.
