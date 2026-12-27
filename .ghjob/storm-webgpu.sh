set -e; mkdir -p /tmp/scratch
cat > ./open.mjs <<'JJJ'
import { createServer } from '/home/runner/work/fresnel-engine/fresnel-engine/node_modules/vite/dist/node/index.js';
import { launchGpuBrowser } from '/home/runner/work/fresnel-engine/fresnel-engine/scripts/headless-gpu.mjs';
export const W = '/home/runner/work/fresnel-engine/fresnel-engine', out = '/tmp/scratch/';
process.chdir(W);
const server = await createServer({ configFile: W + '/vite.config.ts', logLevel: 'error', cacheDir: out + 'vite', server: { host: '127.0.0.1', port: 0, strictPort: false, hmr: false, watch: null, fs: { strict: false } } });
await server.listen();
const base = server.resolvedUrls.local[0] + 'features/flocks/index.html', browser = await launchGpuBrowser('vulkan');
const VIEW = { desk: [{ width: 1440, height: 900 }, false], up: [{ width: 390, height: 844 }, true], side: [{ width: 844, height: 390 }, true] };
export const open = async (view, query, { init = [], scale = 1, ...more } = {}) => {
  const [viewport, touch] = VIEW[view], context = await browser.newContext({ viewport, hasTouch: touch, isMobile: touch, deviceScaleFactor: scale, ...more }), page = await context.newPage();
  page.setDefaultTimeout(500000);
  for (const f of init) await page.addInitScript(f);
  page.on('console', (m) => { if (['error', 'warning'].includes(m.type())) console.log('  [' + m.type() + ']', m.text().slice(0, 900)); });
  page.on('pageerror', (e) => console.log('  [pageerror]', e.message));
  const t = Date.now();
  await page.goto(base + '?' + query);
  await page.waitForFunction(() => globalThis.__fresnel || document.querySelector('.ll-failed'), null, { polling: 200 });
  console.log('==', view, query, 'open in', Date.now() - t, 'ms');
  await page.waitForTimeout(400);
  return page;
};
export const go = (page, s) => page.evaluate(async (s) => { for (let t = 0; t < s; t += 0.25) { globalThis.__fresnel.run(Math.min(0.25, s - t)); await new Promise((r) => setTimeout(r, 0)); } }, s);
export const end = async () => { await browser.close().catch(() => {}); await server.close(); process.exit(0); };
JJJ
cat > ./storm.mjs <<'JJJ'
import { open, end } from './open.mjs';
const B = process.env.B, spy = () => {
  const n = globalThis.__made = {}, wrap = (proto, names) => { if (proto) for (const k of names) { const f = proto[k]; if (f) proto[k] = function (...a) { n[k] = (n[k] || 0) + 1; return f.apply(this, a); }; } };
  wrap(globalThis.GPUDevice?.prototype, ['createRenderPipeline', 'createRenderPipelineAsync', 'createComputePipeline', 'createComputePipelineAsync', 'createShaderModule', 'createBuffer', 'createTexture', 'createBindGroup']);
  wrap(globalThis.WebGL2RenderingContext?.prototype, ['linkProgram', 'createBuffer', 'createTexture', 'createVertexArray']);
};
const page = await open('up', `tier=phone&backend=${B}&warm=3`, { scale: 0.25, init: [spy] });
const cdp = await page.context().newCDPSession(page);
const made = () => page.evaluate(() => JSON.stringify(globalThis.__made)), frames = async (n) => { const f = await page.evaluate(() => globalThis.__fresnel.stats().frames); await page.waitForFunction((t) => globalThis.__fresnel.stats().frames >= t, f + n, { polling: 50 }); };
await frames(10); console.log('start', await made());
// Fingers all over: buttons in a storm, in every order, while one drags and the phone turns.
const order = await page.evaluate(() => [...document.querySelectorAll('.flock-bar .pill')].map((b) => b.textContent));
let r = 12345; const roll = (n) => (r = (r * 16807) % 2147483647) % n;
for (let i = 0; i < 70; i++) {
  await page.evaluate((k) => { const b = [...document.querySelectorAll('.flock-bar .pill')].filter((x) => x.style.display !== 'none'); b[k % b.length].click(); }, roll(4));
  if (i % 9 === 4) { await page.mouse.move(100 + roll(200), 200); await page.mouse.down(); await page.mouse.move(150, 260); } if (i % 9 === 7) await page.mouse.up();
  if (i % 20 === 13) await page.setViewportSize(i % 40 === 13 ? { width: 844, height: 390 } : { width: 390, height: 844 });
  if (i % 3 === 0) await frames(2);
}
await page.mouse.up(); await page.setViewportSize({ width: 390, height: 844 }); await frames(10);
const state = () => page.evaluate(async () => { const { birds, fish, renderer, stats } = globalThis.__fresnel, o = []; for (const f of [birds, fish]) { const p = f.chip ? new Float32Array(await renderer.getArrayBufferAsync(f.chip.placeBuffer)) : f.page.place; let bad = 0, far = 0; const h = f.world.home; for (let i = 0; i < f.count; i++) { bad += !Number.isFinite(p[i * 4] + p[i * 4 + 1] + p[i * 4 + 2]); far += Math.hypot(p[i * 4] - h.x, p[i * 4 + 2] - h.z) > h.r * 5; } o.push({ count: f.count, bad, far, settling: f.settling, where: f.where.toArray().map(Math.round) }); } return JSON.stringify({ o, call: birds.world.call.pull, threat: [...birds.world.threats].filter((_, i) => i % 4 === 3), s: stats() }); });
console.log('after the storm', await made(), '\n', await state(), '\n', order.join('|'));
// Another tab in front, for real, and back.
const t0 = await page.evaluate(() => globalThis.__fresnel.birds.world.time); const other = await page.context().newPage(); await other.goto('about:blank'); await other.bringToFront(); await other.waitForTimeout(5000); const t1 = await page.evaluate(() => [globalThis.__fresnel.birds.world.time, document.visibilityState]); await page.bringToFront(); await other.close(); await frames(3);
console.log('hidden: flock time went on', (t1[0] - t0).toFixed(2), t1[1], 'after return', await state());
// What is left lying about by a hundred and fifty quiet frames.
await page.evaluate(() => globalThis.__fresnel.lab.set('hunts', false));
await cdp.send('HeapProfiler.enable'); await cdp.send('HeapProfiler.collectGarbage');
await cdp.send('HeapProfiler.startSampling', { samplingInterval: 512, includeObjectsCollectedByMajorGC: true, includeObjectsCollectedByMinorGC: true }); const f0 = await page.evaluate(() => globalThis.__fresnel.stats().frames); await frames(150); const f1 = await page.evaluate(() => globalThis.__fresnel.stats().frames);
const { profile } = await cdp.send('HeapProfiler.stopSampling'), by = {}; const walk = (n) => { const k = n.callFrame.functionName + ' ' + n.callFrame.url.split('/').slice(-2).join('/').split('?')[0]; by[k] = (by[k] || 0) + n.selfSize; n.children.forEach(walk); }; walk(profile.head);
const all = Object.entries(by).sort((a, b) => b[1] - a[1]), sum = all.reduce((s, e) => s + e[1], 0);
console.log(`bytes a frame ${(sum / (f1 - f0)).toFixed(0)}, most:`, all.slice(0, 12).map(([k, v]) => `${k} ${(v / (f1 - f0)).toFixed(0)}`).join('; '));
if (B === 'webgl') {
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 });
  for (const s of ['lake', 'sea']) { await page.evaluate((s) => globalThis.__fresnel.lab.set('scene', s), s); await frames(5);
    console.log(s, 'at a quarter of the speed, update() ms by frame of 1/60 s:', await page.evaluate(() => { const f = globalThis.__fresnel.stats().place === 'lake' ? globalThis.__fresnel.birds : globalThis.__fresnel.fish, t = []; for (let i = 0; i < 160; i++) { const a = performance.now(); f.update(1 / 60); t.push(performance.now() - a); } const e = t.filter((_, i) => i % 2).sort((a, b) => a - b), o = t.filter((_, i) => !(i % 2)).sort((a, b) => a - b); return `${o[40].toFixed(1)} / ${e[40].toFixed(1)}, p95 ${o[76].toFixed(1)} / ${e[76].toFixed(1)}`; })); }
  await page.context().close(); await (await import('./open.mjs')).open;
  const p = await open('desk', 'tier=ultra&backend=webgl&warm=9', { scale: 0.25 });
  console.log('12,000 on this machine:', await p.evaluate(() => { const f = globalThis.__fresnel.birds, t = []; for (let i = 0; i < 160; i++) { const a = performance.now(); f.update(1 / 60); t.push(performance.now() - a); } const e = t.filter((_, i) => i % 2).sort((a, b) => a - b), o = t.filter((_, i) => !(i % 2)).sort((a, b) => a - b); return `${o[40].toFixed(1)} / ${e[40].toFixed(1)} ms`; }));
}
await end();
JJJ
B=webgpu timeout 1500 node ./storm.mjs
