# Reading Radar freshness and readiness

**A green build or a finished scheduler run does not prove fresh data.** A reachable live API can serve an old snapshot. The dashboard pill separates the origin of the displayed content (Live or Fallback), its freshness, its data timestamp/age, and whether a refresh failed. The bundled fallback carries its own timestamp. A timeout after successful live content retains that content and time; only a successful new payload replaces them. The Drops clock is content time (newest ingested post), not time the browser opened the page.

## Read-only check for a published build

From the checkout, pass the **dashboard URL including its base path**, not a guessed Worker URL:

```sh
bun scripts/check-browser-origin.mts https://katsugtgz.github.io/web3-data-dashboard/
```

This probes `radar-origin.json` emitted from the same resolved Vite configuration as the browser: external API, same-origin API, or static-only data. It reads the actual feed, airdrop, market and source responses. A response rejected by CORS, an unavailable feed or stale section is **not ready**, even if the static fallback can keep the UI usable. The registry is checked for availability, not for freshness of every individual source. A missing manifest on older deployments means **unverified**, not “ready.” Output is status only; exit 1 for non-readiness. No credentials, transactions, polling schedule, cutover, or deployment. See [Free tier behavior and budget measurements](ops-free-tier.md). Use a trusted dashboard URL.

## Local /health

`ok` remains the backwards-compatible aggregate **last refresh succeeded**, not a freshness claim. Per snapshot: `fetchedAt` is the last successful payload time (0 means never); `lastAttemptAt` is nullable for legacy rows; `status` is fresh/stale/unavailable. Failed-attempt details and origin liveness are not evidence that all feeds are current. `ready` requires fresh public market sections and the curated airdrop snapshot at that backend, independent of any scheduler run. Use the browser-origin check above for end-to-end readiness.

Ages are evaluated against the data clock: 15 minutes for crypto/trending, 90 minutes for DeFi/yields/GitHub and heavy-ingest auxiliary snapshots, 6 hours for the curated Airdrops feed, 24 hours for the latest Drops content. Age beyond (not equal to) the budget is stale. A failed refresh of existing content is stale immediately; missing or invalid successful timestamps are unavailable. Legacy live payloads without refresh metadata still show their real origin and age.

## Heavy-ingest inputs

Run `bun scripts/check-heavy-freshness.mts https://<worker>/health` from an independent monitor or operator workstation. It checks DeFi, yields, and the three curated auxiliary snapshots against the 90-minute budget, even if aggregate `ok` is true. Exit 1 means at least one input is stale or unavailable, or the probe failed. Point it at the Worker whose ingest cadence you want to monitor. Docker uses its own SQLite database and scheduler.

## Sources needing manual review

The existing `check-browser-origin.mts` report includes an additive `sourceReview` field from the same `sources.json` read. It does not add network requests or change `ready` (feed availability/freshness); inspect `sourceReview.reviewRequired` separately. A null `sourceReview` means source metadata could not be verified, not that all sources are healthy.

For a source-only read, run:

```sh
bun scripts/check-source-health.mts https://<worker>/sources.json
```

It performs one GET of the existing public report, not an upstream source poll. Exit 1 means a source needs manual review or the report is unavailable/invalid. A source with status `down` and a last successful read at least seven days old is listed with `reason: last_success_7d_or_older`; a down source with no successful timestamp uses `last_success_unknown` and a null age. Recovery to `ok` clears the review flag. This age is **time since last success**, not proof of seven continuous days down, deletion or a renamed handle. A valid source may be temporarily inaccessible through mirrors or rate limits.

Review the official handle and available failure evidence before changing the registry. No automatic disable, new schedule, issue creation, account access, or retry-policy change is performed. Keep the existing recovery polling path intact. The snapshot-only `/health` contract is unchanged.

## Migration / rollback

Migration `0011_snapshot_attempt.sql` adds a nullable column only. Do not infer historical attempts, reset successful timestamps, or rewrite/delete rows. Local Bun startup applies existing migration tooling. **If deploying to D1 later, apply the migration before deploying the new backend or manually invoking the new heavy-ingest SQL writer.** Merging the dashboard does not require a Worker deployment. Roll back application code without dropping the column. Legacy binaries can read/write the old columns; roll forward to resume attempt telemetry.

Heavy-ingest prints the UTF-8 byte length of each complete escaped SQL statement before execution, including in dry-run. This diagnoses statement size; it does **not** claim to fix an oversize payload or split a write. No SQL or payload text is logged.

### X timeline coverage

An HTTP success is not proof of current X coverage. Only a non-future post published within the 24-hour Drops window and attributable to the configured account can refresh its last successful coverage time. Proven same-account posts up to 14 days old may still backfill; they do not reset the coverage clock. Unattributed reposts/GUID-only items and tolerated future skew cannot advance the account's cursor or be ingested as its posts.

A readable timeline without recent attributable evidence is `degraded` (`stale_evidence` in the existing poll-health log), which can mean a quiet account or stale cache, not a confirmed transport outage. It uses the existing bounded backoff. Actual transport failures and responses with no eligible content retain the previous failure handling. No provider endpoints, polling request budgets, credentials or existing fallback order are changed. In particular, a usable but old mirror response retains its existing behavior of not initiating a syndication request; an authorized fresh timeline is needed for genuine recovery. Independently healthy Telegram, RSS and sheet sources remain separately reported.

### Durable X diagnostics (no additional polling)

After an actual scheduled poll, `/sources.json` can include `xFailureReasons` and `xLastAttemptAt` for that X source. The array contains a fixed allowlist: HTTP 401/403, rate limit (429), 5xx, other HTTP, timeout, transport, empty, stale, stale evidence, unexpected payload, parser-rejected entries, or local processing. An empty array means the latest poll verified coverage. Missing fields mean no recorded result for the latest attempt; this includes pre-migration rows or an older Worker writing during rollback. These categories describe evidence observed in the normal polling path, including shared-origin denial and optional comparison failures, not a guaranteed root cause for every upstream.

One unindexed bitmask and its timestamp are updated in the existing source-row statement. No added upstream requests, new database, indexed writes, raw response bodies, error messages, tokens, or external URLs are retained. The existing cache and snapshot can serve earlier diagnostics, so use the attempt time. The Worker deploy workflow applies the additive migration before publishing, and the old schema remains functional without diagnostic fields.
