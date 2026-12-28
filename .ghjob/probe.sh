cat > probe-tmp.mjs <<'J'
import { launchGpuBrowser } from './scripts/headless-gpu.mjs';
import { spawn } from 'node:child_process';
const v=spawn('node',['node_modules/vite/bin/vite.js','--port','5391','--strictPort'],{stdio:'ignore'});
for(let i=0;i<100;i++){try{await fetch('http://localhost:5391/');break}catch{await new Promise(r=>setTimeout(r,300))}}
const b=await launchGpuBrowser();
for(const be of ['webgpu','webgl']) for(const q of ['','&wind=abc','&wind=12&dusk=0']){const p=await (await b.newContext({viewport:{width:390,height:844},hasTouch:true,isMobile:true})).newPage();p.on('console',m=>{if(['error','warning'].includes(m.type()))console.log(be,q,m.type(),m.text().slice(0,250))});p.on('pageerror',e=>console.log(be,q,'ERR',e.message.slice(0,250)));
 try{await p.goto('http://localhost:5391/features/ropes/index.html?tier=phone&still=1&backend='+be+q);await p.waitForFunction(()=>globalThis.__fresnel,null,{timeout:240000});
 console.log(be,q,'stats',JSON.stringify(await p.evaluate(()=>{const f=__fresnel;f.run(.1);const s=f.harbour.ropes;return {...f.stats(),nan:s.now.some(Number.isNaN),wind:f.harbour.wind,url:location.search,overflow:document.documentElement.scrollWidth-innerWidth}})));
 if(q.includes('12')) console.log(be,'after moving the slider away and back:',await p.evaluate(()=>{__fresnel.lab.set('wind',5);const a=location.search;__fresnel.lab.set('wind',12);const c=location.search;__fresnel.lab.set('wind',5);__fresnel.lab.resetDefaults();return [a,c,location.search,__fresnel.harbour.wind].join('  |  ')}));
 if(!q){console.log(be,'dispose',JSON.stringify(await p.evaluate(async()=>{const f=__fresnel,x=await import('/@fs'+'/home/runner/work/fresnel-engine/fresnel-engine/src/experimental/index.ts'),out=[];const m=()=>({...f.renderer.info.memory});out.push(m());for(let i=0;i<6;i++){const s=new x.RopeSim({capacity:8}),v=new x.RopeView(s);s.add({kind:'lights',from:{x:0,y:4,z:0},to:{x:5,y:4,z:0}});f.scene.add(v.object);v.update(.02,f.camera,800);f.renderer.render(f.scene,f.camera);if(!i)out.push(m());v.dispose();f.renderer.render(f.scene,f.camera);out.push(m());}return out})));
  console.log(be,'lost',await p.evaluate(async()=>{const r=__fresnel.renderer;if(r.backend.isWebGPUBackend)r.backend.device.destroy();else r.backend.gl.getExtension('WEBGL_lose_context').loseContext();await new Promise(s=>setTimeout(s,3000));return document.querySelector('#lab-loader')?.innerText??document.body.innerText.slice(0,300)}));}
 }catch(e){console.log(be,q,'FAIL',e.message.slice(0,400))}await p.context().close();}
await b.close();v.kill();process.exit(0);
J
node probe-tmp.mjs
