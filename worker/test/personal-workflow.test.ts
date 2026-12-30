import { expect, test } from 'bun:test';
import type { FeedItem, FeedResponse } from '../../shared/types';
import { publicDropItems } from '../../shared/publicDrops';
import { selectFeedOutput } from '../../scripts/snapshot.mts';
import { createDecisionShadow } from '../src/normalize/aiDecision';
import { parseDropPost } from '../src/normalize/parse';
import worker from '../src/index';
import { createTestD1 } from './helpers';

// Synthetic fixtures: a personal planning request is not an offer. No real posts or handles needed.
const workflow = 'Set up a weekly routine for me called Reading List. Every Friday, suggest three tasks for my next reading session.';
const editorial = 'AI assistant prompt: group my notes into headings and list the writing tasks. The sample is in our blog.';
const offer = 'Students can claim free credits for the AI assistant. Activate the student offer at https://example.org/education.';
const testnet = 'Set up a weekly routine for me. Join the public Vega testnet, request test tokens from the faucet, then test the automation agent.';
const automationCampaigns = [
  ['waitlist', 'Nova Protocol AI agent workflow beta is now open. Join the waitlist for early access to the Web3 automation tool.'],
  ['quests', 'Nova Protocol AI agent workflow is live. Complete onboarding quests and earn protocol points.'],
  ['quest', 'AI assistant workflow challenge from Nova Protocol. Join the quest and earn points on Base.'],
] as const;
const now = Date.now();
const snapshotItem = (id: string, summary: string, extra: Partial<FeedItem> = {}): FeedItem => ({
  id, project: 'Reading List', summary, taskTypes: ['other'], links: [], chains: [],
  sources: [{ platform: 'x', handle: 'example', postUrl: 'https://x.com/example/status/100000', postedAt: now }],
  sourceCount: 1, score: 75, risk: {level: 'ok', reasons: []}, firstSeen: now, lastSeen: now, ...extra,
});

for (const [label, prose] of [['linkless recurring routine', workflow], ['generic assistant prompt with a blog link', editorial+' https://notes.example/blog'], ['topic tags are not participation evidence', workflow+' #Crypto #Web3'],
  ['scheduled editorial tasks without first-person words', 'Every morning, prepare the meeting agenda and summarize the outstanding writing tasks.'],
  ['a software mention plus arbitrary URL is not a student offer', editorial+' Personal notes about a free trial. https://notes.example/blog']]) {
  test('raw ingestion excludes '+label, () => {
    expect(parseDropPost(prose).isRelevantDrop).toBe(false);
  });
}
for (const [label, prose] of [['testnet automation', testnet], ['AI student offer', offer], ['linkless community faucet', 'Request test tokens from the Vega faucet to try our new automation agent.']]) {
  test('real opportunity survives: '+label, () => expect(parseDropPost(prose).isRelevantDrop).toBe(true));
}

for (const [endpoint, text] of automationCampaigns) {
  test('project-backed Web3 automation survives the raw and public filters: '+endpoint, () => {
    const url = 'https://nova.example/'+endpoint;
    expect(parseDropPost(text+' '+url, [url]).isRelevantDrop).toBe(true);
    const item = snapshotItem(endpoint, text, {project:'Nova Protocol', domain:'nova.example', links:[{url,known:false}],linkAttribution:'project'});
    expect(publicDropItems([item])).toEqual([item]);
    expect(parseDropPost(text.replaceAll('Nova Protocol', 'Personal Planning'), []).isRelevantDrop).toBe(false);
  });
}
test('campaign links need not repeat the project brand', () => {
  const text = 'Join the waitlist for Wallet Automation, an onchain AI assistant workflow. Early access registration is open.';
  const url = 'https://example.org/waitlist';
  expect(parseDropPost(text+' '+url, [url]).isRelevantDrop).toBe(true);
  const item = snapshotItem('wallet-waitlist', text, { project: 'Wallet Automation', domain:'example.org',links:[{url,known:false}],linkAttribution:'project' });
  expect(publicDropItems([item])).toEqual([item]);
  for (const invalid of ['https://x.com/walletautomation/status/100000','https://example.org/blog']) {
    expect(parseDropPost(text+' '+invalid,[invalid]).isRelevantDrop).toBe(false);
  }
});

for (const [endpoint, text] of [
  ['waitlist', 'AI agent workflow by Cedar Labs for ERC-4337 users: join the public beta waitlist and earn points with quests.'],
  ['signup', 'Cedar Labs AI assistant workflow on Base. Early access registration is open; sign up for the beta.'],
  ['waitlist', 'Cedar Labs AI assistant workflow on Base: join the free waitlist for beta access.'],
  ['waitlist', 'Cedar Labs AI agent workflow for ERC-4337 users: join the waitlist.'],
  ['waitlist', 'Cedar Labs AI assistant workflow on Base: waitlist is open.'],
]) {
  test('F4 independent campaign enrollment: '+text, () => {
    const url = 'https://cedar-labs.example/'+endpoint;
    expect(parseDropPost(text+' '+url,[url]).isRelevantDrop).toBe(true);
    const item = snapshotItem(endpoint,text,{project:'Cedar Labs',domain:'cedar-labs.example',links:[{url,known:false}],linkAttribution:'project'});
    expect(publicDropItems([item])).toEqual([item]);
  });
}

