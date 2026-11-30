---
name: giwater-loop
description: Deterministic Giwater testnet activity loop (random swap, vault deposit, LP claim/withdraw, gacha, on-chain verify) and daily faucet claim over ego-browser. No LLM decisions; prereq is a Google login in the ego profile.
disable-model-invocation: true
---

# Giwater loop

Runs repeatable testnet activity on test.giwater.finance through a **persistent Chrome/Edge/Chromium profile** (playwright-core drives whatever browser is installed — ego-browser not required): random-token swap, random earn-vault deposit, LP fee claim, LP withdraw, gacha pack, and on-chain verification via GIWA Sepolia RPC + explorer API. All decisions are code (`Math.random` for randomization, fixed selectors, bounded retries); the agent never chooses what to click.

## Prerequisites (syarat)

1. **Node 18+** and a one-time `npm install` in `scripts/` (only dependency: `playwright-core`, no browser download).
2. **An installed Chrome or Edge** — the runner picks `browserChannel` then falls back chrome → msedge → chromium. No Chrome anywhere? `npx playwright-core install chromium`.
3. **One-time login**: `npm run login` opens the persistent profile headed. Log into the **Google account** that owns the UP.ID wallet, open test.giwater.finance, connect the wallet once. The script detects the session and closes the browser. Every later run reuses it; a dead session fails fast with `{"task":"gate","status":"FAIL"}` and the same instruction.
4. Profile id, wallet address, and hints live in `giwater.config.json` (copy from `giwater.config.example.json`; missing file = defaults with a placeholder address).

## Run

```bash
cd scripts && npm install        # once
npm run login                    # once — headed Google + wallet login
npm run loop                     # full loop, live
npm run faucet                   # faucet claim
```

Or directly: `node run-tasks.mjs` / `node faucet-claim.mjs`.

Completion criterion: one JSON line per task plus the final exit code observed (`0` = no FAIL). Line shape: `{"task","status","detail","ms"}`.

## Config

`giwater.config.json` beside the scripts (copy from `giwater.config.example.json`):

| key | meaning |
| --- | --- |
| `browserChannel`, `headless`, `profileDir` | which installed browser to drive; persistent profile keeps the Google + wallet session |
| `accountHint` | wallet gate: header account must contain this (e.g. `"up.id"`) |
| `address`, `rpcUrl`, `explorerApi` | on-chain verification targets (GIWA Sepolia) |
| `swapFraction`, `swapSellCandidates`, `swapBuyCandidates`, `swapMinSell` | random swap pool |
| `depositAmount`, `withdrawPct`, `gachaPack` | fixed amounts by design |
| `dry`, `only` | run toggles: `{"dry":true}` rehearses without money clicks, `{"only":["swap","verify"]}` selects tasks |

## Tasks

1. **gate** — wallet/Google session check, hard-stops the run when absent
2. **swap** — random sell token (majors with balance) → random different major, 25% of balance
3. **deposit** — deposit into a random /earn vault (shuffled, first with mint input + balance)
4. **claim** — claim fees on up to 2 LP positions
5. **withdraw** — remove 50% of a random LP position; hangs/rejects → next position
6. **gacha** — open the pack, verified via the global `/gacha/pulls` feed (matches our address + fresh item)
7. **verify** — read-only: RPC nonce + ETH balance + explorer tx count in the last 3h with success/fail split

Every live run ends with an **`onchain`** line: transaction-count (nonce) delta across the run. `+0` with tasks reporting OK = something silently failed.

## Statuses

`OK` done and verified · `SKIP` precondition absent (cooldown, balance, no position, dry run) · `AMBIG` click landed, outcome unproven — check the explorer/portfolio before re-running · `FAIL` real error.

## Scheduling

Any cron works; the task only needs to execute the command above and paste output. Keep the prompt mechanical ("run, paste, one-line verdict"); allow **one** repair pass re-running only failed tasks via `{"only":[...]}`. On-chain reverts are report-only — re-running cannot repair them.

## Gotchas

- **Gas**: every tx burns GIWA Sepolia ETH. When tasks start failing on gas, top up at faucet.giwa.io (the in-app faucet bundle only adds 0.0005 ETH/24h).
- **Gacha reveal hangs** at the reveal dialog (cosmetic, headless). The script verifies the pull on-chain via API and reloads the page.
- **"Quote updated" toast** swallows swap submits; the script re-clicks. A swap `FAIL` naming `Insufficient Balance` means the random pick hit a drained token — it self-corrects next run.
- **"Checking position…" hang**: a degraded LP position can hang the remove dialog; the script closes/reloads and tries another position.
- **Reveal/quote race**: after a faucet claim the cooldown re-arm is the success signal; anything else after clicking is AMBIG.
