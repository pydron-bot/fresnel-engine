// serve.mjs <port> <logfile> <outdir> <pages "Title=/path,...">
import http from 'node:http'; import fs from 'node:fs'; import path from 'node:path'; import { execFile } from 'node:child_process';
const [port, log, out, pages] = process.argv.slice(2); const dir = path.join(import.meta.dirname, 'page');
let cmds = [], gap = 0, done = 0, mode = 'off', ready = 0; const t0 = Date.now(); let last = '', rects = '[]';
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
  if (P === '/rects') { rects = body.toString(); write('rects ' + rects); return r.end(); }
  if (P === '/getrects') { r.setHeader('content-type', 'application/json'); return r.end(rects); }
  if (P === '/clearstate') { ready = 0; rects = '[]'; return r.end(); }
  if (P.startsWith('/examples/public/')) { r.setHeader('content-type', 'application/json'); return r.end(fs.readFileSync(path.join(process.env.ROOT, P))); }
  const m = P.match(/^\/(fix|clear|nomin|plain|ctl)\/(.*)$/);
  if (m) {
    const [, v, f] = m, name = v[0].toUpperCase() + v.slice(1);
    if (f === 'manifest') { r.setHeader('content-type', 'application/manifest+json'); return r.end(JSON.stringify({ name, short_name: name, id: './' + name, start_url: './?device=touch', scope: './', display: 'fullscreen', display_override: ['fullscreen', 'standalone'], orientation: 'landscape', background_color: '#090c0e', theme_color: '#090c0e', icons: [] })); }
    if (f === 'add.html') { r.setHeader('content-type', 'text/html'); return r.end('<!DOCTYPE html><meta name="viewport" content="width=device-width"><title>' + name + '</title><meta name="apple-mobile-web-app-capable" content="yes">' + (v === 'clear' ? '<meta name="apple-mobile-web-app-status-bar-style" content="black-translucent">' : '') + '<link rel="manifest" href="./manifest"><h1>' + name + '</h1>'); }
    const ctl = path.join(import.meta.dirname, 'ctl');
    if (f) { const full = path.join(ctl, path.normalize('/' + f)); if (!fs.existsSync(full)) { r.statusCode = 404; return r.end(); } r.setHeader('content-type', { '.js': 'text/javascript', '.css': 'text/css', '.woff2': 'font/woff2', '.webp': 'image/webp', '.png': 'image/png' }[path.extname(full)] ?? 'application/octet-stream'); return r.end(fs.readFileSync(full)); }
    let b = v === 'ctl' ? fs.readFileSync(path.join(ctl, 'scripts/curbside-screens/index.html'), 'utf8').replaceAll('../../', './') : fs.readFileSync(path.join(dir, 'page.html'), 'utf8').replaceAll('%NAME%', name).replace('%META%', '').replace('./manifest.webmanifest', './manifest');
    const head = '<meta name="apple-mobile-web-app-capable" content="yes">' + (v === 'clear' ? '<meta name="apple-mobile-web-app-status-bar-style" content="black-translucent">' : '') + (v === 'ctl' ? '<link rel="manifest" href="./manifest">' : '');
    const cure = v === 'plain' ? '' : '<script type="module">import{fillHomeScreen}from"/homeScreen.js";fillHomeScreen();' + (v === 'nomin' ? 'document.documentElement.style.minHeight=""' : '') + '</script>';
    const car = v === 'ctl' ? '<script type="module">const t=setInterval(()=>{if(!document.documentElement.dataset.ready)return;clearInterval(t);const s=window.screens;s.show("hud-car");s.pad.setLeftHanded(false)},300)</script>' : '';
    b = b.replace('</head>', () => head + '</head>').replace('</body>', () => cure + car + '<script>' + fs.readFileSync(path.join(dir, 'marks.js')) + '</script></body>');
    r.setHeader('content-type', 'text/html'); return r.end(b);
  }
  r.statusCode = 404; r.end();
}).listen(+port);
