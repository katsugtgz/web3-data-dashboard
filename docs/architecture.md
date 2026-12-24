# Architecture, Local Development & Deployment

This document holds the technical architecture, ingestion cadence, local development workflow, verification gates, and deployment notes for **Web3 Radar** contributors and self-hosters.

---

## System Overview

Web3 Radar runs on **$0 infrastructure** (Cloudflare Workers free tier + D1 + GitHub Pages + GitHub Actions), with an optional self-hosted Docker/SQLite server (`server/`).

- **Frontend (`src/`)**: Vite 8 + React 19 + TypeScript 7 deployed to GitHub Pages. Polls Worker edge-cached JSON endpoints (`/feed.json`, `/airdrops.json`, `/markets.json`, `/sources.json`) using `ETag` (`If-None-Match` -> `304`), falling back to committed snapshots in `data/snapshot/` when `VITE_API_BASE` is unset or unreachable.
- **Shared Filters & Types (`shared/`)**: Canonical types, public opportunity/gambling filters, and tab constants shared across the web app, Worker API, and read-only CLI so agent views stay aligned with the public UI.
- **Cloudflare Worker (`worker/`)**:
  - **2-min cron (`*/2 * * * *`)**: Polls rotating Telegram batches (`TG_BATCH_SIZE=8`) via `t.me/s/<handle>` (`HTMLRewriter`), clusters and deduplicates across sources, flags lookalike/punycode/drainer risks, scores by trust + independent source count + recency, records `source_candidates`, and keeps rule-based summaries by default (`AI_DAILY_MAX=0` in `worker/wrangler.toml`, disabling Workers AI post-ingest summaries after the #43/#44 pilot).
  - **5-min cron (`*/5 * * * *`)**: Polls curated `#airdrops` sources (`surf.computer`, `ASSO7878` & `arndxt` Google Sheets CSV, `Pendle` V2 Points, `Merkl` v4, `AirdropAlert`) when the last successful nonempty snapshot is at least 30 minutes old, structured `#drops` RSS/Substack feeds (30-min cadence; `Galxe` polling is disabled following its Dec 2026 wind-down into Gravity L1), market APIs (CoinGecko with CoinLore/OKX/CoinPaprika/Binance fallbacks on a 10-min TTL, DexScreener, GitHub), and best-effort X batches (`X_BATCH_SIZE=3`); seeds `known_domains` on updates, prunes >30d posts, and decays cluster scores.
  - **Stored drops (`feed_items`, migration 0014)**: `/feed.json` serves drops rendered once by `worker/src/normalize/feedItems.ts`. SQL triggers mark a drop outdated when its cluster, posts, sources, or `domain_meta` change; the 5-min cron does the same after `known_domains` or logo updates (`syncFeedContext`); each deploy retires every stored drop. Outdated drops render on read. A new input to `prepareFeedRender` needs a matching trigger (or context check) and a case in `worker/test/feed-items.test.ts`.
  - **End dates (`deadlineAt`)**: `shared/deadline.ts` turns deadline text plus the time of its post into the moment it passes ("24 hours" counts from the post). Vague text gets no `deadlineAt`. The item stores the moment, never a verdict, so nothing goes stale as time passes; the UI hides a drop once it has ended and no newer post mentions it.
  - **Drop score (`worker/src/normalize/score.ts`)**: 0 to 1, belief times freshness. Belief is `1 - (1 - trust) / publishers * (1 - tier bonus)` with the best source's trust; freshness falls to 1/e in 48 hours; a risk flag keeps a fifth. Channels of one publisher (`shared/publishers.ts`) count once, so list a new source there if its owner already has one.
  - **Source trust (`worker/sources.json`)**: 0.85 to 0.9 for a project's own account or a data provider, 0.75 to 0.8 for an established publication or named researcher, 0.65 to 0.7 for smaller researchers and trackers, 0.5 to 0.6 for reposting channels and giveaway feeds. Under 0.5 a drop with no second publisher gets a warning. Every 6 hours `refreshClusterEvidence` recounts publishers and trust from the posts a drop still has, so a changed trust reaches drops already listed.
  - **Project names (`worker/src/normalize/projectName.ts`)**: a drop without a project domain is named from explicit patterns, then the opening words, then links, tickers and accounts. Ordinary words are rejected, both for new posts and for older rows on read. Posts that name nothing read "Post from @source"; lists read "Airdrop Roundup". Neither label groups posts together.
  - **Whole feed in the browser**: the first 100 drops are polled every minute. The rest loads (one request per 100 drops) when a visitor searches, filters or pages past them, then refreshes every 5 minutes, which protects the Worker's daily request quota.
  - **Endpoints**: `GET /feed.json`, `GET /airdrops.json`, `GET /markets.json`, `GET /sources.json`, `GET /sources/candidates.json`, `GET /health`.
  - **Optional `X_RSS_MIRROR_BASE`**: Unset by default. When unset, the X fetcher rotates the public Nitter pool (`xitter.cf`, `nitter.cf`, `nitter.gq`, `teapawt.org`) and falls back to X syndication only if no mirror returned an eligible post within the 14-day window (an item within 24h stops comparison; older eligible results share a 3s deadline). Up to 8 `t.co` shortlinks per poll are resolved before final drop parsing. X-only ceiling per run: `3 handles x (4 RSS requests + 1 non-following syndication request) + 8 shortlinks = 23`. HTTP 401/403/429 pauses that origin for the rest of the batch.
- **Heavy Ingest (`scripts/ingest-heavy.mts`)**: GitHub Actions cron (`*/30 * * * *`, `.github/workflows/ingest-heavy.yml`) processes large DefiLlama payloads (~10 MB) and public Google Sheets outside the Worker's 10 ms CPU free-tier budget, writing chunk-safe D1 snapshots per key (`markets:defi`, `markets:yields`, `airdrops:defillama`, `airdrops:asso7878`, `airdrops:arndxt`). The Docker deployment (`server/scheduler.ts`) runs the same heavy ingest into local SQLite every 30 minutes.
- **Weekly Source Auto-Discovery (`.github/workflows/discover-sources.yml`)**: Collects `forwarded_from` handles and `t.me/<handle>` links into `source_candidates` (`GET /sources/candidates.json`) and updates a weekly GitHub issue without auto-enabling untrusted channels.
- **Static Directories**: `#meta` serves the versioned AI-agent bounty and research directory at `/data/meta.json`. Public agent discovery starts at `public/llms.txt`; CLI docs and schema live in `public/agent/`.

---

## Local Development

```bash
bun install --frozen-lockfile

# Terminal 1: run Cloudflare Worker locally with D1 & scheduled cron testing
cd worker
npx wrangler d1 migrations apply DB --local
npx wrangler dev --test-scheduled --port 8787
# Trigger crons manually:
curl -s "http://localhost:8787/__scheduled?cron=*/2+*+*+*+*"
curl -s "http://localhost:8787/__scheduled?cron=*/5+*+*+*+*"

# Terminal 2: run Vite frontend against local Worker (or omit VITE_API_BASE to use committed snapshots)
VITE_API_BASE=http://localhost:8787 bun dev
```

---

## Checks & Quality Gates

```bash
bun run typecheck       # tsc across root + worker + server
bun test                # unit tests (normalizers, parser, safety, clustering, brief, registry, server, X, AI, discovery)
bun run test:py         # Python unittest suite in skills/web3-radar-task (Python 3.9+)
bun run check:gambling  # enforces zero gambling/betting entries in catalog and snapshots
bun run check:tasks     # validates data/tasks/manifest.json, SHA-256 refs, golden report, and skill preflight
bash scripts/check-no-cjk.sh
bun run build:pages     # builds dist/, validates snapshots & task refs, copies data/snapshot/*.json and data/tasks/*.json
bun run doctor          # React Doctor (100/100 target)
```

---

## Deploy (Cloudflare Workers + GitHub Pages)

1. Create a Cloudflare D1 database named `web3-radar` and set `database_id` in `worker/wrangler.toml`.
2. Add repository secrets `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID`.
3. Set repository variable `VITE_API_BASE` to your deployed Worker URL.
4. Free-tier reference limits: 100k Worker req/day, 10 ms CPU/invocation, 5M D1 reads + 100k D1 writes/day, ~10k Workers AI neurons/day.
