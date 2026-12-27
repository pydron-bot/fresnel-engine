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
cat > ./keep.mjs <<'JJJ'
import { open, end } from './open.mjs';
// How much of the flock is on the screen, for two minutes, with the hunter every 16 s.
for (const [view, q] of [['up', 'tier=phone'], ['side', 'tier=phone'], ['desk', 'tier=medium'], ['desk', 'tier=ultra'], ['side', 'tier=phone&count=7001'], ['up', 'tier=phone&count=5333&scene=sea']]) {
  const page = await open(view, q + '&backend=webgl&still=1', { scale: 0.25 });
  console.log(await page.evaluate(async (sea) => {
    const { run, birds, fish, camera, hunt, lab } = globalThis.__fresnel; if (sea) lab.set('scene', 'sea');
    const f = sea ? fish : birds, out = [], v = camera.position.clone(), bar = document.querySelector('.flock-bar').getBoundingClientRect(), top = 40;
    const seen = (y) => { let on = 0, under = 0; const p = f.page.place; for (let i = 0; i < f.count; i += 7) { v.set(p[i * 4], y * p[i * 4 + 1], p[i * 4 + 2]).project(camera); const X = (v.x + 1) / 2 * innerWidth, Y = (1 - v.y) / 2 * innerHeight; if (v.z < 1 && X > 0 && X < innerWidth && Y > 0 && Y < innerHeight) { on++; if (Y < top || (X > bar.left && X < bar.right && Y > bar.top && Y < bar.bottom)) under++; } } const n = Math.ceil(f.count / 7); return [on / n, under / n]; };
    let low = 1, sum = 0, lowR = 1, sumR = 0, n = 0, hid = 0; 
    for (let t = 0; t < 120; t += 1) {
      if (t % 16 === 5) hunt();
      run(1);
      const [a, u] = seen(1), [r] = sea ? [0] : seen(-1);
      v.copy(f.where).project(camera);
      if (t % 6 === 0) out.push(`${t}:${v.x.toFixed(2)},${v.y.toFixed(2)},${(a * 100).toFixed(0)}%/${(r * 100).toFixed(0)}%`);
      low = Math.min(low, a); lowR = Math.min(lowR, r); sum += a; sumR += r; hid += u; n++;
      await new Promise((r) => setTimeout(r));
    }
    return `seen: least ${low.toFixed(2)} mean ${(sum / n).toFixed(2)}; reflection least ${lowR.toFixed(2)} mean ${(sumR / n).toFixed(2)}; behind buttons mean ${(hid / n).toFixed(2)}\n  thick at x,y (-1..1), birds/reflection on screen: ${out.join(' ')}`;
  }, q.includes('sea')));
  await page.context().close();
}
await end();
JJJ
 timeout 1500 node ./keep.mjs
