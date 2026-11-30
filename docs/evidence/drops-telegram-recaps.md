# Drops parser: Telegram recaps, source branding, and chatter

## Production baseline (30 Nov 2026)

Read-only requests to the deployed Worker's `/feed.json?sort=new&limit=100` and `/feed.json?sort=score&limit=100` returned HTTP 200 and matched the same three items by original Telegram source URL. The data's `generatedAt` was `1796033713000`. These were in **Drops**, not in the Airdrops API response.

| Original Telegram post | Result in live Drops | Correction target |
| --- | --- | --- |
| [Knto #114](https://t.me/knto_alpha/114) | `90dd35d72250eaebfb53779ad6b6670815ac7c35` · Knto · "Knto: other" | Extract the actual KOR Protocol identity, distinguish Launchpool staking from a free claim, and exclude unrelated source branding/navigation. |
| [Wingfo recap #42169](https://t.me/infomindao/42169) | `23f21fd250d8688096c3d2ff1971cdfee6a43218` · RESEARCH · long roundup | A parent recap is an index, not an opportunity. Only verified actionable linked child posts may be candidates, with their own source URL and timestamp. |
| [Airdropalphs #2768](https://t.me/airdropalphs/2768) | `b8772664d47e161d228331be2c08e8b0fe1c4206` · Web3 Project · "sp mau garap airdrop lg" | Reject casual chatter despite the word "airdrop"; keep short actionable posts with independent evidence. |

[Gate’s original announcement](https://www.gate.com/help/annlist/others/102569) identifies Launchpool #385, names USDT/GT/KOR staking as required, and gives the 4 Dec 2026 14:00 UTC cutoff. A reward described as free does not remove the staking condition.

The supplied screenshots also showed Knto, RESEARCH, and Web3 Project as cards. The public snapshot response for Drops did not contain these exact posts at capture time; that absence does not establish that older snapshots cannot contain them.

## Wingfo linked rows

The captured recap has 23 body links: 5 category navigation links, 16 labeled project posts under SUMMARY (13 updates and 3 new), and 2 insight links. The current poll response held 8 of the 16 originals; four had an individually attributable HTTPS action that passed the offline preview checks: Spike, Polyester, CyberThrone, and Kachi. All four were already in the live Drops sample under native Telegram source IDs. No net-new production items are claimed.

The live poll never rewinds its cursor to turn old links into new rows. It processes genuinely new native posts once via the normal ingestion path. A recap alone advances the cursor without fetching linked pages, looking up child IDs in D1, or writing project rows. Repeated recaps do not refresh project dates. The snapshot collector omits the recap parent and keeps ordinary originals already present in the same capture. It does not follow links or generate additional historical posts. Missing historical children require a separately approved recovery.

For evidence without network or database writes:

```sh
bun scripts/preview-wingfo.mts worker/test/fixtures/wingfo-recap-42169.html 2026-11-30T06:00:00Z
bun test worker/test/wingfo-recap.test.ts
```

The offline command classifies individual linked rows as `candidate`, `not_supported`, or `missing_from_capture`; candidates are not published automatically. The regression fixture uses 16 eligible posts below the cursor and a newer original: only the new original is ingested. In the isolated SQLite-backed D1 test, a recap-only poll takes two binding calls (source selection and cursor/health update) and zero child statements. These are local regression measurements, not account-wide production usage.

## Verification boundary

Use captured/replayed inputs and the read-only public endpoint for reproduction. No publishing, Cloudflare deployment, or production database backfill was performed. Reprocessing already combined or stale rows is a separate operation.
