/**
 * Words that must never become a fallback project name or `proj:` cluster key.
 * Covers English stopwords/wire prefixes/months/days, exchanges/KYC vendors,
 * Indonesian chat fillers, and macro/news nouns seen in live feed audits.
 */
export const STOP_NAMES = new Set<string>([
  // English function/stop words & generic web3 labels
  'THE', 'THIS', 'THAT', 'THESE', 'THOSE', 'NEW', 'FREE', 'AIRDROP', 'AIRDROPS', 'TESTNET', 'MAINNET',
  'CLAIM', 'HOW', 'HERE', 'JOIN', 'UPDATE', 'UDDATE', 'ALERT', 'LIVE', 'NOW', 'CHECK', 'GUIDE', 'TASK',
  'TASKS', 'REWARD', 'REWARDS', 'TOKEN', 'TOKENS', 'POINTS', 'SEASON', 'OFFICIAL', 'LINK', 'LINKS',
  'CRYPTO', 'WEB3', 'HTTP', 'HTTPS', 'WHAT', 'WHEN', 'WHERE', 'WHO', 'WHY', 'WILL', 'WITH', 'FROM',
  'YOUR', 'THEIR', 'ABOUT', 'AFTER', 'BEFORE', 'MORE', 'MOST', 'ONLY', 'JUST', 'ALSO', 'SOME', 'MANY',
  'VERY', 'MUCH', 'EVEN', 'STILL', 'BACK', 'DOWN', 'OVER', 'INTO', 'ONTO', 'UNDER', 'DONE', 'SOON',
  'ALL', 'ANY', 'ONE', 'TWO', 'THREE', 'FOUR', 'FIVE', 'FIRST', 'LAST', 'NEXT', 'BEST', 'GOOD', 'BIG',
  'REAL', 'OPEN', 'START', 'STOP', 'PLAY', 'EARN', 'WIN', 'GET', 'MAKE', 'LOOK', 'SEE', 'READ', 'WATCH',
  'SHARE', 'FOLLOW', 'SUBMIT', 'CONNECT', 'COMPLETE', 'REGISTER', 'APPLY', 'VERIFY', 'DOWNLOAD', 'CREATE',
  'TOTAL', 'MIN', 'MAX', 'POOL', 'PRIZE', 'BONUS', 'CODE', 'REF', 'REFF', 'INVITE', 'SOURCE', 'SORCE',
  'DETAILS', 'DISCLAIMER', 'LIST', 'WEEKLY', 'DAILY', 'MONTHLY', 'TODAY', 'TOMORROW', 'YESTERDAY',
  'WEEKEND', 'MONDAY', 'TUESDAY', 'WEDNESDAY', 'THURSDAY', 'FRIDAY', 'SATURDAY', 'SUNDAY',
  'JANUARY', 'FEBRUARY', 'MARCH', 'APRIL', 'MAY', 'JUNE', 'JULY', 'AUGUST', 'SEPTEMBER', 'OCTOBER',
  'NOVEMBER', 'DECEMBER', 'BLACK', 'WHITE', 'BORN', 'SORRY', 'SERIOUS', 'INTRODUCING', 'INSTANT',
  'RECENT', 'TRACK', 'PIVOTING', 'MALICIOUS', 'INVESTIGATION', 'MACRO', 'NEWS', 'BREAKING', 'LATEST',
  'INSIGHT', 'REGULATION', 'REPORT', 'SURVEY', 'NEWSLETTER', 'ROLLUP', 'BTW', 'GM', 'GN', 'LFG', 'WAGMI',
  'TBA', 'FCFS', 'NFT', 'NFTS', 'SBT', 'DAO', 'DEX', 'CEX', 'KYC', 'USD', 'USDT', 'USDC', 'AI', 'ETH',
  'BTC', 'SOL', 'BNB', 'BITCOIN', 'ETHEREUM', 'SOLANA', 'STRATEGY', 'SELLER', 'WAITLIST', 'WHITELIST',
  'ALLOWLIST', 'MINT', 'MINTDATE', 'CHECKER', 'ALLOCATION', 'WINNER', 'WINNERLIST', 'ELIGIBILITY', 'CAMPAIGN',
  'PHASE', 'EPOCH', 'REMINDER', 'URGENT', 'GIVEAWAY', 'FAM', 'FRENS', 'GUYS',
  // Wire/macro/political/person names, CEX exchanges, and KYC vendors seen causing false clusters live
  'HUANG', 'JENSEN', 'NVIDIA', 'NVDA', 'TRUMP', 'DEMOCRATS', 'REPUBLICANS', 'RUSSIA', 'CHINA', 'AMERICA',
  'EUROPE', 'ANTHROPIC', 'OPENAI', 'APPLE', 'SAMSUNG', 'GOOGLE', 'SPACEX', 'TESLA', 'NICK', 'ROB', 'OMID',
  'UPBIT', 'BITHUMB', 'BINANCE', 'COINBASE', 'BYBIT', 'OKX', 'KUCOIN', 'BITGET', 'MEXC', 'GATE', 'HTX',
  'KRAKEN', 'BINGX', 'BITMART', 'LBANK', 'SHEERID', 'SUMSUB', 'COINDESK', 'COINTELEGRAPH', 'THEBLOCK',
  'WATCHERGURU',
  // Indonesian casual chat fillers / slang
  'TAPI', 'SUDAH', 'UDAH', 'ADA', 'INI', 'ITU', 'YANG', 'UNTUK', 'BUAT', 'DENGAN', 'DARI', 'TIDAK',
  'GAK', 'BELUM', 'KALO', 'KALAU', 'BISA', 'AJA', 'CUMA', 'BANGET', 'PAKE', 'DAPET', 'KALIAN', 'GUE',
  'AKU', 'KAMU', 'BANG', 'BRO', 'CUY', 'GES', 'GAES', 'NIH', 'YUK', 'GAS', 'GASS', 'GASKEUN', 'SKUY',
  'AYO', 'COBA', 'MANTAP', 'COK', 'SUMPAH', 'SEPI', 'BURUAN', 'CEK', 'MENDING', 'LANGSUNG', 'ABSEN',
  'MUSANG', 'MUSENG', 'BINGUNG', 'RECEH', 'BANSOS', 'CALON', 'RUSAK', 'NAPA', 'OIYA', 'JELAS', 'LUCU',
  'KELAKUAN', 'ANDAI', 'ALHAMDULILLAH', 'WIARSOBEK', 'BOTTOMHOKI', 'SIAP', 'MOHON', 'MAAF', 'MIRIP',
  'UMUR', 'GIMANA', 'KENAPA', 'SIAPA', 'DISINI', 'JADI', 'BIAR', 'CUAN', 'GARAPAN', 'SAMA', 'JUGA', 'PUNYA',
]);

export function isStopName(word: string): boolean {
  return STOP_NAMES.has(word.trim().toUpperCase());
}
