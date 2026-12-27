import { createServer } from 'node:http'; import { readFileSync } from 'node:fs'; import { execSync } from 'node:child_process'; import { inflateSync } from 'node:zlib';
const W=process.cwd();
const { launchGpuBrowser } = await import(W+'/scripts/headless-gpu.mjs');
execSync(`mkdir -p /tmp/liqsite && npx esbuild examples/features/liquids/main.ts --bundle --format=esm --outfile=/tmp/liqsite/main.js --log-level=error '--define:import.meta.env.BASE_URL="/"'`);
const html=readFileSync('examples/features/liquids/index.html','utf8').replace('./main.ts','./main.js');
const srv=createServer((q,r)=>{const js=q.url.endsWith('.js');r.setHeader('content-type',js?'text/javascript':'text/html');r.end(js?readFileSync('/tmp/liqsite/main.js'):html)}).listen(0);
const url=(q)=>`http://localhost:${srv.address().port}/?${q}`;
let bad=0; const ok=(c,m,x='')=>{console.log((c?'ok   ':'FAIL ')+m,x);if(!c)bad++};
/** Mean brightness and number of colours of the middle of the page, out of a PNG. */
async function look(p){ const w=p.viewportSize(); const b=await p.screenshot({clip:{x:w.width*.2,y:w.height*.3,width:120,height:120},timeout:120000});
  let i=8,d=[],W0,H0,ct; while(i<b.length){const n=b.readUInt32BE(i),t=b.toString('latin1',i+4,i+8);if(t==='IHDR'){W0=b.readUInt32BE(i+8);H0=b.readUInt32BE(i+12);ct=b[i+17]}if(t==='IDAT')d.push(b.subarray(i+8,i+8+n));i+=12+n}
  const raw=inflateSync(Buffer.concat(d)),c=ct===6?4:3,st=W0*c;let prev=Buffer.alloc(st),sum=0;const set=new Set();
  for(let y=0;y<H0;y++){const f=raw[y*(st+1)],l=Buffer.from(raw.subarray(y*(st+1)+1,(y+1)*(st+1)));for(let x=0;x<st;x++){const a=x>=c?l[x-c]:0,u=prev[x],q=x>=c?prev[x-c]:0;let v=0;if(f===1)v=a;else if(f===2)v=u;else if(f===3)v=(a+u)>>1;else if(f===4){const e=a+u-q,pa=Math.abs(e-a),pb=Math.abs(e-u),pc=Math.abs(e-q);v=pa<=pb&&pa<=pc?a:pb<=pc?u:q}l[x]=(l[x]+v)&255}
    for(let x=0;x<st;x+=c){sum+=l[x]+l[x+1]+l[x+2];set.add((l[x]>>3)<<10|(l[x+1]>>3)<<5|l[x+2]>>3)}prev=l}
  return {mean:Math.round(sum/(W0*H0*3)),colours:set.size}; }
const frames=(p,n,ms=200000)=>p.waitForFunction((n)=>(globalThis.__fresnel?.stats().frames??0)>=n,n,{timeout:ms,polling:200}).then(()=>true,()=>false);
async function open(q,{size=[390,844],touch=true,init,arg}={}){ const b=await launchGpuBrowser('vulkan'); const c=await b.newContext({viewport:{width:size[0],height:size[1]},hasTouch:touch,isMobile:touch}); const p=await c.newPage(); p.log=[];
  p.on('pageerror',e=>p.log.push('pageerror '+e.message)); p.on('console',m=>{if(['error','warning'].includes(m.type())&&!/ReadPixels|404|fallback to software/.test(m.text()))p.log.push(m.text().slice(0,300))});
  if(init) await p.addInitScript(init,arg); await p.goto(url(q)); return {b,p}; }
