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
  const r = window.curbsideDemo.pipeline.renderer, all = {}; const { renderObject } = r; const b = r.backend, draw = b.draw;
  b.draw = function (o, i) { const k = (o.object.name || o.object.parent?.name || o.object.type) + '/' + (o.material.name || o.material.type); all[k] = (all[k] ?? 0) + 1; return draw.call(this, o, i); };
  await new Promise(requestAnimationFrame); await new Promise(requestAnimationFrame);
  for (const k in all) all[k] = 0;
  await new Promise(requestAnimationFrame);
  const copy = { ...all }; b.draw = draw;
  const s = window.__fresnel.stats();
  return { draws: s.draws, tris: s.triangles, all: Object.fromEntries(Object.entries(copy).filter(([, n]) => n)) };
});
for (const [x, z, hour] of [[-90, -120, 19], [51, 444, 13], [-172, -20, 16]]) {
  await page.evaluate(([x, z, h]) => { const d = window.curbsideDemo; d.setTime(h); d.teleport(x, z, 0); }, [x, z, hour]);
  let ok = false;
  for (let n = 0; n < 8 && !ok; n++) ok = await page.evaluate(async () => { for (let f = 0; f < 4; f++) await new Promise(requestAnimationFrame); return window.curbsideDemo.events.start('helicopter-down'); });
  if (!ok) { console.log('none at', x, z); continue; }
  for (const sec of [6, 12, 16]) {
    let best = null;
    for (let k = 0; k < 4; k++) {
      const at = await page.evaluate(async ([sec, k]) => {
        const d = window.curbsideDemo, e = d.events, l = { ...d.livingCity.deps, dt: 1 / 60 };
        if (!k) for (let t = 0; t < sec; t += l.dt) { l.simTime += l.dt; e.world.deps = l; e.director.step(l.dt, e.world); }
        const w = e.where('helicopter-down'); if (!w) return null;
        const a = k * Math.PI / 2, x = w.x + Math.sin(a) * 13, z = w.z + Math.cos(a) * 13;
        d.teleport(x, z, a + Math.PI); d.setLook(a, 0.1); d.camRig.snap();
        for (let i = 0; i < 3; i++) await new Promise(requestAnimationFrame);
        return { x, z, a };
      }, [sec, k]);
      if (!at) break;
      const r = await drawn();
      if (!best || r.draws > best.r.draws) best = { at, r };
    }
    if (!best) break;
    console.log('AT', x, z, sec, best.r.draws, best.r.tris, JSON.stringify(best.at));
    console.log(JSON.stringify(Object.entries(best.r.all).sort((a, b) => b[1] - a[1])));
    globalThis.last = best;
  }
  await page.evaluate(async (at) => { const d = window.curbsideDemo; d.events.stop(); d.teleport(at.x, at.z, at.a + Math.PI); d.setLook(at.a, 0.1); d.camRig.snap(); for (let i = 0; i < 5; i++) await new Promise(requestAnimationFrame); }, last.at);
  const without = await drawn();
  console.log('WITHOUT', without.draws, without.tris, JSON.stringify(Object.entries(without.all).sort((a, b) => b[1] - a[1])));
}
await browser.close(); await server.close(); process.exit(0);
