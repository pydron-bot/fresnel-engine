import { createServer } from 'vite';
import { launchGpuBrowser } from './headless-gpu.mjs';
import { PNG, jpegjs } from 'playwright-core/lib/utilsBundle';
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';

const shots = process.env.ROADMAP_SHOTS;
if (shots) mkdirSync(shots, { recursive: true });
const host = await createServer({
  cacheDir: process.env.BUILDINGS_CACHE ?? 'node_modules/.vite-cottage',
  server: { host: '127.0.0.1', port: 0, hmr: false },
  logLevel: 'error',
});
await host.listen();
const browser = await launchGpuBrowser();
const portrait = { width: 390, height: 780 },
  landscape = { width: 844, height: 390 };
async function capture(p, name) {
  await p.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => r()))));
  assert.ok(
    await p.evaluate(() => {
      const { draws, triangles } = window.__fresnel.stats();
      return document
        .getElementById('stats')
        .textContent.includes(draws + ' draws · ' + triangles.toLocaleString() + ' triangles');
    }),
    'stale counters ' + name,
  );
  const png = PNG.sync.read(await p.screenshot());
  const colors = new Set();
  for (let i = 0; i < png.data.length; i += 64) colors.add(png.data.readUInt32BE(i));
  assert.ok(colors.size > 220, 'blank ' + name);
  if (shots) writeFileSync(shots + '/' + name + '.jpg', jpegjs.encode(png, 92).data);
  console.log(name, colors.size);
}
async function open(backend, mode, viewport) {
  const p = await browser.newPage({ viewport, hasTouch: true });
  const errors = [];
  p.on('pageerror', (e) => errors.push(e.message));
  p.on('console', (m) => {
    if (m.type() === 'error' || m.text().includes('THREE.TSL:')) {
      errors.push(m.text().slice(0, 180));
      console.log(errors.at(-1));
    }
  });
  await p.goto(host.resolvedUrls.local[0] + 'features/buildings/index.html?tier=phone&backend=' + backend + mode);
  await p.waitForFunction(() => window.__cottages?.ready);
  assert.equal(await p.evaluate(() => !!window.__cottages.renderer.backend.isWebGPUBackend), backend === 'webgpu');
  return {
    p,
    async close() {
      await p.close();
      assert.deepEqual(errors, []);
    },
  };
}
try {
  for (const backend of ['webgl', 'webgpu']) {
    const { p, close } = await open(backend, '&village=40', portrait);
    const run = async () =>
      p.evaluate(async () => {
        const a = window.__cottages,
          r = a.renderer,
          api = r.backend;
        await r.setAnimationLoop(null);
        const create = api.createRenderPipeline;
        let pipelines = 0,
          triangles = 0,
          draws = 0;
        api.createRenderPipeline = function (...args) {
          pipelines++;
          return create.apply(this, args);
        };
        try {
          for (let i = 0; i < 30; i++) {
            const z = 270 - i * 10.6;
            a.orbit.target.set(0, 1, 0);
            a.camera.position.set(3 * Math.sin(i), Math.max(2, z * 0.23), z);
            if (i >= 26) {
              const { x, y, z, turn } = a.sites[i - 26];
              a.orbit.target.set(x, y + 1.5, z);
              a.camera.position.set(x + 7 * Math.sin(turn), y + 1.6, z + 7 * Math.cos(turn));
              a.orbit.update();
            }
            a.draw();
            triangles = Math.max(triangles, r.info.render.triangles);
            draws = Math.max(draws, r.info.render.drawCalls);
          }
        } finally {
          api.createRenderPipeline = create;
          await r.setAnimationLoop(a.draw);
        }
        return {
          draws,
          triangles,
          pipelines,
          seeds: new Set(a.sites.map((s) => s.house.recipe.seed)).size,
          heights: new Set(a.sites.map((s) => s.y)).size,
        };
      });
    const check = async () => {
      const s = await run();
      console.log(backend, s);
      assert.equal(s.seeds, 40);
      assert.ok(s.heights > 10);
      assert.ok(s.draws >= 4 && s.draws <= 165 && s.triangles >= 42000 && s.triangles <= 310000);
      assert.equal(s.pipelines, 0);
    };
    await check();
    await p.setViewportSize(landscape);
    await p.locator('#home').tap();
    await capture(p, 'village-' + backend);
    await p.evaluate((mode) => {
      const r = window.__cottages.renderer;
      window.lostView = r;
      if (mode === 'webgpu') r.backend.device.destroy();
      else r.domElement.getContext('webgl2').getExtension('WEBGL_lose_context').loseContext();
    }, backend);
    await p.waitForFunction(
      () =>
        window.lostView !== window.__cottages.renderer && !document.body.innerText.includes('Restoring graphics'),
    );
    const frames = await p.evaluate(() => window.__fresnel.stats().frames);
    await p.waitForFunction((n) => window.__fresnel.stats().frames > n + 2, frames);
    await capture(p, 'restored-' + backend);
    await check();
    await close();
  }
  const { p, close } = await open('webgl', '&style=cottage', portrait);
  await capture(p, 'portrait');
  await p.locator('#edit').tap();
  await p.locator('#roll').tap();
  await p.waitForFunction(() => window.__cottages.sites[0].house.recipe.seed === 8 && window.__cottages.ready);
  await p.getByLabel('Width', { exact: true }).press('ArrowRight');
  await p.waitForFunction(() => window.__cottages.sites[0].house.recipe.width === 8.5 && window.__cottages.ready);
  await capture(p, 'controls');
  await p.locator('#close').tap();
  await p.setViewportSize(landscape);
  await capture(p, 'landscape');
  await p.locator('#compare').tap();
  await p.waitForFunction(() => window.__cottages.sites.length === 4 && window.__cottages.ready);
  await capture(p, 'phone-compare');
  await p.setViewportSize({ width: 1120, height: 720 });
  const set = async (spec = {}, evening = false, mode = 'house') =>
    p.evaluate(async (args) => window.__cottages.set(...args), [spec, evening, mode]);
  await set({}, false, 'compare');
  await capture(p, 'compare');
  await set();
  await capture(p, 'noon');
  await set({}, true);
  await capture(p, 'evening');
  await set({ width: 6, depth: 4.8, rise: 2 });
  await capture(p, 'small');
  await set({ width: 12, depth: 9, bays: 5, floors: 2, rise: 4.2 });
  await capture(p, 'large');
  for (let seed = 1; seed <= 8; seed++) {
    await set({ seed });
    await capture(p, 'seed' + seed);
  }
  await set();
  for (const d of [5, 25, 80, 300]) {
    await p.evaluate(
      (m) => window.__cottages.look(m, m < 10 ? -0.21 : 0, m < 10 ? 0.03 : 0.12, Math.max(1, m / 18)),
      d,
    );
    await capture(p, 'distance' + d);
  }
  await p.evaluate(() => {
    const { orbit, camera } = window.__cottages;
    orbit.target.set(0, 1.4, 3);
    camera.position.set(-1.1, 1.63, 5.7);
    camera.zoom = 1;
    camera.updateProjectionMatrix();
    orbit.update();
  });
  await capture(p, 'doorstep');
  await close();
} finally {
  await browser.close();
  await host.close();
}
