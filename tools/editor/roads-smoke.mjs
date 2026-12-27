// ROADMAP_SHOTS=dir node tools/editor/roads-smoke.mjs [--webgpu]
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';
import { launchGpuBrowser } from '../../scripts/headless-gpu.mjs';
const proof = process.env.ROADMAP_SHOTS;
if (proof) mkdirSync(proof, { recursive: true });
const gpu = process.argv.includes('--webgpu');
const server = await createServer({
  root: fileURLToPath(new URL('.', import.meta.url)),
  configFile: fileURLToPath(new URL('./vite.config.ts', import.meta.url)),
  logLevel: 'error',
  server: { hmr: false, host: '127.0.0.1', port: 0, fs: { allow: [process.cwd()] } },
});
let browser;
try {
  await server.listen();
  browser = await launchGpuBrowser();
  for (const phone of [true, false]) {
    const context = await browser.newContext({
      hasTouch: phone,
      viewport: phone ? { width: 390, height: 760 } : { width: 1120, height: 780 },
    });
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', (e) => {
      console.error(e.message);
      errors.push(e.message);
    });
    page.on('console', (m) => {
      if (m.type() === 'error') {
        console.error(m.text().slice(0, 300));
        errors.push(m.text());
      }
    });
    const ready = () =>
      page.waitForFunction(() => window.__roads?.view.metrics.draws > 0, null, { timeout: 60000 });
    const snap = async (name) => {
      await page.evaluate(
        () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))),
      );
      const m = await page.evaluate(() => window.__roads.view.metrics);
      console.log(phone ? 'touch' : 'mouse', name, m);
      assert.ok(!m.failed && m.triangles > 5000 && m.draws <= 165 && m.triangles <= 310000);
      if (gpu) assert.match(m.backend, /webgpu/i);
      if (proof)
        await page.screenshot({
          path: proof + '/' + (phone ? 'phone' : 'desktop') + '-' + name + '.jpg',
          quality: 92,
        });
    };
    const click = (selector) => (phone ? page.tap(selector) : page.click(selector));
    const src = () => page.evaluate(() => JSON.stringify(window.__roads.project.designs));
    const at = (x, z, y = 0) =>
      page.evaluate(
        (p) => {
          const { view } = window.__roads,
            [x, z] = view.screen(p),
            rect = view.canvas.getBoundingClientRect();
          return { x: x + rect.left, y: z + rect.top };
        },
        { x, y, z },
      );
    const tap = async (x, z) => {
      const p = await at(x, z);
      await (phone ? page.touchscreen.tap(p.x, p.y) : page.mouse.click(p.x, p.y));
    };
    const cdp = await page.context().newCDPSession(page);
    const drag = async (a, b) => {
      if (phone) {
        const send = (type, p) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: p ? [p] : [] });
        await send('touchStart', a);
        for (let k = 1; k <= 8; k++)
          await send('touchMove', { x: a.x + ((b.x - a.x) * k) / 8, y: a.y + ((b.y - a.y) * k) / 8 });
        await send('touchEnd');
      } else {
        await page.mouse.move(a.x, a.y);
        await page.mouse.down();
        await page.mouse.move(b.x, b.y, { steps: 8 });
        await page.mouse.up();
      }
    };
    await page.goto(server.resolvedUrls.local[0] + 'world.html?world=roads&probe' + (gpu ? '' : '&webgl'));
    await ready();
    await snap('plan');
    const initial = await src();
    await click('#new');
    const start = await at(-40, 32),
      stop = await at(20, 30);
    await page.mouse.move(start.x, start.y);
    await page.mouse.down();
    await page.mouse.move(stop.x, stop.y, { steps: 6 });
    await page.keyboard.press('Escape');
    await page.mouse.up();
    assert.equal(await src(), initial, 'cancelled stroke must not replace R1');
    assert.equal(await page.locator('#undo').isDisabled(), true);
    await click('#new');
    await tap(-37, 32);
    await tap(-27, 32);
    await drag(await at(-15, 30), await at(40, 32));
    await click('#undo');
    assert.equal(await page.locator('#overlay circle').count(), 2);
    await click('#undo');
    assert.equal(await page.locator('#overlay circle').count(), 1);
    assert.equal(await page.locator('#new').textContent(), 'Finish');
    await click('#undo');
    assert.equal(await page.locator('#new').textContent(), '+ Road');
    assert.equal(await src(), initial);
    await drag(await at(-32, 1), await at(-15, 12));
    const moved = await src();
    assert.ok(JSON.parse(moved)[0].points[1].x > -20, 'crossed border');
    await click('#undo');
    assert.equal(await src(), initial);
    await click('#redo');
    assert.equal(await src(), moved);
    await page.reload();
    await ready();
    assert.equal(await src(), moved);
    await click('#insert');
    await tap(15, 2);
    assert.equal(JSON.parse(await src())[0].points.length, 7);
    await click('#remove');
    assert.equal(await src(), moved);
    await click('#style');
    await page.selectOption('#preset', 'Avenue');
    await snap('profile');
    await click('#apply');
    assert.equal(JSON.parse(await src())[0].style.lanes, 4);
    await click('#new');
    await drag(await at(-48, 33), await at(45, 29));
    await snap('draft');
    await click('#new');
    assert.ok(JSON.parse(await src())[3]?.points.length > 3, await page.locator('#msg').innerText());
    await click('#undo');
    await click('#new');
    await tap(-37, 32);
    await tap(33, 38);
    await click('#new');
    assert.equal(JSON.parse(await src())[3].points.length, 2);
    await click('#style');
    await click('#delete');
    assert.equal(JSON.parse(await src()).length, 3);
    await click('#style');
    await click('#reset');
    assert.equal(await src(), initial);
    await page.selectOption('#which', '0');
    await click('#orbit');
    await snap('junction');
    await click('#drive');
    await page.waitForFunction(() => window.__roads.view.metrics.s > 78, null, { timeout: 120000 });
    await snap('bridge');
    if (phone) {
      const box = await page.locator('#wheel button[value="1"]').boundingBox();
      await cdp.send('Input.dispatchTouchEvent', {
        type: 'touchStart',
        touchPoints: [{ x: box.x + 20, y: box.y + 20 }],
      });
    } else await page.keyboard.down('ArrowRight');
    await page.waitForFunction(() => window.__roads.view.metrics.hits > 0, null, { timeout: 30000 });
    const impact = await page.evaluate(() => window.__roads.view.metrics);
    assert.ok(impact.offset > 0 && impact.offset + 0.9 < 5, 'car held inside the deck');
    if (phone) await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    else await page.keyboard.up('ArrowRight');
    await page.waitForFunction(() => window.__roads.view.metrics.ended, null, { timeout: 60000 });
    await click('#edit');
    await page.selectOption('#which', '2');
    await click('#drive');
    await page.waitForFunction(() => window.__roads.view.metrics.s > 30, null, { timeout: 90000 });
    await snap('tunnel');
    await page.waitForFunction(() => window.__roads.view.metrics.ended, null, { timeout: 150000 });
    await click('#edit');
    await page.selectOption('#which', '1');
    await click('#drive');
    await page.waitForFunction(() => window.__roads.view.metrics.ended, null, { timeout: 180000 });
    await click('#edit');
    await snap('returned');
    for (let i = 0; i < 3; i++) {
      await click('#style');
      await click('#delete');
    }
    assert.equal(await src(), '[]');
    await click('#style');
    assert.equal(await src(), initial);
    const key = 'fresnel.trail-roads.v1';
    const writer = await page.context().newPage();
    await writer.goto(server.resolvedUrls.local[0] + '@vite/client');
    await writer.evaluate((k) => localStorage.setItem(k, 'unreadable'), key);
    await page.waitForFunction(() => document.querySelector('#msg').textContent.includes('another tab'));
    await click('#undo');
    assert.equal(await page.evaluate((k) => localStorage.getItem(k), key), 'unreadable');
    await writer.close();
    await page.reload();
    await ready();
    assert.equal(await src(), initial);
    assert.ok(
      await page.evaluate(
        (k) =>
          Object.keys(localStorage).some(
            (s) => s.startsWith(k + '.unreadable.') && localStorage.getItem(s) === 'unreadable',
          ),
        key,
      ),
    );
    await drag(await at(-32, 1), await at(-15, 12));
    assert.equal(await page.evaluate((k) => localStorage.getItem(k), key), await src());
    assert.deepEqual(errors, []);
    await context.close();
  }
} finally {
  await browser?.close();
  await server.close();
}
