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
cat > ./roost.mjs <<'JJJ'
import { open, end } from './open.mjs';
for (const b of ['webgl', 'webgpu']) {
const page = await open('up', `tier=phone&still=1&warm=4&backend=${b}`, { scale: 0.25 });
console.log(b, await page.evaluate(async () => {
  const { birds, renderer, run, roost, lab, camera } = globalThis.__fresnel, o = [], rest = () => new Promise((r) => setTimeout(r));
  const get = async (k) => birds.chip ? new Float32Array(await renderer.getArrayBufferAsync(birds.chip[k + 'Buffer'])) : birds.page[k];
  const see = async (n) => { const p = await get('place'), w = await get('way'), v = camera.position.clone(); let sit = 0, on = 0, off = 0; for (let i = 0; i < birds.count; i++) if (Math.hypot(w[i * 4], w[i * 4 + 1], w[i * 4 + 2]) < 0.05) { sit++; if (p[i * 4 + 1] > 3) off++; v.set(p[i * 4], p[i * 4 + 1], p[i * 4 + 2]).project(camera); on += v.z < 1 && Math.abs(v.x) < 1 && Math.abs(v.y) < 1; } o.push(`${n}: sitting ${sit}, of them on the screen ${on}, sitting in the air ${off}`); };
  const go = async (s) => { for (let t = 0; t < s; t += 0.5) { run(0.5); await rest(); } };
  await go(4); roost(); for (const s of [6, 6, 6, 6]) { await go(s); await see('told to roost'); }
  roost(); await go(0.5); await see('up, 0.5 s'); roost(); await go(0.2); roost(); await go(0.5); roost(); await go(22); await see('up, down, up, down, 22 s');
  lab.set('scene', 'sea'); await go(2); lab.set('scene', 'lake'); await go(0.5); await see('back from the sea'); birds.scare({ x: 0, y: 1, z: -60 }, 30); await go(0.5); await see('a bang there'); await go(20); await see('20 s later'); roost(); await go(4); await see('up');
  return o.join('\n');
}));
await page.context().close(); }
await end();
JJJ
B=webgpu timeout 1500 node ./roost.mjs
