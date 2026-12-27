set -e; mkdir -p /tmp/scratch; sed -i "s/const k = touched ? 0 : /const k = /" examples/features/flocks/main.ts; grep -c "const k = 1 - Math.exp" examples/features/flocks/main.ts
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
cat > ./finger2.mjs <<'JJJ'
import { open, end } from './open.mjs';
// Do they come to the finger, and stay there? In stopped time, a finger held still.
for (const [view, spots] of [['up', [[40, 300], [350, 250], [195, 480]]], ['side', [[80, 90], [600, 120]]], ['desk', [[200, 300], [1250, 200]]]]) for (const scene of ['lake', 'sea']) {
  const page = await open(view, 'tier=phone&backend=webgl&still=1&scene=' + scene, { scale: 0.25 });
  for (const [x, y] of spots) {
    await page.mouse.move(x, y); await page.mouse.down();
    const at = await page.evaluate(async () => { const { run, birds, fish, camera, stats } = globalThis.__fresnel, o = []; for (let t = 0; t < 16; t++) { run(1); if (t > 7) { const v = (stats().place === 'lake' ? birds : fish).where.clone().project(camera); o.push([(v.x + 1) / 2 * innerWidth, (1 - v.y) / 2 * innerHeight]); } await new Promise((r) => setTimeout(r)); } return [0, 1].map((k) => Math.round(o.reduce((s, p) => s + p[k], 0) / o.length)); });
    await page.mouse.up();
    console.log(`${view} ${scene}: finger at ${x},${y}; thick of the flock 8 to 16 s later at ${at}`);
  }
  await page.context().close();
}
await end();
JJJ
 timeout 1500 node ./finger2.mjs
