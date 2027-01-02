/** The verified AirdropAlert main channel is an independent Telegram source.
 * Admit only clear single-project free testnet guides; do not translate the
 * publisher's mixed promotions into a single actionable free card.
 */
type AlertScope = { eligible: false } | { eligible: true; text: string; guide: string };

const CHANNEL_POST = /^https:\/\/t\.me\/airdrop_alert_dot_com\/\d+$/i;
const HEADER = /^\W*([A-Z0-9][A-Z0-9 .&-]{1,54}?)\s+AIRDROP ALERT\b/u;
const FREE_SCOPE = /\b(?:free testnet (?:quests?|tasks?)|free to participate|free participation)\b/i;
const TESTNET_ACTION = /\b(?:complete|mint|claim|register|join|participate|use|run|connect|get)\b[^\n.!?]{0,90}\b(?:testnet|quests?|faucet|passport|points)\b/i;
const MULTI_GUIDE = /\b(?:\d+\s+campaigns|multiple campaigns|roundup|recap|guide features)\b/i;
const CAPITAL_ACTION = /^\W*(?:(?:must|required to|need to)\s+)?(?:stake|deposit|buy|purchase|pay|hold|lock|lend|supply)\b|\b(?:must|need to|required to)\s+(?:stake|deposit|buy|purchase|pay|hold|lock|lend|supply)\b/i;
const CAPITAL_TERM = /\b(?:stake|staking|deposit|purchase|payment|fees?)\b/i;
const NO_CAPITAL = /\b(?:no (?:deposit|payment|purchase|stake|staking|fees?) required|without (?:a )?(?:deposit|payment|purchase|stake))\b/gi;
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
    return u.protocol === 'https:' && !u.username && !u.password &&
      (u.origin === 'https://airdropalert.com' && u.pathname === '/' ||
       /^(?:(?:www|mobile)\.)?(?:x\.com|twitter\.com|t\.me)$/.test(u.hostname));
  } catch { return false; }
}

const normalizeName = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '');

export function scopeAirdropAlertTelegram(text: string, urls: readonly string[], postUrl?: string): AlertScope | undefined {
  if (!postUrl || !CHANNEL_POST.test(postUrl)) return;
  const lines = text.split(/\r?\n/);
  const headline = HEADER.exec(lines.find(line => line.trim()) ?? '')?.[1];
  const guides = new Set(urls.map(testnetGuide).filter((u): u is string => u !== null));
  // Other AirdropAlert guides, arbitrary action links, or multiple guide links
  // make campaign attribution ambiguous. Do not hide unverified destinations.
  const guide = [...guides][0];
  if (!headline || guides.size !== 1 || !guide ||
      !normalizeName(new URL(guide).pathname).includes(normalizeName(headline)) ||
      urls.some(url => !isReferenceOnly(url, guide)) ||
      MULTI_GUIDE.test(text)) return { eligible: false };

  // Supplemental giveaway lines describe a separate promotion, not necessarily
  // the testnet pool/deadline. Only remove from parsed projection; stored source
  // text and links remain intact, and the normal raw gambling/safety checks run.
  const scoped = lines.filter(line => !ADDITIONAL_PROMO.test(line)).join('\n');
  if (!/\btestnet\b/i.test(scoped) || !FREE_SCOPE.test(scoped) || !TESTNET_ACTION.test(scoped) ||
      lines.some(line => CAPITAL_ACTION.test(line) || CAPITAL_TERM.test(line.replace(NO_CAPITAL, '')))) return { eligible: false };
  return { eligible: true, guide, text: scoped };
}
