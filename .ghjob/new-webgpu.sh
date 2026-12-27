set -e
D=$PWD; T=/tmp/probe; mkdir -p $T/new/planet; SRC=$D
if [ new = old ]; then git fetch -q --depth 1 origin ef2704a5 2>/dev/null || git fetch -q origin main; git worktree add -q $T/src ef2704a5 2>/dev/null || (git fetch -q --unshallow origin; git worktree add -q $T/src ef2704a5); ln -s $D/node_modules $T/src/node_modules; SRC=$T/src; fi
npx esbuild $SRC/examples/features/planet/main.ts --bundle --format=esm --target=es2022 --outfile=$T/new/planet/main.js --define:import.meta.env='{"DEV":false,"PROD":true,"BASE_URL":"./","VITE_APP_VERSION":"x"}' --alias:fresnel-engine/experimental=$SRC/src/experimental/index.ts --alias:fresnel-engine=$SRC/src/index.ts --minify-syntax --loader:.glsl=text --log-level=error
sed 's/main.ts/main.js/' $SRC/examples/features/planet/index.html > $T/new/planet/index.html; cp $SRC/examples/features/loader.css $T/new/
cat > $T/shot.mjs <<'EEE'
import { createServer } from 'node:http';
import { readFileSync, existsSync } from 'node:fs';
import { launchGpuBrowser } from 'HEADLESS';
const [,, ver, backend='webgl', only=''] = process.argv, here = new URL('.', import.meta.url).pathname;
const T={html:'text/html',js:'text/javascript',css:'text/css'};
const srv=createServer((q,s)=>{const p=here+ver+decodeURIComponent(q.url.split('?')[0]);if(!existsSync(p)){s.writeHead(404);return s.end()}s.writeHead(200,{'content-type':T[p.split('.').pop()]??'application/octet-stream'});s.end(readFileSync(p))}).listen(0);
const port=srv.address().port, b=await launchGpuBrowser(backend==='webgl'?'swiftshader':'vulkan');
const pg=await b.newPage({viewport:{width:720,height:405}});const errs=[];pg.on('console',m=>{if(m.type()==='error'||m.type()==='warning')errs.push(m.text().slice(0,200))});pg.on('pageerror',e=>errs.push('PAGE '+e.message));
const t0=Date.now();
await pg.goto(`http://localhost:${port}/planet/index.html?backend=${backend}&tier=high&auto=0`);
await pg.waitForFunction(()=>globalThis.__fresnel?.stats&&document.querySelector('#lab-loader')===null||globalThis.__fresnel?.stats()?.frames>3,null,{timeout:400000});
console.log(ver,backend,'loaded',((Date.now()-t0)/1000).toFixed(0)+'s');
await pg.evaluate(()=>{const F=globalThis.__fresnel;F.hold(true);document.querySelectorAll('.ui,.lab-panel,.panel').forEach(e=>e.style.display='none');
globalThis.probe=async()=>{const P=F.planet,r=F.renderer,t=P.target,W=t.width,H=t.height,px=await r.readRenderTargetPixelsAsync(t,0,0,W,H);
 const h=v=>{const s=v>>15?-1:1,e=(v>>10)&31,m=v&1023;return e===0?s*m*2**-24:e===31?1e9:s*(1+m/1024)*2**(e-15)};
 const v=P.view,A=v.ahead.value,Ri=v.right.value,O=v.over.value,up=v.up.value,R=P.radius,alt=v.altitude.value,c=R+alt;const dip=Math.acos(R/(R+alt));
 let holes=0,below=0;const sea={};const step=3;
 for(let y=0;y<H;y+=1)for(let x=0;x<W;x+=1){const gx=(x+.5)/W*2-1,gy=(globalThis.flip?-1:1)*((y+.5)/H*2-1);const d=[A.x+Ri.x*gx+O.x*gy,A.y+Ri.y*gx+O.y*gy,A.z+Ri.z*gx+O.z*gy],l=Math.hypot(...d);const mu=(d[0]*up.x+d[1]*up.y+d[2]*up.z)/l;
  if(Math.asin(mu)>-dip-0.02)continue;const w=h(px[(y*W+x)*4+3])*1000;below++;if(w>3e7){holes++;continue}
  if(x%step||y%step)continue;const b=mu*c,D=b*b-(c*c-R*R);if(D<0)continue;const t0=-b-Math.sqrt(D),q=[up.x*c+d[0]/l*t0,up.y*c+d[1]/l*t0,up.z*c+d[2]/l*t0],m=Math.hypot(...q);const hh=F.heightAt({x:q[0]/m,y:q[1]/m,z:q[2]/m});if(hh>-30)continue;
  const k=t0<800?'<800m':t0<1500?'<1.5km':t0<5000?'<5km':t0<20000?'<20km':'far';(sea[k]??=[]).push([w-t0,(w-t0)*-mu,hh])}
 const med=a=>{a.sort((x,y)=>x-y);return a.length?+a[a.length>>1].toFixed(1):null};
 return {below,holes,sea:Object.fromEntries(Object.entries(sea).map(([k,a])=>[k,{n:a.length,medianMetresTooFar:med(a.map(x=>x[0])),drawnBelowSeaLevel:med(a.map(x=>x[1])),seabedThere:med(a.map(x=>x[2]))}])),pictures:P.stats}};
 globalThis.keep=()=>{F.renderer.domElement.toBlob};
});
if(backend==='webgpu')await pg.evaluate(()=>{globalThis.flip=true});
const poses=[
 ['isles500',{id:'isles',height:500,tilt:-8}],['isles3km',{id:'isles',height:3000,tilt:-20}],['beach100',{id:'beach',height:100,tilt:-6}],
 ['desert',{id:'desert',tilt:-8}],['high3040',{lat:-3.75786,lon:-135.80209,heading:60,hour:15.5,tilt:-10}],['high2513',{lat:21.94399,lon:133.17373,heading:200,hour:15.5,tilt:-12}],['valley',{id:'valley'}]];
