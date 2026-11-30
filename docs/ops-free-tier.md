# Radar on Pages + Workers/D1 Free

No paid services or srv2 are required for the changes in issue #33. Keep the existing public Pages origin and Worker routing; this PR does not dispatch a Worker deployment, run D1 migrations remotely, or change cron. Pages continues to publish via its existing workflow on merges to master.

## What is verified

- Active tab first; Footer Sources waits for primary paint. Drops can additionally load the curated Airdrops index after paint, only if a displayed feed item has a curated link. Tab revisits reuse the matching view's validators.
- A quota-like HTTP 429 or D1-like HTTP 503 can fall back to a bundled Pages snapshot with its **own** data timestamp. When a successful live payload is already displayed, a failed refresh keeps that payload and its timestamp instead of downgrading or marking the old data fresh. The status shows its origin and stale state. The client makes no immediate repeat request to the live API; normal polling/manual refresh still apply. Other HTTP 4xx errors are not silently replaced.
- See [repeatable Chrome benchmark and measurements](evidence/issue-33/feed-startup.md). A controlled browser lab tests the fallback contract, not how a production account exposes a real Cloudflare quota error.

## Track three things, not one

| Signal | What to watch |
| --- | --- |
| **Worker activity** | Real invocations and error breakdown by route over UTC days, including direct traffic, preflights, redirects and pagination. A CDN cache hit, a Worker-side cache hit and a browser ETag 304 have different costs. Do not use client poll counts as exact Worker invocations. |
| **D1 budget** | Daily rows read **and** written, per query/DB attribution and free limits; statement bytes are a separate constraint. Review read amplification and index-write cost. No measured production D1 headroom in this PR. |
| **Ingest lag** | Last successful payload timestamp and per-source newest ingested post or last source scan. Also track last attempt time/result. Compute observation lag per source from a known public fixture or source event; absence of new posts is not alone proof an importer is broken. Compare to the data actually served by the [browser-origin readiness check](feed-freshness.md). No measured production lag improvement in this PR. |

A continuous foreground page on one tab has these **timer-only** steady-state estimates, not daily account traffic (excluding initial mount, tab changes, refresh/online/visibility catch-up, cursors, fallback traffic and any other clients):

| View | Timer cycles/min | Timer cycles/24h |
| --- | ---: | ---: |
| Previous all tabs at once | 2⅓ | 3,360 |
| Drops + Sources | 1⅓ | 1,920 |
| Drops + Sources + curated-link enrichment | 1⅚ | 2,640 |
| Airdrops or Markets + Sources | ⅚ | 1,200 |
| Meta + Sources | ⅓ | 480 |

The reviewed GIWA checklist entry carries a curated link, so a loaded Drops tab always uses the enrichment row. The plain Drops row applies only before the first feed result or when the feed failed.

Sources is one shared timer. Pages static reads, unchanged responses, skipped background ticks and extra cursor/connection requests mean request counts will differ from those estimates. Measure authenticated account analytics only with authorization; do not infer headroom from one browser trace.

Cloudflare documented Free thresholds checked 2026-11-30: [Workers: 100,000 requests/day](https://developers.cloudflare.com/workers/platform/limits/); [D1: 5 million rows read/day and 100,000 rows written/day](https://developers.cloudflare.com/d1/platform/pricing/); [100,000 bytes per SQL statement](https://developers.cloudflare.com/d1/platform/limits/). When daily D1 row quotas are exhausted, [queries can fail until 00:00 UTC without changing stored data](https://developers.cloudflare.com/changelog/post/2026-09-01-d1-free-tier-limit-enforcement/). Prefer labeled stale content and slower polling/source refresh over increasing paid limits. Do not change production cadence or switch origins based only on these estimates.