test('explicit public beta enrollment tied to an Ethereum standard survives without a link', () => {
  const text = 'AI agent workflow for ERC-4337 users: join the public beta waitlist and earn points with quests.';
  expect(parseDropPost(text).isRelevantDrop).toBe(true);
  expect(publicDropItems([snapshotItem('wallet-beta',text)])).toHaveLength(1);
  expect(parseDropPost(text.replace('ERC-4337 users','my writing tasks')).isRelevantDrop).toBe(false);
  expect(parseDropPost(text.replace('public beta waitlist','reading queue')).isRelevantDrop).toBe(false);
});

test('bare words or unrelated links do not restore a personal work order', () => {
  const points = 'AI assistant workflow: prepare my notes and write down the main points. Join our reading quest next week.';
  for (const url of ['https://notes.example/blog', 'https://x.com/example/status/100000', 'https://unrelated.example/quest']) {
    expect(parseDropPost(points+' #Web3 '+url, [url]).isRelevantDrop).toBe(false);
  }
});

test('campaign words, even with a task URL, do not restore personal assistant work orders', () => {
  const text = 'Set up a weekly routine for me. Summarize my notes about Web3. Join the waitlist and list my writing tasks.';
  expect(parseDropPost(text+' https://example.org/waitlist', ['https://example.org/waitlist']).isRelevantDrop).toBe(false);
});

test('public frontend and forced Pages snapshot remove old workflow rows, retain genuine opportunities', async () => {
  const bad = snapshotItem('before-policy', 'Reading List: other', {steps: [workflow]});
  const good = snapshotItem('student', offer, {links:[{url:'https://example.org/education',known:true}]});
  const legit = snapshotItem('testnet',testnet);
  const items = [bad,good,legit];
  expect(publicDropItems(items)).toEqual([good,legit]);
  expect(items).toHaveLength(3); // Do not mutate upstream evidence.
  const onlyNoise = {generatedAt:now, items:[bad]};
  const prior = {generatedAt:123, items};
  expect(await selectFeedOutput(onlyNoise, 1, async () => prior)).toEqual({...prior, items:[good,legit]});
  await expect(selectFeedOutput(onlyNoise, 1, async () => onlyNoise)).rejects.toThrow(/refusing to publish empty/i);
  expect((await selectFeedOutput({generatedAt:now,items:[]}, 0, async () => ({generatedAt:123,items}))).items).toEqual([good,legit]);
});

test('a known non-opportunity is not submitted to the optional AI classifier', async () => {
  let calls = 0;
  const gate = createDecisionShadow({ maxCalls: 1, binding: {
    async run() { calls++; throw new Error('Unexpected provider call'); },
  }});
  const result = await gate.evaluate({ id: 'editorial', platform: 'x', text: workflow, urls: [], postedAt: now, lang: 'en' });
  expect(result).toMatchObject({ baselineVisible: false, hypotheticalVisible: false, status: 'known-noise' });
  expect(calls).toBe(0);
});

for (const storage of ['live render','fresh read model']) test('already-positive D1 rows stay hidden through /feed.json: '+storage, async () => {
  const {db,sqlite} = createTestD1();
  try {
    sqlite.query("INSERT INTO sources (id,platform,handle,lang,trust,enabled) VALUES ('x:example','x','example','en',0.8,1)").run();
    for (const [id,summary] of [['stale-workflow',workflow],['legit-testnet',testnet]]) {
      sqlite.query(`INSERT INTO clusters (id,project,chains,task_types,summary,summary_source,risk_level,risk_reasons,score,source_count,first_seen,last_seen,is_drop)
        VALUES (?,?,'[]','["other"]',?,'rule','ok','[]',75,1,?,?,1)`).run(id,id,summary,now,now);
      sqlite.query(`INSERT INTO posts (id,source_id,cluster_id,post_url,posted_at,text,urls,created_at) VALUES (?,'x:example',?,?,?,?,'[]',?)`).run('post-'+id,id,'https://x.com/example/status/'+(id==='stale-workflow'?'101010':'202020'),now,summary,now);
      if (storage === 'fresh read model') sqlite.query("UPDATE feed_items SET rev='known-rev', item=? WHERE cluster_id=?").run(JSON.stringify(snapshotItem(id,summary)),id);
    }
    for (const sort of ['new','score']) for (const risk of ['include','exclude']) {
      const res = await worker.fetch(new Request(`https://radar.test/feed.json?sort=${sort}&risk=${risk}`), {DB:db,CF_VERSION_METADATA:{id:'known-rev'}}, {waitUntil(){}} as unknown as ExecutionContext);
      expect(res.status).toBe(200);
      expect(((await res.json()) as FeedResponse).items.map(i=>i.id)).toEqual(['legit-testnet']);
    }
  } finally { sqlite.close(); }
});
