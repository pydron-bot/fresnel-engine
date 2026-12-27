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
cat > ./compat.mjs <<'JJJ'
import { open, end, go } from './open.mjs';
// A phone whose WebGPU is the smaller kind (over OpenGL ES): no storage buffers in the vertex stage, no core features.
const small = () => { const f = GPUAdapter.prototype.requestDevice; GPUAdapter.prototype.requestDevice = async function (d = {}) { const dev = await f.call(this, { ...d, requiredFeatures: [...(d.requiredFeatures ?? [])].filter((x) => x !== 'core-features-and-limits') }); globalThis.__lim = [dev.features.has('core-features-and-limits'), dev.limits.maxStorageBuffersInVertexStage, dev.limits.maxStorageBuffersPerShaderStage]; return dev; }; };
const page = await open('up', 'tier=phone&still=1&warm=2', { init: [small] });
console.log(JSON.stringify(await page.evaluate(() => ({ lim: globalThis.__lim, s: globalThis.__fresnel.stats() }))));
await page.evaluate(() => globalThis.__fresnel.hunt()); await go(page, 2);
await page.screenshot({ path: (await import('./open.mjs')).out + 'compat.png' });
await end();
JJJ
 timeout 1500 node ./compat.mjs
