// serve.mjs <port> <logfile> <outdir> <pages "Title=/path,...">
import http from 'node:http'; import fs from 'node:fs'; import path from 'node:path'; import { execFile } from 'node:child_process';
const [port, log, out, pages] = process.argv.slice(2); const dir = path.join(import.meta.dirname, 'page');
let cmds = [], gap = 0, done = 0, mode = 'off', ready = 0; const t0 = Date.now(); let last = '';
const write = (s) => { fs.appendFileSync(log, ((Date.now() - t0) / 1000).toFixed(2) + ' ' + s + '\n'); };
const manifest = (n, d) => JSON.stringify({ name: n, short_name: n, id: './' + n, start_url: './?v=' + n, scope: './', display: d, display_override: d === 'fullscreen' ? ['fullscreen', 'standalone'] : undefined, orientation: 'landscape', background_color: '#070a12', theme_color: '#070a12', icons: [] });
http.createServer(async (q, r) => {
  const u = new URL(q.url, 'http://x'); const chunks = []; for await (const c of q) chunks.push(c); const body = Buffer.concat(chunks);
  r.setHeader('cache-control', 'no-store'); const P = u.pathname;
  if (P === '/log') { write(body.toString()); return r.end(); }
  if (P === '/state') { const s = body.toString(); gap = JSON.parse(s).gap; if (/nav/.test(JSON.parse(s).mode)) ready = 1; done = /done/.test(JSON.parse(s).loading ?? '') || JSON.parse(s).loading?.startsWith('undefined') ? 1 : 0; write(s); return r.end(); }
  if (P === '/gap') return r.end(String(gap));
  if (P === '/done') return r.end(String(done));
  if (P === '/pages') return r.end(pages);
  if (P === '/cmd') { cmds.push(u.searchParams.get('c')); return r.end(); }
  if (P === '/next') { r.end(JSON.stringify(cmds)); cmds = []; return; }
  if (P === '/shot') { fs.writeFileSync(path.join(out, u.searchParams.get('n') + '.png'), body); return r.end(); }
  if (P === '/dump') { fs.writeFileSync(path.join(out, u.searchParams.get('n') + '.tree'), body); return r.end(); }
  if (P === '/homeScreen.js') { r.setHeader('content-type', 'text/javascript'); return r.end(fs.readFileSync(path.join(dir, 'homeScreen.js'))); }
  if (P === '/mode') { mode = u.searchParams.get('m'); ready = 0; write('# cure ' + mode); return r.end(); }
  if (P === '/ready') return r.end(String(ready));
  if (P === '/snap') return execFile('xcrun', ['simctl', 'io', process.env.SIM, 'screenshot', path.join(out, u.searchParams.get('n') + '.png')], { timeout: 60000 }, (e) => { write('# snap ' + (e ? 'failed ' + e.message : 'ok')); r.end(); });
  const off = P.startsWith('/gameoff/');
  if (off || P.startsWith('/game/')) {
    let f = P.slice(off ? 9 : 6) || 'index.html';
    const name = off ? 'Plain' : 'Curbside';
    if (f === 'add.html') { r.setHeader('content-type', 'text/html'); return r.end('<!DOCTYPE html><meta name="viewport" content="width=device-width"><title>' + name + '</title><link rel="manifest" href="./manifest.webmanifest"><h1>' + name + '</h1>'); } const full = path.join(process.env.GAME, path.normalize('/' + f));
    if (f === 'sw.js' || !fs.existsSync(full) || !fs.statSync(full).isFile()) { r.statusCode = 404; return r.end(); }
    let b = fs.readFileSync(full); const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.wasm': 'application/wasm', '.woff2': 'font/woff2', '.webp': 'image/webp', '.png': 'image/png', '.webmanifest': 'application/manifest+json', '.mp3': 'audio/mpeg', '.m4a': 'audio/mp4', '.glb': 'model/gltf-binary', '.svg': 'image/svg+xml' };
    if (f === 'index.html') b = b.toString().replace('<head>', () => '<head>' + (off ? '<script>Object.defineProperty(navigator,"standalone",{value:false})</script>' : '')).replace('</body>', '<script>' + fs.readFileSync(path.join(dir, 'spy.js')) + '</script></body>');
    if (f.endsWith('.webmanifest')) { const j = JSON.parse(b); j.start_url = './index.html?tier=phone&map=lowkey&view=chase'; j.name = j.short_name = name; j.id = './' + name; b = JSON.stringify(j); }
    r.setHeader('content-type', types[path.extname(full)] ?? 'application/octet-stream'); return r.end(b);
  }
  const m = P.match(/^\/([a-z]+)\/(manifest)?/);
  if (m) {
    const v = m[1]; const clear = v === 'clear', small = v === 'standalone' ? 'standalone' : 'fullscreen';
    if (m[2]) { r.setHeader('content-type', 'application/manifest+json'); return r.end(manifest(v[0].toUpperCase() + v.slice(1), small)); }
    r.setHeader('content-type', 'text/html');
    return r.end(fs.readFileSync(path.join(dir, 'page.html'), 'utf8').replaceAll('%NAME%', v[0].toUpperCase() + v.slice(1))
      .replace('</body>', v === 'cured' && mode === 'on' ? '<script type="module">import{fillHomeScreen}from"/homeScreen.js";fillHomeScreen()</script></body>' : '</body>').replace('%META%', clear ? '<meta name="apple-mobile-web-app-capable" content="yes"><meta name="apple-mobile-web-app-status-bar-style" content="black-translucent">' : ''));
  }
  r.statusCode = 404; r.end();
}).listen(+port);
