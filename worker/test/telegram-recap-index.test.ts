import { expect, test } from 'bun:test';
import { parseTelegramHtml, pollTelegramBatch } from '../src/sources/telegram';
import { collectLiveTelegramPosts } from '../../scripts/snapshot.mts';
import { createTestD1 } from './helpers';
// Synthetic fixture: no external network or production storage access.
const CHANNEL = 'alpha_feed';
const NOW = Date.parse('2027-01-01T12:00:00Z');
const DATE = '2027-01-01T10:00:00Z';
const widget = (id: string | number, body: string, datetime = DATE, channel = CHANNEL) =>
  `<div class="tgme_widget_message" data-post="${channel}/${id}"><div class="tgme_widget_message_text">${body}</div><a class="tgme_widget_message_date"><time datetime="${datetime}">10:00</time></a></div>`;
const ref = (label: string, href: string) => `- <a href="${href}">${label}</a>`;
const post = (id: number, name: string, datetime = DATE) =>
  widget(id, `<b>${name}</b><br/>Join the waitlist for ${name}: <a href="https://${name.toLowerCase()}.xyz/waitlist">Apply</a>`, datetime);
const recap = (id = 30) => widget(id, 'Daily Airdrop Roundup<br/>[UPDATE]<br/>' + [
  ref('Nova', 'https://t.me/s/ALPHA_FEED/10'), ref('Quasar', 'https://t.me/alpha_feed/20'),
  ref('Testnet', 'https://t.me/alpha_feed/7'), ref('Channel', 'https://t.me/alpha_feed'),
  ref('Other Project', 'https://t.me/other_chan/15'), ref('Future', 'https://t.me/alpha_feed/31'),
  ref('Nova', 'https://t.me/alpha_feed/10'),
].join('<br/>') + '<br/>NEW INSIGHT<br/>' + ref('Insight Project', 'https://t.me/alpha_feed/16'));
test('generic explicit index recognizes only older exact same-channel titled references, not nav, insight or unsafe paths', async () => {
  const posts = await parseTelegramHtml(recap(), CHANNEL, NOW);
  expect(posts[0]?.recap?.children).toEqual([
    {msgId:'10',label:'Nova',section:'update'}, {msgId:'20',label:'Quasar',section:'update'},
  ]);
});

test('a single project update, even with links, is not treated as a multi-project recap', async () => {
  const html = widget(30, 'Weekly Roundup<br/>' + [ref('Nova', 'https://t.me/alpha_feed/10'), ref('Nova', 'https://t.me/alpha_feed/20')].join('<br/>'));
  const direct = widget(31, 'Nova testnet update<br/>' + [ref('Nova', 'https://t.me/alpha_feed/10'),ref('Quasar', 'https://t.me/alpha_feed/20')].join('<br/>'));
  expect((await parseTelegramHtml(html+direct, CHANNEL, NOW)).every(p=>!p.recap)).toBe(true);
});

test('channel identity is checked for every widget, and contradictory duplicate originals fail closed', async () => {
  const html = widget(10,'first') + widget(10,'swapped body') + widget(11,'foreign',DATE,'other_chan') + widget('12x','malformed') + widget(13,'native') + widget(13,'native');
  expect((await parseTelegramHtml(html, CHANNEL, NOW)).map(p=>[p.msgId,p.text])).toEqual([['13','native']]);
});

test('generic index advances cursor without inserting the parent, replaying below-cursor children, or fetching linked URLs', async () => {
  const {db,sqlite,queries}=createTestD1();
  const prevFetch=globalThis.fetch;
  let unexpectedFetches=0;
  globalThis.fetch=(async()=>{unexpectedFetches++;throw new Error('unexpected linked URL request');}) as unknown as typeof fetch;
  try {
    sqlite.run("INSERT INTO sources(id,platform,handle,lang,trust,enabled,last_seen_id) VALUES(?,?,?,?,?,?,?)",[`telegram:${CHANNEL}`,'telegram',CHANNEL,'en',.8,1,'20']);
    let calls=0;
    const result=await pollTelegramBatch(db,1,NOW,undefined,async (handle)=>{
      calls++; expect(handle).toBe(CHANNEL);return post(10,'Nova') + post(20,'Quasar') + recap();
    });
    expect(calls).toBe(1);
    expect(result.errors).toBe(0);
    expect(result.insertedPosts).toBe(0);
    expect(sqlite.query('SELECT id FROM posts').all()).toEqual([]);
    expect(sqlite.query('SELECT last_seen_id FROM sources').get()).toEqual({last_seen_id:'30'});
    expect(queries).toHaveLength(2);
    expect(unexpectedFetches).toBe(0);
  } finally {globalThis.fetch=prevFetch;sqlite.close();}
});

