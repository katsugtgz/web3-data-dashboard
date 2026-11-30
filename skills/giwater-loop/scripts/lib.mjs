// Shared helpers for the Giwater loop. Node 18+, only dep: playwright-core (uses an installed browser).
import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright-core";

const HERE = path.dirname(fileURLToPath(import.meta.url));

export const DEFAULTS = {
  profileId: "default",             // legacy ego-browser field, ignored by this runner
  spaceName: "giwater-loop-tasks",  // legacy, ignored
  accountHint: "up.id",
  address: "0xYourWalletAddress",
  rpcUrl: "https://sepolia-rpc.giwa.io",
  explorerApi: "https://sepolia-explorer.giwa.io/api/v2",
  site: "https://test.giwater.finance",
  gachaApi: "https://testnet-api.giwater.finance/gacha/pulls",
  browserChannel: "chrome",         // chrome | msedge | chrome-beta | edge | chromium
  headless: false,                  // Google login survives headed; flip to true once stable
  profileDir: path.join(HERE, "..", ".giwater-profile"),
  swapFraction: 0.25,
  swapSellCandidates: ["BTC", "ETH", "USDC", "AAPL", "SKHY", "SPCX", "tAMM"],
  swapBuyCandidates: ["USDC", "ETH", "BTC", "AAPL", "SKHY", "SPCX", "tAMM"],
  swapMinSell: 0.0001,
  depositAmount: "50",
  withdrawPct: 50,
  gachaPack: "Open Meteor Pack",
  stepWaitMs: 90000,
  actionTimeoutMs: 45000,
  dry: false,
  only: [],
};

let CFG = { ...DEFAULTS };
try {
  CFG = { ...DEFAULTS, ...JSON.parse(await fs.readFile(path.join(HERE, "giwater.config.json"), "utf8")) };
} catch {}
// CLI overrides (plain node passes argv): --dry, --only=swap,claim
const args = process.argv.slice(2).join(" ");
if (/--dry/.test(args)) CFG.dry = true;
const onlyArg = (args.match(/--only=([\w,]+)/) || [])[1];
if (onlyArg) CFG.only = onlyArg.split(",").filter(Boolean);

export const config = CFG;
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
export const log = (o) => console.log(JSON.stringify(o));
export const pick = (arr) => arr[Math.floor(Math.random() * arr.length)];
export const shuffle = (arr) => arr.map((v) => [Math.random(), v]).sort((a, b) => a[0] - b[0]).map(([, v]) => v);
// Token buttons prefix their symbol with its first char: BTC -> "BBTC", ETH -> "EETH".
export const tokenAria = (sym) => sym[0] + sym;

export async function rpc(method, params) {
  const r = await fetch(CFG.rpcUrl, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }) });
  const j = await r.json();
  if (j.error) throw new Error(j.error.message);
  return j.result;
}
export const nonce = () => rpc("eth_getTransactionCount", [CFG.address, "latest"]).then((h) => parseInt(h, 16));

// Launch an installed browser: chrome -> msedge -> chromium bundle. Persistent dir keeps the
// Google + UP.ID wallet session across runs; `npm run login` seeds it once, headed.
export async function openBrowser() {
  const channels = [CFG.browserChannel, "chrome", "msedge", "chromium"].filter(Boolean);
  let lastErr;
  for (const channel of [...new Set(channels)]) {
    try {
      const ctx = await chromium.launchPersistentContext(CFG.profileDir, {
        channel,
        headless: !!CFG.headless,
        viewport: { width: 1280, height: 900 },
        args: ["--disable-blink-features=AutomationControlled"],
      });
      ctx.on("dialog", (d) => d.accept().catch(() => {})); // auto-accept JS dialogs (wallet popups auto-sign in-page)
      const page = ctx.pages()[0] ?? (await ctx.newPage());
      return { ctx, page, channel };
    } catch (e) {
      lastErr = e;
    }
  }
  throw new Error(`no usable browser (tried: ${[...new Set(channels)].join(", ")}). Install Chrome/Edge or run "npx playwright-core install chromium". Last error: ${String(lastErr).slice(0, 120)}`);
}

