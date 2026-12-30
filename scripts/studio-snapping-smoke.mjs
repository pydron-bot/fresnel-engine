// Exercise both editors with real input. No writes through window.__pier.
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';
import { launchGpuBrowser } from './headless-gpu.mjs';

const proof = process.env.ROADMAP_SHOTS;
if (proof) mkdirSync(proof, { recursive: true });
const repo = fileURLToPath(new URL('../', import.meta.url));
const server = await createServer({
  root: repo + 'tools/editor',
  configFile: repo + 'tools/editor/vite.config.ts',
  logLevel: 'error',
  server: { hmr: false, host: '127.0.0.1', port: 0, fs: { allow: [repo] } },
});
let browser;
async function exercise(world, touch) {
  const tag = 'snap-' + (touch ? 'phone' : 'desktop') + '-' + (world ? 'world' : 'scene');
  const page = await browser.newPage({
    viewport: touch ? { width: 360, height: 740 } : { width: 1200, height: 800 },
    hasTouch: touch,
    isMobile: touch,
  });
  const errors = [];
  page.on('pageerror', (e) => {
    console.error(e);
    errors.push(e.message);
  });
  const shot = async (label) => {
    if (proof) await page.screenshot({ path: proof + '/' + tag + '-' + label + '.png' });
  };
  const cdp = await page.context().newCDPSession(page);
  const read = () =>
    page.evaluate(() =>
      window.__pier
        .read()
        .filter((n) => /^Crate|^Lamp|^Sign/.test(n.id))
        .sort((a, b) => a.id.localeCompare(b.id)),
    );
  const screen = (...xyz) => page.evaluate((xyz) => window.__pier.screen(...xyz), xyz);
  const button = (text) => page.locator('.surfacePanel').getByRole('button', { name: text, exact: true });
  const press = async (loc) => (touch ? loc.tap({ timeout: 6000 }) : loc.click({ timeout: 6000 }));
  const tap = async (x, y) => (touch ? page.touchscreen.tap(x, y) : page.mouse.click(x, y));
  const drag = async (start, end, cancel = false) => {
    const [x, y] = await screen(...start),
      [u, v] = await screen(...end);
    if (touch) {
      const send = (type, touchPoints) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints });
      await send('touchStart', [{ x, y }]);
      await send('touchMove', [{ x: u, y: v }]);
      await send(cancel ? 'touchCancel' : 'touchEnd', []);
    } else {
      await page.mouse.move(x, y);
      await page.mouse.down();
      await page.mouse.move(u, v, { steps: 3 });
      if (cancel) await page.keyboard.press('Escape');
      await page.mouse.up();
    }
  };
  try {
    await page.goto(
      server.resolvedUrls.local[0] + (world ? 'world.html?world=pier' : '?sample=pier') + (process.argv.includes('--webgpu') ? '&proof' : '&proof&webgl'),
    );
    await page.waitForFunction(
      () =>
        window.__pier?.read().length >= 17 &&
        document.querySelector('.surfacePanel') &&
        document.querySelector('canvas').clientWidth > 1,
      null,
      { timeout: 60000 },
    );
    await page.evaluate(
      () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => r(true)))),
    );
    const initial = await read();
    assert.equal(initial.length, 7);
    console.log(tag, 'ready');
    const start = performance.now();
    await press(page.locator('#surface'));
    await tap(...(await screen(-3.3, 2.65, 1)));
    await press(button('Multi'));
    for (let i = 1; i < 5; i++) await tap(...(await screen((i - 2) * 1.65, 2.65, 1)));
    await press(button('Multi'));
    await press(button('Lean'));
    if (touch) await press(button('Drop'));
    else {
      await page.keyboard.down('d');
      assert.deepEqual(await read(), initial);
      assert.match(await page.locator('.surfacePanel output').innerText(), /^5 on Pier/);
      await shot('preview');
      await page.keyboard.up('d');
    }
    const crates = await read();
    for (const n of crates.slice(0, 5)) {
      assert.ok(Math.abs(n.rotation[2] - Math.sin(0.105 / 2)) < 0.001, n.id + ' missed the slope');
      const [x, y] = n.position;
      assert.ok(
        Math.abs((y - 0.82) * Math.cos(0.105) - (x - (world ? 20 : 0)) * Math.sin(0.105) - 0.74) < 0.001,
        'base touches pier',
      );
    }
    await drag([-4, 4.95, 1], [-2, 2.58, -0.92]);
    await press(button('Lean'));
    await drag([3.8, 4.95, 1], [1.9, 4.26, -1.94]);
    const elapsed = (performance.now() - start) / 1000;
    const done = await read();
    const lamp = done[5],
      sign = done[6];
    assert.ok(
      Math.abs(lamp.position[2] + 0.92 - 0.265) < 0.001 && Math.abs(lamp.rotation[0] - Math.SQRT1_2) < 0.001,
      'lamp sits on the wall',
    );
    assert.ok(Math.abs(sign.position[1] - 4.68) < 0.001, 'sign sits on the roof');
    assert.ok(elapsed < 60, 'took ' + elapsed + ' seconds');
    await shot('placed');
    for (const state of [cratesWithLamp(), crates, initial]) {
      await press(page.locator('#undo'));
      assert.deepEqual(await read(), state);
    }
    function cratesWithLamp() {
      return [...crates.slice(0, 5), lamp, crates[6]];
    }
    for (let i = 0; i < 3; i++) await press(page.locator('#redo'));
    assert.deepEqual(await read(), done);
    await drag(
      sign.position.map((v, i) => (i === 0 && world ? v - 20 : v)),
      [-2, 4.26, -1.94],
      true,
    );
    assert.deepEqual(await read(), done);
    if (world) {
      await press(page.locator('[data-tool=post]'));
      await tap(...(await screen(1.55, 2.75, -0.92)));
      const post = await page.evaluate(() => window.__pier.read().find((n) => n.name === 'Post'));
      assert.ok(post && Math.abs(post.position[2] + 0.17) < 0.001, JSON.stringify(post));
      assert.ok(Math.abs(post.rotation[0] - Math.SQRT1_2) < 0.001);
      await shot('mount');
      await press(page.locator('#undo'));
      assert.ok(await page.evaluate(() => !window.__pier.read().some((n) => n.name === 'Post')));
    }
    assert.deepEqual(errors, []);
    console.log(tag, elapsed.toFixed(2) + 's', 'seven placements · undo · redo · cancel');
  } catch (e) {
    await shot('error');
    console.log(
      await page.locator('.surfacePanel output').allTextContents(),
      await read()
        .catch(() => [])
        .then((list) => list.map((n) => [n.id, n.position])),
    );
    throw e;
  } finally {
    await page.close();
  }
}
try {
  await server.listen();
  browser = await launchGpuBrowser('vulkan');
  for (const touch of [true, false]) for (const world of [false, true]) await exercise(world, touch);
} finally {
  await browser?.close();
  await server.close();
}
