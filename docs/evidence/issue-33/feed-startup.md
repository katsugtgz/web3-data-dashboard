# Issue #33: Drops correctness and cold startup

Measured locally on 2026-11-30. Base `44bc69e`; integrated implementation `aabaec1`. Production builds, not a measurement of real users, Pages/CDN, or the public Worker. The later Sources label-only patch is covered by a focused smoke test; timing numbers below are tied to the measured build.

| Measure | Base | Feed/startup head |
|---|---:|---:|
| First card, median (range), ms | 4,910 (4,908–4,916) | 4,194 (4,189–4,198) |
| First card, p90 (nearest rank), ms | 4,916 | 4,198 |
| First-party resource entries incl. navigation, median (range) | 14 (14–14) | 16 (16–16) |
| First-party transfer bytes, median (range) | 1,248,216 (same in all runs) | 746,641 (same in all runs) |
| Data requests initiated before first card | Drops, Airdrops, Markets, Sources | Drops only |

[Per-run metrics](startup-results.json) · [10 cold-run HARs (ZIP; no response bodies)](startup-har.zip).

The integrated build has four additional small JavaScript chunks and two fewer data transfers in this waterfall: total requests increased while transfer bytes and first-card time improved. With only five runs per build, nearest-rank p90 is the maximum; it is not a user-traffic percentile.

### Method

- Same loopback origin and initial URL `/#drops`, base snapshot fixtures, Vite production build with `VITE_API_BASE=same-origin`, uncompressed HTTP, blocked third-party traffic. No credentials. Mobile emulation (390 × 844 CSS pixels, DPR 2, touch) in headless Chrome 158.0.8127.89 on macOS 26.7.2 arm64, not a physical phone. No CPU throttle; network latency 80 ms, 200,000 B/s down and 100,000 B/s up.
- Five fresh browser contexts for each build, disabled HTTP cache, service workers blocked, interleaved base/head order. The first animation frame after the first real `article.feed-card` enters the DOM approximates first-card render; it is not LCP or verification of on-screen pixels. Totals use first-party Navigation/Resource Timing entries after a 1.5s observation window and network idle. Browser-initiated favicon requests and failed external requests can appear only in HAR; reported bytes/counts use the same Resource Timing definition for both builds.
- Final build starts Sources after a paint opportunity. When a Drops item actually carries a curated reference, it can load the card index after the primary panel for clickable enrichment. Fixture had no such reference. Not a claim of zero auxiliary requests after first paint.

### Correctness and regression

- TDD: `each sort owns its root, cursor, resume and polling validators` failed on original client (`sort missing in /feed.json`); final focused Bun run: 10 passed. Each sort owns its data/ETags/cursors; switching tabs or sort aborts previous requests. Snapshot fallback is explicitly scoped to the snapshot, not the newest records of the entire live dataset.
- Real Chromium on built bundles with controlled API: delayed score vs immediate Newest; two cursor pages of disjoint IDs per sort; only Newest titles remained after the old request's completion window. Searching “dawn” showed exactly one match in two loaded IDs. Keyboard tab activation, browser Back preserving query/sort, and direct `#drops?sort=new&q=dawn` passed. Simulated HTTP 429 → labeled snapshot → online API recovery → HTTP 503 retaining successful live content/time passed. The post-benchmark Sources regression independently verifies retained live source health with a failed-refresh label.
- Static-only build: cold deep links to Drops, Airdrops, DeFi and Meta requested only the corresponding primary snapshot (none for Meta). No unintended market/airdrop fetch before first Drops card on any head run.
- Branch checks: 1,083 Bun tests, 46 Python tests, typecheck, Pages build, snapshot anti-gambling and task manifests passed. React Doctor 0.9.23: no issues found. Uses the existing Worker, ingestion policy and fallback formats. No production write or deployment.

### Reproduce

1. In isolated base and head checkouts, `bun install --frozen-lockfile`, then `VITE_BASE=/ VITE_API_BASE=same-origin bun run build:pages`. Keep each output directory. For optional static deep-link tests, separately build head using `VITE_BASE=/ VITE_STATIC=1` with no API base.
2. Use an installed Playwright/Chromium (not a project runtime dependency). Run the script from head:

```sh
PLAYWRIGHT_MODULE=/absolute/path/to/playwright-core/index.mjs \
CHROMIUM_PATH=/absolute/path/to/chrome \
node scripts/bench-radar-startup.mjs /absolute/base-dist /absolute/head-dist /tmp/radar-qa /absolute/static-dist
```

Produces HAR files, raw per-run JSON and a failing exit on regression. `SMOKE_ONLY=1` skips the slow benchmark and runs interactions only. Revert this frontend change to roll back; no data migration or endpoint/origin cutover.
