# Read-only Radar card fidelity gates

The list/feed is not the original message. A brief preview can legitimately omit
text; it must not masquerade as a complete source. The scheduled watcher still
reads at most eight pages of each live sort (100 cards per page) plus existing
snapshot/health endpoints. No added source fetch, direct D1 write, AI call,
credential, schedule, or publication behavior. Existing Worker read-through
maintenance may update the stored read model after a public GET.

## Review-only rules

- `feed_fidelity_review`: inspect literal tail ellipses in summary/steps/material
  terms and a conservative consecutive explicit action list starting at 1. Count
  only clearly imperative markers using the source-step action vocabulary; an explicitly labeled final
  evaluation/note is not an action. The visible list count is a lower bound;
  ambiguous numbering, decimals, and unrelated numbers do not prove missing steps.
  A four-step row alone is a saturation metric, never a finding.
- `public_drop_noise_candidate`: a served row matching the existing shared
  public noise policy warrants review. It is not a new independent semantic
  classifier, and legitimate Web3 controls remain in the shared policy tests.
- `cross_sort_material_conflict`: compare observed overlap by exact card ID;
  ranking/array display order and whitespace changes alone do not trigger it.
  Preserve ordered task steps, exact source/link attribution, risk, cost,
  deadline, reward, project, and source-summary distinctions in hashed material
  observations. No automatic winner. Different material content may reflect
  normal cache/time skew and requires review. Record both surface digests and
  coverage; unpaired IDs are unknown, not proof of equality or absence.
  Report score-only/new-only counts only if both scans completed; otherwise null.

The historical date review additionally checks Unix-second `Card.updatedTs`
against observed time (two-minute clock-skew tolerance), and exact fully specified
ISO day/month when status is exactly Token live and the period starts in the
future. Unknown units/formats, invalid dates, current month, and announced future
launch statuses are not conflicts. Findings preserve reported values; no guessed
year or public-feed mutation.

All three card-context rules and these date checks are review-only. The
three drop-context rules withhold affected rows from the shadow editor context,
not from the published feed or D1. Historical date findings stay report-only.
The repair plan records supported blocked/needs-source-review incidents without actions.
The AI provider, free quota, model, and eligibility configuration are unchanged.

## Source evidence

The normal scheduled audit has no original/source details and records
`source_detail_unknown`; pass means structural checks passed, not that every
claim or source step was confirmed. For an independently bounded public detail
capture, `audit(read, now, revision, observeItem, sourceDetails)` accepts a
`Map<item ID, detail response>` containing the captured response with
`schemaVersion:1`, matching `id`, `scope:"displayed-public-references"` and exact
public source refs (platform, handle, URL, postedAt). It never follows those URLs.
Each source row has captured/partial/unavailable status, optional text, ordered
steps, and `stepsTruncated`. A claimed captured row ending in literal ellipsis is also partial.
Missing, malformed, mismatched or partial evidence
cannot claim complete source coverage. A captured response covers only displayed
refs, not necessarily all cluster posts. Any mismatch is review, not a verdict
on the author's true instructions. Source evidence output contains only counts,
status, issue codes and reference digests, not original text or URLs.

## Reproduce

Run `bun test watchdog` (no model/API call). Pinned public fallback fixtures
`watchdog/fixtures/mmix-2027-01-01.json` and
`watchdog/fixtures/redseal-2027-01-01.json` are observations from
`8f27d17b4eb5e45d88f35e77426ca4f7d49ae868`,
not independently acquired original Telegram messages. MMIX: seven clearly
numbered visible actions, only four extracted, summary ends in ellipsis.
RedSeal: at least five visible actions, four extracted; sixth is labeled
Evaluation and is not counted as a task. Captured-source response fixtures are
explicitly synthetic. Tests exercise partial/unavailable/wrong source refs,
arbitrary numeral controls, same-ID conflicts in both observation orders and
missing sort coverage. Browser rendering quality remains a separate test gate.
