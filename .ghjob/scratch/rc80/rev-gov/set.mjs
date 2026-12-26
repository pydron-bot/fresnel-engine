// Quality changes in Settings, and what may come between. Runs in a checkout with dist-demo/curbside or dist-demo built.
import { createServer } from 'node:http'; import { readFile } from 'node:fs/promises'; import { extname, join, normalize, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
const { launchGpuBrowser } = await import(pathToFileURL(resolve('scripts/headless-gpu.mjs')));
const TYPES={'.html':'text/html','.js':'text/javascript','.css':'text/css','.json':'application/json','.wasm':'application/wasm','.webp':'image/webp','.png':'image/png','.svg':'image/svg+xml'};
const root=resolve('dist-demo');const server=createServer(async(q,r)=>{const p=normalize(decodeURIComponent(new URL(q.url,'http://x').pathname));try{const b=await readFile(join(root,p));r.writeHead(200,{'content-type':TYPES[extname(p)]??'application/octet-stream'});r.end(b)}catch{r.writeHead(404).end()}});
await new Promise(r=>server.listen(0,'127.0.0.1',r));const base=`http://127.0.0.1:${server.address().port}/curbside-city/index.html`;
const which=(process.argv[2]??'plain,back,trip,loss,frozen').split(','),backend=process.argv[3]??'webgpu';
const log=(...a)=>console.log(...a);
for(const name of which){
 const browser=await launchGpuBrowser(backend==='webgl'?'swiftshader':'vulkan');const ctx=await browser.newContext({viewport:{width:480,height:270},serviceWorkers:'block'});const page=await ctx.newPage();page.setDefaultTimeout(600000);
 const said=[];page.on('pageerror',e=>said.push('PAGEERROR '+e.message.slice(0,300)));page.on('console',m=>{if(m.type()==='error')said.push('ERR '+m.text().slice(0,300))});
 let loads=0;page.on('load',()=>loads++);
 await page.addInitScript(()=>{if(!localStorage.getItem('curbside.quality'))localStorage.setItem('curbside.quality',JSON.stringify({choice:'high'}));
  const L=(window.__L=[]);let last='';const see=()=>{const d=window.curbsideDemo,p=d?.pipeline;const ld=document.getElementById('cs-loader');const s=JSON.stringify({map:window.curbsidePage?.map,tier:p?.tier,applying:p?.isApplying,gov:p?.governor?.enabled,lvl:p?.governor?.level,hold:[...document.querySelectorAll('[data-curbside-hold],[data-fresnel-hold]')].map(e=>e.dataset.curbsideHold?'game':'engine').join('+'),loader:!!ld&&getComputedStyle(ld).display!=='none'&&!ld.classList.contains('done')&&!ld.hidden,run:d?.loop?.isRunning,note:[...document.querySelectorAll('[data-curbside-applying],[data-fresnel-applying]')].filter(e=>e.style.display!=='none').length});if(s!==last){L.push([Math.round(performance.now()),s]);last=s}};setInterval(see,30);
  try{new PerformanceObserver(l=>{for(const e of l.getEntries())if(e.duration>400)L.push([Math.round(e.startTime),'longtask '+Math.round(e.duration)])}).observe({entryTypes:['longtask']})}catch{}
  window.__choose=(v)=>{const row=document.querySelector('[data-setting="quality"]');const b=[...row.querySelectorAll('button')].find(b=>b.textContent.trim().toLowerCase()===v);b.click();const sheet=row.closest('.ui-settings-sheet')??row.closest('[role=dialog]')??row.closest('section')?.parentElement;let r=row;while(r&&r.parentElement!==document.body)r=r.parentElement;const close=[...r.querySelectorAll('button')].find(b=>/close|back|done|✕|×/i.test((b.getAttribute('aria-label')??'')+' '+b.textContent));close.click();L.push([Math.round(performance.now()),'CHOSE '+v+' by '+(close.getAttribute('aria-label')??close.textContent)]);return JSON.parse(localStorage.getItem('curbside.quality')).choice};
 });
 const up=()=>page.waitForFunction(()=>window.curbsideDemo?.loop?.isRunning&&window.curbsidePage?.map&&document.body.dataset.scene==='play',null,{timeout:600000,polling:250});
 const state=()=>page.evaluate(()=>({map:window.curbsidePage.map,tier:window.curbsideDemo.pipeline.tier,choice:JSON.parse(localStorage.getItem('curbside.quality')).choice,kept:localStorage.getItem('curbside.quality'),holds:document.querySelectorAll('[data-curbside-hold],[data-fresnel-hold]').length,run:window.curbsideDemo.loop.isRunning,failed:window.curbsideDemo.pipeline.failed??null,gov:window.curbsideDemo.pipeline.governor.stats}));
 const settle=async(ms=600000)=>{const until=Date.now()+ms;let ok=0;while(Date.now()<until&&ok<6){await new Promise(r=>setTimeout(r,500));ok=await page.evaluate(()=>{const d=window.curbsideDemo;return !!d&&d.loop?.isRunning&&!d.pipeline.isApplying&&!window.curbsidePage.switching&&!document.querySelector('[data-curbside-hold],[data-fresnel-hold]')}).catch(()=>false)?ok+1:0}return ok>=6};
 const timeline=async()=>{for(const [t,s] of await page.evaluate(()=>window.__L.splice(0)))log('   ',t,s)};
 try{
  await page.goto(`${base}?map=city&play=1${backend==='webgl'?'&backend=webgl':''}`,{waitUntil:'load',timeout:120000});await up();await page.waitForTimeout(4000);
  log(`\n=== ${name} ${backend}: up`,JSON.stringify(await state()));await page.evaluate(()=>window.__L.splice(0));
  const warm=()=>page.evaluate(()=>window.curbsideDemo.pipeline.perf.warmCounters);
  if(name==='plain'){for(const v of ['low','ultra','medium','high']){log('choose',await page.evaluate(v=>window.__choose(v),v));log('settled',await settle(),JSON.stringify(await state()));await timeline()}}
  if(name==='back'){ // chosen Low, and High again before the first change has got far
   await page.evaluate(()=>{window.__old=window.curbsideDemo;window.__choose('low')});await page.waitForTimeout(300);
   log('300 ms later:',JSON.stringify(await state()));await page.evaluate(()=>window.__choose('high'));log('settled',await settle(),JSON.stringify(await state()));await timeline();
   log('EXPECT tier=high, choice=high')}
  if(name==='trip'){ for(const [to,wait] of [['lowkey',300],['city','applying']]){
   const v=to==='lowkey'?'low':'high';await page.evaluate((v)=>{window.__old=window.curbsideDemo;window.__choose(v)},v);if(wait==='applying')await page.waitForFunction(()=>window.curbsideDemo.pipeline.isApplying,null,{polling:20});else await page.waitForTimeout(wait);
   await page.evaluate(m=>void window.curbsidePage.switchMap(m),to);await page.waitForFunction(m=>window.curbsidePage.map===m&&!window.curbsidePage.switching&&window.curbsideDemo.loop.isRunning,to,{timeout:600000,polling:200});await page.waitForTimeout(25000);
   log(`trip to ${to}, change to ${v} under way (${wait}):`,JSON.stringify(await state()));log('  the old town: loop running',await page.evaluate(()=>({run:window.__old.loop.isRunning,same:window.__old===window.curbsideDemo,simTime:0})));await timeline();}}
  if(name==='loss'){const n=loads;await page.evaluate(()=>window.__choose('low'));await page.waitForFunction(()=>window.curbsideDemo.pipeline.isApplying,null,{polling:20});await page.evaluate(()=>{const r=window.curbsideDemo.pipeline.renderer;const d=r.backend.device;if(d)d.destroy();else r.domElement.getContext('webgl2').getExtension('WEBGL_lose_context').loseContext()});
   for(let i=0;i<1200&&loads===n;i++)await new Promise(r=>setTimeout(r,250));log('page loaded again:',loads-n);await up();await page.waitForTimeout(3000);log('after the loss:',await settle(),JSON.stringify(await state()));await timeline()}
  if(name==='frozen'){const cdp=await ctx.newCDPSession(page);await page.evaluate(()=>window.__choose('low'));await page.waitForTimeout(500);await cdp.send('Page.setWebLifecycleState',{state:'frozen'});await new Promise(r=>setTimeout(r,8000));await cdp.send('Page.setWebLifecycleState',{state:'active'});log('settled',await settle(),JSON.stringify(await state()));await timeline()}
 }catch(e){log('FAILED',name,e.message.slice(0,600));try{await timeline();log(JSON.stringify(await state()))}catch{}}
 log('said:',[...new Set(said)].slice(0,8).join('\n   ')||'nothing');await browser.close();
}
server.close();process.exit(0);
