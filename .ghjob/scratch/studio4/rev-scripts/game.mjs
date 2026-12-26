import { launchGpuBrowser } from '/home/runner/work/fresnel-engine/fresnel-engine/scripts/headless-gpu.mjs';
import { pathToFileURL } from 'node:url';
const b=await launchGpuBrowser();
try{const p=await b.newPage({viewport:{width:900,height:600}});const net=[];const dialogs=[];
p.on('dialog',d=>{dialogs.push(d.message());d.dismiss()});p.on('request',r=>{if(!r.url().startsWith('file:')&&!r.url().startsWith('data:')&&!r.url().startsWith('blob:'))net.push(r.url())});p.on('pageerror',e=>console.log('pageerror',e.message));
await p.goto(pathToFileURL('/tmp/scratch/studio4/rev-scripts/throw.html').href);await p.waitForSelector('#start:not([hidden])',{timeout:60000});
console.log('hint:',await p.textContent('#hint'));console.log('running before start:',await p.locator('output[role=status]').count());
await p.click('#start');const seen=new Set();const t=Date.now();while(Date.now()-t<25000){const s=await p.locator('output[role=status]').evaluateAll(n=>n.map(x=>(x.hidden?'hidden ':'')+x.textContent)).catch(()=>[]);const k=s.join('|');if(!seen.has(k)){seen.add(k);console.log(((Date.now()-t)/1000).toFixed(1),k);if(/Broken/.test(k))await p.screenshot({path:'/tmp/scratch/studio4/rev-scripts/throw.png'})}await p.waitForTimeout(150)}
console.log('imgs',await p.locator('img').count(),'cover hidden',await p.locator('#cover').isHidden(),'dialogs',dialogs,'net',net);
}finally{await b.close()}
