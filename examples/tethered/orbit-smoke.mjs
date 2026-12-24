import { chromium } from 'playwright';
import { createServer } from 'vite';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';
const dir = process.env.TETHER_PROOF;
const server = await createServer({
  configFile: fileURLToPath(new URL('../../vite.config.ts', import.meta.url)),
  server: { hmr: false, host: '127.0.0.1', port: 0 },
});
const maps = (process.env.TETHER_MAPS ?? 'terminal,yard,deepcut,smelter,railhead,basin,nightfall').split(',');
let browser;
try {
  await server.listen();
  browser = await chromium.launch({
    headless: false,
    args: [
      '--use-angle=vulkan',
      '--enable-features=Vulkan,VulkanFromANGLE',
      '--disable-features=Vaapi,VaapiVideoDecoder',
    ],
  });
  for (const tier of (process.env.TETHER_TIERS ?? 'high,phone').split(',')) {
    const phone = tier === 'phone';
    const context = await browser.newContext({
      viewport: phone ? { width: 844, height: 390 } : { width: 1200, height: 680 },
      hasTouch: phone,
      isMobile: phone,
      serviceWorkers: 'block',
    });
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', (e) => {
      errors.push(e.message);
      console.error(e.stack);
    });
    page.on('console', (m) => {
      if (m.type() === 'error') {
        errors.push(m.text());
        console.error(m.text().slice(0, 300));
      }
    });
    for (const map of maps) {
      const url =
        server.resolvedUrls.local[0] +
        'tethered/index.html?autoplay&seed=71&map=' +
        map +
        '&tier=' +
        tier +
        (phone ? '&backend=webgl' : '');
      await page.goto(url);
      await page.waitForFunction(() => window.__tether?.renderer?.pipeline?.stats?.draws > 0, null, {
        timeout: 90000,
      });
      const info = await page.evaluate(async () => {
        const { renderer: r } = window.__tether;
        const p = r.pipeline;
        const frame = () => new Promise((resolve) => requestAnimationFrame(resolve));
        for (let i = 0; i < 48; i++) await frame();
        const times = [],
          calls = [],
          tris = [];
        for (let i = 0; i < 60; i++) {
          const start = performance.now();
          await frame();
          times.push(performance.now() - start);
          calls.push(p.stats.draws);
          tris.push(p.stats.triangles);
        }
        const med = (a) => Math.round(a.sort((a, b) => a - b)[a.length >> 1] * 10) / 10;
        return {
          orbit: r.orbit?.group.children.length,
          skyline: r.skyline.group.children.length,
          beacon: r.beacon?.group.children.length,
          lights: r.flashLights.length,
          points: (() => {
            let n = 0;
            r.scene.traverse((o) => (n += o.isPointLight ? 1 : 0));
            return n;
          })(),
          map: r.world.map.id,
          backend: p.backendName,
          tier: p.tier,
          draws: med(calls),
          tris: med(tris),
          frameMs: med(times),
          camera: r.camera.position.toArray().map(Math.round),
          quality: r.currentQuality,
          failed: p.failed ?? null,
        };
      });
      console.log(map, JSON.stringify(info));
      if (dir) await page.screenshot({ path: dir + '/' + map + '-' + tier + '.jpg', quality: 91 });
      if (dir) {
        await page.evaluate(() => {
          const r = window.__tether.renderer;
          const render = r.render.bind(r);
          const relay = r.world.relay;
          r.render = (alpha, view, dt) =>
            render(
              alpha,
              {
                mode: 'free',
                id: 0,
                pos: relay
                  ? { x: relay.x + 12, y: relay.y + 5.5, z: relay.z }
                  : { x: 23, y: r.world.map.terrain ? 18 : 8, z: 12 },
                yaw: relay ? Math.PI / 2 : 1.2,
                pitch: relay ? -0.24 : 0.07,
              },
              dt,
            );
        });
        await page.waitForTimeout(650);
        await page.screenshot({ path: dir + '/' + map + '-' + tier + '-vista.jpg', quality: 91 });
      }
      assert.equal(info.orbit, phone ? 2 : 4);
      assert.equal(info.lights, 16);
      // A real point light costs every pixel, lit or not: flashes live in the clustered list, which skips those that are out.
      assert.equal(info.points, 0);
      if (phone) assert.equal(info.skyline, 2);
      assert.equal(info.map, map);
      assert.equal(info.beacon, map === 'nightfall' ? 3 : undefined);
      assert.equal(info.backend, phone ? 'WebGL 2' : 'WebGPU');
      assert.ok(!info.failed);
      assert.equal(info.tier, tier);
    }
    await context.close();
    assert.deepEqual(errors, []);
  }
} finally {
  await browser?.close();
  await server.close();
}
