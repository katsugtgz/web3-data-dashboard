// One-time setup: open the persistent profile headed, wait for Google login + wallet connect.
// Closes automatically once the site header shows "Wallet account: <name>".
import { config as CFG, sleep, openBrowser, goto } from "./lib.mjs";

console.log("Opening browser for one-time login. Log into Google, open test.giwater.finance, connect the UP.ID wallet.");
const { ctx, page, channel } = await openBrowser();
console.log(`browser: ${channel} (profile: ${CFG.profileDir})`);
await goto(page, CFG.site + "/faucet");

const deadline = Date.now() + 10 * 60 * 1000;
let ok = false;
while (Date.now() < deadline) {
  await sleep(5000);
  const acct = await page.evaluate(() => document.querySelector('button[aria-label^="Wallet account:"]')?.getAttribute("aria-label") || null).catch(() => null);
  if (acct) {
    console.log("LOGGED IN:", acct.replace("Wallet account: ", ""));
    ok = true;
    break;
  }
  // follow the user if they navigate
  if (!page.url().startsWith(CFG.site)) await goto(page, CFG.site + "/faucet").catch(() => {});
}
console.log(ok ? "done — profile is ready for cron runs" : "TIMEOUT: not logged in within 10 minutes");
await ctx.close().catch(() => {});
process.exit(ok ? 0 : 1);
