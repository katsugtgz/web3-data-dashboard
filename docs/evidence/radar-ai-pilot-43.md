# Issue #43: real provider pilot, shadow only

**Decision: no-go for activation.** This PR preserves test tooling, not an AI-powered production feed. The unrelated existing post-ingest summarizer is not changed. Its old model ID is deprecated; the schema-mode candidate below is a separate evaluation, not a matched legacy-LLM comparison. The PR adds shadow-only helpers in Worker source. No deployed Worker behavior or configuration, scheduled job, HTTP endpoint, DB schema, D1 records, Pages snapshot or publication path changed.

## Same-input comparison

December 3, 2026. Fourteen hand-selected public/code-fixture or synthetic cases on parser baseline `2c293ec`. For these exact inputs only:

| Path | Correct publishes | Incorrect publishes | Positive posts not immediately published |
| --- | ---: | ---: | ---: |
| Parser only | 8 | 1 | 1 |
| Clef suggestions with review held (counterfactual) | 8 | 1 | 1 |

Clef referred the Spanish 30-day student trial to **review**; no one released it. It did not correct the false-publish warning fixture. No public route was changed. Polymarket hard-block and known recap/noise guards precede the model. No recall gain and no demonstrated reduction in unwanted cards. This is not a held-out estimate; split future data by campaign/publisher group to keep mirrored posts together. Record review count, queue age, and adjudication separately.

The generative candidate received only source-action strings, with JSON indices and a local evidence validator. **0/2 cards improved** in actual provider testing. Kachi kept its two steps but its duplicate summary stayed; the English student offer still lacked a separated action. No model-authored claims, URLs, or changes in provenance. The successful synthetic transport probe does not count as a card improvement. Keep the formatter off, and compare a deterministic exact-repeat removal baseline before budgeting a larger generative run.

## Provider and budget

Workers **Free** verified in the account dashboard. Requests used existing credentials via official Workers AI REST, without deploying a Worker. The benchmark attempted 11 Clef + 2 formatter calls, all HTTP 200; two separate transport probes are excluded from the metrics. Runner defaults to offline, no automatic retries; live run hard caps 12 + 5 calls, uses public/code-fixture or synthetic inputs, and stops after a failed request.

| Arm | Returned model | Input/output tokens | Neurons | p50/p90 request ms |
| --- | --- | --- | --- | --- |
| Decision | Clef-flash | 4,199 / 0 | 14.51 estimated from published rate | 296 / 708 |
| Formatter | Llama 3.3 70B JSON variant | 147 / 12 | 6.38 reported by provider | 567 / 639 |

Latency is nearest-rank, sample only; two formatter calls do not establish a stable p90. Neuron figures are not an account-wide dashboard or invoice total. Raw sanitized rows: [radar-ai-pilot-43.json](./radar-ai-pilot-43.json). [Cloudflare pricing](https://developers.cloudflare.com/workers-ai/platform/pricing/) · [Clef contract](https://developers.cloudflare.com/workers-ai/models/clef-flash/) · [JSON Mode](https://developers.cloudflare.com/workers-ai/features/json-mode/) · [Legacy model deprecation](https://developers.cloudflare.com/changelog/post/2026-05-08-planned-model-deprecations/).

## Reproduce

- `bun scripts/run-radar-ai-pilot.mts` runs the baseline locally without a network call.
- `bun scripts/eval-ai-decision.mts --mock` exercises hypothetical review behavior, not model performance.
- Only on a verified Workers Free account, supply a credential through a secure environment, set `RADAR_WORKERS_FREE_VERIFIED=yes`, and explicitly run `bun scripts/run-radar-ai-pilot.mts --live-free-pilot`. This is not a scheduled job. Never put credentials in logs or commits.
