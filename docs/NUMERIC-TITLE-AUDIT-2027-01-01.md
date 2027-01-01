# Numeric title quality follow-up — 2027-01-01

Two distinct IDs in the saved bounded Jan 1 public Worker scan contained the same
rule summary beginning "Variational VAR Tokenomics & TGE Schedule Revealed" and
a labeled 32% allocation. Their public title was 32, no domain/ticker/action
links, and publisher was airdrops.io across Telegram and X:

- 98f4c438e87f68c535de0a152850a7b9cb1daec7 — https://t.me/airdrops_io/8174
- ac781baa6e312dd9e2ce1cde0c3b9a4038992592 — https://x.com/airdrops_io/status/2136392638307742140

Exact captured public rows are pinned in the regression fixture. This proves
the observed normalized public text, not an independent retrieval of either
raw source post. The old structured heading parser accepted "Airdrop: 32%" as
a project label. The corrected parsing prefers explicit issuer + matching
ticker + tokenomics/TGE headline and rejects quantity-only guesses, while
retaining explicit standalone numeric titles and domain-backed numeric brands.

Legacy projection is presentation-only and requires matching allocation,
rule-source summary, attached source reference, no domain/ticker/action links,
and the literal anchored title evidence. It changes only the project string;
no cluster ID, source ref, score, timestamp, deadline, raw post, database
mutation, replay, dedupe or merge. Both distinct IDs are kept. The read-only
watchdog emits a same-publisher exact-summary cross-post review group, not a
delete/merge action or independent eligibility proof.

Rally review only: current committed/public baseline
5f97eb7ded9044065934871508255a094b96d0ea has deadline="Ends tomorrow" and
deadlineAt=1796255999999 (2026-12-02 23:59:59.999 UTC), latest source
2026-12-31 10:31:16 UTC. Current rules retain the last explicitly observed
deadline if subsequent posts omit one and keep recent-updated clusters visible.
No independent expiry or replacement date was verified. Do not overwrite
or assert a new campaign deadline; show per-source evidence/review instead.

Release: no D1 migration/backfill required for the narrow display projection.
Advance the current feed edge-cache revision after rebasing on the latest
deployed branch, run CI, and verify both exact live IDs plus numeric-brand
controls without treating cross-posts as two independent publishers.
