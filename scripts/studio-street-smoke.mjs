import assert from 'node:assert/strict';
import { join } from 'node:path';
import { createServer, preview } from 'vite';
import { launchGpuBrowser } from './headless-gpu.mjs';
import { createRequire } from 'node:module';
const { PNG } = createRequire(import.meta.url)('playwright-core/lib/utilsBundle');
const prod = process.argv.includes('--preview');
const local = { host: '127.0.0.1', port: 0 };
const server = prod
  ? await preview({ preview: local })
  : await createServer({ server: { ...local, hmr: false }, logLevel: 'error' });
let browser;
try {
  if (!prod) await server.listen();
  browser = await launchGpuBrowser();
  for (const phone of [false, true]) {
    const device = phone ? 'phone' : 'desktop';
    const page = await browser.newPage({
      viewport: phone ? { width: 390, height: 844 } : { width: 1280, height: 800 },
      hasTouch: phone,
      isMobile: phone,
    });
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    page.on('console', (m) => {
      if (m.type() === 'error' || /device lost/i.test(m.text())) {
        errors.push(m.text());
        console.log(m.text().slice(0, 320));
      }
    });
    const tap = (selector) => page.locator(selector)[phone ? 'tap' : 'click']();
    async function capture(view, seed) {
      await page.locator('body[data-view="' + view + '"]').waitFor({ timeout: 60000 });
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), page.viewportSize().width);
      const file = device + '-' + seed + '-' + view;
      const bytes = await page.screenshot({
        path: process.env.ROADMAP_SHOTS ? join(process.env.ROADMAP_SHOTS, file + '.png') : undefined,
      });
      const { data, width, height } = PNG.sync.read(bytes);
      const palette = new Set();
      for (let j = 120; j < height - 120; j += 5)
        for (let i = 12; i < width - 12; i += 5) palette.add(data.readUInt32BE((j * width + i) * 4));
      assert.ok(palette.size > 250, 'Blank view ' + file);
      console.log(file, await page.locator('#summary').innerText(), palette.size);
      assert.deepEqual(errors, []);
    }
    await page.goto(server.resolvedUrls.local[0] + 'town-study/street.html?seed=17' + (phone ? '&webgl' : ''));
    await capture('above', 17);
    for (const view of ['ramp', 'main', 'homes']) {
      await tap('[data-place="' + view + '"]');
      await capture(view, 17);
    }
    await tap('[data-place=above]');
    for (const seed of [4, 39]) {
      await tap('a[aria-label="Seed ' + seed + '"]');
      await page.locator('a[aria-label="Seed ' + seed + '"][aria-current]').waitFor({ timeout: 60000 });
      await capture('above', seed);
    }
    await page.close();
  }
} finally {
  await browser?.close();
  await server.close();
}
