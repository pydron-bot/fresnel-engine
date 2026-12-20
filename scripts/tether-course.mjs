// Exercise touch controls on a real running course, without teleporting or setting simulation inputs.
import { preview } from 'vite';
import { chromium } from 'playwright';
import assert from 'node:assert/strict';
const server = process.env.PROD
  ? null
  : await preview({
      configFile: false,
      build: { outDir: 'dist-tether' },
      preview: { host: '127.0.0.1', port: 0 },
    });
const base = process.env.PROD || server.resolvedUrls.local[0];
let browser;
try {
  browser = await chromium.launch({
    headless: false,
    args: ['--use-angle=vulkan', '--enable-features=Vulkan,VulkanFromANGLE'],
  });
  const page = await browser.newPage({
    viewport: { width: 852, height: 330 },
    isMobile: true,
    hasTouch: true,
    serviceWorkers: 'block',
  });
  const errors = [];
  page.on('pageerror', (e) => {
    errors.push(e.message);
    console.log(e.message);
  });
  page.setDefaultTimeout(60000);
  await page.goto(
    base +
      'index.html?drill=course&touch=1&tier=phone' +
      (process.argv.includes('--webgl') ? '&backend=webgl' : ''),
  );
  const cdp = await page.context().newCDPSession(page);
  const send = (type, ...touchPoints) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints });
  const point = async (action, id) => {
    const loc = page.locator('[data-action="' + action + '"]');
    await loc.waitFor({ state: 'visible' });
    const b = await loc.boundingBox();
    return { x: b.x + b.width / 2, y: b.y + b.height / 2, id };
  };
  const status = () =>
    page.evaluate(() => {
      const { match: m } = window.__tether;
      return [m.me.pos.z, m.me.traversalHint, m.course.phase, m.course.next, m.me.slideT];
    });
  const shot = async (name) => {
    if (process.env.TETHER_SHOTS) await page.screenshot({ path: process.env.TETHER_SHOTS + '/' + name + '.png' });
  };
  await page.waitForFunction(() => window.__tether?.match?.course && window.__tether.match.world.time > 0.3);
  const stick = await point('stick', 1),
    jump = await point('jump', 2),
    slide = await point('crouch', 2);
  const press = async (p) => {
    await send('touchStart', stick, p);
    await page.waitForTimeout(90);
    await send('touchEnd', p);
  };
  const until = async (fn) => {
    try {
      await page.waitForFunction(fn, null, { timeout: 11500 });
    } catch (e) {
      console.error(await status());
      await shot('blocked');
      throw e;
    }
  };
  console.log('start', await status());
  await send('touchStart', stick);
  stick.y -= 57;
  await send('touchMove', stick);
  await until(() => window.__tether.match.me.traversalHint === 'vault');
  await shot('vault');
  await press(jump);
  await until(() => window.__tether.match.me.pos.z < 18.1);
  await press(slide);
  await shot('slide');
  for (let i = 0; i < 3; i++) {
    await until(() => window.__tether.match.me.traversalHint === 'mantle');
    console.log('tier', i, await status());
    if (!i) await shot('climb');
    await press(jump);
    await until(() => !window.__tether.match.me.traversalHint);
  }
  await until(() => window.__tether.match.me.pos.z < -16.9);
  await press(jump);
  await until(() => window.__tether.match.course.phase === 'done');
  await send('touchEnd');
  console.log('finish', await status());
  await shot('finish');
  assert.deepEqual(errors, []);
} finally {
  await browser?.close();
  await server?.close();
}
