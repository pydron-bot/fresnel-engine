D=$PWD; T=/tmp/probe; mkdir -p $T/new/planet
npx esbuild $D/examples/features/planet/main.ts --bundle --format=esm --target=es2022 --outfile=$T/new/planet/main.js --define:import.meta.env='{"DEV":false,"PROD":true,"BASE_URL":"./","VITE_APP_VERSION":"x"}' --alias:fresnel-engine/experimental=$D/src/experimental/index.ts --alias:fresnel-engine=$D/src/index.ts --minify --loader:.glsl=text --log-level=error
sed 's/main.ts/main.js/' $D/examples/features/planet/index.html > $T/new/planet/index.html; cp $D/examples/features/loader.css $T/new/
cat > $T/tour.mjs <<'EEE'
import { createServer } from 'node:http';
import { readFileSync, existsSync } from 'node:fs';
import { launchGpuBrowser } from '/home/runner/work/fresnel-engine/fresnel-engine/scripts/headless-gpu.mjs';
const [,, tier='high', backend='webgl', w='720', h='405'] = process.argv, here = new URL('.', import.meta.url).pathname;
const T={html:'text/html',js:'text/javascript',css:'text/css'};
const srv=createServer((q,s)=>{const p=here+'new'+decodeURIComponent(q.url.split('?')[0]);if(!existsSync(p)){s.writeHead(404);return s.end()}s.writeHead(200,{'content-type':T[p.split('.').pop()]??'application/octet-stream'});s.end(readFileSync(p))}).listen(0);
const b=await launchGpuBrowser(backend==='webgl'?'swiftshader':'vulkan'), pg=await b.newPage({viewport:{width:+w,height:+h}}), errs=[];
pg.on('console',m=>{if((m.type()==='error'||m.type()==='warning')&&!/ReadPixels/.test(m.text()))errs.push(m.text().slice(0,600))});pg.on('pageerror',e=>errs.push('PAGE '+e.message));
await pg.addInitScript(()=>{globalThis.made=0;const a=WebGL2RenderingContext.prototype,l=a.linkProgram;a.linkProgram=function(p){globalThis.made++;return l.call(this,p)};
 if(globalThis.GPUDevice)for(const k of ['createRenderPipeline','createRenderPipelineAsync']){const o=GPUDevice.prototype[k];GPUDevice.prototype[k]=function(...x){globalThis.made++;return o.apply(this,x)}}});
await pg.goto(`http://localhost:${srv.address().port}/planet/index.html?backend=${backend}&tier=${tier}`);
await pg.waitForFunction(()=>globalThis.__fresnel?.stats?.().frames>2,null,{timeout:600000}).catch(()=>console.log('NOT LOADED',errs.slice(0,5)));
await pg.evaluate(()=>globalThis.__fresnel.hold(true));
const first=await pg.evaluate(()=>globalThis.made);let draws=0,tris=0,squares=0,wait=0,holes=0,seen=0;const t0=Date.now();const budget=+(process.env.MINUTES??22)*60000;let t=0,last='';
for(let i=0;i<760&&Date.now()-t0<budget;i++){t+=0.1;const s=await pg.evaluate(()=>globalThis.__fresnel.go(0.1));draws=Math.max(draws,s.draws);tris=Math.max(tris,s.all);squares=Math.max(squares,s.squares);wait=Math.max(wait,s.waiting);last=JSON.stringify([Math.round(s.height),s.climb.toFixed(2)]);
 if(i%10===0){const r=await pg.evaluate(async(flip)=>{const F=globalThis.__fresnel,P=F.planet,g=P.target,W=g.width,H=g.height,px=await F.renderer.readRenderTargetPixelsAsync(g,0,0,W,H),h=v=>{const e=(v>>10)&31,m=v&1023;return e===0?m*2**-24:e===31?1e9:(1+m/1024)*2**(e-15)},v=P.view,A=v.ahead.value,X=v.right.value,O=v.over.value,u=v.up.value,dip=Math.acos(P.radius/(P.radius+v.altitude.value));let n=0,bad=0;
  for(let y=0;y<H;y++)for(let x=0;x<W;x++){const a=(x+.5)/W*2-1,b=(flip?-1:1)*((y+.5)/H*2-1),d=[A.x+X.x*a+O.x*b,A.y+X.y*a+O.y*b,A.z+X.z*a+O.z*b],o=y*(flip?Math.ceil(W/32)*128:W*4)+x*4;if(!(px[o]<31744&&px[o+1]<31744&&px[o+2]<31744))bad++;if(Math.asin((d[0]*u.x+d[1]*u.y+d[2]*u.z)/Math.hypot(...d))<-dip-.02&&h(px[o+3])>3e4)n++}return {n,bad}},backend!=='webgl');holes+=r.n;seen++;if(r.n||r.bad)console.log('t',t.toFixed(1),last,'sky pixels in the ground',r.n,'pixels that are no number',r.bad)}}