export async function goto(page, url) {
  for (let i = 0; i < 2; i++) {
    try { await page.goto(url, { waitUntil: "load", timeout: 45000 }); await page.waitForLoadState("networkidle", { timeout: 15000 }).catch(() => {}); return; }
    catch (e) { if (i === 1) throw e; await sleep(2000); await page.reload({ waitUntil: "load" }).catch(() => {}); }
  }
}

// Gate: Google-backed wallet session must be live (header shows "Wallet account: <name>").
export async function gate(page) {
  for (let i = 0; i < 2; i++) {
    await goto(page, CFG.site + "/swap");
    await sleep(2000);
    const acct = await page.evaluate(() => document.querySelector('button[aria-label^="Wallet account:"]')?.getAttribute("aria-label") || null);
    if (acct) {
      if (CFG.accountHint && !acct.toLowerCase().includes(CFG.accountHint.toLowerCase())) return { ok: false, detail: `wallet ${acct} does not match hint "${CFG.accountHint}"` };
      return { ok: true, detail: acct.replace("Wallet account: ", "") };
    }
    await page.reload().catch(() => {});
  }
  return { ok: false, detail: `no wallet session in browser profile "${CFG.profileDir}" — run "npm run login", log into the Google account, connect the UP.ID wallet once` };
}

// Submit/re-click loop for tx dialogs: re-click while the action button is back (quote-updated
// toasts swallow submits), resolve on done/fail text or the Done button.
export async function clickAndWait(page, clickFn, doneRe, failRe, timeout = CFG.stepWaitMs) {
  const deadline = Date.now() + timeout;
  await sleep(1200); // let dialog render before first submit
  await clickFn();
  while (Date.now() < deadline) {
    await sleep(2500);
    const text = await page.evaluate(() => document.querySelector('[role="dialog"]')?.textContent || "").catch(() => "");
    if (failRe && failRe.test(text)) return { ok: false, detail: text.slice(0, 200) };
    if (doneRe.test(text)) return { ok: true, detail: text.slice(0, 200) };
    const done = await page.evaluate(() => {
      const b = [...document.querySelectorAll('[role="dialog"] button')].find((x) => /^done$/i.test(x.textContent.trim()));
      return !!b;
    }).catch(() => false);
    if (done) return { ok: true, detail: "Done button" };
    await clickFn().catch(() => {});
  }
  return { ok: false, detail: "timeout waiting for completion" };
}

export async function clickDialogButton(page, nameRe) {
  return page.evaluate((reSrc) => {
    const re = new RegExp(reSrc, "i");
    const b = [...document.querySelectorAll('[role="dialog"] button')].find((x) => re.test(x.textContent.trim()) && !x.disabled);
    if (!b) return false;
    b.click();
    return true;
  }, nameRe.source);
}

export async function clickPct(page, pct) {
  return page.evaluate((p) => {
    const b = [...document.querySelectorAll('[role="dialog"] button')].find((x) => x.textContent.replace(/\s+/g, "") === p + "%");
    if (!b) return false;
    b.click();
    return true;
  }, pct);
}

export async function finishDialog(page) {
  await clickDialogButton(page, /^done$/i);
  await sleep(1200);
}

// Buttons live below the fold; native .click() bypasses viewport checks and still fires React handlers.
export async function clickAria(page, aria) {
  const ok = await page.evaluate((a) => {
    const b = [...document.querySelectorAll('button[aria-label]')].find((x) => x.getAttribute("aria-label") === a);
    if (!b) return false;
    b.click();
    return true;
  }, aria);
  if (!ok) throw new Error(`button "${aria}" not found`);
}

export async function listButtons(page, labelRe) {
  return page.evaluate((reSrc) => {
    const re = new RegExp(reSrc);
    return [...document.querySelectorAll("button[aria-label]")]
      .filter((b) => re.test(b.getAttribute("aria-label")))
      .map((b) => ({ aria: b.getAttribute("aria-label"), disabled: b.disabled }));
  }, labelRe.source);
}
