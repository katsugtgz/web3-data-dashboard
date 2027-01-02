/** The verified AirdropAlert main channel is an independent Telegram source.
 * Admit only clear single-project free testnet guides; do not translate the
 * publisher's mixed promotions into a single actionable free card.
 */
type AlertScope = { eligible: false } | { eligible: true; text: string; guide: string; project: string };

const CHANNEL_POST = /^https:\/\/t\.me\/airdrop_alert_dot_com\/\d+$/i;
const HEADER = /^\W*([A-Z0-9][A-Z0-9 .&-]{1,54}?)\s+AIRDROP ALERT\b/u;
const FREE_SCOPE = /\b(?:free testnet (?:quests?|tasks?)|free to participate|free participation)\b/i;
const TESTNET_ACTION = /\b(?:complete|mint|claim|register|join|participate|use|run|connect|get)\b[^\n.!?]{0,90}\b(?:testnet|quests?|faucet|passport|points)\b/i;
const MULTI_GUIDE = /\b(?:\d+\s+campaigns|multiple campaigns|roundup|recap|guide features)\b/i;
const CAPITAL_ACTION = /^\W*(?:(?:must|required to|need to)\s+)?(?:stake|deposit|buy|purchase|pay|hold|lock|lend|supply)\b|\b(?:must|need to|required to)\s+(?:stake|deposit|buy|purchase|pay|hold|lock|lend|supply)\b/i;
const CAPITAL_TERM = /\b(?:stake|staking|deposit|purchase|payment|fees?|pay|buy|lock|burn|bridge|trade|swap|lend|spend|hold(?:ing)?)\b|\bsupply\s+(?:\d+|tokens?|liquidity|\$)/i;
const NO_CAPITAL = /\b(?:no (?:deposit|payment|purchase|stake|staking|fees?) required|without (?:a )?(?:deposit|payment|purchase|stake|fees?)|fee-free|no fees?)\b/gi;
const FREE_CONTRADICTION = /\b(?:not|never|no longer)\s+free\b|\bfree\b[^\n.!?]{0,60}\b(?:ended|expired|closed|unavailable)\b/i;
const GLOBAL_FREE = /^\W*free to participate,? no deposit required[.!]?\s*$/i;
const ADDITIONAL_PROMO = /^\W*(?:additional|bonus)\b[^\n]*\b(?:giveaway|raffle|lottery)\b/i;

function testnetGuide(url: string): string | null {
  try {
    const u = new URL(url);
    if (u.origin !== 'https://airdropalert.com' || u.username || u.password || u.search || u.hash) return null;
    const match = /^\/airdrops\/([a-z0-9-]+)\/?$/i.exec(u.pathname);
    return match && /(?:^|-)testnet(?:-|$)/i.test(match[1]) ? u.origin + '/airdrops/' + match[1] : null;
  } catch { return null; }
}

function isReferenceOnly(url: string, guide: string): boolean {
  if (testnetGuide(url) === guide) return true;
  try {
    const u = new URL(url);
    if (u.protocol !== 'https:' || u.username || u.password || u.port || u.search || u.hash) return false;
    return (u.origin === 'https://airdropalert.com' && u.pathname === '/') ||
      (/^(?:www\.)?(?:x\.com|twitter\.com)$/.test(u.hostname) && /^\/airdropalertcom\/?$/i.test(u.pathname)) ||
      (u.hostname === 't.me' && /^\/(?:airdrop_alert_dot_com|officialairdropalert)(?:\/\d+)?\/?$/i.test(u.pathname));
  } catch { return false; }
}

const normalizeName = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

export function scopeAirdropAlertTelegram(text: string, urls: readonly string[], postUrl?: string): AlertScope | undefined {
  if (!postUrl || !CHANNEL_POST.test(postUrl)) return;
  const lines = text.split(/\r?\n/);
  const headline = HEADER.exec(lines.find(line => line.trim()) ?? '')?.[1];
  const guides = new Set(urls.map(testnetGuide).filter((u): u is string => u !== null));
  // Other AirdropAlert guides, arbitrary action links, or multiple guide links
  // make campaign attribution ambiguous. Do not hide unverified destinations.
  const guide = [...guides][0];
  if (!headline || guides.size !== 1 || !guide ||
      normalizeName(headline).length < 3 ||
      !normalizeName(new URL(guide).pathname.split('/')[2]).startsWith(normalizeName(headline) + '-') ||
      urls.some(url => !isReferenceOnly(url, guide)) ||
      MULTI_GUIDE.test(text)) return { eligible: false };

  // Supplemental giveaway lines describe a separate promotion, not necessarily
  // the testnet pool/deadline. Only remove from parsed projection; stored source
  // text and permalink remain intact; parsed links are restricted to the guide.
  // Keep only an unambiguous global free/no-deposit declaration after the footer.
  let inPromo = false;
  const scoped = lines.filter(line => {
    if (ADDITIONAL_PROMO.test(line)) { inPromo = true; return false; }
    return !inPromo || GLOBAL_FREE.test(line);
  }).join('\n');
  if (!/\btestnet\b/i.test(scoped) || !FREE_SCOPE.test(scoped) || lines.some(line => FREE_CONTRADICTION.test(line) && !(/^\W*(?:additional|bonus)\s+free\s+(?:giveaway|raffle|lottery)\s+(?:ended|expired|closed|unavailable)[.!]?\s*$/i.test(line))) || !TESTNET_ACTION.test(scoped) ||
      lines.some(line => CAPITAL_ACTION.test(line) || CAPITAL_TERM.test(line.replace(NO_CAPITAL, '')))) return { eligible: false };
  return { eligible: true, guide, text: scoped, project: headline.trim() };
}
