W=0004c0ad5d5f5bec37c8b67cecbf148ad9120098
git fetch -q --deepen=30; git checkout -q $W -- src
D=$PWD; T=/tmp/probe; mkdir -p $T/new/planet
npx esbuild $D/examples/features/planet/main.ts --bundle --format=esm --target=es2022 --outfile=$T/new/planet/main.js --define:import.meta.env='{"DEV":false,"PROD":true,"BASE_URL":"./","VITE_APP_VERSION":"x"}' --alias:fresnel-engine/experimental=$D/src/experimental/index.ts --alias:fresnel-engine=$D/src/index.ts --minify --loader:.glsl=text --log-level=error
sed 's/main.ts/main.js/' $D/examples/features/planet/index.html > $T/new/planet/index.html; cp $D/examples/features/loader.css $T/new/
cat > $T/nan.mjs <<'EEE'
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
const r=await pg.evaluate(async()=>{const F=globalThis.__fresnel,out=[];F.pose({id:'beach',climb:1});for(const k of [0,1]){F.go(0.1);const t=F.planet.target,W=t.width,H=t.height,px=await F.renderer.readRenderTargetPixelsAsync(t,0,0,W,H),P=F.planet;const kinds={},ex=[];for(let i=0;i<W*H;i++)for(let c=0;c<3;c++){const v=px[i*4+c],e=(v>>10)&31,m=v&1023,k=e===31?(m?'nan':'inf'):v>>15?(e?'neg':'negsmall'):null;if(k){kinds[k]=(kinds[k]??0)+1;if(ex.length<12&&c===0)ex.push([i%W,(i/W)|0,k,[...px.slice(i*4,i*4+4)].map(v=>v.toString(16)).join(' ')])}}out.push(kinds,ex)}return out});console.log(JSON.stringify(r));await pg.screenshot({path:here+'ball.png'});
console.log('errors',errs.length,[...new Set(errs)].slice(0,6));await b.close();srv.close();
EEE
node $T/nan.mjs x
