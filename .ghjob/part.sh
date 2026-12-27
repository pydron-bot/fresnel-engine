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
cat > ./part.mjs <<'JJJ'
import { open, end } from './open.mjs';
for (const q of ['tier=ultra&warm=6', 'tier=medium&warm=6']) {
const page = await open('up', q + '&still=1', { scale: 0.25 });
console.log(await page.evaluate(async () => { const { birds, renderer, run, hunt } = globalThis.__fresnel, o = [], see = async (n) => { const p = new Float32Array(await renderer.getArrayBufferAsync(birds.chip.placeBuffer)), w = new Float32Array(await renderer.getArrayBufferAsync(birds.chip.wayBuffer)), m = new Float32Array(await renderer.getArrayBufferAsync(birds.chip.middleBuffer)); let c = 0, d = 0, wave = 0; const h = birds.world.hunter; for (let i = 0; i < birds.count; i++) { const f = (x, y, z) => Math.hypot(p[i * 4] - x, p[i * 4 + 1] - y, p[i * 4 + 2] - z); c += f(m[0], m[1], m[2]) < 14; d += f(m[0] + h.x, m[1] + h.y, m[2] + h.z) < 8; wave += w[i * 4 + 3] > 0; } o.push(`${n}: within 14 m of the middle ${c}, within 8 m of the falcon ${h.r ? d : '-'} rolling over ${wave}`); };
  run(0.1); await see('calm'); hunt(); for (let t = 0.5; t <= 5; t += 0.5) { run(0.5); await see(t + ' s'); } return o.join('\n'); }));
await page.context().close(); }
await end();
JJJ
 timeout 1500 node ./part.mjs
