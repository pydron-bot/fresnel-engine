import { createServer } from 'node:http';
import { build } from '/home/runner/work/fresnel-engine/fresnel-engine/node_modules/esbuild/lib/main.js';
import { chromium } from '/home/runner/work/fresnel-engine/fresnel-engine/node_modules/playwright/index.mjs';
import { gpuLaunchOptions } from '/home/runner/work/fresnel-engine/fresnel-engine/scripts/headless-gpu.mjs';
const out = await build({ entryPoints: [process.argv[2] ?? 'page.ts'], bundle: true, write: false, format: 'esm', target: 'esnext', nodePaths: ['/home/runner/work/fresnel-engine/fresnel-engine/node_modules'], alias: { '@w': '/home/runner/work/fresnel-engine/fresnel-engine' }, minify: true });
const js = out.outputFiles[0].text;
const s = createServer((q, r) => { if (q.url.endsWith('.js')) { r.setHeader('content-type', 'text/javascript'); r.end(js); } else { r.setHeader('content-type', 'text/html'); r.end('<body><script type=module src=/p.js></script>'); } }).listen(0);
await new Promise((r) => s.once('listening', r));
const b = await chromium.launch(gpuLaunchOptions());
const all = {};
try {
  for (const g of [1, 0]) for (const v of [0, 1]) for (const o of [0, 1]) {
    const p = await b.newPage(); const errs = []; p.on('pageerror', (e) => errs.push(String(e))); p.on('console', (m) => { if (/error/i.test(m.type())) errs.push(m.text().slice(0, 200)); });
    await p.goto('http://127.0.0.1:' + s.address().port + '/?gl=' + g + '&vel=' + v + '&ours=' + o);
    const r = await p.waitForFunction(() => window.result, null, { timeout: 60000 }).then((h) => h.jsonValue()).catch((e) => ({ failed: String(e) }));
    r.pageErrors = errs; all[[g ? 'webgl' : 'webgpu', v ? 'velocity' : 'plain', o]] = r; await p.close();
  }
} finally { await b.close(); s.close(); }
for (const g of ['webgl', 'webgpu']) for (const v of ['plain', 'velocity']) {
  const [x, y] = [all[[g, v, 0]], all[[g, v, 1]]]; console.log('== ' + g + ' ' + v);
  for (const k of new Set([...Object.keys(x), ...Object.keys(y)])) { const [i, j] = [JSON.stringify(x[k]), JSON.stringify(y[k])]; console.log((i === j ? 'same ' : 'DIFF ') + k + (i === j ? ' ' + i : '\n    three ' + i + '\n    ours  ' + j)); }
}
