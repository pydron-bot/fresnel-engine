import { createServer } from 'vite';
import { launchGpuBrowser } from './headless-gpu.mjs';
import { mkdirSync, writeFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import { PNG } from 'playwright-core/lib/utilsBundle';

const out = process.env.ROADMAP_SHOTS;
if (out) mkdirSync(out, { recursive: true });
const server = await createServer({ server: { port: 0, host: '127.0.0.1', hmr: false }, logLevel: 'error' });
let browser;
try {
  await server.listen();
  browser = await launchGpuBrowser();
  const phone = process.argv.includes('--webgl');
  const page = await browser.newPage({
    viewport: phone ? { width: 852, height: 393 } : { width: 960, height: 810 },
    hasTouch: true,
  });
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => {
    if (m.type() === 'error' || /device lost|THREE.TSL/i.test(m.text())) errors.push(m.text());
  });
  await page.goto(server.resolvedUrls.local[0] + 'mo-person/index.html?inspect' + (phone ? '&webgl' : ''));
  await page.waitForFunction(() => !!window.study);
  for (const dress of ['day', 'night']) {
    await page.tap('#' + dress);
    for (const [view, angles] of [
      ['full', [0, -0.67, Math.PI / 2, Math.PI, -Math.PI / 2]],
      ['close', [0, 0.5]],
      ['game', [0.4, 3.6]],
    ]) {
      await page.tap('#' + view);
      await page.waitForFunction(
        (id) => document.getElementById(id).getAttribute('aria-pressed') === 'true',
        view,
      );
      await page.evaluate(
        () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))),
      );
      for (const [i, yaw] of angles.entries()) {
        const [api, tris, calls] = await page.evaluate((a) => window.study(a), yaw);
        const file = [phone ? 'phone' : 'gpu', dress, view, i].join('-');
        console.log(file, api, tris, calls);
        assert.equal(api, phone ? 'WebGL 2' : 'WebGPU');
        assert.ok(tris > 0 && tris <= (view === 'close' ? 16000 : 9000));
        assert.equal(calls, dress === 'day' ? 1 : 2);
        await page.evaluate(
          () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))),
        );
        const snap = await page.locator('main').screenshot();
        if (out) writeFileSync(out + '/' + file + '.png', snap);
        const { width: w, height: h, data } = PNG.sync.read(snap);
        let edges = 0;
        for (let y = Math.round(0.24 * h); y < 0.7 * h; y++)
          for (let x = Math.floor(0.4 * w); x < 0.6 * w; x++) {
            const k = (y * w + x) * 4;
            if (Math.abs(data[k] - data[k + 4]) > 18) edges++;
          }
        assert.ok(edges > 40, file + ' empty');
      }
    }
  }
  await page.setViewportSize({ width: 393, height: 730 });
  await page.tap('#full');
  await page.tap('#front');
  await page.tap('#spin');
  await page.waitForTimeout(460);
  await page.tap('#spin');
  const shot = await page.screenshot();
  if (out) writeFileSync(out + '/' + (phone ? 'phone' : 'gpu') + '-portrait.png', shot);
  assert.deepEqual(errors, []);
} finally {
  await browser?.close();
  await server.close();
}