test('snapshot includes actual standalone originals, not the roundup parent', async () => {
  const capture=post(10,'Nova')+post(20,'Quasar')+recap();
  const out=await collectLiveTelegramPosts([{handle:CHANNEL}],NOW,async()=>capture);
  expect(out.channelPosts.get(CHANNEL)?.posts.map(p=>p.msgId)).toEqual(['10','20']);
});

test('a roundup with independent prose and an explicit action remains a baseline native post, not a verified index',async()=>{
  const html=widget(30,'Daily Airdrop Roundup<br/>'+ref('Nova','https://t.me/alpha_feed/10')+'<br/>'+ref('Quasar','https://t.me/alpha_feed/20')+'<br/>Fresh project Cedar opens: <a href="https://cedar.xyz/waitlist">Join the waitlist</a>');
  expect((await parseTelegramHtml(html,CHANNEL,NOW))[0].recap).toBeUndefined();
});

test('review preview never manufactures source evidence, inherits only original timestamps, and holds conflicts/expiry',async()=>{
  const {previewTelegramRecaps}=await import('../../scripts/preview-wingfo.mts');
  const html = post(10,'Nova','2027-01-01T09:00:00Z') +
    post(11,'Quasar','2026-12-31T09:00:00Z') +
    widget(12,'Cedar: Join the waitlist<br/>Deadline: Dec 31, 2026<br/><a href="https://cedar.xyz/waitlist">Apply</a>','2026-12-30T09:00:00Z') +
    post(13,'Delta','2026-12-10T09:00:00Z') +
    post(14,'Orion','2027-01-01T11:00:00Z') +
    post(15,'Comet') +
    post(16,'NotMatching') +
    widget(17,'edited',DATE,'foreign_feed')+
    widget(22,'Weekly Recap<br/>'+ref('Orion','https://t.me/alpha_feed/14')+'<br/>'+ref('Comet','https://t.me/alpha_feed/15')) +
    widget(30,'LIST AIRDROP PEGASUS ECOSYSTEM<br/>'+[
      ['Nova',10],['Quasar',11],['Cedar',12],['Delta',13],['Orion',14],['Comet',15],['Different',15],
      ['Helios',16],['Foreign',17],['Unknown',18],['Nested',22],
    ].map(([n,id])=>`▶️ <a href="https://t.me/s/alpha_feed/${id}">${n}</a>`).join('<br/>'));
  const report=(await previewTelegramRecaps(html,CHANNEL,NOW)).find(r=>r.parent.endsWith('/30'));
  expect(report?.parentPostedAt).toBe(Date.parse(DATE));
  expect(report?.children.map(r=>[r.msgId,r.status])).toEqual([
    ['10','candidate'],['11','candidate'],['12','not_supported'],['13','not_supported'],
    ['14','not_supported'],['15','conflicting_evidence'],['16','not_supported'],
    ['17','missing_from_capture'],['18','missing_from_capture'],['22','not_supported'],
  ]);
  expect(report?.children[0]).toMatchObject({source:'https://t.me/alpha_feed/10',postedAt:Date.parse('2027-01-01T09:00:00Z'),project:'Nova'});
  expect(report?.children[1]).toMatchObject({source:'https://t.me/alpha_feed/11',postedAt:Date.parse('2026-12-31T09:00:00Z'),project:'Quasar'});
  const {prepareRecapContext}=await import('../../src/lib/recapContext');
  const context=prepareRecapContext(report,[{platform:'telegram',postUrl:'https://t.me/alpha_feed/10',postedAt:Date.parse('2027-01-01T09:00:00Z')}]);
  expect(context?.children.filter(c=>c.current).map(c=>c.msgId)).toEqual(['10']);
});

test('indexed references remain bounded and invalid-date duplicate cannot recover freshness',async()=>{
  const rows=Array.from({length:22},(_,i)=>ref('Brand'+i,'https://t.me/alpha_feed/'+String(i+1)));
  const html=widget(40,'Daily Recap<br/>'+rows.join('<br/>'))+widget(1,'BrandZero')+widget(1,'Edited but invalid date','not-a-date');
  const posts=await parseTelegramHtml(html,CHANNEL,NOW);
  expect(posts.map(p=>p.msgId)).toEqual(['40']);
  expect(posts[0]?.recap?.children).toHaveLength(20);
  expect(posts[0]?.recap?.children.at(-1)?.msgId).toBe('20');
  expect(posts[0]?.recap?.truncated).toBe(true);
  const {previewTelegramRecaps}=await import('../../scripts/preview-wingfo.mts');
  const review=await previewTelegramRecaps(html,CHANNEL,NOW);
  expect(review[0]?.partial).toBe(true);
  expect(review[0]?.children.every(c=>c.status==='conflicting_evidence')).toBe(true);
});

