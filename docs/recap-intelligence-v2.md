# Recap intelligence V2: evidence-first linked directories

## Scope

Telegram roundups can combine project names, tasks, amounts and dates belonging to different opportunities. The parent is not an individual opportunity. A linked original becomes a **review candidate**, never a claim of verified rewards or eligibility. The Worker still ingests independent native posts through its existing relevance and safety checks. No production D1 writes, backfill, external-link fetch, or model calls are needed for this change.

### Native index detection

- Exact WINGFO structure remains supported (actual captured 2026-11-30 fixture: 16 named project references, 8 originals present, 4 actionable preview candidates).
- Explicit generic recap headings plus at least two differently named, standalone list rows with exact same-channel, older message links. Supports canonical `https://t.me/channel/123` and public preview `https://t.me/s/channel/123`. Plain HTTP references of the exact same message path canonicalize to HTTPS without fetching; match raw path before URL parsing; reject userinfo, port, invite/private paths, extra segments, query/fragment, unsafe IDs, foreign channel, self/future IDs, navigation/category labels, insight section. Ambiguous mixed direct narrative or standalone external action remains on normal native parsing instead of guessing.
- Capture bounds: at most 128 anchor records and 20 child references per recap. Normalize duplicate spellings by canonical message ID; conflicting labels hold that row for review; capture/child cap overflow marks the whole report incomplete. No arbitrary link fetching or recursion.
- Require every native Telegram widget's exact `data-post` channel and positive safe decimal message ID; reject contradictory same-ID bodies/timestamps and missing dates rather than stamping current time. Exact repeats deduplicate.
- In a normal poll a recognized index advances the parent cursor but never inserts the parent or replays native messages below the cursor. The static fallback omits that index parent and uses independent originals already in the capture.

### Reversible legacy read projection

The reviewed fixture (worker/test/fixtures/reviewed-mixed-recap-20261231.json), copied verbatim from the committed Dec31 public snapshot at master `63a5e3f8bf1cc65022888c62ed2b27c094ea132d` (generatedAt `1798719306000`) contains four aggregate records with no attributable action links:

| public ID | Evidence in captured card alone | Why hold |
| --- | --- | --- |
| `e3e2d0f58ea6261a39d3832eb2aa5140f233974f` | Pegasus roundup; 100,000 $SEAS reward; GO BULL WAITLIST task | Different project terms on one card |
| `8ed32699d87fb00fb85326db9ba6370a421dbf33` | Pemulung AIRDROP TODAY lists Qubera, OKX, Combo, others | Index, duplicate visibility of separately sourced projects |
| `f33a2d185c4f3eb52a1c2fd0e2ef807c612ed719` | Multi-governance DeFi news; Dec31 deadline and unrelated ZKC staking/claim steps | Cross-project deadline/steps |
| `3f63a1d44258299083d3f53b315bc2fb89775a97` | Base monthly launch roundup misnamed ForecastFDN | One mention is not an independent opportunity |

These are historical committed evidence, not a fresh production recurrence claim. The public projection guard requires the exact ID, project, empty link set, no domain, exact source count, source permalink/timestamp set and observed summary markers. Different or new evidence requires re-review. It emits stable reason `reviewed_mixed_recap_index` and shares the existing public-noise gate across live query, stored read model, frontend, server and static output. Original capture retained in `worker/test/fixtures/reviewed-mixed-recap-20261231.json`. Feed HTTP cache revision bumped. No source/project blacklist, no mutation, no cluster deletion/reset. Reverting the gate is the rollback.

### Review artifact

```sh
bun scripts/preview-wingfo.mts <saved-public-channel.html> <capture-time-ISO8601> [channel]
```

Defaults to infomindao for compatibility. The offline output is a list of `{parent,parentPostedAt,children}`. Each child has reference `msgId`, cited `label`, section (`new|update|listed`), and status:

- `candidate`: exact same native source permalink and timestamp already captured; label independently matches source-derived project/headline; source is independently relevant and has HTTPS action on the source parser’s attributed project domain (not proof of first-party ownership); no evidence of past or unresolvable explicit deadline.
- `missing_from_capture`: original was not present, or was held due to contradictory/invalid native evidence.
- `not_supported`: present but stale, after parent/capture timestamp, nested/index, missing a relevant action, identity mismatch, or invalid/expired explicit deadline.
- `conflicting_evidence`: conflicting row labels or incomplete bounded anchor capture.

Where source evidence exists the row includes source permalink and original postedAt. The parent is not a source timestamp for any child. Reports are non-authoritative review inputs only, not a public feed producer. The optional RecapContext UI now accepts an explicit review report only on an existing independently sourced card with the same canonical URL and timestamp. It rejects incomplete or invalid reports, refuses child timestamps after the parent, and defaults collapsed. **No live producer or feed API wiring is enabled**; normal UI is unchanged without a report. It never creates a new opportunity. Synthetic browser QA passed at 320/390/768px, light and dark.

## Optional AI shadow (future, never publication authority)

Use the offline recap review as an input contract, then construct a separate typed manifest from the native original (not parent labels or text). Required deterministic fields: parent exact ref/publishedAt and verified child refs; child exact ref, captured original timestamp, verification timestamp, capture status, evidence hash and independently sourced text spans. Check same channel, exact linked child ref, no duplicates/conflicts, missing/expired/orphaned evidence or nested parents, and no historical replay. Assign bounded opaque case/span IDs and fixed enum-valued signals. Clef-flash only selects advisory statuses/evidence aliases; no untrusted raw URLs, text instructions, or cross-project facts, no changing original claims. Invalid response/unknown usage stops inference and retains deterministic artifact. GLM-4.7 Flash or Gemma may benchmark extractive arrangement separately. Preserve existing account-wide Workers Free cap, including scheduled watchdog and other jobs; no paid fallback. Do not wire this prototype to real calls or expose output as truth until independent real evaluation demonstrates quality and quota headroom. A stronger model cannot recover information discarded by the evidence projection.

## Local tests

```sh
bun test worker/test/telegram-recap-index.test.ts worker/test/reviewed-mixed-recap.test.ts worker/test/wingfo-recap.test.ts worker/test/telegram.test.ts
bun run typecheck && bun test && bun run test:py
bun run check:cjk && bun run check:gambling && bun run check:tasks && bun run build:pages
```

Synthetic generic directory tests are not new public Telegram captures; historical snapshot fixture is copied verbatim from the pinned committed artifact. Fresh direct Telegram/live confirmation was unavailable during audit. No automatic backfill. Missing child originals require a separate bounded reviewed recovery with canonical source evidence, preserving original dates.
