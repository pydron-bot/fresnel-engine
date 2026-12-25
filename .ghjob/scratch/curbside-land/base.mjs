import { createServer } from 'vite';
import { launchGpuBrowser } from './headless-gpu.mjs';
const server = await createServer({ configFile: 'vite.config.ts', logLevel: 'error', server: { host: '127.0.0.1', port: 0, strictPort: false, hmr: false, watch: null, fs: { strict: false } } });
await server.listen();
const browser = await launchGpuBrowser('vulkan');
const page = await browser.newPage({ isMobile: true, hasTouch: true, viewport: { width: 852, height: 393 }, serviceWorkers: 'block' });
page.setDefaultTimeout(600000);
await page.goto(`${server.resolvedUrls.local[0]}curbside-city/index.html?map=palmera&play=1&smoke&view=chase&seed=1234&pace=fixed&tier=phone&backend=webgpu`);
await page.waitForFunction(() => window.curbsideDemo && window.__fresnel?.stats?.().frames > 3);
await page.evaluate(() => window.curbsideDemo.curbsideAssetsReady);
await page.waitForFunction(() => document.body.dataset.scene === 'play' && window.curbsideDemo.loop.isRunning);
const drawn = () => page.evaluate(async () => {
  const r = window.curbsideDemo.pipeline.renderer, all = {}; const b = r.backend, draw = b.draw;
  b.draw = function (o, i) { const k = (o.object.name || o.object.parent?.name || o.object.type) + '/' + (o.material.name || o.material.type); all[k] = (all[k] ?? 0) + 1; return draw.call(this, o, i); };
  await new Promise(requestAnimationFrame); for (const k in all) all[k] = 0; await new Promise(requestAnimationFrame);
  const copy = { ...all }; b.draw = draw; const s = window.__fresnel.stats();
  return { draws: s.draws, tris: s.triangles, all: Object.fromEntries(Object.entries(copy).filter(([, n]) => n)) };
});
for (const hour of [13, 16, 19, 22]) for (const [x, z] of [[-30, -193], [-133, -73], [-88, -256]]) for (let k = 0; k < 4; k++) {
  await page.evaluate(async ([x, z, h, k]) => { const d = window.curbsideDemo, a = k * Math.PI / 2; d.setTime(h); d.teleport(x, z, a + Math.PI); d.setLook(a, 0.1); d.camRig.snap(); for (let i = 0; i < 6; i++) await new Promise(requestAnimationFrame); }, [x, z, hour, k]);
  const r = await drawn();
  console.log('BASE', hour, x, z, k, r.draws, r.tris);
  if (r.draws > 152) console.log('  ', JSON.stringify(Object.entries(r.all).sort((a, b) => b[1] - a[1]).map(([k, n]) => n > 1 ? `${k} x${n}` : k)));
}
await browser.close(); await server.close(); process.exit(0);