test('new native original is ingested once with original time; repeated index cannot renew it',async()=>{
  const {db,sqlite}=createTestD1();
  try {
    sqlite.run("INSERT INTO sources(id,platform,handle,lang,trust,enabled,last_seen_id) VALUES(?,?,?,?,?,?,?)",[`telegram:${CHANNEL}`,'telegram',CHANNEL,'en',.8,1,'10']);
    const original=post(20,'Quasar','2027-01-01T09:00:00Z');
    const html=post(10,'Nova')+original+recap();
    const first=await pollTelegramBatch(db,1,NOW,undefined,async()=>html);
    expect(first.errors).toBe(0);
    expect(first.insertedPosts).toBe(1);
    expect(sqlite.query('SELECT id,posted_at,post_url FROM posts').all()).toEqual([{
      id:'telegram:alpha_feed:20',posted_at:Date.parse('2027-01-01T09:00:00Z'),post_url:'https://t.me/alpha_feed/20',
    }]);
    const before=sqlite.query('SELECT first_seen,last_seen FROM clusters').all();
    const second=await pollTelegramBatch(db,1,NOW+60_000,undefined,async()=>html+recap(32));
    expect(second.insertedPosts).toBe(0);
    expect(sqlite.query('SELECT first_seen,last_seen FROM clusters').all()).toEqual(before);
  }finally{sqlite.close();}
});

test('upgraded HTTP paths and deceptive heading prose do not manufacture recap evidence',async()=>{
  const rows=[ref('Nova','https://t.me/alpha_feed/10'),ref('Quasar','https://t.me/alpha_feed/20'),ref('Wrong','http://t.me/alpha_feed/../alpha_feed/12')].join('<br/>');
  const posts=await parseTelegramHtml(widget(30,'Daily Recap<br/>'+rows)+widget(31,'Daily Recap: Join the new Cedar testnet now<br/>'+rows),CHANNEL,NOW);
  // A malformed link or direct external action makes the parent ambiguous.
  expect(posts[0]?.recap).toBeUndefined();
  expect(posts[1]?.recap).toBeUndefined();
});

test('nested widgets cannot impersonate a native original or inject its body into the parent',async()=>{
  const html=widget(30,'native '+widget(20,'foreign nested',DATE,'other_chan')+' outer')+widget(31,'standalone');
  const posts=await parseTelegramHtml(html,CHANNEL,NOW);
  expect(posts.map(p=>p.msgId)).toEqual(['30','31']);
  expect(posts[0]?.text).not.toContain('foreign nested');
});

test('mixed recap with standalone project action cannot be suppressed just because two native references exist',async()=>{
  const rows=[ref('Nova','https://t.me/alpha_feed/10'),ref('Quasar','https://t.me/alpha_feed/20')].join('<br/>');
  const variants=['https://cedar.xyz/waitlist','https://t.me.bad.example/alpha_feed/11','https://example@t.me/alpha_feed/12','https://t.me/c/123456/123','https://t.me/alpha_feed/19?comment=1','https://t.me/alpha_feed/../alpha_feed/18'];
  for(const raw of variants){
    const html=widget(30,'Daily Recap<br/>'+rows+'<br/>'+ref('Cedar',raw));
    expect((await parseTelegramHtml(html,CHANNEL,NOW))[0]?.recap).toBeUndefined();
  }
  const {telegramMessageReference}=await import('../../shared/telegramRecap');
  for(const raw of variants)expect(telegramMessageReference(raw)).toBeNull();
  const generic=widget(30,'Daily Recap<br/>'+rows+'<br/>'+ref('Website','https://cedar.xyz/waitlist'));
  expect((await parseTelegramHtml(generic,CHANNEL,NOW))[0]?.recap).toBeUndefined();
});

test('review export uses canonical source and parent URLs even for uppercase input channel',async()=>{
  const {previewTelegramRecaps}=await import('../../scripts/preview-wingfo.mts');
  const report=await previewTelegramRecaps(post(10,'Nova')+post(20,'Quasar')+recap(),'ALPHA_FEED',NOW);
  expect(report[0]?.parent).toBe('https://t.me/alpha_feed/30');
  expect(report[0]?.children[0]).toMatchObject({source:'https://t.me/alpha_feed/10'});
});

test('exact plain HTTP Telegram reference safely canonicalizes to HTTPS; reserved invite route is not a message',async()=>{
  const {telegramMessageReference}=await import('../../shared/telegramRecap');
  expect(telegramMessageReference('http://t.me/s/ALPHA_FEED/10')?.url).toBe('https://t.me/alpha_feed/10');
  expect(telegramMessageReference('https://t.me/addlist/123')).toBeNull();
  expect(telegramMessageReference('http://t.me/alpha_feed/../alpha_feed/10')).toBeNull();
  const html=widget(30,'Weekly Recap<br/>'+ref('Nova','http://t.me/alpha_feed/10')+'<br/>'+ref('Quasar','https://t.me/alpha_feed/20'));
  expect((await parseTelegramHtml(html,CHANNEL,NOW))[0]?.recap?.children.map(x=>x.msgId)).toEqual(['10','20']);
});
