import { preview } from 'vite';
import { launchGpuBrowser } from '../../scripts/headless-gpu.mjs';
import { mkdirSync } from 'node:fs';
import assert from 'node:assert/strict';
const server = await preview({
  configFile: 'tools/editor/vite.config.ts',
  preview: { host: '127.0.0.1', port: 0 },
});
const browser = await launchGpuBrowser();
const folder = process.env.ROADMAP_SHOTS;
if (folder) mkdirSync(folder, { recursive: true });
try {
  for (const phone of [true, false]) {
    const start = Date.now();
    const label = phone ? 'phone' : 'desktop';
    const page = await browser.newPage({
      hasTouch: phone,
      viewport: phone ? { width: 844, height: 390 } : { width: 1120, height: 740 },
    });
    const errors = [];
    page.on('pageerror', (e) => {
      errors.push(e.message);
      console.error(e.message);
    });
    page.on('console', (m) => {
      if (m.type() === 'error') console.error(m.text().slice(0, 250));
    });
    const click = async (id) => (phone ? page.tap('#' + id) : page.click('#' + id));
    const ready = () =>
      page.waitForFunction(() => window.__roads?.view.metrics.draws > 0, null, { timeout: 60000 });
    const frame = () =>
      page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => r()))));
    const state = () => page.evaluate(() => window.__roads.view.metrics);
    const shot = async (name) => {
      await frame();
      const m = await state();
      console.log(label, name, JSON.stringify(m));
      assert.equal(m.pipelines, 0);
      if (process.argv.includes('--webgpu')) assert.match(m.backend, /webgpu/i);
      if (folder) await page.screenshot({ path: folder + '/' + label + '-' + name + '.jpg', quality: 94 });
      assert.ok(m.draws > 0 && m.draws <= 165 && m.triangles > 0 && m.triangles <= 310000 && !m.failed);
    };
    await page.goto(
      server.resolvedUrls.local[0] +
        'world.html?world=town&probe' +
        (process.argv.includes('--webgpu') ? '' : '&webgl'),
    );
    await ready();
    console.log(label, Date.now() - start, 'ms to first frame');
    await click('play');
    for (const light of ['day', 'dusk']) {
      if (light === 'dusk') {
        await click('light');
        await frame();
        await click('play');
      }
      for (const view of ['above', 'street', 'car']) {
        await shot(light + '-' + view);
        await click('eye');
      }
    }
    await click('edit');
    await click('town');
    await page.locator('#cars').fill('0');
    await page.locator('#people').fill('0');
    await click('saveTown');
    await click('play');
    await frame();
    assert.equal((await state()).cars, 0);
    assert.equal((await state()).walkers, 0);
    await click('undo');
    await click('play');
    await frame();
    assert.ok((await state()).cars > 0 && (await state()).walkers > 0);
    assert.deepEqual(errors, []);
    await page.close();
  }
} finally {
  await browser.close();
  await server.close();
}
