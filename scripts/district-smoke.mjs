import { createServer } from 'vite';
import { launchGpuBrowser } from './headless-gpu.mjs';
import { PNG, jpegjs } from 'playwright-core/lib/utilsBundle';
import { mkdirSync, writeFileSync } from 'node:fs';
import assert from 'node:assert/strict';
const dest = process.env.ROADMAP_SHOTS;
if (dest) mkdirSync(dest, { recursive: true });
// BUILDINGS_CACHE keeps the dev server's packages away from other checkouts that share node_modules.
const host = await createServer({ cacheDir: process.env.BUILDINGS_CACHE ?? 'node_modules/.vite-buildings', server: { host: '127.0.0.1', port: 0, hmr: false }, logLevel: 'error' });
await host.listen();
const browser = await launchGpuBrowser();
const backend = process.argv.includes('--webgpu') ? 'webgpu' : 'webgl';
const errors = [];
try {
  const p = await browser.newPage({ viewport: { width: 844, height: 390 }, hasTouch: true });
  p.on('pageerror', (e) => {
    console.error(e.message);
    errors.push(e.message);
  });
  p.on('console', (m) => {
    if (m.type() === 'error' || m.text().includes('THREE.TSL')) {
      console.error(m.text().slice(0, 225));
      errors.push(m.text().slice(0, 100));
    }
  });
  const ready = () => p.waitForFunction(() => window.__district?.ready, null, { timeout: 120000 });
  async function shot(name) {
    await ready();
    await p.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));
    const png = PNG.sync.read(await p.screenshot());
    const colors = new Set();
    for (let i = 0; i < png.data.length; i += 120) colors.add(png.data.readUInt32BE(i));
    assert.ok(colors.size > 160, 'blank ' + name);
    if (dest) writeFileSync(dest + '/' + name + '.jpg', jpegjs.encode(png, 94).data);
    console.log(name, await p.locator('#stats').textContent());
  }
  for (const style of (process.env.STYLES ?? 'keys shop mixed').split(' ')) {
    await p.goto(
      host.resolvedUrls.local[0] +
        'features/buildings/index.html?style=' +
        style +
        '&tier=phone&backend=' +
        backend,
      { timeout: 120000 },
    );
    await shot(style);
    assert.match(await p.locator('#stats').textContent(), /Phone/);
    const arrow = await p.locator('header a').boundingBox(),
      heading = await p.locator('header h1').boundingBox();
    assert.ok(heading.x >= arrow.x + arrow.width + 6);
    if (style === 'city') {
      // At the original near/mid boundary the coverage must go through
      // intermediate values in a single draw, instead of popping in one step.
      const phases = [];
      for (const delta of [-5, -2, 0, 2, 5]) {
        phases.push(
          await p.evaluate(async (delta) => {
            const a = window.__district;
            await a.renderer.setAnimationLoop(null);
            const { building, x, z } = a.district.lots[0];
            const range = building.width / 2 + 21 + delta;
            a.camera.position.set(x - Math.sqrt(range ** 2 - z ** 2), 2, 0);
            a.orbit.target.set(x, 4, z);
            a.draw();
            const g = a.district.group.children[0].geometry;
            return g.index.getX(0) === 0 ? g.attributes.transition.getX(0) : 0;
          }, delta),
        );
        await shot('walk-' + (delta + 5));
      }
      console.log('Near coverage', phases);
      assert.deepEqual(phases, [1, 0.75, 0.5, 0.25, 0]);
      await p.evaluate(async () => {
        const a = window.__district;
        a.fit();
        await a.renderer.setAnimationLoop(a.draw);
      });
    }
    assert.equal(
      await p.evaluate(() => !!window.__district.renderer.backend.isWebGPUBackend),
      backend === 'webgpu',
    );
    if (style === 'tower') {
      await p.locator('#compare').tap();
      await shot('sidewalk');
      await p.locator('#house').tap();
    }
    if (style === 'skyline') {
      assert.equal(await p.evaluate(() => window.__district.district.lots.length), 60);
      for (const x of [0, 0.25, 0.5]) {
        await p.evaluate((x) => {
          const a = window.__district;
          a.camera.position.set(x, 41, 380);
          a.draw();
        }, x);
        await shot('distant-' + x);
      }
      assert.ok(await p.evaluate(() => window.__district.renderer.info.render.drawCalls <= 16));
    }
    if (style === 'keys') {
      await p.locator('#edit').tap();
      await p.getByLabel(/^Lock Width/).tap();
      await p.getByText('Roll what is not locked').tap();
      await ready();
      assert.equal(await p.evaluate(() => window.__district.recipe.width), 10);
      await p.locator('#reset').tap();
      await p.locator('#close').tap();
      await ready();
      await p.getByText('Shape', { exact: true }).tap();
      const grip = p.getByLabel('Drag width', { exact: true });
      await grip.waitFor();
      const box = await grip.boundingBox();
      await p.mouse.move(box.x + 22, box.y + 22);
      await p.mouse.down();
      await p.mouse.move(box.x + 52, box.y + 22);
      await p.mouse.up();
      await ready();
      assert.ok(await p.evaluate(() => window.__district.recipe.width > 10));
      await shot('handles');
      await p.getByText('Shape', { exact: true }).tap();
      await p.locator('#compare').tap();
      await shot('keys-levels');
    }
    if (style === 'mixed' || style === 'city') {
      const cost = await p.evaluate(async () => {
        const a = window.__district,
          r = a.renderer,
          api = r.backend,
          create = api.createRenderPipeline;
        await r.setAnimationLoop(null);
        let pipelines = 0,
          draws = 0,
          triangles = 0;
        api.createRenderPipeline = function (...args) {
          pipelines++;
          return create.apply(this, args);
        };
        try {
          for (let i = 0; i <= 20; i++) {
            const x = i * 16 - 160;
            a.camera.position.set(x, 2, 0);
            a.orbit.target.set(x + 8, 2, -9);
            a.draw();
            draws = Math.max(draws, r.info.render.drawCalls);
            triangles = Math.max(triangles, r.info.render.triangles);
          }
        } finally {
          api.createRenderPipeline = create;
          a.fit();
          await r.setAnimationLoop(a.draw);
        }
        return { draws, triangles, pipelines, lots: a.district.lots.length + a.district.cottages.length };
      });
      console.log(cost);
      assert.equal(cost.lots, 40);
      assert.ok(cost.draws <= 165 && cost.triangles <= 310000);
      assert.equal(cost.pipelines, 0);
    }
    if (style === 'garage') {
      await p.locator('#compare').tap();
      await p.waitForFunction(() => window.__district.distance > 6);
      await p.locator('#compare').tap();
      await shot('garage-up');
      const s = await p.evaluate(() => window.__district.distance);
      await p.locator('#village').tap();
      await p.waitForFunction((s) => window.__district.distance < s - 2, s);
      await p.locator('#house').tap();
    }
    if (['city', 'factory', 'tower', 'stone', 'garage'].includes(style)) {
      await p.locator('#far').tap();
      assert.ok(await p.evaluate(() => Math.abs(window.__district.orbit.getDistance() - 300) < 0.001));
      await shot(style + '-300');
      await p.evaluate(() => window.__district.fit());
    }
    await p.locator('#day').tap();
    await shot(style + (style === 'skyline' ? '-day' : '-dusk'));
  }
  await p.goto(
    host.resolvedUrls.local[0] + 'features/buildings/index.html?style=shop&tier=high&backend=' + backend,
  );
  await ready();
  await shot('high');
  assert.match(await p.locator('#stats').textContent(), /High/);
  assert.deepEqual(errors, []);
} finally {
  await browser.close();
  await host.close();
}
