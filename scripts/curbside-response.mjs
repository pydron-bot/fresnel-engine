// Run after build:demo or pass GAME_BASE ending with / to check the deployed showcase.
import assert from 'node:assert/strict';
import { preview } from 'vite';
import { chromium } from 'playwright';
const server = process.env.GAME_BASE
  ? null
  : await preview({
      ...(process.env.DIST ? { build: { outDir: process.env.DIST } } : {}),
      preview: { host: '127.0.0.1', port: 0 },
    });
const base = process.env.GAME_BASE || server.resolvedUrls.local[0];
const webgl = process.argv.includes('--webgl');
const hour = process.env.HOUR || (webgl ? '21' : '16');
const dir = process.env.ROADMAP_SHOTS;
let browser;
try {
  browser = await chromium.launch({
    headless: false,
    args: ['--use-angle=vulkan', '--enable-features=Vulkan,VulkanFromANGLE', '--enable-unsafe-webgpu'],
  });
  const page = await browser.newPage({
    viewport: { width: 852, height: 338 },
    isMobile: true,
    hasTouch: true,
    serviceWorkers: 'block',
  });
  page.setDefaultTimeout(150000);
  const errors = [];
  page.on('pageerror', (e) => {
    console.error(e);
    errors.push(e.message);
  });
  page.on('console', (m) => {
    if (m.type() === 'error') {
      console.log(m.text().slice(0, 180));
      errors.push(m.text().slice(0, 180));
    }
  });
  const shot = async (name) => {
    if (dir) await page.screenshot({ path: dir + '/' + name + '.png' });
  };
  const launch = async (mode) => {
    await page.goto(
      base +
        'curbside-city/index.html?' +
        mode +
        '&view=chase&tier=phone&hour=' +
        hour +
        '&seed=17&backend=' +
        (webgl ? 'webgl' : 'webgpu'),
    );
    await page.waitForFunction(() => window.__fresnel?.stats?.().frames >= 2);
    console.log(mode, await page.evaluate(() => window.__fresnel.stats().backend));
  };
  if (!process.argv.includes('--chase-only')) {
    await launch('blast=1');
    for (const t of [-1, 0.08, 0.35, 0.65, 1.2, 2.2]) {
      await page.waitForFunction((t) => window.curbsideDemo.blastAge >= t, t, { timeout: 55000 });
      console.log(
        t,
        await page.evaluate(() => [window.curbsideDemo.blastAge, window.curbsideDemo.detail.fragments]),
      );
      await shot('blast-' + hour + '-' + t);
    }
    assert.ok(await page.evaluate(() => window.curbsideDemo.detail.fragments > 0));
  }
  if (!process.argv.includes('--blast-only')) {
    await launch('escape=2');
    const state = () =>
      page.evaluate(() => {
        const d = window.curbsideDemo,
          w = d.wantedDirector;
        return {
          stars: w.stars,
          seen: d.policeForce.seen,
          progress: w.evadeProgress,
          units: d.policeForce.slots.filter((s) => s.inDuty && !s.dismissed).length,
          x: d.playerPhys.x,
          z: d.playerPhys.z,
        };
      });
    assert.equal((await state()).stars, 0);
    await page.keyboard.down('KeyW');
    await page.waitForFunction(() => window.curbsideDemo.wantedDirector.stars === 2, null, { timeout: 10000 });
    console.log('Pursuit', await state());
    await page.waitForFunction(() => window.curbsideDemo.wantedDirector.evadeProgress > 0.2, null, {
      timeout: 65000,
    });
    const search = await state();
    assert.ok(search.units >= 1 && search.units <= 2);
    assert.ok(await page.locator('.escape-meter').isVisible());
    console.log('Search', search);
    await shot('search-' + hour);
    await page.waitForFunction(() => window.curbsideDemo.wantedDirector.stars === 1, null, { timeout: 55000 });
    console.log('One star', await state());
    await page.waitForFunction(() => window.curbsideDemo.wantedDirector.stars === 0, null, { timeout: 55000 });
    await page.keyboard.up('KeyW');
    console.log('Lost', await state());
    await shot('clear-' + hour);
  }
  assert.deepEqual(errors, []);
} finally {
  await browser?.close();
  await server?.close();
}
