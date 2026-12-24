// chrome.mjs <query> <out>: the same scenario in Chromium, to try the watcher itself
import fs from 'node:fs'; import { spawn } from 'node:child_process';
import { launchGpuBrowser } from '/home/runner/work/fresnel-engine/fresnel-engine/scripts/headless-gpu.mjs';
const [q,out,port='4571',from='https://deeek.org/fresnel-engine/curbside/']=process.argv.slice(2); fs.mkdirSync(out,{recursive:true}); const log=out+'/log.txt'; fs.writeFileSync(log,''); fs.writeFileSync(log+'.shots','');
const sv=spawn('node',[new URL('serve.mjs',import.meta.url).pathname,port,from,log],{stdio:'inherit'}); await new Promise(r=>setTimeout(r,800));
const b=await launchGpuBrowser('vulkan'); const p=await b.newPage({viewport:{width:852,height:393},isMobile:true,hasTouch:true});
p.on('console',m=>{}); await p.goto('http://localhost:'+port+'/game/'+q,{timeout:120000}); let k=0; const end=Date.now()+900000;
while(Date.now()<end){const s=fs.readFileSync(log+'.shots','utf8').split('\n').filter(Boolean); if(k<s.length){const n=s[k++]; if(n==='END')break; if(n!=='BACKGROUND')await p.screenshot({path:out+'/'+n+'.jpg',type:'jpeg',quality:60,timeout:60000}).then(b=>{if(process.env.PICS)console.log('@@@ pic '+n+'\n'+b.toString('base64').replace(/.{900}/g,'$&\n')+'\n@@@ endpic')}).catch(e=>console.log(e.message))} await new Promise(r=>setTimeout(r,400))}
await b.close(); sv.kill();