/** Lets a test end the device as a driver reset would. */
const losable=()=>{ const A=GPUAdapter.prototype,rq=A.requestDevice; A.requestDevice=async function(...a){const d=await rq.apply(this,a);let lose;const l=new Promise(r=>lose=r);Object.defineProperty(d,'lost',{value:l});globalThis.loseDevice=()=>{d.destroy();lose({reason:'unknown'})};globalThis.devices=(globalThis.devices??0)+1;return d}; };
const st=(p)=>p.evaluate(()=>globalThis.__fresnel.stats());
const part=process.argv[2];
if(part==='gpu'){
  let {b,p}=await open('tier=low&mat=sand&drop=crate',{size:[390,600],init:losable});
  ok(await frames(p,3),'WebGPU draws'); console.log(await st(p), await look(p));
  await p.evaluate(()=>{loseDevice()});
  ok(await p.waitForFunction(()=>devices===2&&document.getElementById('lost').hidden,null,{timeout:60000}).then(()=>1,()=>0),'a lost device is replaced and the notice goes');
  const f=(await st(p)).frames; ok(await frames(p,f+3),'it draws again');
  let s=await st(p); ok(s.material==='sand'&&s.floaters===1&&s.backend==='webgpu','with its sand and its crate',JSON.stringify(s)); let l=await look(p); ok(l.mean>30&&l.colours>40,'and not black',JSON.stringify(l));
  // now it stays away
  await p.evaluate(()=>{GPU.prototype.requestAdapter=async()=>null; loseDevice()});
  ok(await p.waitForFunction(()=>document.getElementById('lost').textContent.includes('reset')&&!document.getElementById('lost').hidden,null,{timeout:20000}).then(()=>1,()=>0),'a device that stays away is announced');
  ok(await p.waitForFunction(()=>__fresnel.stats().backend==='webgl2-cpu'&&__fresnel.stats().frames>5&&document.getElementById('lost').hidden,null,{timeout:60000}).then(()=>1,()=>0),'then WebGL 2 takes over'); s=await st(p); l=await look(p); ok(s.material==='sand'&&l.mean>30&&l.colours>40,'with sand, not black',JSON.stringify([s,l]));
  ok(!p.log.some(x=>x.startsWith('pageerror')),'no page errors',p.log.join(' / ')); await b.close();
  ({b,p}=await open('tier=low',{size:[390,600],init:()=>{GPUCanvasContext.prototype.configure=()=>{throw new Error('no')}}}));
  ok(await frames(p,5),'a WebGPU canvas that fails gives WebGL 2'); ok((await st(p)).backend==='webgl2-cpu','really',(await p.textContent('#note'))); l=await look(p); ok(l.mean>30&&l.colours>40,'not black',JSON.stringify(l)); await b.close();
}
if(part==='gl'){
  let {b,p}=await open('tier=phone&backend=webgl');
  ok(await frames(p,30),'WebGL 2 draws'); let l=await look(p); ok(l.mean>30&&l.colours>40,'not black',JSON.stringify(l)); ok(/without WebGPU/.test(await p.textContent('#note')),'and says what is different',await p.textContent('#note'));
  await p.evaluate(()=>{const g=document.getElementById('c').getContext('webgl2');globalThis.x=g.getExtension('WEBGL_lose_context');x.loseContext()});
  await p.waitForTimeout(500); ok(await p.isVisible('#lost'),'a lost context is announced');
  await p.evaluate(()=>x.restoreContext()); await p.waitForTimeout(500); ok(!(await p.isVisible('#lost')),'and comes back');
  const f=(await st(p)).frames; await frames(p,f+10); l=await look(p); ok(l.mean>30&&l.colours>40,'with the picture',JSON.stringify(l));
  ok(await p.evaluate(()=>document.getElementById('c').getContext('webgl2').getError())===0,'without GL errors');
  // buttons
  for(const size of [[390,844],[852,393],[667,375],[568,320],[320,568]]){ await p.setViewportSize({width:size[0],height:size[1]}); await p.waitForTimeout(300);
    const r=await p.evaluate(()=>{const v=[...document.querySelectorAll('#controls button,#controls input')].filter(e=>e.offsetParent).map(e=>[e.id||e.dataset.mat,e.getBoundingClientRect()]);return {small:v.filter(([,r])=>r.height<44||r.width<44).map(([n,r])=>n+' '+r.width+'x'+r.height),out:v.filter(([,r])=>r.left<0||r.top<0||r.right>innerWidth||r.bottom>innerHeight).map(x=>x[0]),canvas:[c.width,c.height],over:(()=>{const a=document.querySelector('.card').getBoundingClientRect(),b=document.querySelector('.bar').getBoundingClientRect();return a.right>b.left&&a.bottom>b.top&&a.left<b.right&&a.top<b.bottom})()}});
    ok(!r.small.length&&!r.out.length&&!r.over,'buttons at '+size.join('x'),JSON.stringify(r)); 
    // the tank's corners against the panels
    const t=await p.evaluate(()=>{const e=__liquids.engine(),card=document.querySelector('.card').getBoundingClientRect(),bar=document.querySelector('.bar').getBoundingClientRect(),vp=e.vp,bad=[];for(const x of[-.8,.8])for(const y of[0,.95])for(const z of[-.5,.5]){const q=[0,1,3].map(r=>vp[r]*x+vp[4+r]*y+vp[8+r]*z+vp[12+r]),X=(q[0]/q[2]+1)/2*innerWidth,Y=(1-q[1]/q[2])/2*innerHeight;for(const r of[card,bar])if(X>r.left&&X<r.right&&Y>r.top&&Y<r.bottom)bad.push([Math.round(X),Math.round(Y)]);if(X<0||Y<0||X>innerWidth||Y>innerHeight)bad.push(['out',X,Y])}return bad});
    ok(!t.length,'  no panel over the tank',JSON.stringify(t)); }
  // fingers
  await p.setViewportSize({width:390,height:844}); await p.evaluate(()=>__liquids.reset('still')); const c=await p.context().newCDPSession(p); const T=(type,pts)=>c.send('Input.dispatchTouchEvent',{type,touchPoints:pts.map(([x,y,id])=>({x,y,id}))});
  await T('touchStart',[[150,420,0]]); let e={v:0}; for(let i=1;i<=40&&!(e.v>.05);i++){await T('touchMove',[[150+i*4,420,0]]);await p.waitForTimeout(40);e=await p.evaluate(()=>({a:__liquids.engine().stirActive,v:__liquids.engine().solver.stirVx}))} ok(e.a&&e.v>.05,'a finger stirs',JSON.stringify(e));
  await p.waitForTimeout(900); e=await p.evaluate(()=>({a:__liquids.engine().stirActive,v:__liquids.engine().solver.stirVx})); ok(e.a&&Math.abs(e.v)<.02,'a resting finger holds still',JSON.stringify(e));
  await T('touchEnd',[]); await p.waitForTimeout(200); ok(!(await p.evaluate(()=>__liquids.engine().stirActive)),'and stops'); ok((await st(p)).floaters===0,'no duck after stirring');
  const d0=await p.evaluate(()=>[__liquids.engine().camDist,__liquids.engine().camYaw]);
  await T('touchStart',[[150,400,0],[250,400,1]]); for(let i=1;i<=6;i++)await T('touchMove',[[150-i*5,400,0],[250+i*15,400,1]]); await T('touchEnd',[[340,400,1]]); await T('touchMove',[[300,440,1]]); await T('touchEnd',[]); await p.waitForTimeout(200);
  const d1=await p.evaluate(()=>[__liquids.engine().camDist,__liquids.engine().camYaw]); ok(d1[0]<d0[0]&&d1[1]!==d0[1]&&(await st(p)).floaters===0,'two fingers zoom and turn',JSON.stringify([d0,d1]));
  await p.touchscreen.tap(200,420); await p.waitForTimeout(200); ok((await st(p)).floaters===1,'a tap drops a duck');
  await p.evaluate(()=>document.getElementById('phoneTilt').click()); await p.waitForTimeout(100); const lean=(b,g)=>p.evaluate(([b,g])=>{dispatchEvent(new DeviceOrientationEvent('deviceorientation',{alpha:0,beta:b,gamma:g}));return [__liquids.engine().tiltX,__liquids.engine().tiltZ]},[b,g]);
  const t0=await lean(40,0),t1=await lean(40,20); ok(Math.abs(t0[0])<1e-6&&t1[0]>.2,'the phone tilts the tank',JSON.stringify([t0,t1]));
  ok(!p.log.some(x=>x.startsWith('pageerror')),'no page errors',p.log.join(' / ')); await b.close();
  ({b,p}=await open('tier=phone&backend=webgl',{init:()=>{const g=WebGL2RenderingContext.prototype.getExtension;WebGL2RenderingContext.prototype.getExtension=function(n){return /color_buffer/.test(n)?null:g.call(this,n)}}}));
  ok(await frames(p,20),'without float targets'); l=await look(p); ok(l.mean>20&&l.colours>20,'not black',JSON.stringify(l)); await b.close();
  ({b,p}=await open('tier=phone',{init:()=>{HTMLCanvasElement.prototype.getContext=()=>null}}));
  ok(await p.waitForSelector('#lost:not([hidden])',{timeout:60000}).then(()=>1,()=>0),'without any 3D it says so',await p.textContent('#lostText')); ok(!p.log.some(x=>x.startsWith('pageerror')),'no page errors',p.log.join(' / ')); await b.close();
}
if(part==='solver'){
  const mats=process.argv[3].split(',');
  const {b,p}=await open('tier=low&mat='+mats[0],{size:[300,300],touch:false,init:()=>{const D=GPUDevice.prototype,cb=D.createBuffer;globalThis.bufs=[];D.createBuffer=function(d){if(d.usage&GPUBufferUsage.STORAGE)d={...d,usage:d.usage|GPUBufferUsage.COPY_SRC};const x=cb.call(this,d);if(d.usage&GPUBufferUsage.STORAGE)bufs.push(x);globalThis.dev=this;return x}}});
  ok(await frames(p,1),'runs');
  for(const m of mats) for(const [name,ticks,wild] of [['wild',500,true],['at rest',900,false]]){
    const r=await p.evaluate(async([m,ticks,wild])=>{const e=__liquids.engine();e.ready=false;const n=e.budget.gpuParticles;const q=(f)=>f(); if(wild){e.setMaterial(m);for(const k of['ball','duck','crate'])e.dropFloater(k,Math.random()*.4,.8,0)}
      const T0=performance.now(); let t=wild?0:20; for(let i=0;i<ticks;i++){t+=1/60; if(wild){e.tiltX=.55*Math.sin(i/25);e.tiltZ=.5*Math.cos(i/31);e.stirActive=i%100<60;e.stirPos=[.5*Math.sin(i/9),.2,0];e.stirVel=[3*Math.cos(i/9),1,0];if(i%50===0)e.addWave()}else{e.tiltX=e.tiltZ=0;e.stirActive=false} e.tick(t); if(i%10===9)await dev.queue.onSubmittedWorkDone()}
      const read=async(buf,size)=>{const s=dev.createBuffer({size,usage:GPUBufferUsage.MAP_READ|GPUBufferUsage.COPY_DST}),c=dev.createCommandEncoder();c.copyBufferToBuffer(buf,0,s,0,size);dev.queue.submit([c.finish()]);await s.mapAsync(1);return new Float32Array(s.getMappedRange())};
      const P=await read(bufs[0],n*16),V=await read(bufs[1],n*16);let out=0,nan=0,top=0,mean=0,h=0;for(let i=0;i<n;i++){const [x,y,z]=P.subarray(i*4,i*4+3),v=Math.hypot(V[i*4],V[i*4+1],V[i*4+2]);if(!Number.isFinite(x+y+z+v))nan++;else{if(Math.abs(x)>.8||y<0||y>.95||Math.abs(z)>.5)out++;top=Math.max(top,v);mean+=v/n;h+=y/n}}
      return {out,nan,top:+top.toFixed(3),mean:+mean.toFixed(3),height:+h.toFixed(3),floaters:e.floaters.map(f=>[f.kind,+f.x.toFixed(2),+f.y.toFixed(2),+f.z.toFixed(2),+Math.hypot(f.vx,f.vy,f.vz).toFixed(2)]),ms:Math.round((performance.now()-T0)/ticks)}},[m,ticks,wild]);
    ok(!r.out&&!r.nan&&(wild||r.mean<.15),m+' '+name,JSON.stringify(r)); }
  ok(!p.log.length,'no faults',p.log.join(' / ')); await b.close();
}
if(part==='rest'){
  const {b,p}=await open('tier='+(process.argv[4]??'low')+'&mat=water',{size:[300,300],touch:false,init:()=>{const r=GPUAdapter.prototype.requestDevice;GPUAdapter.prototype.requestDevice=async function(...a){return globalThis.dev=await r.apply(this,a)}}});
  ok(await frames(p,1),'runs');
  for(const m of process.argv[3].split(',')) for(const lag of [1,2,4,10]){
    const r=await p.evaluate(async([m,lag])=>{const e=__liquids.engine();e.ready=false;e.setMaterial(m);e.floaters.length=0;e.dropFloater('ball',-.4,.7,0);e.dropFloater('duck',0,.7,.1);e.dropFloater('crate',.4,.7,0);
      const max=[[0,0],[0,0],[0,0]],lo=[9,9,9];for(let i=0;i<1500;i++){e.tick(i/60);if(i%lag===lag-1){await dev.queue.onSubmittedWorkDone();await new Promise(r=>setTimeout(r))}if(i>=1200)e.floaters.forEach((f,j)=>{max[j][0]=Math.max(max[j][0],f.y);lo[j]=Math.min(lo[j],f.y);max[j][1]=Math.max(max[j][1],Math.hypot(f.vx,f.vy,f.vz))})}
      return e.floaters.map((f,j)=>`${f.kind} y ${lo[j].toFixed(2)}..${max[j][0].toFixed(2)} v ${max[j][1].toFixed(2)}`)},[m,lag]);
    console.log(m,'lag',lag,r.join(' | ')); }
  await b.close();
}
srv.close(); console.log(bad?bad+' failed':'all ok'); process.exit(bad?1:0);
