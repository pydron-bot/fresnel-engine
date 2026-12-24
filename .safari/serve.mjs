// serve.mjs <port> <dir|https://origin/path/> <logfile>: the game with a listener for errors put into its page, and /frame.html, which shows it lying down on an upright phone.
import http from 'node:http'; import fs from 'node:fs'; import path from 'node:path';
const [port, from, log] = process.argv.slice(2);
const types = { '.html':'text/html','.js':'text/javascript','.mjs':'text/javascript','.css':'text/css','.json':'application/json','.wasm':'application/wasm','.svg':'image/svg+xml','.woff2':'font/woff2','.webp':'image/webp','.png':'image/png','.jpg':'image/jpeg','.webmanifest':'application/manifest+json','.mp3':'audio/mpeg','.m4a':'audio/mp4','.glb':'model/gltf-binary' };
const spy = `<script>(()=>{let n=0;const say=(k,m)=>{if(n++<250)fetch('/log',{method:'POST',body:(performance.now()/1000).toFixed(1)+' '+k+' '+String(m).slice(0,1500)}).catch(()=>{})};
for(const k of ['error','warn','info'])  {const o=console[k];console[k]=(...a)=>{say(k,a.map(x=>x&&x.stack?x.message+' '+x.stack.slice(0,600):typeof x==='object'?JSON.stringify(x):x).join(' '));o.apply(console,a)}}
addEventListener('error',e=>say('pageerror',e.message+' '+(e.filename||'')+':'+e.lineno));addEventListener('unhandledrejection',e=>say('rejection',e.reason&&e.reason.stack||e.reason));
say('ua',navigator.userAgent+' gpu='+!!navigator.gpu+' '+innerWidth+'x'+innerHeight+' dpr '+devicePixelRatio);
if(navigator.gpu){const R=GPUAdapter.prototype.requestDevice;GPUAdapter.prototype.requestDevice=async function(d){const v=await R.call(this,d);const i=this.info||{};say('device',[i.vendor,i.architecture,i.device,i.description].join('|')+' tex '+v.limits.maxSampledTexturesPerShaderStage+' samp '+v.limits.maxSamplersPerShaderStage+' features '+[...v.features].join(','));v.addEventListener('uncapturederror',e=>say('GPUERROR',e.error.message));v.lost.then(l=>say('LOST',l.reason+' '+l.message));return v};
const M=GPUDevice.prototype.createShaderModule;GPUDevice.prototype.createShaderModule=function(d){const m=M.call(this,d);m.getCompilationInfo&&m.getCompilationInfo().then(c=>{for(const x of c.messages)if(x.type==='error')say('WGSL',(d.label||'')+' '+x.lineNum+':'+x.linePos+' '+x.message+' >> '+(d.code.split('\\n')[x.lineNum-1]||'').slice(0,300))});return m};}
setInterval(()=>{let t='';try{t=(document.body.innerText||'').replace(/\\s+/g,' ').slice(0,160)}catch{}say('state',t)},20000)})()</script>`;
http.createServer(async (q, r) => {
  const u = new URL(q.url, 'http://x');
  if (u.pathname === '/log') { let b=''; for await (const c of q) b+=c; fs.appendFileSync(log, b+'\n'); r.end(); return; }
  if (u.pathname === '/frame.html') { r.setHeader('content-type','text/html'); r.end(`<!doctype html><meta name=viewport content="width=device-width,initial-scale=1"><style>html,body{margin:0;height:100%;overflow:hidden;background:#400}iframe{border:0;position:fixed;left:0;top:0;width:100vh;height:100vw;transform-origin:0 0;transform:translateX(100vw) rotate(90deg)}</style><iframe src="/game/${u.search}" allow="fullscreen;gyroscope"></iframe>`); return; }
  let p = decodeURIComponent(u.pathname); if (p.startsWith('/game/')) p = p.slice(5); if (p.endsWith('/')) p += 'index.html';
  let body, code = 200;
  if (/^https?:/.test(from)) { const x = await fetch(from.replace(/\/$/,'')+p).catch(()=>null); if (!x||!x.ok) code = x?.status ?? 502; body = x ? Buffer.from(await x.arrayBuffer()) : Buffer.alloc(0); }
  else { const f = path.join(from, path.normalize(p)); if (f.startsWith(path.resolve(from)) && fs.existsSync(f) && fs.statSync(f).isFile()) body = fs.readFileSync(f); else { code = 404; body = Buffer.from('no'); } }
  if (p.endsWith('.html') && code === 200) body = Buffer.from(body.toString().replace(/<head[^>]*>/, (h) => h + spy));
  r.statusCode = code; r.setHeader('content-type', types[path.extname(p)] ?? 'application/octet-stream'); r.setHeader('cache-control','no-store'); r.setHeader('accept-ranges','none'); r.end(body);
}).listen(+port);
