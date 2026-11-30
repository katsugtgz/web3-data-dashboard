// Giwater faucet daily claim — deterministic, runs under `ego-browser nodejs`.
// Config: sibling giwater.config.json (same file as run-tasks.mjs). One JSON line out: {task,status,detail}.
// Claims the 5-token bundle; 24h cooldown handled as SKIP. Exit 1 on FAIL.

const DEFAULTS = {
  profileId: "Profile 2",
  spaceName: "giwater-faucet-daily-claim",
  accountHint: "up.id",
  site: "https://test.giwater.finance",
  claimWaitMs: 90000,
};
let CFG = { ...DEFAULTS };
try {
  CFG = { ...DEFAULTS, ...JSON.parse(await import("node:fs/promises").then((fs) => fs.readFile(new URL("./giwater.config.json", import.meta.url), "utf8"))) };
} catch {}
const POLL = 2500;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const log = (o) => console.log(JSON.stringify(o));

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

async function main() {
  const { task, page } = await openSpace();
  let out;
  try {
    await goto(page, CFG.site + "/faucet");
    await sleep(2000);
    // Gate: Google-backed wallet session must be live.
    const acct = await page.evaluate(() => document.querySelector('button[aria-label^="Wallet account:"]')?.getAttribute("aria-label") || null);
    if (!acct) throw new Error(`no wallet session on profile "${CFG.profileId}" — log into the Google account in this ego profile, then connect the UP.ID wallet once manually`);
    if (CFG.accountHint && !acct.toLowerCase().includes(CFG.accountHint.toLowerCase())) throw new Error(`wallet ${acct} does not match hint "${CFG.accountHint}"`);

    const state = () => page.evaluate(() => {
      const t = document.body.textContent.replace(/\s+/g, " ");
      const cd = t.match(/Available in (\d{2}:\d{2}:\d{2})/);
      if (cd) return { mode: "cooldown", remaining: cd[1] };
      const next = t.match(/Next claim ([^,.]+ [^,.]+, [^,.]+ [^,.]+ [AP]M)/);
      if (next && /Cooldown active/.test(t)) return { mode: "cooldown", remaining: next[1] };
      const btn = [...document.querySelectorAll("button")].find((b) => !b.disabled && /^claim/i.test(b.textContent.trim()) && b.offsetParent);
      return btn ? { mode: "ready", text: btn.textContent.trim() } : { mode: "unknown", text: t.match(/Claim status.{0,80}/)?.[0] || "" };
    });

    let st = await state();
    if (st.mode === "cooldown") {
      out = { task: "faucet", status: "SKIP", detail: `cooldown active, remaining ${st.remaining}` };
    } else if (st.mode === "ready") {
      const deadline = Date.now() + CFG.claimWaitMs;
      let claimed = false;
      while (Date.now() < deadline) {
        st = await state();
        if (st.mode === "cooldown") { claimed = true; break; } // cooldown re-armed = success
        if (st.mode === "ready") {
          await page.evaluate(() => {
            const b = [...document.querySelectorAll("button")].find((x) => !x.disabled && /^claim/i.test(x.textContent.trim()) && x.offsetParent);
            b?.click();
          });
        }
        // wallet auto-signs; a JS dialog would surface in page.info() — try accepting once
        const info = await page.info().catch(() => ({}));
        if (info.hasDialog) await page.acceptDialog().catch(() => {});
        await sleep(POLL);
      }
      out = claimed
        ? { task: "faucet", status: "OK", detail: "claimed, cooldown re-armed" }
        : { task: "faucet", status: "AMBIG", detail: `clicked but cooldown did not re-arm in ${CFG.claimWaitMs / 1000}s` };
    } else {
      out = { task: "faucet", status: "FAIL", detail: "claim button not found: " + (st.text || "page has neither cooldown nor claim button") };
    }
  } catch (e) {
    out = { task: "faucet", status: "FAIL", detail: String(e && e.message || e).slice(0, 200) };
  }
  log(out);
  try { await task.finish({ keep: [] }); } catch {}
  process.exit(out.status === "FAIL" ? 1 : 0);
}
await main();
