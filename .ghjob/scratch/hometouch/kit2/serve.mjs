import http from 'node:http'; import fs from 'node:fs'; import path from 'node:path';
const [port, log, out, pages] = process.argv.slice(2); const dir = path.join(import.meta.dirname, 'page'); const t0 = Date.now(); let last = '-1,-1', count = 0, mode = 'cure', cmds = [];
const write = (s) => fs.appendFileSync(log, s.split('\n').map((l) => ((Date.now() - t0) / 1000).toFixed(2) + ' ' + l + '\n').join(''));
http.createServer(async (q, r) => {
  const u = new URL(q.url, 'http://x'); const chunks = []; for await (const c of q) chunks.push(c); const body = Buffer.concat(chunks);
  r.setHeader('cache-control', 'no-store'); const P = u.pathname;
  if (P === '/log') { const s = body.toString(); for (const m of s.matchAll(/EV pointerdown (\S+)/g)) { last = m[1]; count++; } write(s); return r.end(); }
  if (P === '/last') return r.end(last);
  if (P === '/forget') { last = '-1,-1'; return r.end(); }
  if (P === '/mode') { mode = u.searchParams.get('m'); write('# MODE ' + mode); return r.end(); }
  if (P === '/cmd') { cmds.push(u.searchParams.get('c')); return r.end(); }
  if (P === '/next') { r.end(JSON.stringify(cmds)); cmds = []; return; }
  if (P === '/pages') return r.end(pages);
  if (P === '/shot') { fs.writeFileSync(path.join(out, u.searchParams.get('n') + '.png'), body); return r.end(); }
  if (P === '/dump') { fs.writeFileSync(path.join(out, u.searchParams.get('n') + '.tree'), body); return r.end(); }
  if (P === '/homeScreen.js') { r.setHeader('content-type', 'text/javascript'); return r.end(fs.readFileSync(path.join(dir, 'homeScreen.js'))); }
  const m = P.match(/^\/(fix|clear|plain)\/(.*)$/);
  if (m) {
    const [, v, f] = m, name = v[0].toUpperCase() + v.slice(1), clear = v === 'clear' ? '<meta name="apple-mobile-web-app-status-bar-style" content="black-translucent">' : '';
    if (f === 'manifest') { r.setHeader('content-type', 'application/manifest+json'); return r.end(JSON.stringify({ name, short_name: name, id: './' + name, start_url: './', scope: './', display: 'fullscreen', display_override: ['fullscreen', 'standalone'], orientation: 'landscape', background_color: '#090c0e', theme_color: '#090c0e', icons: [] })); }
    const cap = '<meta name="apple-mobile-web-app-capable" content="yes">' + clear; r.setHeader('content-type', 'text/html');
    if (f === 'add.html') return r.end('<!DOCTYPE html><meta name="viewport" content="width=device-width"><title>' + name + '</title>' + cap + '<link rel="manifest" href="./manifest"><h1>' + name + '</h1>');
    const js = fs.readFileSync(path.join(dir, 'homeScreen.js'), 'utf8').replace(/export \{[^}]*\};?/, '');
    const cure = '<script type="module">' + (mode === 'none' || mode === 'onlymin' ? '' : js + ';fillHomeScreen();' + (mode === 'nomin' ? 'document.documentElement.style.minHeight=""' : '')) + (mode === 'onlymin' ? '' : '') + '</script>';
    const only = mode === 'onlymin' ? '<script>document.documentElement.style.minHeight="calc(100% + env(safe-area-inset-top))"</script>' : '';
    return r.end(fs.readFileSync(path.join(dir, 'page.html'), 'utf8').replaceAll('%NAME%', name).replace('%META%', cap).replace('</body>', () => cure + only + '<script>' + fs.readFileSync(path.join(dir, 'marks.js')) + '</script></body>'));
  }
  r.statusCode = 404; r.end();
}).listen(+port);