console.log(tier,backend,w+'x'+h,'tour seconds',t.toFixed(0),'ended at',last,'most: draws',draws,'triangles',tris,'squares',squares,'waiting',wait,'| programs or pipelines at load',first,'made in play',await pg.evaluate(()=>globalThis.made)-first,'| pictures checked',seen,'sky pixels',holes);
const m=await pg.evaluate(()=>{const F=globalThis.__fresnel,i=()=>({...F.renderer.info.memory});const a=i();F.planet.dispose();return [a,i()]});console.log('memory before and after dispose',JSON.stringify(m));
console.log('errors',errs.length,[...new Set(errs)].slice(0,6));await b.close();srv.close();process.exitCode=errs.length?1:0;
EEE
cat > $T/shot.mjs <<'EEE'
import { createServer } from 'node:http';
import { readFileSync, existsSync } from 'node:fs';
import { launchGpuBrowser } from '/home/runner/work/fresnel-engine/fresnel-engine/scripts/headless-gpu.mjs';
const [,, only='', backend='webgl', tier='high', w='720', h='405', tag=''] = process.argv, here = new URL('.', import.meta.url).pathname;
const T={html:'text/html',js:'text/javascript',css:'text/css'};
const srv=createServer((q,s)=>{const p=here+'new'+decodeURIComponent(q.url.split('?')[0]);if(!existsSync(p)){s.writeHead(404);return s.end()}s.writeHead(200,{'content-type':T[p.split('.').pop()]??'application/octet-stream'});s.end(readFileSync(p))}).listen(0);
const b=await launchGpuBrowser(backend==='webgl'?'swiftshader':'vulkan'), pg=await b.newPage({viewport:{width:+w,height:+h}}), errs=[];
pg.on('console',m=>{if((m.type()==='error'||m.type()==='warning')&&!/ReadPixels/.test(m.text()))errs.push(m.text().slice(0,600))});pg.on('pageerror',e=>errs.push('PAGE '+e.message));
await pg.goto(`http://localhost:${srv.address().port}/planet/index.html?backend=${backend}&tier=${tier}&auto=0`);
await pg.waitForFunction(()=>globalThis.__fresnel?.stats?.().frames>3,null,{timeout:600000}).catch(e=>console.log('NOT LOADED',errs.slice(0,5)));
const poses={isles500:{id:'isles',height:500,tilt:-8},isles3km:{id:'isles',height:3000,tilt:-20},beach100:{id:'beach',height:100,tilt:-6},beach:{id:'beach',tilt:0},desert:{id:'desert',tilt:-8},high3040:{lat:-3.75786,lon:-135.80209,heading:60,hour:15.5,tilt:-10},high2513:{lat:21.94399,lon:133.17373,heading:200,hour:15.5,tilt:-12},valley:{id:'valley'},city:{id:'city'},up88:{id:'city',height:88000,tilt:0},up91:{id:'city',height:91000,tilt:0},up91t50:{id:'city',height:91000,tilt:50},up20:{id:'city',height:20000,tilt:5},beachdusk:{id:'beach',hour:18.4,tilt:3,heading:98},clouds:{id:'beach',height:2600,hour:9,tilt:-3}};
await pg.addStyleTag({content:'.ui,.lab-panel,.panel{display:none!important}'});
for(const n of only.split(',')){const s=await pg.evaluate(p=>{const F=globalThis.__fresnel;F.pose(p);return F.go(0.001)},poses[n]);await pg.screenshot({path:here+n+tag+'.png'});
const r=await pg.evaluate(async(flip)=>{const F=globalThis.__fresnel,P=F.planet,t=P.target,W=t.width,H=t.height,px=await F.renderer.readRenderTargetPixelsAsync(t,0,0,W,H),h=v=>{const s=v>>15?-1:1,e=(v>>10)&31,m=v&1023;return e===0?s*m*2**-24:e===31?1e9:s*(1+m/1024)*2**(e-15)};
 const v=P.view,A=v.ahead.value,X=v.right.value,O=v.over.value,up=v.up.value,R=P.radius,c=R+v.altitude.value,dip=Math.acos(R/c),bins={};let holes=0;
 for(let y=0;y<H;y++)for(let x=0;x<W;x++){const gx=(x+.5)/W*2-1,gy=(flip?-1:1)*((y+.5)/H*2-1),d=[A.x+X.x*gx+O.x*gy,A.y+X.y*gx+O.y*gy,A.z+X.z*gx+O.z*gy],l=Math.hypot(...d),mu=(d[0]*up.x+d[1]*up.y+d[2]*up.z)/l,w=h(px[y*(flip?Math.ceil(W/32)*128:W*4)+x*4+3])*1000;
  if(w>3e7){if(Math.asin(mu)<-dip-.02)holes++;continue}if((x|y)&3)continue;
  const q=[up.x*c+d[0]/l*w,up.y*c+d[1]/l*w,up.z*c+d[2]/l*w],m=Math.hypot(...q),land=F.heightAt(q[0]/m,q[1]/m,q[2]/m);
  // height drawn against the height asked for, less what a distance of eleven bits can tell
  const k=(land<-5?'sea ':'land ')+(w<30?'<30m':w<900?'<900m':w<5000?'<5km':w<50000?'<50km':'far');(bins[k]??=[]).push(m-R-Math.max(0,land))}
 return {holes,...Object.fromEntries(Object.entries(bins).map(([k,a])=>{a.sort((x,y)=>x-y);const at=f=>+a[Math.floor(f*(a.length-1))].toFixed(2);return [k,[a.length,at(.1),at(.5),at(.9)]]}))}},backend!=='webgl');
console.log(n,JSON.stringify(r),'tris',s.triangles)}
console.log('errors',errs.length,[...new Set(errs)].slice(0,6));await b.close();srv.close();
EEE
node $T/tour.mjs phone webgl 720 405; a=$?; node $T/tour.mjs phone webgpu 390 700; b=$?; node $T/shot.mjs desert,high2513,high3040,isles500,isles3km,beach100,city,up88,up91,valley,beach webgl phone; exit $((a+b))
