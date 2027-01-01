// Run the real shell with a saved cottage. Touch cancellation must never commit a partial transform.
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { createServer, preview } from 'vite';
import { launchGpuBrowser } from './headless-gpu.mjs';

const prod = process.argv.includes('--preview');
const host = prod
  ? await preview({ preview: { host: '127.0.0.1', port: 0 } })
  : await createServer({
      cacheDir: 'node_modules/.vite-tray',
      logLevel: 'error',
      server: { host: '127.0.0.1', port: 0, hmr: false },
    });
const out = process.env.ROADMAP_SHOTS;
if (out) mkdirSync(out, { recursive: true });
let browser;
try {
  if (!prod) await host.listen();
  browser = await launchGpuBrowser();
  const context = await browser.newContext({ isMobile: true, hasTouch: true, viewport: { width: 390, height: 844 } });
  const page = await context.newPage();
  page.setDefaultTimeout(45000);
  const errors = [];
  const webgl = process.argv.includes('--webgl');
  if (webgl)
    await page.addInitScript(() => {
      if (!location.pathname.endsWith('/studio/shell.html')) return;
      const url = new URL(location.href);
      url.searchParams.set('backend', 'webgl');
      history.replaceState(history.state, '', url);
    });
  page.on('response', (r) => {
    if (r.status() >= 400) errors.push(r.status() + ' ' + new URL(r.url()).pathname);
  });
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => {
    if (m.type() === 'error' || /device lost/i.test(m.text())) errors.push(m.text().slice(0, 170));
  });
  const tap = (s) => page.locator(s).tap();
  const button = (name) => page.getByRole('button', { name, exact: true }).tap();
  const choice = (text) => page.locator('dialog button', { hasText: text }).tap();
  const field = (name) => page.getByLabel(name, { exact: true });
  const ready = () =>
    page.waitForFunction(
      () => document.getElementById('saved')?.textContent === '✓ Saved' && !document.body.hasAttribute('aria-busy'),
    );
  const grown = () => page.locator('.buildShop:not([aria-busy])').waitFor();
  const tray = page.locator('#inspector');
  const y = field('Rotation Y');
  const cdp = await context.newCDPSession(page);
  const touch = (type, touchPoints = []) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints });
  async function swipe(target, dx, dy, during, cancel = false) {
    const b = await target.boundingBox();
    const at = (t) => [{ x: b.x + (dy ? 28 : b.width / 2) + t * dx, y: b.y + b.height / 2 + t * dy }];
    await touch('touchStart', at(0));
    for (let i = 1; i <= 6; i++) await touch('touchMove', at(i / 6));
    await page.waitForFunction(
      () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => r(true)))),
    );
    if (during) await during();
    await touch(cancel ? 'touchCancel' : 'touchEnd');
  }
  const shot = async (name) => {
    if (out) await page.screenshot({ path: join(out, name + '.jpg'), quality: 91 });
  };
  try {
    await page.goto(host.resolvedUrls.local[0] + 'studio/home.html');
    await tap('#project-new');
    await field('Name').fill('Gatehouse');
    await page.locator('#project-template').selectOption('');
    await button('Create');
    await button('Edit in Studio');
    await ready();
    const actual = await page.locator('#backend').textContent();
    if (webgl || process.argv.includes('--webgpu')) assert.equal(actual, webgl ? 'WebGL 2' : 'WebGPU');
    console.log(page.viewportSize().width, actual);
    await tap('#new');
    await choice('Blank scene');
    await button('Create');
    await ready();
    await tap('#new');
    await choice('Building designer');
    await grown();
    await tap('[data-kind=cottage]');
    await grown();
    await field('Building name').fill('Stone cottage');
    await button('Save building');
    await page.locator('.buildShop').waitFor({ state: 'detached' });
    await ready();
    await button('Place in scene');
    await page.locator('#tree [data-node]', { hasText: 'Stone cottage' }).first().waitFor({ state: 'attached' });
    await ready();
    await tap('[data-for=inspector]');
    for (const [width, height] of [
      [390, 844],
      [844, 390],
      [360, 640],
    ]) {
      await page.setViewportSize({ width, height });
      await button('Full inspector');
      await y.scrollIntoViewIfNeeded();
      await y.focus();
      await y.blur();
      await button('Half inspector');
      const verify = async (size) => {
        await page.waitForSelector('#inspector.open[data-height="' + size + '"]');
        const b = await tray.boundingBox(),
          v = await page.locator('#canvas').boundingBox(),
          row = await y.boundingBox();
        assert.ok(v.height > 90 && v.y + v.height <= b.y + 1, JSON.stringify({ v, b }));
        assert.ok(row.y >= b.y + 50 && row.y + row.height <= b.y + b.height + 1, JSON.stringify({ row, b }));
        assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), width);
      };
      await verify('Half');
      await shot(width + '-half');
      await swipe(page.locator('#inspector h2'), 0, 64);
      await verify('Strip');
      const before = Number(await y.inputValue());
      const canvas = page.locator('#canvas');
      const initial = await canvas.screenshot();
      await swipe(y, 90, 0, async () => {
        assert.equal(Number(await y.inputValue()), before + 30);
        assert.equal(await page.locator('.fieldCaption').textContent(), 'Rotation Y');
        assert.ok(!(await canvas.screenshot()).equals(initial), 'transform visible before release');
        await shot(width + '-turn');
      });
      await ready();
      assert.equal(Number(await y.inputValue()), before + 30);
      // CDP can acknowledge touchCancel before dispatching pointercancel.
      await page.evaluate(() => {
        window.cancelled = new Promise((resolve) =>
          document.addEventListener('pointercancel', () => resolve(true), { once: true }),
        );
      });
      await swipe(y, 45, 0, async () => assert.equal(Number(await y.inputValue()), before + 45), true);
      await page.waitForFunction(() => window.cancelled);
      assert.equal(Number(await y.inputValue()), before + 30);
      await tap('#undo');
      await ready();
      await page.waitForFunction(
        (v) => document.querySelector('[aria-label="Rotation Y"]')?.valueAsNumber === v,
        before,
      );
      await swipe(page.locator('#inspector h2'), 0, -58);
      await verify('Half');
      console.log(width, height, 'tap, drag, live turn, cancel, one undo');
    }
    await button('Strip inspector');
    await page.reload();
    await ready();
    await tap('[data-for=inspector]');
    assert.equal(await tray.getAttribute('data-height'), 'Strip');
    assert.deepEqual(errors, []);
    console.log('Height restored, no page errors');
  } catch (e) {
    await shot('failed');
    console.error(errors, (await page.locator('body').innerText()).slice(-500));
    throw e;
  }
} finally {
  await browser?.close();
  if (prod) host.httpServer.close();
  else await host.close();
}
