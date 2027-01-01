# Radar self-healing V1 — offline projection + watchdog repair plan

Base verified from GitHub: `63a5e3f8bf1cc65022888c62ed2b27c094ea132d`. This branch subsequently incorporates the current master merge. It is **not deployed**, made no model calls, and performed no direct D1 writes. The watchdog’s unchanged public GET to `/feed.json` may trigger existing Worker read-through D1 maintenance. The planner remains report-only; exact duplicate projection is a narrow production-path change after merge/deploy. No autonomous code patching or commands. This is an AI-advisory data-quality tool, not an autonomous agent with infrastructure permissions.

## Components and integration

- `watchdog/repair-plan.ts`: report-only triage. Group known finding rule and hashed entity across surfaces into stable incident keys; record surface fingerprint, status and blockers. Findings are untrusted data. A watchdog finding can be a false positive. Current report has no exact raw rows, capture byte provenance or authoritative deadline/parent link proof; **every action is blocked**. This avoids inventing proof from excerpts. `actions: []` is intentional. Plan is useful for machine-readable incident triage, not automatic remediation. No recovery claim from missing observations. It discards raw text, URLs and arbitrary unknown rule names.
- `watchdog/run.ts`: uses the TS planner to produce `repair-plan.json` alongside existing report artifacts. The existing GitHub workflow already saves the whole `watchdog-output/` directory; no secret-bearing job or new permissions required. Existing audit exit handling unchanged. This artifact is **planner-only**; the existing watchdog job also runs the isolated projection tests.
- `shared/publicDrops.ts`: automatic exact repeated-ID row projection in the already-shared browser live/cache/fallback and Pages snapshot paths. Canonical JSON matches all fields, ignores only object key order, preserves array order and exact IDs. Entire conflicting groups remain unchanged. Non-JSON/oversized groups stay unchanged; no mutation or provenance merge. The helper reports an internal removed count without changing the API schema. Input remains the rollback source; revert the code to disable. This does not repair the raw Worker database or guarantee raw endpoint deduplication.
- `watchdog/repair.py`: tested standalone canonical row projection; never runs commands or requests. A caller provides an exact validated, fresh, bounded capture from **trusted adapter** (integrity digest is not authenticity). Captures must include surface, revision, observed timestamp, content timestamp, full raw JSON rows, canonical row digest and coverage. This is not connected to live ingestion. Generalized roundup recognition remains in `worker/src/normalize/linkAttribution.ts`; narrow WINGFO recognition is in `shared/telegramRecap.ts`. The Python prototype duplicates only that established narrow WINGFO guard as an offline proof example, not a new production parser.
- `watchdog/test_repair.py`: stdlib Python offline tests. No new dependencies.
- `watchdog/repair-plan.test.ts`: Bun tests to run in repo CI. Node runtime import smoke also passed in the offline prototype.

## Safety and deterministic repair rules

| Rule | Evidence required | Action in local read-time projection |
|---|---|---|
| Exact duplicate | Same entity ID, identical canonical full JSON row within one trusted capture; distinct variants are review-only | Keep first; remove exact additional copies |
| Invalid row | Identity absent/blank or firstSeen/lastSeen not positive integer, reversed, or too far in future | Exclude from projection, leave source rows intact |
| Expired | Explicit ISO instant with timezone, equal deadlineAt and reviewed exact full-row digest+source references; no later post | Hide from active list, source preserved |
| Mixed parent | Existing exact WINGFO title + source match; generic parent requires reviewed immutable manifest matching full exact row hash and all source refs | Hide parent only; never synthesize children, backdate or remove independent child evidence |
| Digest | Existing evidence-bound text choices only, no generated facts | Regenerate using existing bounded digest worker; failed choice uses existing deterministic fallback. Not implemented by planner; no retry/extra invocation from this package |

Static reviewed manifest is an import/parameter from reviewed code, not an HTTP or model field. Exact payload and state hashes bind actions; application recomputes the plan and refuses tampering or stale revisions. Models may advise, but `advice` is ignored in authorization. Unknown/stale/unavailable or partial observations never close incidents. Even a complete source cannot prove removal by absence; only exact surviving single copy can mark duplicate resolution **on that observed surface**. Other surfaces stay open. Generic parent/expiry are not closed automatically.

Bounds: 800 rows per surface, 8 MiB canonical rows, ≤20 repairs/removed rows per transaction, ≤4,096 incidents; live content >6h denied conservatively (existing feed SLA 24h, this policy is narrower). Snapshot >30h denied. Capture observed >15 min ago denied; future timestamp or bad revision/checksum denied. Nonempty→empty projection denied; keep last known valid generation in future integration. Quarantine receipt includes recheck-by timestamp (3h) and is per-generation, not perpetual suppression. Same capture/row/indices is idempotent. Rollback requires exact current post-projection hash and original hash. Local receipt is an opaque frozen bytes record and accessor values are decoded copies; persisted records require trusted integrity-checked storage. Receipt carries original/projected rows only in local offline prototype; publish **only** plan/aggregate hashes and counts, not raw rollback payload. No state persistence or cross-process atomicity claimed.

## Future integration after independent review

1. Use existing audit read adapter: capture immutable full rows or own in-memory canonical payload; verify exact source/surface and trusted workflow revision. For paginated live feeds, verify consistency (not just duplicate IDs across changing cursors); treat incomplete captures as observations, never complete evidence. Do not fetch arbitrary URLs or use privileged endpoints. Do not pass untrusted data into shell/Markdown instructions.
2. Put deterministic guard at existing shared read-time projection used by Worker and Pages fallback (coordinate recap lead to avoid two conflicting filters). Keep original D1 source data untouched. Apply narrow allowlist only, bounded by generation. Cache last-known-good independently per surface; atomic compare-and-swap by immutable digest, no overwrites from stale captures. Local read-time result automatically releases/rechecks when the original data changes, not by aged timeout. No implementation of atomic publish is in this prototype. Exact repeated identical rows are the one narrow production projection already implemented in this branch.
3. Watchdog 3h: emit plan and independent replay receipt. After offline tests and shadow quality checks, approve fixed allowlisted pure transformations once. No step-by-step confirmations for those proven rules. Uncertain cases retain source and become one deduplicated human review, not automated code modifications or D1 surgery.
4. AI: existing Clef-flash typed probability, Gemma or benchmark-selected summary model. Budget shared 10,000 neurons per UTC day and existing max ~7,880 estimated; no new inference for this planner, no retry/paid fallback. Advisory selection cannot authorize repair; preserve exact source IDs, time and provenance.
5. Rollback: revert projection version or atomically restore last valid generation after checking hash (not blind replays). Disable repair mode, keep raw source evidence and ledger.

## Validate
```sh
python3 -B -m unittest discover -s watchdog -p test_repair.py
bun test watchdog/repair-plan.test.ts
bun run typecheck
bun test watchdog
```
Tests use synthetic rows plus committed `data/snapshot/feed.json` replay (injected duplicate is synthetic); no model quality claims. Repo gate verification and PR/merge/deploy are parent-owned.
