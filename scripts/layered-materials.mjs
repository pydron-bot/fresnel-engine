import { createServer } from 'vite';
import { launchGpuBrowser } from './headless-gpu.mjs';
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';

const shots = process.env.ROADMAP_SHOTS;
if (shots) mkdirSync(shots, { recursive: true });
const server = await createServer({ logLevel: 'error', server: { port: 0, host: '127.0.0.1', hmr: false } });
await server.listen();
const browser = await launchGpuBrowser();
try {
  for (const small of [true, false]) {
    const tier = small ? 'phone' : 'high';
    const page = await browser.newPage({
      viewport: { width: 480, height: 360 },
      hasTouch: small,
      isMobile: small,
    });
    const errors = [];
    page.on('console', (m) => {
      if (['warning', 'error'].includes(m.type())) console.log(m.text().slice(0, 380));
      if (m.type() === 'error') errors.push(m.text().slice(0, 200));
    });
    page.on('pageerror', (e) => errors.push(e.message));
    await page.route('**/probe.html', (r) =>
      r.fulfill({
        contentType: 'text/html',
        body: '<link rel="icon" href="data:,"><meta name="viewport" content="width=device-width, initial-scale=1"><body style="margin:0;background:#435464">',
      }),
    );
    await page.goto(server.resolvedUrls.local[0] + 'probe.html');
    await page.evaluate(
      async ({ small, root }) => {
        const { finishMaterial } = await import('/@fs/' + root + '/tools/editor/coats.ts');
        const T = await import('/@fs/' + root + '/tools/editor/layerProbe.ts');
        window.test = await T.probe(small, finishMaterial);
      },
      { small, root: process.cwd() },
    );
    for (const index of [-1, 0, 1, 2, 3, 4, 5]) {
      const data = await page.evaluate((i) => window.test(i), index);
      console.log(tier, index, JSON.stringify(data));
      assert.ok(data.chars > 1000 && data.chars < (small ? 46000 : 72000));
      assert.equal(data.backend, small ? 'WebGL' : 'WebGPU');
      if (shots) await page.screenshot({ path: shots + '/' + tier + index + '.png' });
    }
    if (shots)
      for (let i = 0; i < 4; i++) {
        await page.evaluate((i) => window.test(i + 6), i);
        await page.screenshot({ path: shots + '/' + tier + '-example' + i + '.png' });
      }
    assert.deepEqual(errors, []);
    await page.close();
  }
} finally {
  await browser.close();
  await server.close();
}
