import { launchGpuBrowser } from '/home/runner/work/fresnel-engine/fresnel-engine/scripts/headless-gpu.mjs';
import { createServer } from '/home/runner/work/fresnel-engine/fresnel-engine/node_modules/vite/dist/node/index.js';
process.chdir('/home/runner/work/fresnel-engine/fresnel-engine');
const host=await createServer({cacheDir:'/tmp/scratch/studio4/rev-scripts/vite',server:{host:'127.0.0.1',port:0,hmr:false},logLevel:'error'});await host.listen();
const b=await launchGpuBrowser();const base=host.resolvedUrls.local[0];
try{for(const z of process.argv.slice(2)){const c=await b.newContext({viewport:{width:1200,height:800}});const p=await c.newPage();p.setDefaultTimeout(120000);
p.on('pageerror',e=>console.log('pageerror',e.message));p.on('dialog',d=>{console.log('DIALOG',d.message());d.dismiss()});
await p.goto(base+'studio/home.html');const ch=p.waitForEvent('filechooser');await p.click('#project-import');await (await ch).setFiles('/tmp/scratch/studio4/rev-scripts/'+z);
await p.getByRole('button',{name:'Edit in Studio',exact:true}).waitFor();console.log(z,'notice:',(await p.locator('#notices').textContent()));
await p.getByRole('button',{name:'Edit in Studio',exact:true}).click({noWaitAfter:true});
const t=Date.now();let last='';let worst=0;
while(Date.now()-t<100000){const q=Date.now();const r=await Promise.race([p.evaluate(()=>document.getElementById('saved')?.textContent+' | '+(document.getElementById('logs')?.textContent??'').slice(-200)).catch(e=>'nav'),new Promise(r=>setTimeout(()=>r('NO ANSWER 30 s'),30000))]);worst=Math.max(worst,Date.now()-q);if(r!==last){last=r;console.log(((Date.now()-t)/1000).toFixed(1),r)}if(/NO ANSWER/.test(r))break;if(/✓ Saved/.test(r)&&Date.now()-t>15000)break;await new Promise(r=>setTimeout(r,250))}
console.log(z,'longest silence of the page',worst,'ms');
if(!/NO ANSWER/.test(last)&&/throw/.test(z)){await p.click('#play');await p.waitForTimeout(3000);console.log('ask:',await p.locator('dialog[open]').innerText().catch(e=>e.message));await p.screenshot({path:'/tmp/scratch/studio4/rev-scripts/ask.png'})}
await Promise.race([c.close(),new Promise(r=>setTimeout(r,4000))]);}
}finally{await Promise.race([b.close(),new Promise(r=>setTimeout(r,5000))]);await host.close();process.exit()}
