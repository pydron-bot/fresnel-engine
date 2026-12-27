set -e
cat > /tmp/fl.mjs <<'J'
import { createServer } from 'file:///home/runner/work/fresnel-engine/fresnel-engine/node_modules/vite/dist/node/index.js';
import { launchGpuBrowser } from 'file:///home/runner/work/fresnel-engine/fresnel-engine/scripts/headless-gpu.mjs';
const server = await createServer({ configFile: process.cwd() + '/vite.config.ts', logLevel: 'error', server: { host: '127.0.0.1', port: 0, strictPort: false, hmr: false, watch: null } });
await server.listen();
const base = server.resolvedUrls.local[0] + 'features/flocks/index.html', browser = await launchGpuBrowser('vulkan');
// Counts what is made on the chip.
const spy = () => {
  const n = globalThis.__made = {};
  const wrap = (proto, names) => { if (proto) for (const k of names) { const f = proto[k]; if (f) proto[k] = function (...a) { n[k] = (n[k] || 0) + 1; return f.apply(this, a); }; } };
  wrap(globalThis.GPUDevice?.prototype, ['createRenderPipeline', 'createRenderPipelineAsync', 'createComputePipeline', 'createComputePipelineAsync', 'createShaderModule', 'createBuffer', 'createTexture', 'createBindGroup']);
  wrap(globalThis.GPUQueue?.prototype, ['writeBuffer', 'submit']);
  wrap(globalThis.WebGL2RenderingContext?.prototype, ['linkProgram', 'createBuffer', 'createTexture', 'bufferSubData', 'bufferData']);
};
export const open = async (query, more = {}) => {
  const { size = [390, 844], ...rest } = more;
  const context = await browser.newContext({ viewport: { width: size[0], height: size[1] }, deviceScaleFactor: 0.5, hasTouch: true, ...rest }), page = await context.newPage();
  page.setDefaultTimeout(300000);
  await page.addInitScript(spy);
  page.on('console', (m) => { if (['error', 'warning'].includes(m.type())) console.log('  [' + m.type() + ']', m.text().slice(0, 1500)); });
  page.on('pageerror', (e) => console.log('  [pageerror]', e.message));
  const t = Date.now();
  await page.goto(base + '?' + query);
  await page.waitForFunction(() => globalThis.__fresnel || document.querySelector('.ll-failed'), null, { polling: 100 });
  console.log('==', query, JSON.stringify(more), 'opened in', Date.now() - t, 'ms');
  return page;
};
export const stats = (page) => page.evaluate(() => JSON.stringify({ ...globalThis.__fresnel.stats(), made: { ...globalThis.__made } }));
export const end = async () => { await browser.close(); await server.close(); process.exit(0); };
J
cp /tmp/fl.mjs ./fl.mjs
Q='tier=phone&hunts=0&backend=webgl'
[ webgl = webgl ] && Q="$Q" || Q="$Q&warm=4"
export Q
cat > c.mjs <<'J'
import { open, stats, end } from './fl.mjs';
const Q = process.env.Q;
const page = await open(Q);
const frames = async (n) => { const f = await page.evaluate(() => globalThis.__fresnel.stats().frames); await page.waitForFunction((t) => globalThis.__fresnel.stats().frames >= t, f + n, { polling: 50 }); };
await frames(20); console.log('played 20', await stats(page));
await frames(30); console.log('30 more', await stats(page));
const act = async (what, f, n = 25) => { await page.evaluate(f); await frames(n); console.log(what, await stats(page)); };
await act('falcon', () => globalThis.__fresnel.hunt());
await act('bang', () => globalThis.__fresnel.birds.scare(globalThis.__fresnel.birds.where));
await act('roost', () => globalThis.__fresnel.roost());
await act('under water', () => globalThis.__fresnel.lab.set('scene', 'sea'));
await act('shark', () => globalThis.__fresnel.hunt());
await act('the lake', () => globalThis.__fresnel.lab.set('scene', 'lake'));
await page.setViewportSize({ width: 844, height: 390 }); await frames(20);
console.log('turned', await stats(page), 'still told to sit', await page.evaluate(() => globalThis.__fresnel.birds.settling));
// Away for 4 seconds: no storm of steps after.
console.log('steps after 4 s away', await page.evaluate(async () => { const b = globalThis.__fresnel.birds, t = b.world.time; const e = performance.now() + 4000; while (performance.now() < e); await new Promise((r) => requestAnimationFrame(() => r())); return Math.round((b.world.time - t) * 30); }));
if (Q.includes('webgl')) console.log(await page.evaluate(() => {
  const out = [];
  for (const [name, f] of [['birds', globalThis.__fresnel.birds], ['fish', globalThis.__fresnel.fish]]) {
    const whole = [], a = [], b = [], p = f.page, w = f.world;
    for (let i = 0; i < 150; i++) { let t = performance.now(); w.time += 1 / 30; p.step(w); whole.push(performance.now() - t); }
    for (let i = 0; i < 150; i++) { let t = performance.now(); p.ahead(w, w.time + 1 / 30, 0.5); a.push(performance.now() - t); t = performance.now(); w.time += 1 / 30; p.step(w); b.push(performance.now() - t); }
    const m = (x) => { x.sort((p, q) => p - q); return x[75].toFixed(2) + ' (p95 ' + x[142].toFixed(2) + ')'; };
    out.push(`${name} ${f.count}: whole step ${m(whole)} ms; in two frames ${m(a)} and ${m(b)} ms`);
  }
  return out.join('\n');
}));
// The graphics go.
await page.evaluate(() => { const r = globalThis.__fresnel.renderer; if (r.backend.isWebGPUBackend) r.backend.device.destroy(); else r.getContext().getExtension('WEBGL_lose_context').loseContext(); });
await page.waitForTimeout(1500);
const f0 = await page.evaluate(() => globalThis.__fresnel.stats().frames); await page.waitForTimeout(1000);
console.log('lost:', await page.evaluate(() => document.getElementById('renderer-lost')?.innerText), 'frames since', (await page.evaluate(() => globalThis.__fresnel.stats().frames)) - f0);
await page.context().close();
if (Q.includes('webgl')) {
  const p2 = await open('tier=phone&backend=webgl', { reducedMotion: 'reduce' });
  console.log('reduced motion, hunts:', await p2.evaluate(() => globalThis.__fresnel.lab.get('hunts')));
  await p2.context().close();
  await open('tier=ultra&backend=webgl');
}
await end();
J
timeout 1200 node c.mjs
