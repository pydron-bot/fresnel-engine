// Run after vite build --config vite.curbside.config.ts.
import assert from 'node:assert/strict';
import { preview } from 'vite';
import { launchGpuBrowser } from './headless-gpu.mjs';

const backend = process.argv.includes('--webgpu') ? 'webgpu' : 'webgl';
const server = await preview({ configFile: 'vite.curbside.config.ts', preview: { host: '127.0.0.1', port: 0 } });
const browser = await launchGpuBrowser(backend === 'webgl' ? 'swiftshader' : 'vulkan');
const base = server.resolvedUrls.local[0] + 'index.html?tier=phone&backend=' + backend;
const errors = [];
try {
  const page = await browser.newPage({
    isMobile: true,
    hasTouch: true,
    viewport: { width: 852, height: 393 },
    serviceWorkers: 'block',
  });
  page.setDefaultTimeout(150000);
  page.on('requestfailed', (request) => {
    if (request.failure()?.errorText !== 'net::ERR_ABORTED')
      console.warn(request.url().slice(0, 160), request.failure());
  });
  page.on('pageerror', (e) => {
    errors.push(e.message);
    console.error(e);
  });
  page.on('console', (e) => {
    if (e.type() === 'error') console.error(e.text().slice(0, 240));
  });
  const shot = async (label) => {
    if (process.env.ROADMAP_SHOTS)
      await page.screenshot({ path: process.env.ROADMAP_SHOTS + '/' + backend + '-' + label + '.png' });
  };
  await page.goto(base + '&course=driving');
  await page.waitForSelector('body[data-backend]');
  assert.equal(await page.locator('body').getAttribute('data-backend'), backend === 'webgl' ? 'WebGL 2' : 'WebGPU');
  assert.equal(await page.locator('select').inputValue(), 'balanced');
  await shot('start');
  const cdp = await page.context().newCDPSession(page);
  const touch = (type, touchPoints = []) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints });
  const gas = await page.locator('.pedal-gas').boundingBox();
  await touch('touchStart', [{ x: gas.x + gas.width / 2, y: gas.y + gas.height / 2 }]);
  await page.waitForFunction(() => parseInt(document.querySelector('#telemetry').textContent) > 6);
  await touch('touchEnd');
  await page.selectOption('select', 'classic');
  await page.waitForFunction(() => document.querySelector('#telemetry').textContent.includes('0.00 s'));
  await page.setViewportSize({ width: 393, height: 740 });
  await page.waitForTimeout(400);
  await shot('portrait');
  await page.selectOption('select', 'simulation');
  await page.keyboard.down('w');
  await page.waitForFunction(() => document.querySelector('#task').textContent.startsWith('2/'));
  await page.keyboard.up('w');
  console.log(backend, 'course, gas, keyboard, reset and preset changes passed');
  if (!process.argv.includes('--course')) {
    await page.setViewportSize({ width: 852, height: 393 });
    // Let the course release its WebGPU context before loading the whole city.
    await page.goto('about:blank');
    await page.goto(base + '&play=1&view=chase&seed=1234');
    const ready = () =>
      page.waitForFunction(() => window.curbsideDemo?.driving.stick && window.__fresnel?.stats?.().frames > 5);
    await ready();
    const driving = () => page.evaluate(() => window.curbsideDemo.driving);
    assert.equal((await driving()).mode, 'balanced');
    const point = (x) => [{ x, y: 245 }];
    await touch('touchStart', point(150));
    await touch('touchMove', point(240));
    await page.waitForFunction(() => window.curbsideDemo.driving.steering > 0.7);
    await touch('touchMove', point(150));
    await page.waitForFunction(() => window.curbsideDemo.driving.steering === 0);
    await touch('touchEnd');
    await page.locator('.hud-pause:visible').tap();
    await page
      .locator('button:visible')
      .filter({ hasText: /^settings$/i })
      .tap();
    await page.locator('[data-setting="driving"] button').filter({ hasText: 'Arcade' }).tap();
    await page.locator('[data-setting="horizontalStick"] button').tap();
    await shot('settings');
    assert.equal((await driving()).mode, 'arcade');
    const [course] = await Promise.all([
      page.context().waitForEvent('page'),
      page.locator('[data-setting="course"] button').tap(),
    ]);
    await course.waitForSelector('body[data-backend]', { timeout: 90000 });
    assert.equal(await course.locator('select').inputValue(), 'arcade');
    assert.equal(await course.locator('.touch-layer').getAttribute('data-drive-stick'), 'horizontal');
    await course.close();
    await page.goto('about:blank');
    await page.goto(base + '&play=1&view=chase&seed=1234');
    await ready();
    assert.equal((await driving()).mode, 'arcade');
    assert.equal((await driving()).stick, 'horizontal');
    console.log(backend, 'city stick return, settings and save passed');
  }
  assert.deepEqual(errors, []);
} finally {
  await browser.close();
  server.httpServer.close();
}