for(const [n,p] of poses){if(only&&!only.split(',').includes(n))continue;await pg.evaluate(p=>{globalThis.__fresnel.pose(p)},p);const r=await pg.evaluate(()=>globalThis.probe());await pg.evaluate(()=>globalThis.__fresnel.go(0.001));await pg.screenshot({path:here+`${ver}-${backend}-${n}.png`});console.log(n,JSON.stringify(r));}
if(!only||only.includes('twilight')){
 for(const [n,p] of [['tw2m',{id:'city',tilt:25}],['tw60km',{id:'city',height:60000,tilt:50}],['tw88km',{id:'city',height:88000,tilt:50}],['tw91km',{id:'city',height:91000,tilt:50}],['beach2m',{id:'beach',tilt:25}],['beach80km',{id:'beach',height:80000,tilt:50}]]){
  const r=await pg.evaluate(async p=>{const F=globalThis.__fresnel;F.pose(p);const P=F.planet,t=P.target,W=t.width,H=t.height,px=await F.renderer.readRenderTargetPixelsAsync(t,0,0,W,H),h=v=>{const s=v>>15?-1:1,e=(v>>10)&31,m=v&1023;return e===0?s*m*2**-24:e===31?1e9:s*(1+m/1024)*2**(e-15)};const x=P.view.exposure.value;let n=0;const c=[[],[],[]];for(let i=0;i<W*H;i+=7)if(h(px[i*4+3])>3e4){n++;for(let k=0;k<3;k++)c[k].push(h(px[i*4+k])*x)}return {altitudeKm:P.view.alt.value,sunUp:+P.view.sun.value.dot(P.view.up.value).toFixed(3),skyPixels:n,medianSkyShown:c.map(a=>{a.sort((q,w)=>q-w);return +(a[a.length>>1]??0).toFixed(4)})}},p);
  await pg.evaluate(()=>globalThis.__fresnel.go(0.001));await pg.screenshot({path:here+`${ver}-${backend}-${n}.png`});console.log(n,JSON.stringify(r));}
}
if(!only||only.includes('jump')){
 // a jump to other ground, frame by frame, then a fast walk with only the usual few pictures a frame
 await pg.evaluate(()=>{const F=globalThis.__fresnel;F.pose({id:'desert'});const j=F.journey;j.stand({lat:-61.17314,lon:142.38844,heading:280},j.climbTo(400));j.tilt=-12});
 for(let i=0;i<24;i++){const s=await pg.evaluate(()=>{const s=globalThis.__fresnel.go(1/30);return globalThis.probe().then(r=>({holes:r.holes,below:r.below,waiting:s.waiting,squares:s.squares}))});if(i<4||i%4===0)console.log('jump frame',i,JSON.stringify(s));if([0,2,8].includes(i))await pg.screenshot({path:here+`${ver}-${backend}-jump${i}.png`});}
 let tot=0,worst=0;for(let i=0;i<40;i++){const s=await pg.evaluate(()=>{const F=globalThis.__fresnel;F.journey.turn(0.06);F.journey.move(300/F.planet.radius,0);F.go(1/30);return globalThis.probe().then(r=>r.holes)});tot+=s;worst=Math.max(worst,s)}console.log('flying at 400 m, 40 frames: holes',tot,'worst frame',worst);
 await pg.screenshot({path:here+`${ver}-${backend}-fly.png`});
}
console.log('errors',errs.length,[...new Set(errs)].slice(0,5));await b.close();srv.close();
EEE
sed -i "s#HEADLESS#$D/scripts/headless-gpu.mjs#" $T/shot.mjs
ln -sfn $D/node_modules $T/node_modules
timeout 1500 node $T/shot.mjs new webgpu
