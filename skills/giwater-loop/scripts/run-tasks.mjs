// Giwater deterministic task loop — runs under `ego-browser nodejs` (helpers are globals).
// Config: sibling giwater.config.json (missing file = defaults below). Run toggles: {dry, only}.
// Prints one JSON line per task: {task,status,detail}. status: OK|SKIP|FAIL|AMBIG. Exit 1 if any FAIL.
// Prereq: ego-browser profile logged into Google with the UP.ID wallet connected; gate checks it first.

const DEFAULTS = {
  profileId: "Profile 2",           // ego-browser profile (ktgtg53 on this machine)
  spaceName: "giwater-loop-tasks",
  accountHint: "up.id",             // wallet gate: header account must contain this substring
  address: "0x7acaffec75fa252935f88e9b60ae6ec59607ce8b",
  rpcUrl: "https://sepolia-rpc.giwa.io",
  explorerApi: "https://sepolia-explorer.giwa.io/api/v2",
  site: "https://test.giwater.finance",
  gachaApi: "https://testnet-api.giwater.finance/gacha/pulls",
  swapFraction: 0.25,
  swapSellCandidates: ["BTC", "ETH", "USDC", "AAPL", "SKHY", "SPCX", "tAMM"],
  swapBuyCandidates: ["USDC", "ETH", "BTC", "AAPL", "SKHY", "SPCX", "tAMM"],
  swapMinSell: 0.0001,
  depositAmount: "50",
  withdrawPct: 50,
  gachaPack: "Open Meteor Pack",
  stepWaitMs: 90000,
};
let CFG = { ...DEFAULTS };
let DRY = false, ONLY;
try {
  const raw = JSON.parse(await import("node:fs/promises").then((fs) => fs.readFile(new URL("./giwater.config.json", import.meta.url), "utf8")));
  CFG = { ...DEFAULTS, ...raw };
  DRY = !!CFG.dry;
} catch {}
const ALL = ["swap", "deposit", "claim", "withdraw", "gacha", "verify"];
ONLY = Array.isArray(CFG.only) && CFG.only.length ? CFG.only : ALL;

const POLL = 2500;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const log = (o) => console.log(JSON.stringify(o));
const pick = (arr) => arr[Math.floor(Math.random() * arr.length)];
const shuffle = (arr) => arr.map((v) => [Math.random(), v]).sort((a, b) => a[0] - b[0]).map(([, v]) => v);
// aria/text token buttons prefix their symbol with its first char: BTC -> "BBTC", ETH -> "EETH".
const tokenAria = (sym) => sym[0] + sym;

async function rpc(method, params) {
  const r = await fetch(CFG.rpcUrl, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }) });
  const j = await r.json();
  if (j.error) throw new Error(j.error.message);
  return j.result;
}
const nonce = () => rpc("eth_getTransactionCount", [CFG.address, "latest"]).then((h) => parseInt(h, 16));

async function openSpace() {
  const entry = (await listTaskSpaces()).find((s) => s.name === CFG.spaceName);
  const task = !entry ? await taskSpace(CFG.spaceName, { profileId: CFG.profileId })
    : entry.ownership === "agentDelegatedToUser" ? await takeOverTaskSpace(entry.id)
    : entry.ownership === "user" ? await claimTaskSpace(entry.id)
    : await taskSpace(entry.id);
  const page = (await task.pages())[0] ?? (await task.adopt((await task.tabs())[0].page));
  return { task, page };
}

async function goto(page, url) {
  for (let i = 0; i < 2; i++) {
    try { await page.goto(url); await page.waitForLoadState("networkidle").catch(() => {}); return; }
    catch (e) { if (i === 1) throw e; await sleep(2000); await page.reload().catch(() => {}); }
  }
}

// Gate: Google-backed wallet session must be live (header shows "Wallet account: <name>").
async function gate(page) {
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
  return { ok: false, detail: `no wallet session on profile "${CFG.profileId}" — log into the Google account in this ego profile, then connect the UP.ID wallet once manually` };
}

