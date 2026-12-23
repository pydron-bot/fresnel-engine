import { createRequire } from 'node:module';
const W='/home/runner/work/fresnel-engine/fresnel-engine/';
const req=createRequire(W+'package.json');
const { preview } = await import(req.resolve('vite').replace('index.cjs','dist/node/index.js'));
const { launchGpuBrowser } = await import(W+'scripts/headless-gpu.mjs');
const S='/tmp/scratch/score-review';
const server=await preview({root:S,configFile:false,build:{outDir:S+'/dist'},preview:{host:'127.0.0.1',port:0}});
const base=server.resolvedUrls.local[0];
const backend=process.argv[2]??'webgpu';
const b=await launchGpuBrowser('vulkan');
let bad=0;const ok=(c,m,x)=>{console.log(c?'ok  ':'FAIL',m,x===undefined?'':JSON.stringify(x));if(!c)bad++;};
try{
 const page=await b.newPage({viewport:{width:852,height:393},hasTouch:true,isMobile:true,serviceWorkers:'block'});
 page.setDefaultTimeout(120000);
 page.on('pageerror',e=>{bad++;console.log('ERR',e.message);});
 await page.addInitScript(()=>{const ms=[];const con=AudioNode.prototype.connect;AudioNode.prototype.connect=function(to,...a){if(to===this.context.destination){const m=this.context.createAnalyser();m.fftSize=8192;con.call(this,m);ms.push(m);}return con.call(this,to,...a);};
  window.rms=()=>ms.map(m=>{const s=new Float32Array(m.fftSize);m.getFloatTimeDomainData(s);return Math.sqrt(s.reduce((a,v)=>a+v*v,0)/s.length);});});
 const go=async(q)=>{await page.goto(base+'curbside/index.html?play=1&view=chase&tier=phone&seed=17&hour=13'+q+(backend==='webgl'?'&backend=webgl':''));await page.waitForFunction(()=>window.__fresnel?.stats?.().frames>10);await page.touchscreen.tap(402,210);};
 const st=()=>page.evaluate(()=>({...curbsideDemo.radio.playing,station:curbsideDemo.radio.getStationLabel(),np:curbsideDemo.radio.getNowPlaying()?.title}));
 const until=async(f,m,arg)=>{const t=Date.now();try{await page.waitForFunction(f,arg,{timeout:60000});ok(true,m+' ('+((Date.now()-t)/1000).toFixed(1)+' s)',await st());}catch{ok(false,m,await st());}};
 await go('');
 console.log(await page.evaluate(()=>({backend:__fresnel.stats().backend,tier:__fresnel.stats().tier})));
 await until(()=>curbsideDemo.radio.playing.radio,'the car radio plays');
 await page.waitForTimeout(1500);
 const r=await page.evaluate(async()=>{const out=[];for(let i=0;i<10;i++){out.push(rms());await new Promise(r=>setTimeout(r,200));}return out.map(x=>x.map(v=>+v.toFixed(4)));});ok(r.some(x=>x[1]>0.003),'music can be heard',r.slice(0,3));
 await page.evaluate(()=>curbsideDemo.toggleOnFoot());
 await page.waitForTimeout(2000);{const x=await st();ok(x.radio,'just out of the car the radio plays on',x);}

 await until(()=>curbsideDemo.radio.playing.score&&!curbsideDemo.radio.playing.radio,'on foot the score takes over');
 await page.evaluate(()=>curbsideDemo.setHeat(4));
 await until(()=>curbsideDemo.radio.playing.stage>=3,'four stars bring the chase layers');
 await page.evaluate(()=>{curbsideDemo.setHeat(0);curbsideDemo.setTime(23);});
 await until(()=>/night/.test(curbsideDemo.radio.playing.score),'night has its own version');
 await page.evaluate(()=>curbsideDemo.setWeather('rain'));
 await until(()=>/rain/.test(curbsideDemo.radio.playing.score??''),'so has rain').catch(()=>{});
 await page.locator('.hud-pause:visible').tap();await page.waitForTimeout(1500);
 ok((await page.evaluate(()=>rms())).every(v=>v<1e-5),'silent while paused');
 await page.locator('button:visible').filter({hasText:/^SETTINGS$/i}).tap();
 await page.locator('[data-setting="scoreVol"]').scrollIntoViewIfNeeded();await page.waitForTimeout(500);
 await page.screenshot({path:S+'/settings-'+backend+'.png'});
 await page.locator('[data-setting="pauseMusic"] button').tap();await until(()=>rms()[1]>1e-4,'music when paused, once asked for');
}catch(e){bad++;console.log('THROWN',e.message.slice(0,600));}
finally{await b.close();await server.close();}
console.log(backend,bad?'BAD':'GOOD');process.exit(bad?1:0);
