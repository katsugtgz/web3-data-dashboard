import { expect, test } from 'bun:test';
import { parseDropPost } from '../src/normalize/parse';
import { ingestPostIntoCluster } from '../src/normalize/cluster';
import { createTestD1 } from './helpers';

// Short source excerpts, not generated posts. Last fixture includes the quoted original.
const registration = [
  ['AlphaInsiders','2127860728459596150','$VAR airdrop registration is live. Variational has officially opened the VAR Airdrop registration and Terms & Conditions through the Omni app.'],
  ['Airdropalertcom','2127836109665353740','The VAR Airdrop Program Terms and Conditions are now live in the Omni app.'],
  ['airdrops_io','2127847556826980517','ethereum:0x3a050fd9cc79d0d9f22eb0da381dcd6f1e238f95 airdrop registration is LIVE @variational_io opened the Airdrop T&C in the Omni app'],
  ['MingoAirdrop','2127841198052147624','You can now sign Variational Terms & Conditions. Better do it now! Variational (@variational_io) The VAR Airdrop Program Terms and Conditions are now live in the Omni app.'],
];
const now = Date.parse('2026-12-01T23:00:00Z');
test('QYRO project is named, market swap chatter is not a drop, explicit rumors stay eligible', () => {
  expect(parseDropPost('Update QyroLabs The $QYRO Airdrop Snapshot will be taken on December 1st. The Allocation Checker will go live within a few days after the snapshot.').project).toBe('Qyro Labs');
  expect(parseDropPost('Snapshot - Tomorrow. 25% $QYRO Airdrop confirmed📸 @QyroLabsofc FREE airdrop is planned Dec 1').project).toBe('Qyro Labs');
  const market = "Can @xStocksFi buy back the lead in tokenized stocks? Binance holds more total onchain value than xStocks. Kraken's answer is a swap offer. You send eligible bStocks to Kraken.";
  expect(parseDropPost(market, ['https://kraken.com']).isRelevantDrop).toBe(false);
  const rumor = parseDropPost('Rumor: xStocks may offer an airdrop to eligible holders of tokenized stocks. No announcement yet.', ['https://example.com']);
  expect(rumor.isRelevantDrop).toBe(true);
  expect(rumor.summary).not.toMatch(/confirmed/i);
});
test('one registration, four observed URLs; distinct campaigns never join its cluster', async () => {
  const {db,sqlite} = createTestD1();
  async function ingest([handle,id,text]:string[], postedAt = now) {
    const sourceId='x:'+handle, postUrl='https://x.com/'+handle+'/status/'+id;
    await db.prepare("INSERT OR IGNORE INTO sources (id,platform,handle,lang,trust,enabled) VALUES (?1,'x',?2,'en',0.8,1)").bind(sourceId,handle).run();
    return ingestPostIntoCluster(db,{sourceId,postId:sourceId+':'+id,postUrl,postedAt,text,sourceTrust:0.8},{},{byDomain:new Map(),byTicker:new Map()},new Map());
  }
  try {
    const ids = [];
    for (const post of registration) {
      const r=await ingest(post); expect(r.parsed.project).toBe('Variational'); expect(r.parsed.isRelevantDrop).toBe(true); ids.push(r.clusterId);
    }
    expect(new Set(ids).size).toBe(1);
    expect(sqlite.query('SELECT post_url FROM posts WHERE cluster_id=? ORDER BY post_url').all(ids[0]).map(r=>(r as {post_url:string}).post_url)).toEqual(registration.map(([h,i])=>'https://x.com/'+h+'/status/'+i).sort());
    for (const [i, text] of ['Variational $VAR trading points season 3: farm points now.', 'Variational airdrop farming campaign: earn points with trades'].entries()) {
      expect((await ingest(['example',String(i),text])).clusterId).not.toBe(ids[0]);
    }
    expect((await ingest(['example','3',registration[0][2]],Date.parse('2028-01-01'))).clusterId).not.toBe(ids[0]);
    expect(parseDropPost(registration[0][2], ['https://unrelated.example/claim'], {postedAt: now}).eventId).toBeUndefined();
    expect(parseDropPost('Variational Season 2: '+registration[0][2], [], {postedAt: now}).eventId).toBeUndefined();
    // This does not authorize moving existing D1 rows. Replays retain an
    // existing post's cluster even if its new parser verdict has an event ID.
    const legacy = await ingest(['archive','999','Old $VAR airdrop points: farm points.']);
    const replay = await ingest(['archive','999',registration[0][2]]);
    expect(replay.parsed.eventId).toBe(ids[0]);
    expect(replay.clusterId).toBe(legacy.clusterId);
    expect(replay.clusterId).not.toBe(ids[0]);
    const calendar = 'Winter TGE calendar December @variational_io: $VAR in Q4. 32% of supply goes to points holders. @predictdotfun: $PREDICT pushed back. @WireNetwork: $WIRE TGE + mainnet moved to December';
    expect(parseDropPost(calendar).isRelevantDrop).toBe(false);
  } finally { sqlite.close(); }
});

test('an unrelated issuer cannot borrow a reviewed project identity', () => {
  const ctx = {postedAt: now};
  expect(parseDropPost('Our Example airdrop registration terms and conditions are live, unlike Variational.', [], ctx).eventId).toBeUndefined();
  expect(parseDropPost('Variational did not open airdrop registration or publish terms and conditions.', [], ctx).eventId).toBeUndefined();
  expect(parseDropPost('Example campaign with $QYRO rewards, alongside QyroLabs.', ['https://example.com/claim'], ctx).project).not.toBe('Qyro Labs');
});
test('drop safety retains genuine CJK drops, non-swap offers and direct quests', () => {
  expect(parseDropPost('Tokenized stocks swap offer: \u7a7a\u6295', ['https://example.com']).isRelevantDrop).toBe(true);
  expect(parseDropPost('Tokenized equities market share data: 30-day free trial for new users', ['https://example.com']).isRelevantDrop).toBe(true);
  expect(parseDropPost('TGE calendar: $AAA and $BBB. Start the testnet quest.', ['https://example.com/quest']).isRelevantDrop).toBe(true);
});
