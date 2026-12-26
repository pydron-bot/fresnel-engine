// node page.mjs <webgpu|webgl> : the page at phone and desktop size; pictures as text.
import { createRequire } from 'node:module'; import { pathToFileURL } from 'node:url';
const cwd=process.cwd(), req=createRequire(cwd+'/package.json');
const { launchGpuBrowser } = await import(pathToFileURL(cwd+'/scripts/headless-gpu.mjs'));
const { preview } = await import(pathToFileURL(req.resolve('vite').replace(/index\.cjs$/,'dist/node/index.js')));
const backend=process.argv[2];
const server=await preview({ configFile:false, root:cwd, logLevel:'error', build:{outDir:'/tmp/fd'}, preview:{host:'127.0.0.1',port:0,strictPort:false} });
const pic=(name,b)=>console.log(`@@@pic ${name}.jpg\n${b.toString('base64').match(/.{1,900}/g).join('\n')}\n@@@endpic`);
let bad=0; const log=(...a)=>console.log(...a);
const views=[ ['phone',{viewport:{width:390,height:844},deviceScaleFactor:2,isMobile:true,hasTouch:true},'phone'], ['phoneland',{viewport:{width:844,height:390},deviceScaleFactor:2,isMobile:true,hasTouch:true},'phone'], ['desk',{viewport:{width:1440,height:900},deviceScaleFactor:1},'high'] ];
for (const [name,ctx,tier] of views) {
  const browser=await launchGpuBrowser(backend==='webgl'?'swiftshader':'vulkan');
  try {
    const context=await browser.newContext(ctx), page=await context.newPage(); page.setDefaultTimeout(400000);
    page.on('pageerror',e=>{bad++;log(name,'PAGE ERROR',e.message.slice(0,400));}); page.on('console',m=>{ if(['error','warning'].includes(m.type())) log(name,'console',m.type(),m.text().slice(0,400)); });
    await page.addInitScript(()=>{ window.__made=0; const c=(o,k)=>{const f=o?.[k]; if(f)o[k]=function(...a){window.__made++;return f.apply(this,a);};}; for(const k of ['createRenderPipeline','createRenderPipelineAsync','createComputePipeline']) if(window.GPUDevice) c(GPUDevice.prototype,k); c(WebGL2RenderingContext.prototype,'linkProgram'); });
    await page.goto(server.resolvedUrls.local[0]+`features/fracture/index.html?tier=${tier}`+(backend==='webgl'?'&backend=webgl':''));
    await page.waitForFunction(()=>window.__fresnel&&window.__fresnel.stats().frames>8);
    await page.waitForTimeout(1500);
    const S=()=>page.evaluate(()=>({...window.__fresnel.stats(),made:window.__made}));
    const shot=async(n,clip)=>pic(`${backend}-${name}-${n}`, await page.screenshot({type:'jpeg',quality:88,...(clip?{clip}:{})}));
    const frames=async n=>{const f=(await S()).frames; await page.waitForFunction(x=>window.__fresnel.stats().frames>=x,f+n);};
    log(name,'start',JSON.stringify(await S()));
    await shot('0-whole');
    // What can be touched, and how large; and text that is cut off.
    const ui=()=>page.evaluate(()=>{ const r=[]; for(const e of document.querySelectorAll('a,button,input,select,summary')){ const b=e.getBoundingClientRect(); if(!b.width||!b.height||b.right<=0||b.left>=innerWidth||b.top>=innerHeight||getComputedStyle(e).visibility==='hidden') continue; r.push([e.tagName,(e.textContent||e.id||'').trim().slice(0,24),Math.round(b.left),Math.round(b.top),Math.round(b.width),Math.round(b.height)].join(' ')); }
      const cut=[...document.querySelectorAll('body *')].filter(e=>e.children.length===0&&e.textContent.trim()&&e.getBoundingClientRect().width&&(e.scrollWidth>e.clientWidth+1)&&getComputedStyle(e).overflow!=='visible').map(e=>e.className+': '+e.textContent.slice(0,90)+' '+e.scrollWidth+'>'+e.clientWidth); return {r,cut,wide:document.documentElement.scrollWidth-innerWidth}; });
    log(name,'ui',JSON.stringify(await ui()));
    // Still at the moment of breaking: slow time, the pieces where the whole was.
    await page.evaluate(()=>window.__fresnel.lab.set('time',0.05)); await frames(2);
    await page.evaluate(()=>window.__fresnel.all());
    await page.waitForFunction(()=>window.__fresnel.stats().whole===0&&window.__fresnel.stats().waiting===0);
    await shot('1-just-broken'); log(name,'just broken',JSON.stringify(await S()));
    await page.evaluate(()=>window.__fresnel.lab.set('time',0.3)); await frames(name==='desk'?16:20); await page.evaluate(()=>window.__fresnel.lab.set('time',0.05)); await frames(2);
    await shot('2-breaking'); log(name,'breaking',JSON.stringify(await S()));
    await page.evaluate(()=>window.__fresnel.lab.set('time',1));
    await page.waitForFunction(()=>window.__fresnel.stats().awake===0,null,{timeout:420000}).catch(()=>log(name,'STILL AWAKE after 420 s'));
    await frames(3); await shot('3-still'); log(name,'still',JSON.stringify(await S())); log(name,'ui after',JSON.stringify((await ui()).cut));
    // Two pictures of the same still heap: does anything flicker?
    const same=await page.evaluate(async()=>{ const c=document.querySelector('canvas'); const grab=()=>new Promise(d=>requestAnimationFrame(()=>requestAnimationFrame(()=>{const t=document.createElement('canvas');t.width=c.width;t.height=c.height;const x=t.getContext('2d');x.drawImage(c,0,0);d(x.getImageData(0,0,t.width,t.height).data);}))); let most=0,n=0,lit=0; let a=await grab(); for(let i=0;i<a.length;i+=4) lit+=a[i]>0; for(let k=0;k<4;k++){const b=await grab(); for(let i=0;i<a.length;i++){const d=Math.abs(a[i]-b[i]); if(d>6)n++; if(d>most)most=d;} a=b;} return {most,changed:n,lit}; });
    log(name,'flicker between five frames at rest',JSON.stringify(same));
    if(name==='desk'){ for(const [n,y,p,z] of [['4-low',0.12,0.1,0.55],['5-side',1.6,0.35,0.6],['6-back',3.1,0.5,0.6],['7-top',0.12,1.3,0.7]]){ await page.evaluate(([y,p,z])=>window.__fresnel.look(y,p,z),[y,p,z]); await frames(3); await shot(n);} await page.evaluate(()=>window.__fresnel.look(0.12,0.3,1)); }
    // Put back, and by real input: a tap on the crate and a cut across the cat.
    await page.evaluate(()=>window.__fresnel.putBack()); await frames(3);
    log(name,'put back',JSON.stringify(await S()));
    // Shoot one thing's pieces again and again: does the rest of it stay?
    if(name==='phone'){ const lost=await page.evaluate(async()=>{ const f=window.__fresnel, wait=n=>new Promise(d=>{const g=()=>n--<=0?d():requestAnimationFrame(g);g();}), out=[]; const quiet=async()=>{ await wait(1); while(f.stats().waiting) await wait(1); await wait(1); };
      // Find the crate on the screen: whichever spot takes the number of whole things down by one.
      let hit=null; const w=innerWidth,h=innerHeight; for(let y=0.35;y<0.8&&!hit;y+=0.06) for(let x=0.2;x<0.8&&!hit;x+=0.06){ f.shoot(w*x,h*y); await quiet(); if(f.stats().whole===3) hit=[w*x,h*y]; }
      out.push(['first',hit,f.stats().pieces,f.stats().objects]); 
      for(let k=0;k<40&&out.length<14;k++){ const before=f.stats(); const a=k*2.4,r=10+k*2; f.shoot(hit[0]+Math.cos(a)*r,hit[1]+Math.sin(a)*r); await quiet(); const s=f.stats(); if(s.pieces!==before.pieces) out.push([before.pieces+'>'+s.pieces,'objects',s.objects]); } return out; });
    log(name,'shooting pieces again',JSON.stringify(lost)); await shot('8-shot'); }
    await page.evaluate(()=>{window.__fresnel.putBack();window.__fresnel.lab.set('tool','cut');}); await frames(3);
    const {width:W,height:H}=ctx.viewport; await page.mouse.move(W*0.12,H*0.5); await page.mouse.down(); await page.mouse.move(W*0.5,H*0.47,{steps:4}); await shot('9-cutting'); await page.mouse.move(W*0.88,H*0.44,{steps:4}); await page.mouse.up();
    await page.waitForFunction(()=>window.__fresnel.stats().waiting===0); await frames(6); await shot('a-cut'); log(name,'cut',JSON.stringify(await S()));
    const btn=await page.$('button:has-text("Panel"), button:has-text("☰")'); if(btn){ await btn.click(); await frames(4); await shot('b-panel'); log(name,'ui panel',JSON.stringify(await ui())); }
    log(name,'end',JSON.stringify(await S()));
  } catch(e){ bad++; log(name,'FAILED',String(e).slice(0,800)); }
  await browser.close();
}
// The first break after loading, on a processor slowed four times, as near to a phone as there is here.
for (const slow of [1,4]) { const browser=await launchGpuBrowser(backend==='webgl'?'swiftshader':'vulkan'); try { const context=await browser.newContext({viewport:{width:390,height:600},deviceScaleFactor:1}), page=await context.newPage(); page.setDefaultTimeout(400000); const cdp=await context.newCDPSession(page);
  await page.goto(server.resolvedUrls.local[0]+'features/fracture/index.html?tier=phone'+(backend==='webgl'?'&backend=webgl':'')); await page.waitForFunction(()=>window.__fresnel&&window.__fresnel.stats().frames>8); await cdp.send('Emulation.setCPUThrottlingRate',{rate:slow});
  for(let i=0;i<4;i++){ await page.evaluate(()=>window.__fresnel.all()); await page.waitForFunction(()=>window.__fresnel.stats().whole===0&&window.__fresnel.stats().waiting===0); const s=await page.evaluate(()=>window.__fresnel.stats()); log('slowed',slow,'break',i+1,s.note); await page.evaluate(()=>window.__fresnel.putBack()); await page.waitForTimeout(500);} } catch(e){bad++;log('slow FAILED',String(e).slice(0,400));} await browser.close(); }
await server.close(); process.exit(bad?1:0);
