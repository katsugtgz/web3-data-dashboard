# Web3 Radar

Realtime, keyless, 100% English Web3 airdrop aggregator and live market tracker running on **$0 infrastructure** (Cloudflare Workers free tier + D1 + Workers AI + GitHub Pages).

**Live site:** https://katsugtgz.github.io/web3-data-dashboard/

## Features

- **Live Drops Feed (`#drops`)** — Scrapes expanded public Telegram channels (`t.me/s/<handle>` via `HTMLRewriter`, including companion drop/alpha channels such as `airdrops_io`, `binance_wallet_announcements`, `testnet_guide`, and `Alpha_Insiders`), structured RSS/Substack feeds (`AirdropTracker.io`, `Airdrops.io`, `AirdropAlert`, `The DeFi Investor`, `Threading on the Edge`; `Galxe` polling is disabled following Galxe Quest's Dec 2026 wind-down into Gravity L1), and expanded best-effort X handles (curated researchers, trackers, and ecosystem hubs including `ASSO7878`, `Airdropalertcom`, `AlphaInsiders`, `TheDeFinvestor`, `RootDataCrypto`, `DefiLlama`, `OlimpioCrypto`, `DefiIgnas`, `CryptoRank_io`, `base`, `megaeth`, `SuiNetwork`). Deduplicates across sources, flags lookalike/punycode/drainer risks, scores by trust + independent source count + recency, and optionally summarizes new/non-English clusters with Workers AI (`@cf/meta/llama-3.1-8b-instruct`).
- **Curated Airdrop Radar (`#airdrops`)** — Multi-source, 100% English-normalized directory combining `surf.computer`, public Google Sheets (`ASSO7878` 2026 Airdrop Sheet and `arndxt` 2026 Sheet), `Pendle` V2 active Points markets, `Merkl` v4 live incentive opportunities, `AirdropAlert` calendar events (feeding the TGE rail), and `DefiLlama` tokenless protocols — with source attribution, multi-facet filters, watchlist, task checklists, and filterable TGE rail. A reviewed GIWA Sepolia Playground checklist is available in both live and static data.
- **Copy Agent Brief (`Agent profile`)** — Per-card markdown prompt generator for Hermes, OpenClaw, Claude computer-use, and browser-use with a locally persisted environment profile (`radar.agentProfile.v1`), a universal 5-step Preflight included in every brief, `⛔ HUMAN-REQUIRED` checkpoints (CAPTCHA/Turnstile/wallet-sign/KYC/OAuth), unverified-link isolation, and preview/download support (blocked on RISK items).
- **Meta (`#meta`)** — A static, read-only directory of AI-agent bounty boards and research watchlist entries. The same versioned directory is available at `/data/meta.json` relative to the site base URL; opportunity status and eligibility are not live-verified.
- **Live Market Widgets** — Keyless tabs for Crypto Market (`CoinGecko` / `Binance Vision`), DeFi TVL (`DefiLlama`), Yields (`DefiLlama Yields`), Trending Tokens (`DexScreener`), and GitHub Radar (`GitHub Search`).
- **Weekly Source Auto-Discovery** — Collects `forwarded_from` handles and `t.me/<handle>` links into `source_candidates` (`GET /sources/candidates.json`) and updates a weekly GitHub issue via `.github/workflows/discover-sources.yml` without auto-enabling untrusted channels.

Reviewed first-party project marks, when available, are documented in [project mark provenance](docs/project-marks.md). Web3 Radar is an independent aggregator; project marks are identifiers, not endorsements.

## Architecture

- **Frontend (`src/`)**: Vite 8 + React 19 + TypeScript 7 deployed to GitHub Pages. Polls Worker edge-cached JSON endpoints (`/feed.json`, `/airdrops.json`, `/markets.json`, `/sources.json`) with `ETag` (`If-None-Match` → `304`), falling back to committed snapshots in `data/snapshot/` when `VITE_API_BASE` is unset or unreachable.
- **Cloudflare Worker (`worker/`)**:
  - `2-min cron` (`*/2 * * * *`): Polls rotating Telegram batches (`TG_BATCH_SIZE=8`), clusters, scores, records candidate channels, and keeps rule-based summaries by default (`AI_DAILY_MAX=0` in `worker/wrangler.toml`, disabling Workers AI post-ingest summaries after the #43/#44 pilot).
  - `5-min cron` (`*/5 * * * *`): Polls curated `#airdrops` sources (`surf.computer`, `ASSO7878` & `arndxt` Google Sheets CSV, `Pendle` Points, `Merkl`, `AirdropAlert`) whenever the last successful, nonempty `airdrops` snapshot is at least 30 minutes old (fresh snapshots skip curated fetches on local triggers too), structured `#drops` RSS/Substack feeds (30-min cadence), market APIs (CoinGecko with CoinLore/OKX/CoinPaprika/Binance fallbacks on a 10-min TTL, DexScreener, GitHub), and best-effort X batches (`X_BATCH_SIZE=3`); seeds `known_domains` whenever `airdrops` or `markets:defi` updates, prunes >30d posts, and decays cluster scores.
  - Endpoints: `GET /feed.json`, `GET /airdrops.json`, `GET /markets.json`, `GET /sources.json`, `GET /sources/candidates.json`, `GET /health`.
  - Optional env var: `X_RSS_MIRROR_BASE` (unset by default) — points the X source fetcher at a self-hosted Nitter/RSSHub mirror. When unset, the fetcher rotates the public Nitter pool (`xitter.cf`, `nitter.cf`, `nitter.gq`, `teapawt.org`), then falls back to X syndication only if no mirror provided an eligible post. An item from the requested handle within 24 hours stops comparison; the 14-day ingestion window stays unchanged. After an older eligible result, further comparisons share a 3 s deadline. Distinct IDs are retained without splicing post content. Nitter RSS may contain direct URLs as well as `t.co` shortlinks, so up to 8 `t.co` links per poll are resolved to their real destination before the final drop parse; unresolved ones stay as shortlinks rather than being dropped. Set `X_RSS_MIRROR_BASE` to pin one host and skip the public pool.
  - X-only network ceiling per run: 3 handles × (4 RSS requests including redirect hops + 1 non-following syndication request) + 8 shortlinks = 23. HTTP 401/403/429 pauses that timeline origin for the rest of the batch. This is not a quota guarantee for the whole cron or for D1. Poll success measures reachability of an eligible timeline, not new-post activity.
- **Heavy Ingest (`scripts/ingest-heavy.mts`)**: GitHub Actions cron (`*/30 * * * *`, `.github/workflows/ingest-heavy.yml`) processes large DefiLlama payloads (~10 MB) and public Google Sheets (`ASSO7878` & `arndxt`) outside the Worker's 10 ms CPU free-tier budget and writes chunk-safe D1 snapshots per key (`markets:defi`, `markets:yields`, `airdrops:defillama`, `airdrops:asso7878`, and `airdrops:arndxt` — the Worker's 5-min cron reassembles chunked cached snapshots with live fallback and seeds `known_domains`; $0 keyless runtime requires no API keys). The Docker deployment (`server/scheduler.ts`) runs the same heavy ingest into its own local SQLite store every 30 minutes.

## Local Development

```bash
bun install

# Terminal 1: run Worker locally with D1 & scheduled cron testing
cd worker
npx wrangler d1 migrations apply DB --local
npx wrangler dev --test-scheduled --port 8787
# Trigger crons manually:
curl -s "http://localhost:8787/__scheduled?cron=*/2+*+*+*+*"
curl -s "http://localhost:8787/__scheduled?cron=*/5+*+*+*+*"

# Terminal 2: run Vite frontend against local Worker
VITE_API_BASE=http://localhost:8787 bun dev
```

## Checks & Gates

```bash
bun run typecheck       # tsc across root + worker + server
bun test                # unit tests (normalizers, parser, safety, clustering, brief, registry, server, X, AI, discovery)
bun run check:tasks     # validates data/tasks/manifest.json, SHA-256 refs, golden report, and skill preflight
bun run test:py         # runs skills/web3-radar-task Python unittest suite (requires Python 3.9+)
bash scripts/check-no-cjk.sh
bun run build:pages     # builds dist/, validates snapshots & task refs, copies data/snapshot/*.json and data/tasks/*.json
bun run doctor          # React Doctor (100/100 target)
```

## Deploy (Cloudflare + GitHub Pages)

1. Create a Cloudflare D1 database named `web3-radar` and update `database_id` in `worker/wrangler.toml`.
2. Add GitHub repository secrets `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID`.
3. Set GitHub repository variable `VITE_API_BASE` to your deployed Worker URL.
4. Free-tier notes: 100k Worker req/day, 10 ms CPU/invocation, 5M D1 reads + 100k D1 writes/day, ~10k Workers AI neurons/day.

### Read-only agent CLI

Start at the [one-URL agent index](https://katsugtgz.github.io/web3-data-dashboard/llms.txt) or [read the CLI guide in this checkout](public/agent/cli.md). Try `bun cli/radar.ts context --json`. The CLI lists public opportunities by stable ID and reads source evidence without signing in or using a wallet. Installed binary releases do not require npm or Bun. Without the CLI, use the [filtered Drops dashboard](https://katsugtgz.github.io/web3-data-dashboard/#drops).
