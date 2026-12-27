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
cat > ./big.mjs <<'JJJ'
import { open, end } from './open.mjs';
// The most there can be: 100,000 and, by ?count=, 200,000 on the chip.
for (const q of ['tier=ultra&warm=3', 'tier=ultra&count=200000&warm=1']) {
  const page = await open('up', q + '&still=1', { scale: 0.25 });
  console.log(await page.evaluate(async () => {
    const { birds, fish, renderer, run, hunt, roost, stats, lab } = globalThis.__fresnel, o = [];
    const see = async (n) => { for (const f of [birds, fish]) { const p = new Float32Array(await renderer.getArrayBufferAsync(f.chip.placeBuffer)), w = new Float32Array(await renderer.getArrayBufferAsync(f.chip.wayBuffer)); let bad = 0, low = 0, x = 0, y = 0, z = 0, near = 0; const N = f.count, m = f.where; for (let i = 0; i < N * 4; i++) bad += !Number.isFinite(p[i]) + !Number.isFinite(w[i]); for (let i = 0; i < N; i++) { x += p[i * 4] / N; y += p[i * 4 + 1] / N; z += p[i * 4 + 2] / N; low += Math.hypot(w[i * 4], w[i * 4 + 1], w[i * 4 + 2]) < 0.05; near += Math.hypot(p[i * 4] - m.x, p[i * 4 + 1] - m.y, p[i * 4 + 2] - m.z) < f.world.home.r; } o.push(`${n}: ${N} bad ${bad} sitting ${low} middle ${[x, y, z].map(Math.round)} where ${m.toArray().map(Math.round)} home ${Object.values(f.world.home).map(Math.round)} within r of where ${(near / N).toFixed(2)}`); } };
    o.push(JSON.stringify(stats())); await see('start');
    hunt(); run(1.5); await see('falcon'); birds.call({ x: birds.world.home.x, y: birds.world.home.y, z: birds.world.home.z }, 40); for (let i = 0; i < 20; i++) birds.step(); await see('called into one spot');
    return o.join('\n');
  }));
  await page.context().close();
}
await end();
JJJ
B=webgpu timeout 1500 node ./big.mjs
