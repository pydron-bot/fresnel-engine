import { launchGpuBrowser } from './headless-gpu.mjs';
import { preview } from 'vite';
import { mkdir } from 'node:fs/promises';
import assert from 'node:assert/strict';

const server = await preview({
  build: process.env.DIST ? { outDir: process.env.DIST } : {},
  preview: { port: 0, host: '127.0.0.1' },
  logLevel: 'error',
});
const out = process.env.OUT ?? 'docs/proof/j354';
await mkdir(out, { recursive: true });
try {
  for (const backend of ['webgl', 'webgpu']) {
    const browser = await launchGpuBrowser(backend === 'webgpu' ? 'vulkan' : 'swiftshader');
    try {
      for (const width of [390, 1280]) {
        const phone = width === 390;
        const page = await browser.newPage({
          viewport: { width, height: phone ? 844 : 800 },
          hasTouch: true,
          isMobile: phone,
        });
        const errors = [];
        page.on('pageerror', (e) => errors.push(e.message));
        page.on('console', (m) => {
          if (m.type() === 'error' || /device lost/i.test(m.text())) errors.push(m.text().slice(0, 350));
        });
        const files = [];
        page.on('response', (r) => {
          if (r.status() >= 400) errors.push(r.url());
          if (/\/(marks|roughness|normal)(-detail)?-[\w-]+\.webp/.test(r.url())) files.push(r.url());
        });
        await page.goto(
          server.resolvedUrls.local[0] +
            'features/decals/index.html?tier=' +
            (phone ? 'phone' : 'high') +
            '&backend=' +
            backend,
        );
        await page.waitForFunction(() => window.__decals, null, { timeout: 120000 });
        const read = () => page.evaluate(() => window.__decals.stats());
        const stats = await read();
        console.log(backend, width, stats, files);
        assert.equal(await page.evaluate(() => window.__decals.backend), backend === 'webgpu' ? 'WebGPU' : 'WebGL 2');
        assert.equal(files.length, 3);
        assert.equal(files.some((x) => x.includes('marks-detail-')), !phone);
        assert.equal(stats.drawCalls, 1);
        assert.equal(stats.count, 19);
        const snap = (name) =>
          page.screenshot({ path: out + '/' + backend + '-' + width + '-' + name + '.jpg', quality: 92 });
        await snap('corner');
        await page.locator('#dc-kind').selectOption('fish_poster');
        assert.equal(await page.locator('#dc-kind option').count(), 24);
        await page.touchscreen.tap(width * 0.46, phone ? 404 : 388);
        assert.equal((await read()).count, stats.count + 1);
        for (const id of ['on', 'light', 'wet', '200']) await page.locator('#dc-' + id).tap();
        assert.equal((await read()).count, 200);
        assert.equal(await page.locator('#dc-on').getAttribute('aria-pressed'), 'false');
        await page.locator('#dc-on').tap();
        await page.locator('#dc-clear').tap();
        assert.equal((await read()).count, 0);
        await page.goto(
          server.resolvedUrls.local[0] +
            'features/decals/index.html?tier=' +
            (phone ? 'phone' : 'high') +
            '&backend=' +
            backend,
        );
        await page.waitForFunction(() => window.__decals, null, { timeout: 120000 });
        await page.evaluate(() => window.__decals.setView(-1.22, 1.55, -2.14, -1.19, 1.54, -3.2));
        await snap('paper');
        await page.evaluate(() => window.__decals.setView(1.28, 1.08, 1.44, -1.06, 0.28, -1.43));
        await page.locator('#dc-light').tap();
        await page.locator('#dc-light').tap();
        await page.locator('#dc-wet').tap();
        await snap('gutter');
        assert.deepEqual(errors, []);
        await page.close();
      }
    } finally {
      await browser.close();
    }
  }
} finally {
  server.httpServer.close();
}
