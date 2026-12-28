cat > probe-tmp.mjs <<'J'
import { launchGpuBrowser } from './scripts/headless-gpu.mjs';
import { spawn } from 'node:child_process';
const v=spawn('node',['node_modules/vite/bin/vite.js','--port','5391','--strictPort'],{stdio:'ignore'});
for(let i=0;i<100;i++){try{await fetch('http://localhost:5391/');break}catch{await new Promise(r=>setTimeout(r,300))}}
const b=await launchGpuBrowser();let bad=0;const check=(ok,...m)=>{console.log(ok?'ok  ':'BAD ',...m);if(!ok)bad++};
const open=async(url,w=390,h=844)=>{const p=await (await b.newContext({viewport:{width:w,height:h},hasTouch:true,isMobile:true})).newPage();p.on('response',r=>{if(r.status()>=400)console.log('   ',r.status(),r.url())});p.on('pageerror',e=>check(false,'page error',e.message.slice(0,250)));p.on('console',m=>{if(m.type()==='error'&&!/404/.test(m.text()))console.log('    console',m.text().slice(0,250))});await p.goto('http://localhost:5391/features/'+url);await p.waitForFunction(()=>globalThis.__fresnel,null,{timeout:240000});return p};
for(const be of ['webgpu','webgl']) try{
 let p=await open('ropes/index.html?tier=phone&still=1&wind=abc&backend='+be);
 let o=await p.evaluate(()=>{__fresnel.run(1);return {ok:__fresnel.harbour.ropes.now.every(Number.isFinite),wind:__fresnel.harbour.wind}});check(o.ok&&o.wind===3,be,'?wind=abc',JSON.stringify(o));await p.context().close();
 p=await open('ropes/index.html?tier=phone&still=1&wind=12&dusk=0&backend='+be);
 o=await p.evaluate(()=>{const f=__fresnel,r=[f.harbour.wind];f.lab.set('wind',5);f.lab.set('wind',12);r.push(location.search);f.lab.resetDefaults();r.push(location.search,f.harbour.wind,f.lab.get('dusk'));return r});check(o[0]===12&&/wind=12/.test(o[1])&&!/wind/.test(o[2])&&o[3]===3&&o[4]===1,be,'sliders',JSON.stringify(o));
 o=await p.evaluate(async()=>{const f=__fresnel,x=await import('/@fs'+'/home/runner/work/fresnel-engine/fresnel-engine/src/experimental/index.ts'),out=[];const m=()=>JSON.stringify({...f.renderer.info.memory});for(let i=0;i<5;i++){const s=new x.RopeSim({capacity:8}),v=new x.RopeView(s);s.add({kind:'lights',from:{x:0,y:4,z:0},to:{x:5,y:4,z:0}});f.scene.add(v.object);v.update(.02,f.camera,800);f.renderer.render(f.scene,f.camera);v.dispose();f.renderer.render(f.scene,f.camera);out.push(m());}return out});check(new Set(o.slice(1)).size===1,be,'dispose',o[4]);await p.context().close();
 for(const [w,h] of [[390,844],[852,393]]){
  p=await open('ropes/index.html?tier=phone&backend='+be,w,h);const c=await p.context().newCDPSession(p);const cam=()=>p.evaluate(()=>{const f=__fresnel;return [...f.camera.position.toArray(),f.stats().frames,document.documentElement.scrollWidth-innerWidth,document.documentElement.scrollHeight-innerHeight,scrollY]});
  const T=(type,pts)=>c.send('Input.dispatchTouchEvent',{type,touchPoints:pts.map(([x,y],id)=>({x,y,id}))}),wait=(ms)=>p.waitForTimeout(ms);
  await wait(1500);const a=await cam();const m=[w/2,h*.6];await T('touchStart',[m]);for(let i=1;i<=8;i++)await T('touchMove',[[m[0]-i*12,m[1]+i*4]]);await T('touchEnd',[]);await wait(1500);const q=await cam();
  check(Math.hypot(a[0]-q[0],a[2]-q[2])>1&&q[3]>a[3],be,w+'x'+h,'one finger turns the view, frames',a[3],q[3]);check(q[4]<=0&&q[5]<=0&&q[6]===0,be,w+'x'+h,'nothing scrolls',q.slice(4).join());
  await T('touchStart',[[m[0]-20,m[1]],[m[0]+20,m[1]]]);for(let i=1;i<=8;i++)await T('touchMove',[[m[0]-20-i*8,m[1]],[m[0]+20+i*8,m[1]]]);await T('touchEnd',[]);await wait(1500);const z=await cam();
  check(z[1]<q[1]-.3,be,w+'x'+h,'two fingers come closer',q[1].toFixed(2),z[1].toFixed(2));
  await p.setViewportSize({width:h,height:w});await wait(1200);const t=await p.evaluate(()=>{const e=document.querySelector('canvas').getBoundingClientRect();return [e.width-innerWidth,e.height-innerHeight,__fresnel.camera.aspect-innerWidth/innerHeight]});check(t.every(x=>Math.abs(x)<1),be,'turned over',t.join());await p.context().close();}
 for(const page of ['ropes','faces']){p=await open(page+'/index.html?tier=phone&backend='+be);await p.waitForTimeout(500);
  console.log('     ',be,page,'after a lost device:',JSON.stringify(await p.evaluate(async()=>{const r=__fresnel.renderer;if(!r)return 'no renderer given';const n=()=>__fresnel.stats().frames;if(r.backend.isWebGPUBackend)r.backend.device.destroy();else r.backend.gl.getExtension('WEBGL_lose_context').loseContext();await new Promise(s=>setTimeout(s,3000));const a=n();await new Promise(s=>setTimeout(s,1500));return {framesGoOn:n()-a,text:(document.querySelector('.ll-error')??document.querySelector('[role=alert]'))?.innerText??null,last:document.body.lastElementChild?.innerText?.slice(0,160)}})));await p.context().close();}
}catch(e){check(false,be,e.message.slice(0,400))}
await b.close();v.kill();console.log(bad,'bad');process.exit(bad?1:0);
J
node probe-tmp.mjs
