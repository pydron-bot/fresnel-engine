import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { createServer } from 'vite';
import { fileURLToPath } from 'node:url';
const dir = process.env.AFTER_PROOF;
const server = await createServer({
  configFile: fileURLToPath(new URL('../../vite.config.ts', import.meta.url)),
  server: { hmr: false, host: '127.0.0.1', port: 0 },
});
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
  for (const tier of (process.env.AFTER_TIERS ?? 'phone,high').split(',')) {
    const phone = tier === 'phone';
    const page = await browser.newPage({
      viewport: phone ? { width: 844, height: 390 } : { width: 1256, height: 712 },
      hasTouch: phone,
      isMobile: phone,
      serviceWorkers: 'block',
    });
    page.setDefaultTimeout(120000);
    const errors = [];
    page.on('pageerror', (e) => {
      console.error(e.stack);
      errors.push(e.message);
    });
    page.on('console', (m) => {
      if (m.type() === 'error') {
        console.error(m.text().slice(0, 290));
        errors.push(m.text().slice(0, 90));
      }
    });
    const query = process.env.AFTER_QUERY ?? 'afterhours=1&view=chase&play=1';
    await page.goto(
      server.resolvedUrls.local[0] +
        'curbside-city/index.html?seed=1234&tier=' +
        tier +
        (phone ? '&backend=webgl' : '') +
        '&' +
        query,
    );

    if (query.includes('afterhours=1') && !/(look|demo|bench)/.test(query))
      await page.locator('#night-go').click();
    await page.waitForFunction(() => window.__fresnel?.stats?.().frames > 25);
    const stats = await page.evaluate(async () => {
      const { scene, car, city, cityNeon, camera, sky, pipeline } = window.curbsideDemo;
      const f = () => new Promise((r) => requestAnimationFrame(r));
      const times = [],
        draws = [],
        triangles = [];
      for (let i = 0; i < 40; i++) {
        const t = performance.now();
        await f();
        times.push(performance.now() - t);
        draws.push(pipeline.stats.draws);
        triangles.push(pipeline.stats.triangles);
      }
      const median = (a) => a.sort((a, b) => a - b)[a.length >> 1];
      const extra = scene.getObjectByName('after-hours');
      const paint = [];
      car.group.traverse((o) => {
        if (o.material?.name) paint.push([o.material.name, o.material.userData.afterHours]);
      });
      return {
        tier: pipeline.tier,
        backend: pipeline.backendName,
        medianMs: median(times),
        draws: median(draws),
        triangles: median(triangles),
        hour: sky.hour,
        night: sky.night,
        pos: car.position.toArray(),
        camera: camera.position.toArray(),
        fog: [scene.fog.near, scene.fog.far],
        lots: cityNeon?.buildings.length,
        lamps: city.props?.lampPositions.length,
        extra: extra?.children.map((o) => [o.name, o.geometry.drawRange.count / 6]),
        paint: paint.slice(-4),
      };
    });
    console.log(tier, JSON.stringify(stats));
    if (dir) await page.screenshot({ path: dir + '/' + tier + '.jpg', quality: 94 });
    if (dir) {
      await page.keyboard.down('w');
      await page
        .waitForFunction(() => Math.abs(window.curbsideDemo.car.speed) > 12, null, { timeout: 4500 })
        .catch(() => {});
      await page.waitForTimeout(850);
      await page.keyboard.up('w');
      await page.screenshot({ path: dir + '/' + tier + '-road.jpg', quality: 94 });
    }
    if (query.includes('afterhours=1')) {
      assert.equal(stats.extra?.length, 2);
      const [facades, lamps] = stats.extra;
      assert.ok(facades[1] > 0 && facades[1] <= (phone ? 192 : 768));
      assert.ok(lamps[1] > 0 && lamps[1] <= (phone ? 52 : 176));
      assert.ok(stats.paint.some(([, coated]) => coated));
    } else {
      assert.equal(stats.extra, undefined);
      assert.ok(!stats.paint.some(([, coated]) => coated));
    }
    assert.equal(stats.tier, tier);
    assert.equal(stats.backend, phone ? 'WebGL 2' : 'WebGPU');
    assert.deepEqual(errors, []);
    await page.close();
  }
} finally {
  await browser?.close();
  await server.close();
}
