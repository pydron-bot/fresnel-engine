import sharp from 'sharp';
import assert from 'node:assert/strict';
import { createServer } from 'vite';
import { launchGpuBrowser } from './headless-gpu.mjs';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';

const dest = process.env.ROADMAP_SHOTS;
if (dest) mkdirSync(dest, { recursive: true });
const gl = process.argv.includes('--webgl');
const server = await createServer({
  cacheDir: 'node_modules/.vite-hands',
  server: { host: '127.0.0.1', port: 0, hmr: false },
  logLevel: 'error',
});
await server.listen();
const browser = await launchGpuBrowser();
try {
  for (const id of ['', 'sienna', 'petrol', 'cornflower']) {
    if (process.env.HAND_MODEL && process.env.HAND_MODEL !== (id || 'chestnut')) continue;
    const page = await browser.newPage({ viewport: { width: 600, height: 600 } });
    page.setDefaultTimeout(120000);
    const errors = [];
    page.on('pageerror', (e) => {
      console.error(e.message);
      errors.push(e.message);
    });
    page.on('console', (m) => {
      if (m.type() === 'error' || /device lost|THREE.TSL/i.test(m.text())) {
        console.error(m.text().slice(0, 300));
        errors.push(m.text());
      }
    });
    await page.goto(server.resolvedUrls.local[0] + 'studio-person/index.html?person=' + id + (gl ? '&webgl' : ''));
    await page.waitForFunction(() => !!window.portrait);
    for (const phone of [true, false]) {
      for (const [name, view] of Object.entries({
        hand: 4,
        cup: 6,
        wheel: 7,
        rail: 8,
        thumbCup: 9,
        thumbWheel: 10,
        thumbRail: 11,
        walk: 0,
      })) {
        const stats = await page.evaluate(
          ([phone, view]) => window.streetView(phone, view, view === 0 ? 'Walk' : 'Rest', 0.33, 0.4, true),
          [phone, view],
        );
        const key = [id || 'chestnut', phone ? 'phone' : 'high', name].join('-');
        console.log(key, stats.triangles, stats.drawCalls, stats.fullTriangles);
        assert.equal(stats.backend, gl ? 'WebGL 2' : 'WebGPU');
        assert.ok(stats.fullTriangles >= stats.triangles);
        if (phone) assert.ok(stats.fullTriangles <= 12000);
        const pixels = await page.locator('canvas').screenshot(dest ? { path: join(dest, key + '.png') } : {});
        assert.ok((await sharp(pixels).stats()).channels[0].stdev > 6);
      }
    }
    assert.deepEqual(errors, []);
    await page.close();
  }
} finally {
  await browser.close();
  await server.close();
}
