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
 const page=await b.newPage({viewport:{width:852,height:393},serviceWorkers:'block'});
 page.setDefaultTimeout(120000);
 page.on('pageerror',e=>{bad++;console.log('ERR',e.message);});
 await page.addInitScript(()=>{const ms=[];const con=AudioNode.prototype.connect;AudioNode.prototype.connect=function(to,...a){if(to===this.context.destination){const m=this.context.createAnalyser();m.fftSize=8192;con.call(this,m);ms.push(m);}return con.call(this,to,...a);};
  window.rms=()=>ms.map(m=>{const s=new Float32Array(m.fftSize);m.getFloatTimeDomainData(s);return Math.sqrt(s.reduce((a,v)=>a+v*v,0)/s.length);});});
 const go=async(q)=>{await page.goto(base+'curbside/index.html?play=1&view=chase&tier=phone&seed=17&hour=13'+q+(backend==='webgl'?'&backend=webgl':''));await page.waitForFunction(()=>window.__fresnel?.stats?.().frames>10);await page.touchscreen.tap(402,210);};
 const st=()=>page.evaluate(()=>({...curbsideDemo.radio.playing,station:curbsideDemo.radio.getStationLabel(),np:curbsideDemo.radio.getNowPlaying()?.title}));
 const until=async(f,m,arg)=>{const t=Date.now();try{await page.waitForFunction(f,arg,{timeout:60000});ok(true,m+' ('+((Date.now()-t)/1000).toFixed(1)+' s)',await st());}catch{ok(false,m,await st());}};

 // The awkward ones: title, sound off, reload, resize, map switch, wasted, on a desktop.
 const B=backend==='webgl'?'&backend=webgl':'';
 await page.addInitScript(()=>{const O=window.AudioContext;window.ctxs=[];window.AudioContext=class extends O{constructor(...a){super(...a);ctxs.push(this);}};});
 await page.goto(base+'curbside/index.html?tier=phone&seed=17&hour=23'+B);
 await page.waitForFunction(()=>window.__fresnel?.stats?.().frames>10&&document.body.dataset.scene==='title');
 ok(!(await st()).menu,'nothing before a gesture');
 await page.mouse.click(700,30);
 await until(()=>curbsideDemo.radio.playing.menu==='title'&&rms()[1]>1e-3,'title music after a tap');
 await page.screenshot({path:S+'/title-'+backend+'.png'});
 await page.evaluate(()=>{const b=[...document.querySelectorAll('button')].find(b=>/Audio/.test(b.textContent));b.click();});
 await page.waitForTimeout(2500);
 ok((await page.evaluate(()=>rms())).every(v=>v<1e-5),'sound off silences the title',await page.evaluate(()=>rms()));
 await page.evaluate(()=>{const b=[...document.querySelectorAll('button')].find(b=>/Audio/.test(b.textContent));b.click();});
 await until(()=>curbsideDemo.radio.playing.menu==='title'&&rms()[1]>1e-3,'and on again brings it back');
 await page.locator('button:visible').filter({hasText:/^(PLAY|CONTINUE|FREE ROAM|START|DRIVE)/i}).first().click();
 await until(()=>curbsideDemo.radio.playing.radio&&!curbsideDemo.radio.playing.menu,'into play: the radio takes over from the title');
 await page.keyboard.press('r');await page.keyboard.press('r');
 await page.waitForTimeout(700);await page.screenshot({path:S+'/card-'+backend+'.png'});
 const tuned=(await st()).station;
 await page.setViewportSize({width:500,height:900});await page.waitForTimeout(1500);
 ok((await st()).radio,'plays on through a resize',await st());
 await page.setViewportSize({width:852,height:393});
 await page.evaluate(()=>curbsideDemo.setHeat(5));
 await until(()=>curbsideDemo.radio.playing.voices>0,'chase over the radio');
 await page.evaluate(()=>{window.said=[];const r=curbsideDemo.radio,p=r.playSting.bind(r);r.playSting=k=>{said.push(k);return p(k);};curbsideDemo.triggerEndRun('WASTED');});
 await page.waitForTimeout(1500);await page.screenshot({path:S+'/wasted-'+backend+'.png'});
 ok((await page.evaluate(()=>said)).includes('wasted'),'wasted sting',await st());
 await page.waitForTimeout(7000);console.log('after',await st(),await page.evaluate(()=>said));
 await page.goto(base+'curbside/index.html?play=1&tier=phone&seed=17&hour=13'+B);await page.waitForFunction(()=>window.__fresnel?.stats?.().frames>10);
 await page.mouse.click(420,200);
 ok((await st()).station===tuned,'the dial survives a reload',[tuned,(await st()).station]);
 await until(()=>curbsideDemo.radio.playing.radio,'and plays');
 for(const to of ['sterling','lowkey']){
  const was=await page.evaluate(()=>{window.oldDemo=window.curbsideDemo;return ctxs.length;});
  await page.evaluate(()=>curbsideDemo.parityModal.open('maps'));await page.waitForTimeout(500);
  const hit=await page.evaluate((to)=>{const n={sterling:/sterling/i,lowkey:/low key/i}[to];const b=[...document.querySelectorAll('button')].filter(b=>n.test(b.textContent)&&b.offsetParent).pop();if(!b)return null;b.click();return b.textContent.slice(0,60);},to);
  console.log('switch',to,hit);
  await page.waitForFunction((to)=>window.curbsideDemo!==window.oldDemo&&location.search.includes('map='+to)&&__fresnel.stats().frames>10,to,{timeout:120000});
  await page.mouse.click(420,200);
  await until(()=>curbsideDemo.radio.playing.radio||curbsideDemo.radio.playing.score,'music in '+to);
  const c=await page.evaluate(()=>ctxs.map(c=>c.state));ok(c.filter(x=>x!=='closed').length===1,'one audio context open',c);
  ok((await st()).station===tuned,'same station',(await st()).station);
 }
}catch(e){bad++;console.log('THROWN',e.message.slice(0,600));}
finally{await b.close();await server.close();}
console.log(backend,bad?'BAD':'GOOD');process.exit(bad?1:0);