async function clickAndWait(page, clickDesc, clickFn, doneRe, failRe, timeout = CFG.stepWaitMs) {
  const deadline = Date.now() + timeout;
  await sleep(1200); // let dialog render before first submit
  await clickFn();
  while (Date.now() < deadline) {
    await sleep(POLL);
    const text = await page.evaluate(() => document.querySelector('[role="dialog"]')?.textContent || "").catch(() => "");
    if (failRe && failRe.test(text)) return { ok: false, detail: text.slice(0, 200) };
    if (doneRe.test(text)) return { ok: true, detail: text.slice(0, 200) };
    const done = await page.evaluate(() => {
      const b = [...document.querySelectorAll('[role="dialog"] button')].find((x) => /^done$/i.test(x.textContent.trim()));
      return b ? true : false;
    }).catch(() => false);
    if (done) return { ok: true, detail: "Done button" };
    // Quote-updated toast swallows submits; re-click while the action button is back.
    const reclick = await page.evaluate(() => {
      const b = [...document.querySelectorAll('[role="dialog"] button')].find((x) => /^(approve and swap|swap)$/i.test(x.textContent.trim()) && !x.disabled);
      return b ? true : false;
    }).catch(() => false);
    if (reclick) { await clickFn().catch(() => {}); }
  }
  return { ok: false, detail: "timeout waiting for completion" };
}

async function clickDialogButton(page, nameRe) {
  return page.evaluate((reSrc) => {
    const re = new RegExp(reSrc, "i");
    const b = [...document.querySelectorAll('[role="dialog"] button')].find((x) => re.test(x.textContent.trim()) && !x.disabled);
    if (!b) return false;
    b.click();
    return true;
  }, nameRe.source);
}

async function clickPct(page, pct) {
  return page.evaluate((p) => {
    const b = [...document.querySelectorAll('[role="dialog"] button')].find((x) => x.textContent.replace(/\s+/g, "") === p + "%");
    if (!b) return false;
    b.click();
    return true;
  }, pct);
}

async function finishDialog(page) {
  await clickDialogButton(page, /^done$/i);
  await sleep(1200);
}

// ---- tasks ----

async function taskSwap(page) {
  await goto(page, CFG.site + "/swap");
  // Open the sell-token picker (button is the token sibling of each side's amount input).
  const openPicker = (side) => page.evaluate((s) => {
    const inp = document.querySelector(`input[name="${s}-amount"]`);
    if (!inp) return false;
    let el = inp;
    for (let i = 0; i < 4 && el; i++) {
      el = el.parentElement;
      const b = el?.querySelector("button[aria-label]");
      if (b) { b.click(); return true; }
    }
    return false;
  }, side);
  if (!(await openPicker("sell"))) return { status: "FAIL", detail: "sell picker did not open" };
  await sleep(1500);
  const picked = await page.evaluate(({ sells, min }) => {
    const dlg = document.querySelector('[role="dialog"]');
    if (!dlg) return null;
    const options = [];
    for (const sym of sells) {
      const prefix = sym[0] + sym;
      // List-item buttons carry "<icon><SYM><Name>Balance <x>..."" in textContent (no aria-label).
      const item = [...dlg.querySelectorAll("button")].find((b) => {
        const t = b.textContent.replace(/\s+/g, "");
        return t.startsWith(prefix) && t.length > prefix.length + 2;
      });
      if (!item) continue;
      const m = item.textContent.match(/Balance\s*([\d.]+)/);
      const bal = m ? parseFloat(m[1]) : 0;
      if (bal > min) options.push({ sym, bal });
    }
    if (!options.length) return null;
    const choice = options[Math.floor(Math.random() * options.length)];
    // Click the list-item button itself; quick-pick tiles are unreliable.
    const prefix = choice.sym[0] + choice.sym;
    const btn = [...dlg.querySelectorAll("button")].find((b) => {
      const t = b.textContent.replace(/\s+/g, "");
      return t.startsWith(prefix) && t.length > prefix.length + 2;
    });
    if (!btn) return null;
    btn.click();
    return choice;
  }, { sells: CFG.swapSellCandidates, min: CFG.swapMinSell });
  if (!picked) return { status: "FAIL", detail: "no sellable token in picker" };
  await sleep(800);
  // Buy token: random candidate different from sell.
  if (!(await openPicker("buy"))) return { status: "FAIL", detail: "buy picker did not open" };
  await sleep(1500);
  const buySym = pick(CFG.swapBuyCandidates.filter((s) => s !== picked.sym));
  const okBuy = await page.evaluate(({ sym }) => {
    const p = sym[0] + sym;
    const dlg = document.querySelector('[role="dialog"]');
    if (!dlg) return false;
    const btn = [...dlg.querySelectorAll("button")].find((b) => {
      const t = b.textContent.replace(/\s+/g, "");
      return t.startsWith(p) && t.length > p.length + 2;
    }) || [...dlg.querySelectorAll("button")].find((b) => b.textContent.replace(/\s+/g, "") === p);
    if (!btn) return false;
    btn.click();
    return true;
  }, { sym: buySym });
  if (!okBuy) return { status: "FAIL", detail: `buy ${buySym} not in picker` };
  await sleep(800);
  const amount = (picked.bal * CFG.swapFraction).toFixed(6);
  if (DRY) return { status: "SKIP", detail: `dry: would swap ${amount} ${picked.sym} -> ${buySym}` };
  await page.fill('css:input[name="sell-amount"]', amount);
  await sleep(1800);
  const hasReview = await page.evaluate(() => [...document.querySelectorAll("form button")].some((b) => /review swap/i.test(b.textContent)));
  if (!hasReview) {
    const hint = await page.evaluate(() => document.body.textContent.match(/(insufficient balance|too small|minimum|no route)[^.]*/i)?.[0] || "quote did not return");
    return { status: "FAIL", detail: `REVIEW SWAP absent for ${amount} ${picked.sym}->${buySym}: ${hint.trim().slice(0, 80)}` };
  }
  await page.click('loc=role:button[name="REVIEW SWAP"]');
  const r = await clickAndWait(page, "swap", () => clickDialogButton(page, /^(approve and swap|swap)$/), /Completed|Rewards claimed/i, /failed|error/i);
  if (!r.ok) return { status: r.detail.includes("timeout") ? "AMBIG" : "FAIL", detail: `${picked.sym}->${buySym}: ${r.detail}` };
  await finishDialog(page);
  return { status: "OK", detail: `swapped ${amount} ${picked.sym} -> ${buySym}` };
}

