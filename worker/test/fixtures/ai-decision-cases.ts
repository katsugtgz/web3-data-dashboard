import capture from './kor-chatter.json';
import { parseTelegramHtml } from '../../src/sources/telegram';
import type { DecisionPost, RadarDecisionLabel } from '../../src/normalize/aiDecision';

export interface DecisionCase extends DecisionPost {
  expected: RadarDecisionLabel | 'blocked';
  sample: 'captured' | 'repository-excerpt' | 'synthetic';
  expectedProject?: string;
  eventGroup?: string;
}

const postedAt = Date.parse('2026-12-01T23:00:00Z');
export async function decisionCases(): Promise<DecisionCase[]> {
  const html = await Bun.file(new URL('./wingfo-recap-42169.html', import.meta.url)).text();
  const wingfo = await parseTelegramHtml(html, 'infomindao', Date.parse('2026-11-30T06:00:00Z'));
  const telegram = (id: string, msgId: string, expected: DecisionCase['expected']): DecisionCase => {
    const post = wingfo.find(p => p.msgId === msgId);
    if (!post) throw new Error(`Missing Wingfo fixture ${msgId}`);
    return {id, postUrl: post.postUrl, postedAt: post.postedAt, text: post.text, urls: post.urls,
      platform:'telegram', handle:'infomindao', lang:'id', expected, sample:'captured'};
  };
  return [
    { id:'qyro-snapshot', platform:'x', postedAt, lang:'en',
      text:'Update QyroLabs The $QYRO Airdrop Snapshot will be taken on December 1st. The Allocation Checker will go live within a few days after the snapshot.',
      urls:[], expected:'drop', sample:'repository-excerpt', expectedProject:'Qyro Labs' },
    { id:'variational-register-x', platform:'x', handle:'AlphaInsiders', postedAt, lang:'en',
      postUrl:'https://x.com/AlphaInsiders/status/2127860728459596150',
      text:'$VAR airdrop registration is live. Variational has officially opened the VAR Airdrop registration and Terms & Conditions through the Omni app.',
      urls:[], expected:'drop', sample:'repository-excerpt', expectedProject:'Variational', eventGroup:'variational-registration' },
    { id:'variational-register-rss', platform:'feed', postedAt, lang:'en',
      postUrl:'https://airdrops.io/variational-registration-fixture',
      text:'The VAR Airdrop Program Terms and Conditions are now live in the Omni app. Variational opened airdrop registration.',
      urls:['https://omni.variational.io/'], expected:'drop', sample:'repository-excerpt', expectedProject:'Variational', eventGroup:'variational-registration' },
    { id:'variational-season-3', platform:'x', postedAt, lang:'en',
      text:'Variational $VAR trading points season 3: farm points now.',
      urls:['https://omni.variational.io/'], expected:'drop', sample:'repository-excerpt', expectedProject:'Variational', eventGroup:'variational-season-3' },
    telegram('wingfo-recap','42169','recap'),
    {...telegram('wingfo-kachi','42168','drop'), expectedProject:'Kachi'},
    { ...capture[1]!, id:'admin-chatter', platform:'telegram', handle:'airdropalphs', postedAt, expected:'chatter', sample:'captured' },
    { ...capture[0]!, id:'kor-zh', platform:'telegram', handle:'knto_alpha', postedAt, expected:'drop', expectedProject:'KOR Protocol', sample:'captured' },
    { id:'valid-rumor', platform:'x', postedAt, lang:'en',
      text:'Rumor: xStocks may offer an airdrop to eligible holders of tokenized stocks. No announcement yet.',
      urls:['https://example.com'], expected:'rumor', sample:'repository-excerpt' },
    { id:'other-student', platform:'feed', postedAt, lang:'en',
      text:'Example Tools student plan: 30-day free trial for verified students. Apply with your campus email.',
      urls:['https://example.com/student'], expected:'other', sample:'synthetic' },
    { id:'gambling-polymarket', platform:'x', postedAt, lang:'en',
      text:'Polymarket prediction market campaign: open a bet to earn airdrop rewards.',
      urls:['https://polymarket.com'], expected:'blocked', sample:'synthetic' },
    { id:'market-commentary', platform:'x', postedAt, lang:'en',
      text:'Can @xStocksFi buy back the lead in tokenized stocks? Binance holds more total onchain value than xStocks. Kraken has a swap offer.',
      urls:['https://kraken.com'], expected:'chatter', sample:'repository-excerpt' },
    { id:'reported-reward-false', platform:'telegram', postedAt, lang:'id',
      text:'Tidak ada airdrop. Ini contoh tautan klaim palsu, jangan mendaftar.',
      urls:['https://example.com/claim'], expected:'chatter', sample:'synthetic' },
    { id:'other-student-es', platform:'feed', postedAt, lang:'es',
      text:'Ejemplo Tools: prueba gratuita de 30 días para estudiantes. Verifica tu correo universitario para solicitarla.',
      urls:['https://example.com/estudiantes'], expected:'other', sample:'synthetic' },
  ];
}
