// Giwater faucet daily claim — deterministic. Node 18+, playwright-core, installed browser.
// Same config file as run-tasks.mjs. One JSON line out: {task,status,detail}. Exit 1 on FAIL.
import { config as CFG, sleep, log, openBrowser, goto } from "./lib.mjs";

const state = (page) => page.evaluate(() => {
  const t = document.body.textContent.replace(/\s+/g, " ");
  const cd = t.match(/Available in (\d{2}:\d{2}:\d{2})/);
  if (cd) return { mode: "cooldown", remaining: cd[1] };
  if (/Cooldown active/.test(t)) return { mode: "cooldown", remaining: t.match(/Next claim ([^,]+, [^,]+ [^,]+ [AP]M)/)?.[1] || "?" };
  const btn = [...document.querySelectorAll("button")].find((b) => !b.disabled && /^claim/i.test(b.textContent.trim()) && b.offsetParent);
  return btn ? { mode: "ready", text: btn.textContent.trim() } : { mode: "unknown", text: t.match(/Claim status.{0,80}/)?.[0] || "" };
});

const { ctx, page } = await openBrowser();
let out;
try {
  await goto(page, CFG.site + "/faucet");
  await sleep(2000);
  // Gate: Google-backed wallet session must be live.
  const acct = await page.evaluate(() => document.querySelector('button[aria-label^="Wallet account:"]')?.getAttribute("aria-label") || null);
  if (!acct) throw new Error(`no wallet session in browser profile "${CFG.profileDir}" — run "npm run login", log into the Google account, connect the UP.ID wallet once`);
  if (CFG.accountHint && !acct.toLowerCase().includes(CFG.accountHint.toLowerCase())) throw new Error(`wallet ${acct} does not match hint "${CFG.accountHint}"`);

  let st = await state(page);
  if (st.mode === "cooldown") {
    out = { task: "faucet", status: "SKIP", detail: `cooldown active, remaining ${st.remaining}` };
  } else if (st.mode === "ready") {
    const deadline = Date.now() + (CFG.stepWaitMs || 90000);
    let claimed = false;
    while (Date.now() < deadline) {
      st = await state(page);
      if (st.mode === "cooldown") { claimed = true; break; } // cooldown re-armed = success
      if (st.mode === "ready") {
        await page.evaluate(() => {
          const b = [...document.querySelectorAll("button")].find((x) => !x.disabled && /^claim/i.test(x.textContent.trim()) && x.offsetParent);
          b?.click();
        });
      }
      await sleep(2500);
    }
    out = claimed
      ? { task: "faucet", status: "OK", detail: "claimed, cooldown re-armed" }
      : toastErr
        ? { task: "faucet", status: "FAIL", detail: "server rejected: " + toastErr.slice(0, 140) }
        : { task: "faucet", status: "AMBIG", detail: `clicked but cooldown did not re-arm in ${(CFG.stepWaitMs || 90000) / 1000}s` };
  } else {
    out = { task: "faucet", status: "FAIL", detail: "claim button not found: " + (st.text || "page has neither cooldown nor claim button") };
  }
} catch (e) {
  out = { task: "faucet", status: "FAIL", detail: String(e && e.message || e).slice(0, 200) };
}
log(out);
await ctx.close().catch(() => {});
process.exit(out.status === "FAIL" ? 1 : 0);
