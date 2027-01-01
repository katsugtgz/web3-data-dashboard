# Drops: compact feed vs. per-post evidence

## Before the fix

Production, 2027-01-01 from ~20:03 WIB: score-order cursor reached its natural end after ten pages: **962 unique public feed IDs**, no duplicate page entries. 118 previews ended in an ellipsis, 158 listed exactly four normalized actions, 537 had no normalized actions, 240 had no action links, and 210 had neither actions nor links. 18 displayed source numbering inconsistent with the structured count and were flagged for follow-up. These are overlapping indicators, not counts of confirmed lost original steps: a post may legitimately contain four steps or none. The 800-record newest-order cross-check is not another 800 independent cards. Pagination was live, not an atomic D1 export. The 100-card static fallback showed 9 ellipses, 36 four-action rows and 33 rows with no normalized actions.

MMIX `c43cdc420e2d18a38623591890d16ec15f870345`: the stored preview enumerated seven actions and ended midword. Its four displayed actions were a cluster-level selection, not the seven source-specific instructions. Opening Details repeated the already shortened summary; removing CSS clamping could not restore the omitted content. [Public source reference](https://t.me/infomindao/42619) returned HTTP 403 from the audit runner; that is not an independent transcription of the original.

## Contract and verification

- Compact feed remains small; aggregate/legacy steps are not an original transcript.
- GET `/drops/<lowercase 40-hex public ID>/sources.json` recomputes the current public projection and returns attributable, as-captured text and independently parsed actions for eligible displayed references. HEAD uses the same visibility and conditional checks, but returns no body. This endpoint performs no external fetches, wallet operations, D1 writes or AI inference.
- `captured` means “as stored by the collector”, not “independently verified against today's edited post.” Preserve explicit limits, unavailable content, source order and original link. Previous copies/fallback may not contain source text; never fill gaps from another publisher.
- Per-item bounds: 10 displayed refs, 64 KiB combined stored text and URL metadata selected for return to the Worker for content checks per open (D1 still inspects row/length metadata to enforce the limit), 8 KiB UTF-8 displayed per post, 24 extractable actions per post. Unsupported, unsafe, ambiguous and mixed recap sources do not expose a body. Embedded media and Telegram anchor targets are not reconstructed from labels.
- Regression: `bun test worker/test/source-details.test.ts worker/test/source-step-fidelity.test.ts`. Includes visibility, two distinct IDs, conditional requests, two publishers, duplicate identities, size bounds and seven numeric source steps. Use new and score sorts, offline fallback, desktop and mobile Details for release checks.
- Deployment verification is a separate step: compare exact post identity, step count, raw capture and status on the deployed Worker, then in Pages. A green CI/health check is not proof of source fidelity for every upstream.

## Reproduce browser checks locally

This optional fixture harness intercepts all browser traffic; it does not use production credentials or query live data. From the repository root, use installed Playwright Core and Chromium, and build a same-origin test bundle rather than embedding the production Worker origin:

```sh
VITE_STATIC=1 VITE_API_BASE=same-origin bun run build:pages
PLAYWRIGHT_CORE=/absolute/path/to/playwright-core CHROME_PATH=/absolute/path/to/chrome bun run qa:drops-browser
```

Run the regular unit/build tests separately. The six fixture scenarios exercise desktop/mobile live success, unavailable data and offline fallback; they do not verify today's deployed Telegram source.
