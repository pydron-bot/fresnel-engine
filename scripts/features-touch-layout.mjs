// Check phone controls and the backing buffer after rotation, using the production pages.
import { preview } from 'vite';
import { launchGpuBrowser } from './headless-gpu.mjs';
import { resolve } from 'node:path';
import assert from 'node:assert/strict';
const server = await preview({
  build: { outDir: resolve(process.argv[2] ?? 'dist-demo') },
  preview: { port: 0, host: '127.0.0.1' },
  logLevel: 'error',
});
const browser = await launchGpuBrowser();
try {
  for (const name of ['roadmap', 'rooms', 'storm', 'furnishings', 'vehicles']) {
    const page = await browser.newPage({
      isMobile: true,
      hasTouch: true,
      viewport: { width: 390, height: 844 },
      deviceScaleFactor: 1,
    });
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    page.on('response', (r) => {
      if (r.status() >= 400) errors.push(r.url());
    });
    page.setDefaultTimeout(120000);
    await page.goto(server.resolvedUrls.local[0] + 'features/' + name + '/index.html');
    await page.locator('canvas').first().waitFor();
    if (name === 'storm') {
      const button = page.locator('#stormControls');
      assert.ok(await page.locator('#panel').isHidden());
      await button.tap();
      await page.locator('#pBreeze').tap();
      assert.equal(await page.locator('#intVal').textContent(), '8%');
      await button.tap();
      assert.ok(await page.locator('#panel').isHidden());
    }
    for (const [width, height] of [
      [390, 844],
      [844, 390],
      [360, 640],
    ]) {
      await page.setViewportSize({ width, height });
      if (name === 'storm' || name === 'furnishings') {
        await page.waitForFunction(() => {
          const c = document.querySelector('canvas');
          return c && Math.abs(c.width / c.height - innerWidth / innerHeight) < 0.02;
        });
        assert.ok(
          await page
            .locator('canvas')
            .first()
            .evaluate((c) => c.width * c.height <= 390 * 844),
        );
      }
      await page.waitForFunction(([w, h]) => innerWidth === w && innerHeight === h, [width, height]);
      const compare = page.locator('.quality-open');
      await compare.scrollIntoViewIfNeeded();
      const b = await compare.boundingBox();
      assert.ok(b && b.x >= 0 && b.x + b.width <= width + 1 && b.height >= 44, JSON.stringify(b));
      assert.ok(
        await compare.evaluate((el) => {
          const b = el.getBoundingClientRect();
          return el.contains(document.elementFromPoint(b.x + b.width / 2, b.y + b.height / 2));
        }),
      );
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    }
    await page.locator('.quality-open').tap();
    await page.locator('.quality-view').waitFor();
    assert.deepEqual(errors, []);
    console.log(name, 'portrait, landscape, small phone and Compare passed');
    await page.close();
  }
} finally {
  await browser.close();
  server.httpServer.close();
}
