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
cat > ./reeds.mjs <<'JJJ'
import { open, end } from './open.mjs';
// Held upright: how much of the flock in the water stands behind the front reeds, for two minutes, with them as close as before and as now.
const page = await open('up', 'tier=phone&backend=webgl&still=1', { scale: 0.25 });
console.log(await page.evaluate(async () => {
  const { run, birds, camera, hunt } = globalThis.__fresnel, sum = { 0.45: 0, 0.62: 0 }, worst = { 0.45: 0, 0.62: 0 }, half = { 0.45: 0, 0.62: 0 }; let n = 0;
  const beds = [[-7.5, 9, 3.4], [8.5, 10, 3.6]];
  for (let t = 0; t < 150; t++) { if (t % 16 === 5) hunt(); run(1); n++;
    for (const k of [0.45, 0.62]) { let hid = 0, m = 0; const p = birds.page.place; for (let i = 0; i < birds.count; i += 5) { m++; const a = (p[i * 4] - camera.position.x) / (camera.position.z - p[i * 4 + 2]); if (beds.some(([x, z, r]) => a > ((x - r) * k) / z && a < ((x + r) * k) / z)) hid++; } hid /= m; sum[k] += hid; worst[k] = Math.max(worst[k], hid); half[k] += hid > 0.5; }
    await new Promise((r) => setTimeout(r)); }
  return JSON.stringify({ mean: [sum[0.45] / n, sum[0.62] / n], worst, 'seconds more than half hidden, of 150': half });
}));
await end();
JJJ
 timeout 1500 node ./reeds.mjs
