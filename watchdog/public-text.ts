// Only sanitized, bounded public excerpts may enter the optional AI context artifact.
const sensitive = /(?:https?:|[a-z][a-z0-9+.-]*:\/\/|www\.|\b[\w-]+\.(?:[a-z]{2,})(?:[\/#?:]|\b)|[\w.+-]+@[\w.-]+|@[\w_]+|\b(?:seed phrase|mnemonic|recovery phrase|private key|password|api[ _-]?(?:key|token)|bearer\s+|referral code|promo code|invite code)\b|\b(?:\+\d[\d ().-]{8,}\d)\b|[A-Za-z0-9_/-]{24,}|0x[a-f\d]{8,}|[<>{}\x00-\x08\x0b\x0c\x0e-\x1f\x7f\u200b-\u200f\u202a-\u202e\u2066-\u2069])/i;
export function cleanPublicText(x:unknown, max:number) {
  if (typeof x!=='string'||x.length>max*2||sensitive.test(x)) return null;
  const t=x.normalize('NFKC').replace(/\s+/gu,' ').trim();
  return t && [...t].length<=max && !sensitive.test(t) ? t : null;
}
