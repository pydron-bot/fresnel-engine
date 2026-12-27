import { createServer } from 'vite';
import { launchGpuBrowser } from './headless-gpu.mjs';
import assert from 'node:assert/strict';
import { PNG } from 'playwright-core/lib/utilsBundle';
import { mkdirSync } from 'node:fs';

const host = await createServer({
  cacheDir: 'node_modules/.vite-loss',
  server: { host: '127.0.0.1', port: 0, hmr: false },
  logLevel: 'error',
});
await host.listen();
const browser = await launchGpuBrowser();
const shots = process.env.ROADMAP_SHOTS;
if (shots) mkdirSync(shots, { recursive: true });
try {
  for (const backend of ['webgl', 'webgpu'])
    for (const view of ['studio', 'forest']) {
      const page = await browser.newPage({ viewport: { width: 390, height: 780 }, hasTouch: true });
      const errors = [];
      page.on('pageerror', (e) => errors.push(e.message));
      page.on('console', (m) => {
        if (m.type() === 'error') errors.push(m.text().slice(0, 180));
      });
      await page.addInitScript(() => {
        const configure = window.GPUCanvasContext?.prototype.configure;
        if (configure)
          GPUCanvasContext.prototype.configure = function (config) {
            this.canvas.testDevice = config.device;
            return configure.call(this, config);
          };
      });
      const orchard = view === 'forest';
      await page.goto(
        host.resolvedUrls.local[0] +
          (orchard ? 'features/tree-designer/index.html?forest=2000&tier=phone&' : 'studio/trees.html?') +
          'backend=' +
          backend,
      );
      const selector = orchard ? 'body > canvas' : 'dialog canvas';
      if (orchard) await page.waitForFunction(() => window.__orchard?.stats().draws > 0);
      const canvas = page.locator(selector).first();
      await canvas.waitFor({ state: 'visible' });
      if (!orchard) await page.getByLabel('Seed', { exact: true }).fill('358');
      await page.keyboard.press('Tab');
      if (!orchard) await page.waitForSelector('.treeShop:not([aria-busy])');
      await page.waitForTimeout(900);
      const shot = async (name) => {
        const img = PNG.sync.read(
          await canvas.screenshot(shots ? { path: shots + '/' + view + '-' + backend + '-' + name + '.png' } : {}),
        );
        const colors = new Set();
        for (let i = 0; i < img.data.length; i += 32) colors.add(img.data.readUInt32BE(i));
        assert.ok(colors.size > 300, view + ' blank ' + colors.size);
      };
      await shot('before');
      await canvas.evaluate((c, api) => {
        window.oldCanvas = c;
        if (api === 'webgpu') c.testDevice.destroy();
        else c.getContext('webgl2').getExtension('WEBGL_lose_context').loseContext();
      }, backend);
      await page.waitForFunction(
        (sel) => !window.oldCanvas.isConnected && document.querySelector(sel)?.width > 50,
        selector,
      );
      if (orchard) {
        await page.waitForFunction(
          () =>
            window.__fresnel.stats().frames > 0 &&
            ![...document.querySelectorAll('button')].some((b) => b.textContent.includes('Restoring graphics')),
        );
        const count = await page.evaluate(() => window.__fresnel.stats().frames);
        await page.waitForFunction((n) => window.__fresnel.stats().frames > n + 2, count);
      } else assert.equal(await page.getByLabel('Seed', { exact: true }).inputValue(), '358');
      await page.waitForTimeout(700);
      await shot('restored');
      assert.deepEqual(errors, []);
      if (orchard) {
        // Fail after the canvas swap so the next attempt must use the page's
        // live renderer, even though the first replacement never returned.
        await page.evaluate(() => {
          sessionStorage.removeItem('studio-recovery-orchard');
          const o = window.__orchard;
          const warm = o.forest.warm;
          o.forest.warm = async () => {
            o.forest.warm = warm;
            window.failedCanvas = o.renderer.domElement;
            throw Error('Test interruption during orchard warm-up');
          };
          o.renderer.onDeviceLost({});
        });
        const retry = page.getByRole('button', { name: /Try again/ });
        await retry.waitFor();
        assert.equal(await page.evaluate(() => window.failedCanvas.isConnected), true);
        assert.equal(errors.length, 1);
        assert.match(errors[0], /Test interruption during orchard warm-up/);
        errors.length = 0;
        await retry.tap();
        await retry.waitFor({ state: 'detached' });
        await page.waitForFunction(() => !window.failedCanvas.isConnected && window.__orchard.renderer.domElement.isConnected);
        const frames = await page.evaluate(() => window.__fresnel.stats().frames);
        await page.waitForFunction((n) => window.__fresnel.stats().frames > n + 2, frames);
        await shot('retry');
        assert.deepEqual(errors, []);
      }
      console.log('Restored', view, backend);
      await page.close();
    }
} finally {
  await browser.close();
  await host.close();
}
