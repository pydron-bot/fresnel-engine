import { createServer } from 'vite';
import { launchGpuBrowser } from './headless-gpu.mjs';
import { mkdirSync } from 'node:fs';
import assert from 'node:assert/strict';
const shots = process.env.ROADMAP_SHOTS;
if (shots) mkdirSync(shots, { recursive: true });
const host = await createServer({
  cacheDir: 'node_modules/.vite-orchard',
  server: { host: '127.0.0.1', port: 0, hmr: false },
  logLevel: 'error',
});
await host.listen();
const browser = await launchGpuBrowser();
try {
  for (const tier of ['phone', 'high']) {
    const phone = tier === 'phone';
    const page = await browser.newPage({
      viewport: phone ? { width: 360, height: 740 } : { width: 1280, height: 760 },
      hasTouch: phone,
    });
    const errors = [];
    page.on('pageerror', (e) => {
      errors.push(e.message);
      console.error(e.message);
    });
    page.on('console', (m) => {
      if (m.type() === 'error') {
        errors.push(m.text());
        console.error(m.text().slice(0, 260));
      }
    });
    const snap = async (name) => {
      if (shots) await page.screenshot({ path: shots + '/' + tier + '-' + name + '.png' });
    };
    await page.goto(
      host.resolvedUrls.local[0] +
        'features/tree-designer/index.html?tier=' +
        tier +
        '&backend=' +
        (phone ? 'webgl' : 'webgpu'),
    );
    await page.waitForFunction(() => !!window.__orchard, null, { timeout: 125000 });
    const initial = await page.evaluate(async () => {
      const o = window.__orchard;
      // Hold the camera and motion still while reading back the large software-rendered frame.
      await o.renderer.setAnimationLoop(null);
      o.renderer.info.reset();
      o.draw(0.2);
      return { kinds: new Set(o.kinds).size, backend: o.backend, age: o.age, ...o.stats() };
    });
    console.log(tier, initial);
    assert.equal(initial.kinds, 30);
    assert.equal(initial.backend, phone ? 'WebGL 2' : 'WebGPU');
    assert.equal(initial.age, 75);
    assert.equal(
      initial.counts.reduce((s, v) => s + v),
      180,
    );
    if (phone) assert.ok(initial.draws <= 165 && initial.triangles <= 310000);
    await snap('cherry');
    if (phone)
      await page
        .getByRole('button', { name: /Panel|☰/ })
        .first()
        .tap();
    await page
      .locator('select')
      .filter({ has: page.locator('option[value=weeping_willow]') })
      .selectOption('weeping_willow');
    const age = page.locator('input[type="range"][max="100"][min="1"]').first();
    await age.focus();
    for (const [key, years] of [
      ['Home', 1],
      ['End', 100],
    ]) {
      await age.press(key);
      await page.waitForFunction((y) => window.__orchard.age === y, years, { timeout: 125000 });
      await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => r()))));
      const result = await page.evaluate(() => {
        window.__orchard.renderer.info.reset();
        window.__orchard.draw(0.2);
        return window.__orchard.stats();
      });
      console.log(years, result);
      assert.equal(
        result.counts.reduce((s, v) => s + v),
        180,
      );
      if (phone) assert.ok(result.draws <= 165 && result.triangles <= 310000);
      await snap('year-' + years);
    }
    assert.deepEqual(errors, []);
    await page.close();
  }
} finally {
  await browser.close();
  await host.close();
}
