// node game.mjs <backend> <tier> <map> : the first bench hit in the running game: what it costs, draws, compiles; then another level.
import { createRequire } from 'node:module'; import { pathToFileURL } from 'node:url';
const cwd=process.cwd(), req=createRequire(cwd+'/package.json');
const { launchGpuBrowser } = await import(pathToFileURL(cwd+'/scripts/headless-gpu.mjs'));
const { preview } = await import(pathToFileURL(req.resolve('vite').replace(/index\.cjs$/,'dist/node/index.js')));
const [backend,tier,map,slow='1']=process.argv.slice(2);
const server=await preview({ configFile:false, root:cwd, logLevel:'error', build:{outDir:'/tmp/cd'}, preview:{host:'127.0.0.1',port:0,strictPort:false} });
let bad=0; const t0=Date.now(), log=(...a)=>console.log(((Date.now()-t0)/1000).toFixed(0)+'s',backend,tier,map,'x'+slow,...a);
const browser=await launchGpuBrowser(backend==='webgl'?'swiftshader':'vulkan');
try {
  const context=await browser.newContext({viewport:{width:640,height:360},deviceScaleFactor:0.5,serviceWorkers:'block'}), page=await context.newPage(); page.setDefaultTimeout(900000);
  page.on('pageerror',e=>{bad++;log('PAGE ERROR',e.message.slice(0,400));}); page.on('console',m=>{ if(m.type()==='error') log('console',m.text().slice(0,300)); });
  await page.addInitScript(()=>{ window.__made=0; const c=(o,k)=>{const f=o?.[k]; if(f)o[k]=function(...a){window.__made++;return f.apply(this,a);};}; for(const k of ['createRenderPipeline','createRenderPipelineAsync','createComputePipeline']) if(window.GPUDevice) c(GPUDevice.prototype,k); c(WebGL2RenderingContext.prototype,'linkProgram'); });
  await page.goto(server.resolvedUrls.local[0]+`?map=${map}&tier=${tier}&play=1&seed=7&governor=0${backend==='webgl'?'&backend=webgl':''}`);
  await page.waitForFunction(()=>window.__fresnel?.stats?.().frames>=1&&window.curbsideDemo?.streetDamage?.d.own?.());
  log('ready');
  if(slow!=='1'){ const cdp=await context.newCDPSession(page); await cdp.send('Emulation.setCPUThrottlingRate',{rate:Number(slow)}); }
  const res=await page.evaluate(async()=>{
    const g=window.curbsideDemo, sd=g.streetDamage, wait=n=>new Promise(d=>{const f=()=>n--<=0?d():requestAnimationFrame(f);f();}), out={};
    const own=()=>sd.d.own(), props=sd.d.city.map.props; const of=k=>props.map((p,i)=>({...p,id:i})).filter(p=>p.kind===k&&sd.d.city.props.isGlbProp(p.id));
    const info=()=>{const q=window.__fresnel.stats(), r=g.pipeline.renderer.info.render; return [q.draws??q.drawCalls??r.drawCalls,q.triangles??r.triangles];};
    out.limits=own().pieces.limits; out.kinds=Object.fromEntries(['bench','cafe_table','beach_lounger'].map(k=>[k,of(k).length]));
    g.setAutoDemo?.(false); g.setHeat?.(0); g.setTime?.(13);
    window.__hits=async(k,n)=>{ const rows=[]; for(const p of of(k).slice(0,n)){ g.teleport(p.x+4,p.z+4,Math.PI*1.25); await wait(40); const before=info(), made=window.__made, o=own(), up=o.pieces.update.bind(o.pieces), ms=[]; let hit=0; const h=o.hit.bind(o); o.hit=(...a)=>{const t=performance.now(),r=h(...a);hit=performance.now()-t;return r;}; o.pieces.update=(...a)=>{const t=performance.now();up(...a);ms.push(performance.now()-t);};
      const t=performance.now(); sd.onKnock({id:p.id,kind:p.kind,x:p.x,z:p.z,radius:1},{x:p.x+1,z:p.z+1,vx:-9,vz:-9}); const knock=performance.now()-t; let most=[0,0]; for(let i=0;i<30;i++){await wait(1); const q=info(); most=[Math.max(most[0],q[0]),Math.max(most[1],q[1])];} delete o.hit; delete o.pieces.update; const s=o.pieces.stats; rows.push({kind:k,hit:+hit.toFixed(2),knock:+knock.toFixed(2),firstUpdate:+ms[0].toFixed(2),nextUpdates:ms.slice(1).sort((a,b)=>b-a).slice(0,3).map(v=>+v.toFixed(2)),mid:+ms.sort((a,b)=>a-b)[ms.length>>1].toFixed(2),before,most,made:window.__made-made,pieces:s.pieces,tris:s.triangles}); } return rows; };
    out.rows=[...await window.__hits('bench',3),...await window.__hits('cafe_table',2),...await window.__hits('beach_lounger',2)]; return out; });
  log('limits',JSON.stringify(res.limits),'there are',JSON.stringify(res.kinds)); for(const r of res.rows) log(JSON.stringify(r));
  if(slow==='1'){ const to=tier==='high'?'low':'high'; const r2=await page.evaluate(async(to)=>{ const g=window.curbsideDemo; await g.applyTier(to); const wait=n=>new Promise(d=>{const f=()=>n--<=0?d():requestAnimationFrame(f);f();}); await wait(30); const made=window.__made; await wait(30); const quiet=window.__made-made; return {tier:g.pipeline.tier,limits:g.streetDamage.d.own().pieces.limits,madeWithout:quiet,rows:await window.__hits('bench',2)}; },to); log('after a change to',to,JSON.stringify(r2)); }
} catch(e){ bad++; log('FAILED',String(e).slice(0,800)); }
await browser.close(); await server.close(); process.exit(bad?1:0);
