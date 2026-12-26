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
const S=page=>page.evaluate(()=>window.__fresnel.stats());
const shot=async(page,name)=>pic(`${backend}-${name}`,await page.screenshot({type:'jpeg',quality:82}));
try {
  const {browser,page}=await open(phone,'tier=phone');
  const compiled=()=>page.evaluate(()=>window.__fresnel.pipelines?.()??null);
  await shot(page,'0-whole');
  const act=async(name,id,tool)=>{ const at=await page.evaluate(i=>window.__fresnel.spot(i),id), was=await S(page); if(!at){bad++;log(name,'nowhere');return;}
    if(tool==='cut'){ await page.evaluate(()=>window.__fresnel.lab.set('tool','cut')); await page.mouse.move(at[0]-90,at[1]-10); await page.mouse.down(); await page.mouse.move(at[0]+90,at[1]+10,{steps:5}); await page.mouse.up(); await page.evaluate(()=>window.__fresnel.lab.set('tool','shoot')); }
    else await page.touchscreen.tap(at[0],at[1]);
    const ok=await page.waitForFunction(m=>{const s=window.__fresnel.stats();return s.made>m&&!s.waiting;},was.made,{timeout:60000}).then(()=>1,()=>0); const s=await S(page);
    if(!ok||s.pieces!==s.made) bad++; log(name,ok?'':'NOTHING BROKE','made',s.made,'drawn',s.pieces,'draws',s.draws,'triangles',s.triangles,'took',s.took.toFixed(1),'longest',s.longest.toFixed(1),'|',await page.evaluate(()=>[...document.querySelectorAll('*')].filter(e=>!e.children.length&&/fps/.test(e.textContent)&&e.offsetParent).map(e=>`${e.textContent} [${e.scrollWidth}>${e.clientWidth}]`).join(' ')));
    await page.waitForTimeout(400); await shot(page,name.replace(/ /g,'-')); };
  await act('1 crate','crate'); await act('2 piece','crate'); await act('3 vase cut','vase','cut'); await act('4 cat','cat'); await act('5 pane','pane'); await act('6 vase again','vase');
  await rest(page); await page.waitForTimeout(600); await shot(page,'7-at-rest'); log('at rest',JSON.stringify(await S(page)));
  // Pieces shot again and again: never fewer pieces, until it says that there is no room.
  let was=(await S(page)).pieces, shots=0, full=0; for(let i=0;i<60&&!full;i++){ for(const id of ['crate','vase','cat']){ const at=await page.evaluate(i=>window.__fresnel.spot(i),id); if(!at) continue; await page.touchscreen.tap(at[0],at[1]); await page.waitForTimeout(250); await page.waitForFunction(()=>!window.__fresnel.stats().waiting); const s=await S(page); shots++; if(s.pieces<was||s.pieces!==s.made){bad++;log('LOST',was,'->',s.pieces,'made',s.made);} was=s.pieces; if(/room/.test(s.note)) full++; } }
  log('shots',shots,'said full',full,JSON.stringify(await S(page))); await rest(page); await page.waitForTimeout(400); await shot(page,'8-full');
  await browser.close();
} catch(e){ bad++; log('FAILED',String(e).slice(0,600)); }
await server.close(); process.exit(bad?1:0);
