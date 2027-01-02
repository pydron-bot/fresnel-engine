/**
 * Bloom's first level reads the late layer's copy of the picture, clamped, whether an effect asks for that copy or not:
 * its taps fall between pixels, and a pixel of 600 blended before it is clamped glows several times as much. A pixel of
 * 600 among dim ones, at an edge, as NaN, and in a picture of odd size. In a headless browser, WebGPU and WebGL 2.
 *
 *   node scripts/bloom-taps-smoke.mjs
 */
import { createServer } from 'vite';
import { resolve } from 'node:path';
import assert from 'node:assert/strict';
import { launchGpuBrowser } from './headless-gpu.mjs';

const host = await createServer({
  configFile: false,
  cacheDir: process.env.VITE_CACHE ?? 'node_modules/.vite-bloom-taps',
  server: { host: '127.0.0.1', port: 0, hmr: false },
  logLevel: 'error',
});
await host.listen();
const browser = await launchGpuBrowser('vulkan');
try {
  const p = await browser.newPage();
  const errors = [];
  p.on('pageerror', (e) => errors.push(e.message));
  p.on('console', (m) => { if (m.type() === 'error') errors.push(m.text().slice(0, 300)); });
  await p.route('**/taps.html', (r) => r.fulfill({ contentType: 'text/html', body: '<link rel="icon" href="data:,">' }));
  await p.goto(host.resolvedUrls.local[0] + 'taps.html');
  const cases = {
    'one pixel': [128, 96, [[41, 30, 600]]],
    'at the edges': [128, 96, [[0, 0, 600], [127, 95, 600], [127, 40, 600]]],
    'on the box': [128, 96, [[75, 52, 600], [76, 53, 2000]]],
    'not a number': [128, 96, [[41, 30, 600], [60, 61, NaN]]],
    'odd size': [131, 97, [[41, 30, 600], [130, 96, 600]]],
  };
  for (const webgl of [false, true]) {
    for (const [name, [w, h, lights]] of Object.entries(cases)) {
      const got = await p.evaluate(
        async ([file, ...args]) => (await import(file)).bloomOf(...args),
        ['/@fs' + resolve('scripts/bloom-taps-page.ts'), w, h, lights, webgl],
      );
      console.log(webgl ? 'webgl ' : 'webgpu', name, JSON.stringify(got));
      if (process.env.LOOK) continue;
      assert.equal(got.back, webgl ? 'webgl' : 'webgpu');
      assert.deepEqual(got.copied, [w, w], 'the copy stays whole');
      assert.ok(got.brightest[0] > 1, name + ': it glows');
      assert.ok(got.worst <= 0.005 * got.brightest[0], `${name}: off by ${got.worst}`);
    }
  }
  assert.deepEqual(errors, []);
} finally {
  await browser.close();
  await host.close();
}
