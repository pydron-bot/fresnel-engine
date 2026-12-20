import { chromium } from 'playwright';
import { preview } from 'vite';
import { resolve } from 'node:path';
import assert from 'node:assert/strict';
const base = process.env.PLAYBACK_BASE;
const server = base
  ? null
  : await preview({
      configFile: false,
      appType: 'mpa',
      build: { outDir: resolve(process.env.PLAYBACK_DIST ?? 'dist-demo') },
      preview: { host: '127.0.0.1', port: 0 },
    });
const url = base || server.resolvedUrls.local[0];
const browser = await chromium.launch({
  headless: !process.env.PLAYBACK_GPU,
  args: [
    '--use-angle=vulkan',
    '--enable-features=Vulkan,VulkanFromANGLE',
    '--disable-features=Vaapi,VaapiVideoDecoder',
  ],
});
try {
  const page = await browser.newPage({ hasTouch: true, isMobile: true, viewport: { width: 852, height: 330 } });
  const errors = [];
  page.on('pageerror', (e) => {
    errors.push(e.message);
    console.log(e.message);
  });
  page.on('response', (r) => {
    if (r.status() >= 400) errors.push(r.url());
  });
  const shot = async (name) => {
    await page.waitForTimeout(500);
    if (process.env.PLAYBACK_SHOTS)
      await page.screenshot({ path: process.env.PLAYBACK_SHOTS + '/' + name + '.png' });
  };
  for (const backend of ['webgl', 'webgpu']) {
    await page.goto(url + 'replay/index.html?backend=' + backend);
    await page.waitForSelector('#load', { state: 'hidden' });
    await page.waitForSelector('canvas');
    console.log(backend, await page.textContent('#backend'));
    if (backend === 'webgl') assert.equal(await page.textContent('#backend'), 'WebGL 2');
    assert.equal(
      await page
        .locator('option')
        .first()
        .textContent()
        .then((s) => s.includes('TETHER')),
      true,
    );
    for (const [width, height] of [
      [852, 330],
      [390, 760],
      [1120, 720],
    ]) {
      await page.setViewportSize({ width, height });
      await shot('replay' + width);
      assert.ok(await page.evaluate(() => document.body.scrollWidth <= innerWidth));
    }
    await page.selectOption('#tracks', '1');
    await page.locator('#time').evaluate((e) => {
      e.value = '15';
      e.dispatchEvent(new Event('input'));
    });
    await shot('cityroute');
    assert.equal(await page.textContent('#play'), 'Play');
    assert.match(await page.textContent('#speed'), /km\/h/);
    await page.tap('#plan');
    await page.tap('#follow');
    await page.tap('#play');
    await shot('follow');
    assert.equal(await page.getAttribute('#plan', 'aria-pressed'), 'true');
    await page.tap('#reset');
    assert.equal(await page.getAttribute('#follow', 'aria-pressed'), 'false');
    await page.evaluate(() =>
      localStorage.setItem('tether.nightfall.route.1', '[0,0,0,0,200,130,200,1000,400,240,320,0]'),
    );
    await page.reload();
    await page.waitForSelector('canvas');
    assert.equal(await page.textContent('#source'), 'Your last sortie');
    await page.evaluate(() => localStorage.clear());
  }
  if (!process.env.SKIP_TRIAL) {
    await page.goto(url + 'sync-lab/index.html#trial');
    for (const id of ['test-link', 'test-slow', 'test-offline']) {
      await page.click('#' + id);
      await page.waitForFunction(() =>
        document.querySelector('#trial-result').textContent.includes('Both clients recovered'),
      );
      console.log(await page.textContent('#trial-result'));
    }
  }
  assert.deepEqual(errors, []);
} finally {
  await browser.close();
  await server?.close();
}
