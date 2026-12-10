# Decision model pilot (shadow only)

Baseline: `2c293eccdb271475213263e01760eedcffdfa4b7`. This patch is isolated from production ingestion, API, UI, D1 and Pages. It does not configure a Worker binding or invoke a provider.

```sh
bun scripts/eval-ai-decision.mts
bun scripts/eval-ai-decision.mts --mock
bun scripts/eval-ai-decision.mts --mock --json
bun test worker/test/ai-decision.test.ts worker/test/x-drop-fidelity.test.ts worker/test/wingfo-recap.test.ts
```

The baseline executes the current parser using the captured post/links and the current bounded recap/noise checks, without surf/domain runtime lookups. The decision modes compare that same 14-row corpus. Labels are curated regression assertions, not independent human agreement or a held-out accuracy sample.

| Evidence | TP | TN | FP | FN | Precision | Recall |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Actual parser on regression corpus | 8 | 4 | 1 | 1 | 88.9% | 88.9% |
| Hardcoded-label simulation, **not captured provider output** | 9 | 5 | 0 | 0 | 100% | 100% |

| Case | Before | Hypothetical shadow recommendation with canned response |
| --- | --- | --- |
| Indonesian text warning against a fake claim | Parser admits it | Review exclusion |
| Spanish 30-day student trial | Parser omits it | Review inclusion as Other |
| Qyro snapshot | Qyro Labs | Keep name and origin |
| Variational registration X vs RSS | Same event ID | Keep the original ID and both source records. Season 3 is separate. |
| Wingfo recap and Kachi original | Recap hidden, original stays | Same |
| Relevant rumor / Other / betting | Retain rumor and Other, block betting | Same |

The deterministic guards precede the model; outputs never change the parser result or publication state. Exclusion suggestions are limited to English and Indonesian; other or unknown language tags keep baseline-visible items. Spanish rumor/benefit markers also protect text in mixed-language feeds. Confidence is a diagnostic. The default threshold is .85 winning probability and .20 lead over the second option (unvalidated). Anything else abstains. Reviews of speculative positives shouldn't create tasks automatically. Project identity, clustering, and provenance are exclusively deterministic, so position changes are recommendations only. Cache and call cap are per shadow instance, not global quota enforcement. The circuit stops additional serial calls after timeout/provider error; a timeout cannot guarantee upstream cancellation. No automatic retry.

## What must happen before a measured claim

1. Sample new unseen source posts without known-example leakage, stratified across platform, language, projects, and rare blocked items; independently label them and reconcile disagreements. Use the same corpus for parser, classifier, and normalizer comparisons. Report pass/hold proposals, confusing categories, and non-candidate/abstention rates, source counts and upload-free row evidence.
2. If a native **Workers Free** account and usage headroom are verified, run a private, explicitly opted-in shadow batch with `ClefBinding.run('@cf/cloudflare/clef-flash', request)` using the official request contract. Do not use AI Gateway paid fallback or ship an endpoint. Apply a persistent account-wide daily quota/cap below verified headroom before scheduling any recurring scan; per-instance cap is not enough. If the cap is reached, abandon proposals and keep normal parser output.
3. Retain sanitized responses keyed by fixture ID, measure remote wall-clock latency p50/p90 separately, and collect real input tokens and actual Neuron usage. The offline CLI can replay artifacts with `--replay path.json`; provenance must be verified separately. Absent replay IDs abstain and are omitted from supplied-label counts; malformed entries remain invalid. It explicitly reports zero external requests, no p50/p90, and labels supplied replay as unverified. The synthetic 100% demonstrates code paths, not value.
4. Production review requires zero hard-filter regressions in fixtures, no newly lost relevant rumors or confirmed opportunities, no provenance regression, and material improvements on held-out data at acceptable cost. The [bounded Workers AI pilot](./evidence/radar-ai-pilot-43.md) records the provider calls. Live parser integration and performance impact still need verification.

[Clef-flash contract](https://developers.cloudflare.com/workers-ai/models/clef-flash/) · [Workers AI pricing](https://developers.cloudflare.com/workers-ai/platform/pricing/)
