# Drops: compact feed vs. per-post evidence

## Before the fix

Bounded production check, 2027-01-01 ~20:03 WIB: first 800 unique feed IDs per sort (score and newest), not 1,600 independent observations. In the audited 800-card set, 98 previews ended in an ellipsis, 137 listed exactly four normalized actions, and 440 had no normalized actions. The 100-card fallback showed 9, 36 and 33 respectively. These indicators are not counts of confirmed lost original steps: a post may legitimately contain four steps or none.

MMIX `c43cdc420e2d18a38623591890d16ec15f870345`: the stored preview enumerated seven actions and ended midword. Its four displayed actions were a cluster-level selection, not the seven source-specific instructions. Opening Details repeated the already shortened summary; removing CSS clamping could not restore the omitted content. [Public source reference](https://t.me/infomindao/42619) returned HTTP 403 from the audit runner; that is not an independent transcription of the original.

## Contract and verification

- Compact feed remains small; aggregate/legacy steps are not an original transcript.
- GET or HEAD `/drops/<lowercase 40-hex public ID>/sources.json` recomputes the current public projection and returns attributable, as-captured text and independently parsed actions for eligible displayed references. No external fetches, wallet operations, D1 writes or AI inference.
- `captured` means “as stored by the collector”, not “independently verified against today's edited post.” Preserve explicit limits, unavailable content, source order and original link. Previous copies/fallback may not contain source text; never fill gaps from another publisher.
- Per-item bounds: 10 displayed refs, 8 KiB UTF-8 displayed per post, 24 extractable actions per post. Unsupported, unsafe, ambiguous and mixed recap sources do not expose a body. Embedded media and Telegram anchor targets are not reconstructed from labels.
- Regression: `bun test worker/test/source-details.test.ts worker/test/source-step-fidelity.test.ts`. Includes visibility, two distinct IDs, conditional requests, two publishers, duplicate identities, size bounds and seven numeric source steps. Use new and score sorts, offline fallback, desktop and mobile Details for release checks.
- Deployment verification is a separate step: compare exact post identity, step count, raw capture and status on the deployed Worker, then in Pages. A green CI/health check is not proof of source fidelity for every upstream.
