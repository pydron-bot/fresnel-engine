// serve.mjs <port> <dir|https://origin/path/> <logfile>: the game with a listener for errors put into its page, and /frame.html, which shows it lying down on an upright phone.
import http from 'node:http'; import fs from 'node:fs'; import path from 'node:path';
const [port, from, log] = process.argv.slice(2);
const types = { '.html':'text/html','.js':'text/javascript','.mjs':'text/javascript','.css':'text/css','.json':'application/json','.wasm':'application/wasm','.svg':'image/svg+xml','.woff2':'font/woff2','.webp':'image/webp','.png':'image/png','.jpg':'image/jpeg','.webmanifest':'application/manifest+json','.mp3':'audio/mpeg','.m4a':'audio/mp4','.glb':'model/gltf-binary' };
const spy = '<script>'+fs.readFileSync(new URL('spy.js',import.meta.url),'utf8')+'</script>';
http.createServer(async (q, r) => {
  const u = new URL(q.url, 'http://x');
  if (u.pathname === '/log') { let b=''; try { for await (const c of q) b+=c; } catch { return; } fs.appendFileSync(log, b+'\n'); r.end(); return; }
  if (u.pathname === '/shot') { fs.appendFileSync(log+'.shots', u.searchParams.get('n')+'\n'); r.end(); return; }
  if (u.searchParams.has('victim') && /^\/(frame.html|game\/)$/.test(u.pathname)) { r.setHeader('content-type','text/html'); r.end(fs.readFileSync(new URL('victim.html',import.meta.url))); return; }
  if (u.searchParams.has('stress') && /^\/(frame.html|game\/)$/.test(u.pathname)) { r.setHeader('content-type','text/html'); r.end(fs.readFileSync(new URL('stress.html',import.meta.url))); return; }
  if (u.pathname === '/small.html') { const [w,h]=(u.searchParams.get('size')||'480x222').split('x'); r.setHeader('content-type','text/html'); r.end(`<!doctype html><body style="margin:0;background:#400"><iframe style="border:0;width:${w}px;height:${h}px" src="/game/${u.search}"></iframe>`); return; }
  if (u.pathname === '/frame.html') { r.setHeader('content-type','text/html'); r.end(`<!doctype html><meta name=viewport content="width=device-width,initial-scale=1"><style>html,body{margin:0;height:100%;overflow:hidden;background:#400}iframe{border:0;position:fixed;left:0;top:0;width:100vh;height:100vw;transform-origin:0 0;transform:translateX(100vw) rotate(90deg)}</style><iframe src="/game/${u.search}" allow="fullscreen;gyroscope"></iframe>`); return; }
  let p = decodeURIComponent(u.pathname); if (p.startsWith('/game/')) p = p.slice(5); if (p.endsWith('/')) p += 'index.html';
  q.on('error',()=>{}); r.on('error',()=>{}); let body, code = 200;
  if (/^https?:/.test(from)) { const x = await fetch(from.replace(/\/$/,'')+p).catch(()=>null); if (!x||!x.ok) code = x?.status ?? 502; body = x ? Buffer.from(await x.arrayBuffer()) : Buffer.alloc(0); }
  else { const f = path.join(from, path.normalize(p)); if (f.startsWith(path.resolve(from)) && fs.existsSync(f) && fs.statSync(f).isFile()) body = fs.readFileSync(f); else { code = 404; body = Buffer.from('no'); } }
  if (p.endsWith('.html') && code === 200) body = Buffer.from(body.toString().replace(/<head[^>]*>/, (h) => h + spy));
  r.statusCode = code; r.setHeader('content-type', types[path.extname(p)] ?? 'application/octet-stream'); r.setHeader('cache-control','no-store'); r.setHeader('accept-ranges','none'); r.end(body);
}).listen(+port);