async function taskDeposit(page) {
  // Random vault: collect slugs from /earn, shuffle, first vault with a mint input and enough USDC wins.
  await goto(page, CFG.site + "/earn");
  const slugs = await page.evaluate(() => [...new Set([...document.querySelectorAll('a[href^="/earn/"]')]
    .map((a) => a.getAttribute("href"))
    .filter((h) => h && /^\/earn\/[a-z0-9-]+$/.test(h) && h !== "/earn/my-vault").map((h) => h.split("/")[2]))]);
  if (!slugs.length) return { status: "FAIL", detail: "no vaults on /earn" };
  for (const slug of shuffle(slugs)) {
    await goto(page, `${CFG.site}/earn/${slug}`);
    const state = await page.evaluate(() => {
      const inp = document.querySelector('input[name^="mint-deposit-"]');
      if (!inp) return { present: false };
      const m = inp.closest("div[class*='rounded']")?.parentElement?.textContent?.match(/([\d,.]+)\s*USDC/);
      return { present: true, usdc: m ? parseFloat(m[1].replace(/,/g, "")) : null };
    });
    if (!state.present) continue;
    if (state.usdc === null) return { status: "FAIL", detail: `${slug}: cannot read USDC balance` };
    if (state.usdc < parseFloat(CFG.depositAmount) * 1.02) return { status: "SKIP", detail: `USDC ${state.usdc} < ${CFG.depositAmount}` };
    if (DRY) return { status: "SKIP", detail: `dry: would deposit ${CFG.depositAmount} USDC into ${slug}` };
    await page.fill('css:input[name^="mint-deposit-"]', CFG.depositAmount);
    await sleep(1200);
    const vaultName = await page.evaluate(() => document.querySelector("h1")?.textContent?.trim() || "vault");
    await page.click('loc=role:button[name="Mint"]');
    const r = await clickAndWait(page, "deposit", () => clickDialogButton(page, /^mint$/), /Completed/i, /failed|error/i);
    if (!r.ok) return { status: r.detail.includes("timeout") ? "AMBIG" : "FAIL", detail: `${slug}: ${r.detail}` };
    await finishDialog(page);
    return { status: "OK", detail: `minted ${CFG.depositAmount} USDC -> ${vaultName}` };
  }
  return { status: "FAIL", detail: `no vault with mint input (${slugs.join(",")})` };
}

async function openPortfolio(page) {
  await goto(page, CFG.site + "/portfolio");
  await sleep(2000);
}

async function listButtons(page, labelRe) {
  return page.evaluate((reSrc) => {
    const re = new RegExp(reSrc);
    return [...document.querySelectorAll("button[aria-label]")]
      .filter((b) => re.test(b.getAttribute("aria-label")))
      .map((b) => ({ aria: b.getAttribute("aria-label"), disabled: b.disabled }));
  }, labelRe.source);
}

