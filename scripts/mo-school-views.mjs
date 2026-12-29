import { createServer } from 'vite';
import { launchGpuBrowser } from './headless-gpu.mjs';
import { PNG } from 'playwright-core/lib/utilsBundle';
import { mkdirSync, writeFileSync } from 'node:fs';
import assert from 'node:assert/strict';
const out = process.env.ROADMAP_SHOTS;
if (out) mkdirSync(out, { recursive: true });
const server = await createServer({ server: { host: '127.0.0.1', port: 0, hmr: false }, logLevel: 'error' });
let browser;
try {
  await server.listen();
  browser = await launchGpuBrowser();
  for (const webgl of [true, false]) {
    const p = await browser.newPage({
      viewport: webgl ? { width: 852, height: 393 } : { width: 970, height: 720 },
      hasTouch: true,
    });
    const errors = [];
    p.on('console', (m) => {
      if (m.type() === 'error' || /device lost|THREE.TSL/i.test(m.text())) {
        errors.push(m.text());
        console.log(m.text().slice(0, 350));
      }
    });
    p.on('pageerror', (e) => {
      console.log(e.message);
      errors.push(e.message);
    });
    await p.goto(server.resolvedUrls.local[0] + 'mo-person/school.html?inspect' + (webgl ? '&webgl' : ''));
    await p.waitForFunction(() => !!window.school);
    const snap = async (name, t, tris, calls) => {
      const stats = await p.evaluate((t) => window.school(t), t);
      const key = (webgl ? 'gl' : 'gpu') + '-' + name;
      console.log(key, stats);
      assert.equal(stats.backend, webgl ? 'WebGL 2' : 'WebGPU');
      // Include the one triangle in Three's final color conversion.
      assert.equal(stats.drawCalls, calls + 1);
      assert.equal(stats.triangles, tris + 1);
      await p.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
      const bytes = await p.locator('main').screenshot();
      if (out) writeFileSync(out + '/' + key + '.png', bytes);
      const { data, width, height } = PNG.sync.read(bytes);
      // Check the spread in the left third of the group shot. A
      // post-instance jaw rotation once collapsed ten draws onto one spot.
      if (name === 'all') {
        let top = height,
          bottom = 0;
        for (let y = Math.ceil(height * 0.22); y < height * 0.7; y++)
          for (let x = Math.ceil(width * 0.06); x < width * 0.29; x++) {
            if (data[(width * y + x) * 4] > 155) {
              top = Math.min(top, y);
              bottom = Math.max(bottom, y);
            }
          }
        assert.ok(bottom - top > height * 0.17, key + ' collapsed flock');
      }
      const pixels = [];
      for (let y = Math.floor(height * 0.18); y < height * 0.73; y++)
        for (let x = Math.floor(width * 0.24); x < width * 0.76; x++) pixels.push(data[(width * y + x) * 4]);
      assert.ok(pixels.filter((v) => v > 127).length > 100, key + ' empty');
      return pixels;
    };
    await snap('all', 0, 3125, 3);
    await p.tap('#above');
    for (const [id, n] of [
      ['whisper', 46],
      ['book', 1628],
      ['stamp', 1037],
    ]) {
      await p.tap('#' + id);
      const front = await snap(id, (1.5 * Math.PI) / 5.4, n, 1);
      if (id === 'whisper') {
        const open = await snap('open', (0.5 * Math.PI) / 5.4, n, 1);
        assert.ok(front.filter((r, i) => Math.abs(r - open[i]) > 55).length > 500, 'jaw did not move');
      }
      await p.tap('#turn');
      await snap(id + '-angle', 0.26, n, 1);
    }
    await p.tap('#all');
    await snap('front', 0.3, 3125, 3);
    assert.deepEqual(errors, []);
    await p.close();
  }
} finally {
  await browser?.close();
  await server.close();
}
