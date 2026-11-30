// Optional local QA tool; no runtime dependencies or network access beyond loopback.
// PLAYWRIGHT_MODULE=/path/to/playwright-core/index.mjs [CHROMIUM_PATH=...] node scripts/bench-radar-startup.mjs BASE_DIST HEAD_DIST OUTPUT [STATIC_DIST]
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { extname, resolve, sep } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';

const [baseDir, headDir, output, staticDir] = process.argv.slice(2);
if (!output) throw Error('Provide base and head production Vite build directories and an artifact directory.');
const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || 'playwright');
await mkdir(output, {recursive:true});
const mime = {'.html':'text/html','.js':'application/javascript','.json':'application/json','.svg':'image/svg+xml','.css':'text/css','.png':'image/png'};
const files = ['feed','markets','airdrops','sources'];
const fixtures = Object.fromEntries(await Promise.all(files.map(async k=>[k,await readFile(resolve(baseDir,'data',k+'.json'))])));
const sortBy = s => (a,b) => (s==='new' ? b.lastSeen-a.lastSeen || b.score-a.score : b.score-a.score || b.lastSeen-a.lastSeen) || a.id.localeCompare(b.id);
let dir=baseDir, scenario='bench', slowScore=false, outageStatus=0, sourcesUnavailable=false;
const item = (id,score,lastSeen) => ({
  id,project:id,summary:'Official testnet quest',links:[],chains:['Base'],taskTypes:['testnet'],sourceCount:1,score,
  sources:[{platform:'telegram',handle:'fixture',postUrl:'https://t.me/fixture/1',postedAt:lastSeen}],
  firstSeen:lastSeen,lastSeen,risk:{level:'ok',reasons:[]}
});
const scenarios = {
  score:[item('Amberpeak',0.95,40),item('Birchpeak',0.8,50)],
  new:[item('Cloudpeak',0.2,100),item('Dawnpeak',0.1,90)]
};
// The client appends the reviewed GIWA checklist to every list: first by newest, last by score.
const newestTitles=['GIWA','Cloudpeak','Dawnpeak'],scoreTitles=['Amberpeak','Birchpeak','GIWA'];
const server=createServer(async(req,res)=>{
  try {
    const url=new URL(req.url,'http://localhost'), key=url.pathname.match(/^\/(feed|markets|airdrops|sources)\.json$/)?.[1];
    res.setHeader('Cache-Control','no-store');
    if(key) {
      const sort=url.searchParams.get('sort')==='new'?'new':'score';
      if((key==='feed' && outageStatus) || (key==='sources' && sourcesUnavailable)){res.writeHead(outageStatus);res.end();return;}
      res.setHeader('Content-Type','application/json');
      if(key!=='feed'){res.end(fixtures[key]);return;}
      if(scenario==='smoke'){
        if(slowScore && sort==='score') await sleep(650);
        const cursor=url.searchParams.get('cursor');
        if(cursor && cursor!==sort+'|next'){res.writeHead(400);res.end();return;}
        const tag='"'+sort+'-'+(cursor?'next':'root')+'"';res.setHeader('ETag',tag);
        if(req.headers['if-none-match']===tag){res.writeHead(304);res.end();return;}
        res.end(JSON.stringify({generatedAt:Date.now(),items:scenarios[sort].slice(cursor?1:0,cursor?2:1),...(!cursor?{cursor:sort+'|next'}:{})}));return;
      }
      const feed=JSON.parse(fixtures.feed);feed.items.sort(sortBy(sort));res.end(JSON.stringify(feed));return;
    }
    const root=resolve(dir), file=resolve(root,'.'+(url.pathname==='/'?'/index.html':decodeURIComponent(url.pathname)));
    if(!file.startsWith(root+sep)) {res.writeHead(404);res.end();return;}
    const data=await readFile(file);res.setHeader('Content-Type',mime[extname(file)]||'application/octet-stream');res.end(data);
  } catch {res.writeHead(404);res.end();}
});
await new Promise(r=>server.listen(0,'127.0.0.1',r));
const origin='http://127.0.0.1:'+server.address().port;
let browser;
const runs=[];
try {
  browser=await chromium.launch({headless:true,...(process.env.CHROMIUM_PATH?{executablePath:process.env.CHROMIUM_PATH}:{})});
  async function open(name){
    const context=await browser.newContext({
      viewport:{width:390,height:844},isMobile:true,deviceScaleFactor:2,hasTouch:true,serviceWorkers:'block',
      recordHar:{path:resolve(output,name+'.har'),content:'omit'}
    });
    // Never contact externally hosted fonts, logos, or feeds for this benchmark.
    await context.route(/^https:\/\//,r=>r.abort());
    const page=await context.newPage(), cdp=await context.newCDPSession(page);
    await cdp.send('Network.enable');
    await cdp.send('Network.setCacheDisabled',{cacheDisabled:true});
    await cdp.send('Network.emulateNetworkConditions',{offline:false,latency:80,downloadThroughput:200000,uploadThroughput:100000});
    const log=[];page.on('request', req=>{if(req.url().startsWith(origin+'/')) log.push(new URL(req.url()).pathname+new URL(req.url()).search);});
    const errors=[];page.on('pageerror',e=>errors.push(String(e)));
    return {page,log,errors,close:()=>context.close()};
  }
  for(let i=0;i<(process.env.SMOKE_ONLY ? 0 : 5);i++)for(const build of (i%2?['head','base']:['base','head'])){
    dir=build==='base'?baseDir:headDir;
    const name=build+'-'+(i+1),{page,errors,close}=await open(name);
    await page.addInitScript(()=>{
      const observer=new MutationObserver(()=>{
        if(!document.querySelector('article.feed-card'))return;
        observer.disconnect();
        requestAnimationFrame(()=>{window.__firstCard=performance.now();});
      });
      observer.observe(document,{childList:true,subtree:true});
    });
    await page.goto(origin+'/#drops',{waitUntil:'domcontentloaded'});
    await page.waitForFunction(()=>typeof window.__firstCard==='number');
    // Let scheduled auxiliary work begin, then wait for all initial transfers to finish.
    await page.waitForFunction(()=>performance.now()>=window.__firstCard+1500);
    await page.waitForLoadState('networkidle');
    const metrics=await page.evaluate(()=>{
      const t=window.__firstCard;
      const entries=[...performance.getEntriesByType('navigation'),...performance.getEntriesByType('resource')]
        .filter(r=>r.name.startsWith(location.origin+'/'));
      const feeds=entries.filter(r=>r.startTime<t&&/^\/(?:data\/)?(?:feed|markets|airdrops|sources)\.json$/.test(new URL(r.name).pathname))
        .map(r=>new URL(r.name).pathname);
      return {firstCardMs:Math.round(t),completedRequests:entries.length,
        transferBytes:entries.reduce((n,r)=>n+r.transferSize,0),feedsBeforeCard:feeds};
    });
    assert.deepEqual(errors,[]);await close();
    if(build==='head')assert.deepEqual(metrics.feedsBeforeCard,['/feed.json']);
    runs.push({build,run:i+1,...metrics});console.log(name,JSON.stringify(metrics));
  }
  await writeFile(resolve(output,'results.json'),JSON.stringify({browser:browser.version(),runs},null,2)+'\n');
  dir=headDir;scenario='smoke';slowScore=true;
  const {page,log,errors,close}=await open('sort-race');
  const scoreRequested=page.waitForRequest(r=>r.url().includes('/feed.json?sort=score'));
  await page.goto(origin+'/#drops',{waitUntil:'domcontentloaded'});await scoreRequested;
  await page.locator('#drops-sort').selectOption('new');
  await page.getByRole('button',{name:'Cloudpeak',exact:true}).waitFor();
  await sleep(750); // delayed score response would have completed by now
  const titles=()=>page.locator('.feed-title-btn').allTextContents();
  assert.deepEqual(await titles(),newestTitles);assert(log.some(p=>p.includes('sort=new') && p.includes('cursor=new%7Cnext')));
  await page.locator('#drops-q').fill('dawn');
  assert.deepEqual(await titles(),['Dawnpeak']);assert.match(await page.locator('#drops-search-scope').innerText(),/3 loaded/);
  await page.waitForFunction(()=>location.hash.includes('q=dawn'));
  await page.locator('#tab-drops').focus();await page.keyboard.press('ArrowRight');
  assert.equal(await page.evaluate(()=>document.activeElement.id),'tab-airdrops');await page.keyboard.press('Enter');
  await page.locator('#panel-airdrops article').first().waitFor(); // first visit to the next panel
  await page.goBack();await page.getByRole('button',{name:'Dawnpeak',exact:true}).waitFor();
  assert.deepEqual(await titles(),['Dawnpeak']);assert.equal(await page.locator('#drops-sort').inputValue(),'new');
  slowScore=false;await page.locator('#drops-q').fill('');await page.locator('#drops-sort').selectOption('score');
  await page.getByRole('button',{name:'Amberpeak',exact:true}).waitFor();
  assert.deepEqual(await titles(),scoreTitles);assert.deepEqual(errors,[]);await close();
  const deep=await open('deep-link');
  await deep.page.goto(origin+'/#drops?sort=new&q=dawn');
  await deep.page.getByRole('button',{name:'Dawnpeak',exact:true}).waitFor();
  assert(deep.log.some(p=>p.startsWith('/feed.json?sort=new')));assert(!deep.log.some(p=>p.includes('sort=score')));await deep.close();
  outageStatus=429;
  const recovery=await open('quota-snapshot-recovery');
  await recovery.page.goto(origin+'/#drops?sort=new');
  await recovery.page.waitForFunction(()=>document.querySelector('#drops-search-scope')?.textContent.includes('in this snapshot'));
  assert.match(await recovery.page.locator('.feed-pill').getAttribute('aria-label'), /Fallback .* Stale .* Refresh failed/);
  assert.equal(await recovery.page.locator('.feed-pill-mobile-status').innerText(), 'Fallback stale');
  assert.equal(recovery.log.filter(p=>p.startsWith('/feed.json?')).length,1); // no immediate live retry
  outageStatus=0;await recovery.page.evaluate(()=>dispatchEvent(new Event('online')));
  // A complete live result replaces the snapshot as a unit; no mix of origins.
  await recovery.page.getByRole('button',{name:'Cloudpeak',exact:true}).waitFor();
  assert.deepEqual(await recovery.page.locator('.feed-title-btn').allTextContents(),newestTitles);
  assert.match(await recovery.page.locator('.feed-pill').getAttribute('aria-label'),/^Live /);
  const goodAge=await recovery.page.locator('.feed-pill-mobile-age').innerText();
  await recovery.page.waitForFunction(()=>/^Sources \(/.test(document.querySelector('.sources-trigger')?.textContent ?? ''));
  sourcesUnavailable=true;
  outageStatus=503; // D1-like outage through the public API after a successful live response
  await recovery.page.getByRole('button',{name:'Refresh feeds'}).click();
  await recovery.page.waitForFunction(()=>document.querySelector('.feed-pill')?.getAttribute('aria-label').includes('Refresh failed'));
  assert.match(await recovery.page.locator('.feed-pill').getAttribute('aria-label'),/^Live .* Stale .* Refresh failed/);
  assert.equal(await recovery.page.locator('.feed-pill-mobile-age').innerText(),goodAge);
  assert.deepEqual(await recovery.page.locator('.feed-title-btn').allTextContents(),newestTitles);
  await recovery.page.waitForFunction(()=>document.querySelector('.sources-trigger')?.textContent.includes('Refresh failed'));
  assert.match(await recovery.page.locator('.sources-trigger').innerText(),/^Sources \([^)]*\) · Refresh failed$/);
  outageStatus=0;sourcesUnavailable=false;await recovery.close();
  if(staticDir){
    dir=staticDir;
    for(const [tab,key,selector] of [['drops','feed','.feed-card'],['airdrops','airdrops','#panel-airdrops article'],['defi','markets','#panel-defi'],['meta',null,'#panel-meta']]){
      const s=await open('static-'+tab);
      await s.page.goto(origin+'/#'+tab);await s.page.locator(selector).first().waitFor();
      const requests=s.log.filter(p=>/^\/data\/(feed|markets|airdrops)\.json$/.test(p));
      assert.deepEqual(requests,key?['/data/'+key+'.json']:[]);assert.deepEqual(s.errors,[]);await s.close();
    }
  }
  console.log('PASS: pending sort, cursor, search count, keyboard, back, deep link, snapshot recovery and provided static build.');
} finally {
  await browser?.close();server.close();
}