// Buttons live below the fold; native .click() bypasses viewport checks and still fires React handlers.
async function clickAria(page, aria) {
  const ok = await page.evaluate((a) => {
    const b = [...document.querySelectorAll('button[aria-label]')].find((x) => x.getAttribute("aria-label") === a);
    if (!b) return false;
    b.click();
    return true;
  }, aria);
  if (!ok) throw new Error(`button "${aria}" not found`);
}

async function taskClaim(page) {
  await openPortfolio(page);
  const claims = await listButtons(page, /^Claim #\d+$/);
  const ready = claims.filter((c) => !c.disabled);
  if (!ready.length) return { status: "SKIP", detail: `no claimable positions (${claims.length} total)` };
  if (DRY) return { status: "SKIP", detail: `dry: would claim ${ready.map((c) => c.aria).join(", ")}` };
  const results = [];
  for (const c of ready.slice(0, 2)) {
    await clickAria(page, c.aria);
    const r = await clickAndWait(page, "claim", () => clickDialogButton(page, /^claim rewards$/), /Rewards claimed/i, /failed|error/i);
    if (r.ok) await finishDialog(page);
    results.push({ aria: c.aria, ok: r.ok, detail: r.ok ? "" : r.detail });
    await sleep(1500);
  }
  return { status: results.some((r) => r.ok) ? "OK" : "FAIL", detail: results.map((r) => `${r.aria}:${r.ok ? "OK" : "FAIL " + r.detail}`).join(" ") };
}

async function taskWithdraw(page) {
  await openPortfolio(page);
  const wds = await listButtons(page, /^Withdraw #\d+$/);
  if (!wds.length) return { status: "SKIP", detail: "no LP positions" };
  if (DRY) return { status: "SKIP", detail: `dry: would withdraw ${CFG.withdrawPct}% of ${pick(wds).aria}` };
  // Positions can hang the dialog ("Checking position…") when degraded; try up to 2 random ones.
  let ambig = null;
  for (const target of shuffle(wds).slice(0, 2)) {
    await clickAria(page, target.aria);
    await sleep(1800);
    const okPct = await clickPct(page, CFG.withdrawPct);
    if (!okPct) { await clickDialogButton(page, /^close liquidity modal$/i).catch(() => {}); continue; }
    for (let i = 0; i < 8; i++) { // wait quote update
      await sleep(1500);
      const t = await page.evaluate(() => document.querySelector('[role="dialog"]')?.textContent || "");
      if (!/Updating/i.test(t)) break;
    }
    const r = await clickAndWait(page, "withdraw", () => clickDialogButton(page, /^remove liquidity$/), /Liquidity removed/i, /failed|error|rejected/i, 45000);
    if (r.ok) { await finishDialog(page); return { status: "OK", detail: `removed ${CFG.withdrawPct}% of ${target.aria}` }; }
    if (/rejected/i.test(r.detail)) {
      await clickDialogButton(page, /^close liquidity modal$|^done$/i).catch(() => {});
      continue; // position below min liquidity, benign
    }
    ambig = `${target.aria}: ${r.detail}`;
    await page.reload().catch(() => {}); // stuck dialog survives Close when hung
    await sleep(3000);
    await openPortfolio(page);
  }
  return ambig ? { status: "AMBIG", detail: ambig } : { status: "SKIP", detail: "all withdrawable positions rejected" };
}

async function taskGacha(page) {
  await goto(page, CFG.site + "/swap");
  const bal = await page.evaluate(() => {
    const t = document.body.textContent.replace(/\s+/g, "");
    const m = t.match(/Buy([\d.]+)USDC\$/) || t.match(/Buy([\d.]+)/);
    return m ? parseFloat(m[1]) : null;
  });
  if (bal === null || bal < 50.5) return { status: "SKIP", detail: `USDC ${bal} < 50` };
  await goto(page, CFG.site + "/gacha");
  const snap2 = async () => page.evaluate(async (api, addr) => {
    const r = await fetch(api).catch(() => null);
    if (!r) return null;
    const j = await r.json();
    const items = j.data?.items || [];
    const mine = items.filter((i) => (i.account || "").toLowerCase() === addr);
    return { mine, keys: items.map((i) => i.account + ":" + i.timestamp) };
  }, CFG.gachaApi, CFG.address.toLowerCase());
  const before = await snap2();
  if (!before) return { status: "FAIL", detail: "pulls API unreachable" };
  const beforeKeys = new Set(before.keys);
  if (DRY) return { status: "SKIP", detail: `dry: would open ${CFG.gachaPack} (our pulls visible: ${before.mine.length})` };
  const opened = await page.evaluate((name) => {
    const b = [...document.querySelectorAll("button")].find((x) => x.getAttribute("aria-label") === name);
    if (!b) return false;
    b.click();
    return true;
  }, CFG.gachaPack);
  if (!opened) return { status: "FAIL", detail: "pack button absent" };
  await sleep(1500);
  await clickDialogButton(page, /^open pack$/);
  // Reveal UI can hang headless; verify via API. Feed is global, so match OUR address with a fresh item.
  const deadline = Date.now() + 150000;
  let pull = null;
  while (Date.now() < deadline) {
    await sleep(6000);
    const s = await snap2();
    if (!s) continue;
    pull = s.mine.find((i) => !beforeKeys.has(i.account + ":" + i.timestamp));
    if (pull) break;
  }
  await goto(page, CFG.site + "/gacha"); // clear stuck reveal dialog
  if (pull) return { status: "OK", detail: `pull cardId=${pull.cardId} rarity=${pull.rarity} tx=${(pull.transactionHash || "").slice(0, 10)}` };
  return { status: "AMBIG", detail: `no new pull visible in global feed after 150s (pre-open ours: ${before.mine.length})` };
}

// ---- on-chain verify (pure RPC + explorer API, no browser actions) ----
async function taskVerify() {
  const [n, weiHex] = await Promise.all([nonce(), rpc("eth_getBalance", [CFG.address, "latest"])]);
  const eth = parseInt(weiHex, 16) / 1e18;
  const detail = [`nonce=${n}`, `eth=${eth.toFixed(6)}`];
  let status = "OK";
  try {
    const r = await fetch(`${CFG.explorerApi}/addresses/${CFG.address}/transactions`);
    const j = await r.json();
    const cutoff = Date.now() - 3 * 3600 * 1000;
    const recent = (j.items || []).filter((t) => new Date(t.timestamp) >= cutoff);
    const fails = recent.filter((t) => t.result !== "success");
    const last = (j.items || [])[0];
    detail.push(`txs<3h=${recent.length} (${recent.length - fails.length} ok, ${fails.length} fail)`, `last=${last ? last.timestamp.slice(11, 19) + "Z " + last.result : "none"}`);
    if (!recent.length) status = "SKIP";
    else if (fails.length) status = "AMBIG";
  } catch (e) { detail.push("explorer: " + String(e).slice(0, 80)); }
  return { status, detail: detail.join(" ") };
}

// ---- main ----

const browserNeeded = ONLY.some((t) => t !== "verify");
let task = null, page = null, gateOut = null;
if (browserNeeded) {
  ({ task, page } = await openSpace());
  console.log(JSON.stringify({ spaceId: task.spaceId, dry: DRY, only: ONLY }));
  gateOut = await gate(page);
  log({ task: "gate", status: gateOut.ok ? "OK" : "FAIL", detail: gateOut.detail });
  if (!gateOut.ok) { try { await task.finish({ keep: [] }); } catch {} process.exit(1); }
} else {
  console.log(JSON.stringify({ spaceId: null, dry: DRY, only: ONLY }));
}

const runners = { swap: taskSwap, deposit: taskDeposit, claim: taskClaim, withdraw: taskWithdraw, gacha: taskGacha, verify: taskVerify };
let fail = gateOut && !gateOut.ok ? 1 : 0;
const live = !DRY && ONLY.some((t) => t !== "verify");
const n0 = live ? await nonce().catch(() => null) : null;
for (const name of ONLY) {
  const t0 = Date.now();
  let out;
  try { out = await runners[name](page); }
  catch (e) { out = { status: "FAIL", detail: String(e && e.message || e).slice(0, 200) }; }
  if (out.status === "FAIL") fail++;
  log({ task: name, status: out.status, detail: out.detail, ms: Date.now() - t0 });
}
if (live && n0 !== null) {
  const n1 = await nonce().catch(() => null);
  const d = n1 === null ? null : n1 - n0;
  log({ task: "onchain", status: d === null ? "AMBIG" : d > 0 ? "OK" : "AMBIG", detail: `nonce ${n0}->${n1} (+${d})` });
}
try { if (task) await task.finish({ keep: [] }); } catch {}
process.exit(fail ? 1 : 0);
