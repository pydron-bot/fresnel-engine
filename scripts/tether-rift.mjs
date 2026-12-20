// Exercise touch controls on a real Rift Crossing sortie, without teleporting or setting simulation inputs.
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
      'index.html?map=rift&seed=1&touch=1&tier=phone' +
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
  const shot = async (name) => {
    if (process.env.TETHER_SHOTS) await page.screenshot({ path: process.env.TETHER_SHOTS + '/' + name + '.png' });
  };
  await page.tap('#deploy');
  await page.tap('[data-action=use]');
  await page.waitForFunction(() => window.__tether.match.world.players[window.__tether.match.human].vehicle >= 0);
  const read = () =>
    page.evaluate(() => {
      const m = window.__tether.match;
      return {
        x: m.world.players[m.human].pos.x,
        vehicle: m.world.players[m.human].vehicle,
        count: m.world.players.length,
        gates: m.world.shutters.map((g) => g.hp),
      };
    });
  const start = await read();
  assert.equal(start.count, 20);
  assert.equal(start.gates.length, 6);
  await shot('hammer');
  const stick = await point('stick', 1);
  await send('touchStart', stick);
  stick.y -= 57;
  await send('touchMove', stick);
  try {
    await page.waitForFunction(
      () => Math.abs(window.__tether.match.world.players[window.__tether.match.human].pos.x) < 22,
      null,
      { timeout: 20000 },
    );
  } finally {
    await send('touchEnd');
    console.log(start, await read());
    await shot('breach');
  }
  assert((await read()).gates.some((hp, i) => hp === 0 && start.gates[i] > 0));
  assert.deepEqual(errors, []);
} finally {
  await browser?.close();
  await server?.close();
}
