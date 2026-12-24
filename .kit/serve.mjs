// serve.mjs <port> <logfile> <outdir> <pages> <site>: the built site, a spy in every page, and an off switch for the games
import http from 'node:http'; import fs from 'node:fs'; import path from 'node:path';
const [port, log, out, pages, site] = process.argv.slice(2);
let cmds = [], last = '{}', on = true, draw = true, asked = 0; const t0 = Date.now();
const write = (s) => fs.appendFileSync(log, ((Date.now() - t0) / 1000).toFixed(2) + ' ' + s + '\n');
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.wasm': 'application/wasm', '.woff2': 'font/woff2', '.webp': 'image/webp', '.png': 'image/png', '.jpg': 'image/jpeg', '.webmanifest': 'application/manifest+json', '.glb': 'model/gltf-binary', '.svg': 'image/svg+xml' };
http.createServer(async (q, r) => {
  const u = new URL(q.url, 'http://x'), P = u.pathname;
  if (P.startsWith('/fresnel-engine/')) {
    if (!on) { asked++; write('refused ' + P); return q.socket.destroy(); }
    const f = path.join(site, P.slice(16) + (P.endsWith('/') ? 'index.html' : ''));
    if (!fs.existsSync(f)) { write('missing ' + P); r.statusCode = 404; return r.end(); }
    let b = fs.readFileSync(f); if (f.endsWith('index.html')) b = b.toString().replace('</body>', '<script>' + fs.readFileSync(path.join(import.meta.dirname, 'spy.js')) + '</script></body>');
    r.setHeader('cache-control', 'max-age=600'); r.setHeader('content-type', types[path.extname(f)] ?? 'application/octet-stream'); return r.end(b);
  }
  const chunks = []; for await (const c of q) chunks.push(c); const body = Buffer.concat(chunks); r.setHeader('cache-control', 'no-store');
  if (P === '/log') { write(body.toString()); return r.end(); }
  if (P === '/state') { last = body.toString(); write(last); return r.end(); }
  if (P === '/get') return r.end(String(JSON.parse(last)[u.searchParams.get('k')] ?? ''));
  if (P === '/clear') { last = '{}'; return r.end(); }
  if (P === '/net') { on = u.searchParams.get('on') === '1'; write('NETWORK ' + (on ? 'on' : 'off')); return r.end(); }
  if (P === '/draw') { if (u.searchParams.has('on')) { draw = u.searchParams.get('on') === '1'; write('DRAWING ' + draw); } return r.end(draw ? '1' : '0'); }
  if (P === '/pages') return r.end(pages);
  if (P === '/cmd') { cmds.push(u.searchParams.get('c')); return r.end(); }
  if (P === '/next') { r.end(JSON.stringify(cmds)); cmds = []; return; }
  if (P === '/shot') { fs.writeFileSync(path.join(out, u.searchParams.get('n') + '.png'), body); return r.end(); }
  if (P === '/dump') { fs.writeFileSync(path.join(out, u.searchParams.get('n') + '.tree'), body); return r.end(); }
  r.statusCode = 404; r.end();
}).listen(+port);
