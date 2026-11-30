# #33 · participation costs

Regression: the 2026-11-30 public Worker capture for `arndxt:solana-mobile-334e4415` said $10 for a task requiring ownership/pre-order of a Seeker. The stored JSON fixture is the original public card (not a wallet or a user record). The CSV fixture replays its captured task wording; it is not claimed to be the entire upstream spreadsheet.

- Red on base 44bc69e: importer and D1/public API tests both returned 10 instead of unknown. Legacy cards with the same synthesized values should be corrected before a new ingest.
- After: parsed source and legacy D1→Worker API, Pages boundary, and Cards/Compact/Details show **Entry fee: Tidak diketahui; Device: Solana Seeker; Source: arndxt; Status: Open**. No $10, no $0 inclusion. Known official zero (GIWA testnet) still passes. Gas, estimated USD, hardware and staked capital are not verified entry fees. An issuer's own sourced amount is distinct from a third-party report.
- Mock live and HTTP 503→snapshot were each exercised in fresh Chromium profiles at 320 and 1280 px. Document scroll widths: 320/1280 respectively. Compact mobile table: 294 px; open mobile dialog: 318 px. Enter opened details; Tab remained inside; Escape restored the activating button's focus. No public signup, wallet, or production mutation.

Re-run:

~~~sh
bun test worker/test/participation.test.ts src/components/Participation.test.tsx
VITE_API_BASE=same-origin bun run build:pages
# Point these at an existing installation; the repo adds no QA or runtime dependencies.
PLAYWRIGHT_CORE=/absolute/path/to/playwright-core CHROME_PATH=/path/to/chromium node scripts/check-participation-browser.cjs
~~~

Compatibility: public task cost uses its existing -1 sentinel for unknown; project costNum is omitted. A stale adapter may lose a genuine free label when its old defaults are indistinguishable from a reported zero; prefer conservative display until fresh evidence arrives. No DB migration. Roll back the slice by reverting its commit; previously ingested unknowns should not be reconstructed as historical guessed prices.
