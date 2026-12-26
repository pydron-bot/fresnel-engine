import { createRequire } from 'node:module'; import { pathToFileURL } from 'node:url';
const cwd=process.cwd(), req=createRequire(cwd+'/package.json');
const { launchGpuBrowser } = await import(pathToFileURL(cwd+'/scripts/headless-gpu.mjs'));
const { preview } = await import(pathToFileURL(req.resolve('vite').replace(/index\.cjs$/,'dist/node/index.js')));
const backend=process.argv[2];
const server=await preview({ configFile:false, root:cwd, logLevel:'error', build:{outDir:'/tmp/fd'}, preview:{host:'127.0.0.1',port:0,strictPort:false} });
const pic=(name,b)=>console.log(`@@@pic ${name}.jpg\n${b.toString('base64').match(/.{1,900}/g).join('\n')}\n@@@endpic`); let bad=0; const log=(...a)=>console.log(...a);
const open=async(ctx,q)=>{ const browser=await launchGpuBrowser(backend==='webgl'?'swiftshader':'vulkan'), context=await browser.newContext(ctx), page=await context.newPage(); page.setDefaultTimeout(400000); page.on('pageerror',e=>{bad++;log('PAGE ERROR',e.message.slice(0,400));}); await page.goto(server.resolvedUrls.local[0]+'features/fracture/index.html?'+q+(backend==='webgl'?'&backend=webgl':'')); await page.waitForFunction(()=>window.__fresnel&&window.__fresnel.stats().frames>8); return {browser,context,page}; };
const phone={viewport:{width:390,height:844},deviceScaleFactor:2,isMobile:true,hasTouch:true};
const rest=page=>page.waitForFunction(()=>{const s=window.__fresnel.stats();return s.waiting===0&&s.awake===0;});
try {
  // A cut like a finger's: across the crate's upper corner, and level through all.
  for (const [name,a,b] of [['corner',[0.12,0.60],[0.45,0.44]],['across',[0.12,0.5],[0.88,0.44]]]) { const {browser,page}=await open(phone,'tier=phone&tool=cut'); const W=390,H=844;
    await page.mouse.move(W*a[0],H*a[1]); await page.mouse.down(); await page.mouse.move(W*b[0],H*b[1],{steps:6}); await page.mouse.up(); await page.waitForTimeout(500); await rest(page); await page.waitForTimeout(800);
    log('cut',name,JSON.stringify(await page.evaluate(()=>window.__fresnel.stats()))); pic(`${backend}-rest-${name}`,await page.screenshot({type:'jpeg',quality:88})); await browser.close(); }
  // The pieces of a crate shot again, one after the other.
  { const {browser,page}=await open(phone,'tier=phone'); await page.touchscreen.tap(390*0.27,844*0.55); await page.waitForFunction(()=>window.__fresnel.stats().whole<4); await rest(page);
    const S=()=>page.evaluate(()=>{const s=window.__fresnel.stats();return [s.pieces,s.objects,s.whole];}); log('crate shot',JSON.stringify(await S())); await page.waitForTimeout(500); pic(`${backend}-again-0`,await page.screenshot({type:'jpeg',quality:85}));
    let was=await S(), shots=0; const rows=[]; outer: for(let round=0;round<3;round++) for(let y=0.50;y<0.68;y+=0.025) for(let x=0.08;x<0.46;x+=0.05){ await page.touchscreen.tap(390*x,844*y); await page.waitForTimeout(120); await rest(page); const now=await S(); if(now[0]!==was[0]||now[1]!==was[1]){ shots++; rows.push(was[0]+'>'+now[0]+' ('+now[1]+' lots)'); if(now[0]<was[0]) { await page.waitForTimeout(500); pic(`${backend}-again-lost`,await page.screenshot({type:'jpeg',quality:85})); break outer; } await page.waitForTimeout(300); if(now[1]===8) pic(`${backend}-again-full-${shots}`,await page.screenshot({type:'jpeg',quality:85})); was=now; } }
    log('pieces shot again',JSON.stringify(rows)); await browser.close(); }
  // How many frames pass between the tap and the break.
  for (const slow of [1,4]) { const {browser,context,page}=await open({...phone,deviceScaleFactor:1},'tier=phone'); const cdp=await context.newCDPSession(page); await cdp.send('Emulation.setCPUThrottlingRate',{rate:slow});
    for (const [what,x,y] of [['cat',0.72,0.53],['vase',0.62,0.59],['crate',0.27,0.55],['cat again',0.72,0.53]]) { const r=await page.evaluate(([x,y])=>new Promise(d=>{ const f=window.__fresnel, from=f.stats(), t=performance.now(); f.shoot(innerWidth*x,innerHeight*y); const g=()=>{const s=f.stats(); if(s.whole<from.whole) d({frames:s.frames-from.frames,ms:Math.round(performance.now()-t),took:+s.took.toFixed(1),longest:+s.longest.toFixed(1)}); else if(s.frames-from.frames>400) d('missed'); else requestAnimationFrame(g);}; g(); }),[x,y]); log('tap to break, x'+slow,what,JSON.stringify(r)); if(what==='crate'){ await page.evaluate(()=>window.__fresnel.putBack()); await page.waitForTimeout(400); } }
    await browser.close(); }
} catch(e){ bad++; log('FAILED',String(e).slice(0,600)); }
await server.close(); process.exit(bad?1:0);
