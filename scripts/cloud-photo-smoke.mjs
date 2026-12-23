/** After vite build, run node scripts/cloud-photo-smoke.mjs [webgl|webgpu]. */
import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { preview } from 'vite';
import { launchGpuBrowser } from './headless-gpu.mjs';

const server = await preview({
  configFile: false,
  build: { outDir: resolve(process.env.CLOUD_DIST ?? 'dist-demo') },
  preview: { host: '127.0.0.1', port: 0 },
});
const browser = await launchGpuBrowser();
try {
  for (const backend of process.argv[2] ? [process.argv[2]] : ['webgpu', 'webgl']) {
    const page = await browser.newPage({ viewport: { width: 393, height: 744 }, hasTouch: true, isMobile: true });
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    page.on('console', (m) => {
      if (m.type() === 'error') errors.push(m.text().slice(0, 500));
    });
    page.setDefaultTimeout(120000);
    await page.goto(server.resolvedUrls.local[0] + 'cloud-lab/index.html?photo=highway&tier=phone&backend=' + backend);
    await page.waitForFunction(() => window.__fresnel?.stats().frames >= 8);
    assert.equal(await page.evaluate(() => window.__fresnel.stats().backend), backend === 'webgpu' ? 'WebGPU' : 'WebGL 2');
    const picker = page.getByRole('combobox', { name: 'Scene', exact: true });
    const name = 'Highway, last light';
    async function check(highway, sea = false) {
      const frame = await page.evaluate(() => window.__fresnel.stats().frames);
      await page.waitForFunction((f) => window.__fresnel.stats().frames >= f + 4, frame);
      const result = await page.evaluate(() => {
        const { pipeline, clouds, sea } = window.__fresnel;
        const roads = pipeline.scene.getObjectsByProperty('name', 'Highway');
        return {
          count: roads.length, visible: roads[0]?.visible, filter: pipeline.hasPostEffect('last-light'),
          mask: clouds.quality.skyMask, sea: sea.visible, failed: pipeline.failed,
        };
      });
      assert.deepEqual(result, { count: 1, visible: highway, filter: highway, mask: !highway, sea, failed: null });
    }
    await check(true);
    if (process.env.CLOUD_SHOTS) await page.screenshot({ path: resolve(process.env.CLOUD_SHOTS, backend + '-portrait.png') });
    await page.setViewportSize({ width: 844, height: 390 });
    await page.waitForFunction(() => window.__fresnel.camera.aspect > 2);
    await page.locator('#togglePanel').tap();
    assert.equal(await picker.inputValue(), name);
    await picker.selectOption('Beach, sun on the horizon');
    await check(false, true);
    await page.locator('#togglePanel').tap();
    await picker.selectOption(name);
    await check(true);
    if (process.env.CLOUD_SHOTS) await page.screenshot({ path: resolve(process.env.CLOUD_SHOTS, backend + '-landscape.png') });
    await page.locator('#togglePanel').tap();
    await picker.selectOption('(none)');
    await check(false);
    await page.evaluate(() => window.__fresnel.observer.play('highway'));
    await check(true);
    await page.evaluate(() => window.__fresnel.observer.play('Cumulus'));
    await check(false);
    assert.deepEqual(errors, []);
    console.log(backend, 'passed highway link, rotation, picker, reset and Observe');
    await page.close();
  }
} finally {
  await browser.close();
  await server.close();
}
