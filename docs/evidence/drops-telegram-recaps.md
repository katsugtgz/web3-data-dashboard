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

## Verification boundary

Use captured/replayed inputs and the read-only public endpoint for reproduction. No publishing, Cloudflare deployment, or production database backfill was performed. Reprocessing already combined or stale rows is a separate operation.
