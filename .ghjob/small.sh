cat > scripts/leaktest.mjs <<'EOF_F'
// Only the page's part: how many of the towns left are still held after each went on screen in turn.
import { chromium } from 'playwright'; import { build } from 'vite'; import { readFileSync } from 'node:fs'; import { createServer } from 'node:http';
await build({ logLevel: 'error', configFile: false, build: { outDir: '/tmp/sp', lib: { entry: 'examples/curbside-city/pageScope.ts', formats: ['iife'], name: 'PS', fileName: () => 'ps.js' }, minify: false } });
const code = readFileSync('/tmp/sp/ps.js', 'utf8');
createServer((q, r) => { r.writeHead(200, { 'content-type': 'text/html' }); r.end('<!doctype html><body><canvas id=c></canvas>'); }).listen(4556);
const br = await chromium.launch({ args: ['--js-flags=--expose-gc'] }), page = await br.newPage(); await page.goto('http://127.0.0.1:4556/');
console.log('RESULT towns still held of 6 left:', await page.evaluate(async (code) => {
  const PS = (0, eval)(code + ';PS'), scope = new (PS.PageScope ?? PS)(window), refs = [], clean = { fetch: window.fetch };
  scope.open(); const canvas = document.getElementById('c');
  // A town holds the page it got ready in, as `NextPlace`'s host does.
  const town = (p) => { const t = { big: new Array(1e5).fill(1), page: p }; refs.push(new WeakRef(t)); window.curbsideDemo = t; };
  town(null);
  for (let i = 0; i < 6; i++) { const p = scope.prepare([], { html: [], body: [] }, clean); p.run(() => town(p)); scope.goLive(canvas); await new Promise((r) => setTimeout(r, 50)); }
  for (let i = 0; i < 5; i++) { gc(); await new Promise((r) => setTimeout(r, 50)); }
  return refs.slice(0, -1).filter((r) => r.deref()).length;
}, code)); process.exit(0);
EOF_F
cat > /tmp/fix.py <<'EOF_F'
p='examples/curbside-city/standbyPage.ts';s=open(p).read()
a="""    return () => keys.forEach((k, i) => {
      if (was[i]) Object.defineProperty(o, k, was[i]);
      else delete o[k];
      if (o[k] !== theirs[k]) o[k] = theirs[k];
    });"""
b="""    return () => {
      keys.forEach((k, i) => {
        if (was[i]) Object.defineProperty(o, k, was[i]);
        else delete o[k];
        if (o[k] !== theirs[k]) o[k] = theirs[k];
      });
      // (Each holds what was there: the whole town that was on screen.)
      was.length = 0;
    };"""
assert a in s; open(p,'w').write(s.replace(a,b))
EOF_F
echo branch; node scripts/leaktest.mjs; python3 /tmp/fix.py; echo fixed; node scripts/leaktest.mjs
git fetch -q --depth 1 origin 5aeab92372cb6ee47062f3360a80397323a67ba7; git show 5aeab92372cb6ee47062f3360a80397323a67ba7:examples/curbside-city/standbyPage.ts > examples/curbside-city/standbyPage.ts; echo main; node scripts/leaktest.mjs
