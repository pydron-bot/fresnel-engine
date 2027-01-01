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
  cacheDir: 'node_modules/.vite-tailor',
  server: { host: '127.0.0.1', port: 0, hmr: false },
  logLevel: 'error',
});
await server.listen();
const browser = await launchGpuBrowser();
try {
  const page = await browser.newPage({ viewport: { width: 760, height: 980 } });
  const errors = [];
  page.on('pageerror', (e) => {
    console.error(e);
    errors.push(e.message);
  });
  page.on('console', (m) => {
    if (m.type() === 'error' || /device lost|THREE.TSL/i.test(m.text())) {
      console.error(m.text().slice(0, 250));
      errors.push(m.text());
    }
  });
  await page.goto(server.resolvedUrls.local[0] + 'studio-person/index.html?garment=overcoat' + (gl ? '&webgl' : ''));
  await page.waitForFunction(() => !!window.setOutfit);
  const counts = [];
  for (const tier of ['Phone', 'High']) {
    await page.selectOption('#tier', { label: tier });
    for (const garment of ['overcoat', 'pleats']) {
      await page.selectOption('#outfit', garment);
      assert.ok(await page.locator('#fitting').isVisible());
      for (const label of ['Front', 'Side', 'Back', 'Three quarter']) {
        await page.selectOption('#fitting', { label });
        const stats = await page.evaluate((g) => window.setOutfit(g), garment);
        assert.equal(stats.backend, gl ? 'WebGL 2' : 'WebGPU');
        const name = [garment, tier, label.replace(' ', '-')].join('-');
        console.log(name, stats.triangles, stats.drawCalls);
        if (tier === 'Phone') counts.push(stats.triangles);
        const pixels = await page.locator('canvas').screenshot(dest ? { path: join(dest, name + '.png') } : {});
        const { channels } = await sharp(pixels).stats();
        assert.ok(channels[0].stdev > 20);
      }
    }
  }
  await page.selectOption('#outfit', 'default');
  assert.ok(await page.locator('#view').isVisible());
  // A grip selected in day clothes must never travel into a fitting.
  await page.selectOption('#tier', { label: 'Phone' });
  await page.selectOption('#view', { label: 'Thumb · wheel' });
  await page.selectOption('#outfit', 'overcoat');
  assert.ok(await page.locator('#view').isHidden());
  assert.equal((await page.evaluate(() => window.setOutfit('overcoat'))).triangles, counts[3]);
  await page.selectOption('#outfit', 'default');
  assert.equal(await page.locator('#view').inputValue(), 'Thumb · wheel');
  assert.deepEqual(errors, []);
  assert.ok(Math.max(...counts) <= 12000);
} finally {
  await browser.close();
  await server.close();
}
