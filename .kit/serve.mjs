// serve.mjs <port> <logfile> <outdir> <pages "Title=/path,...">
import http from 'node:http'; import fs from 'node:fs'; import path from 'node:path';
const [port, log, out, pages] = process.argv.slice(2); const dir = path.join(import.meta.dirname, 'page');
let cmds = [], gap = 0; const t0 = Date.now(); let last = '';
const write = (s) => { fs.appendFileSync(log, ((Date.now() - t0) / 1000).toFixed(2) + ' ' + s + '\n'); };
const manifest = (n, d) => JSON.stringify({ name: n, short_name: n, id: './' + n, start_url: './?v=' + n, scope: './', display: d, display_override: d === 'fullscreen' ? ['fullscreen', 'standalone'] : undefined, orientation: 'landscape', background_color: '#070a12', theme_color: '#070a12', icons: [] });
http.createServer(async (q, r) => {
  const u = new URL(q.url, 'http://x'); const chunks = []; for await (const c of q) chunks.push(c); const body = Buffer.concat(chunks);
  r.setHeader('cache-control', 'no-store'); const P = u.pathname;
  if (P === '/log') { write(body.toString()); return r.end(); }
  if (P === '/state') { const s = body.toString(); gap = JSON.parse(s).gap; write(s); return r.end(); }
  if (P === '/gap') return r.end(String(gap));
  if (P === '/pages') return r.end(pages);
  if (P === '/cmd') { cmds.push(u.searchParams.get('c')); return r.end(); }
  if (P === '/next') { r.end(JSON.stringify(cmds)); cmds = []; return; }
  if (P === '/shot') { fs.writeFileSync(path.join(out, u.searchParams.get('n') + '.png'), body); return r.end(); }
  if (P === '/dump') { fs.writeFileSync(path.join(out, u.searchParams.get('n') + '.tree'), body); return r.end(); }
  const m = P.match(/^\/([a-z]+)\/(manifest)?/);
  if (m) {
    const v = m[1]; const clear = v === 'clear', small = v === 'standalone' ? 'standalone' : 'fullscreen';
    if (m[2]) { r.setHeader('content-type', 'application/manifest+json'); return r.end(manifest(v[0].toUpperCase() + v.slice(1), small)); }
    r.setHeader('content-type', 'text/html');
    return r.end(fs.readFileSync(path.join(dir, 'page.html'), 'utf8').replaceAll('%NAME%', v[0].toUpperCase() + v.slice(1))
      .replace('%META%', clear ? '<meta name="apple-mobile-web-app-capable" content="yes"><meta name="apple-mobile-web-app-status-bar-style" content="black-translucent">' : ''));
  }
  r.statusCode = 404; r.end();
}).listen(+port);
