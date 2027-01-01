// After building the examples, count all response bodies for a fresh visitor.
// Disable the HTTP cache to give a conservative bound even without compression.
import assert from 'node:assert/strict';
import { mkdirSync, statSync } from 'node:fs';
import { preview } from 'vite';
import sharp from 'sharp';
import { launchGpuBrowser } from './headless-gpu.mjs';

const dest = process.env.ROADMAP_SHOTS;
if (dest) mkdirSync(dest, { recursive: true });
const server = await preview({ preview: { host: '127.0.0.1', port: 0 }, logLevel: 'error' });
const browser = await launchGpuBrowser();
try {
  for (const [tier, backend] of [
    ['phone', 'webgl'],
    ['high', 'webgl'],
    ['phone', 'webgpu'],
    ['high', 'webgpu'],
  ]) {
    const id = tier + '-' + backend;
    const page = await browser.newPage({ viewport: { width: 960, height: 540 } });
    page.setDefaultTimeout(180000);
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    page.on('console', (m) => {
      if (/device lost|scan load failed|Gravel unavailable|THREE.TSL/i.test(m.text())) errors.push(m.text());
    });
    await page.route('**/*', (route) => route.continue());
    const files = [];
    page.on('response', (r) => {
      const url = new URL(r.url());
      if (!url.protocol.startsWith('http') || url.pathname === '/favicon.ico') return;
      if (!r.ok()) errors.push(r.status() + ' ' + url.pathname);
      // Chromium can discard decoded image bodies before Playwright reads them.
      // Charge each URL its full built size, including repeated requests.
      else files.push([url.pathname, statSync('dist-demo' + url.pathname).size]);
    });
    await page.goto(
      server.resolvedUrls.local[0] + 'features/dense-scenery/index.html?tier=' + tier + '&backend=' + backend,
    );
    await page.waitForFunction(() => window.__denseLab?.snapshot().renderCalls);
    const info = await page.evaluate(() => window.__denseLab.snapshot());
    assert.equal(info.isWebGPU, backend === 'webgpu');
    assert.equal(info.view, 'ground');
    assert.equal(info.mode, backend === 'webgpu' && tier === 'high' ? 'meshlets' : 'regular');
    await page.addStyleTag({ content: 'body > :not(canvas) { visibility:hidden !important }' });
    for (const view of ['ground', 'closeup']) {
      if (view === 'closeup') await page.evaluate(() => window.__denseLab.setView('closeup'));
      await page.evaluate(
        () => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(() => done()))),
      );
      const frame = await page.screenshot();
      const pixels = await sharp(frame)
        .extract({ left: 180, top: 120, width: 600, height: 360 })
        .removeAlpha()
        .raw()
        .toBuffer({ resolveWithObject: true });
      const { channels } = await sharp(pixels.data, { raw: pixels.info }).stats();
      assert.ok(
        channels.some((c) => c.stdev > 10),
        id + ' ' + view + ' blank',
      );
      if (dest)
        await sharp(frame)
          .jpeg({ quality: 93 })
          .toFile(dest + '/' + id + '-' + view + '.jpg');
    }

    const scans = files.filter(([name]) => name.includes('/assets/dense-scenery/'));
    const bytes = files.reduce((n, [, size]) => n + size, 0);
    console.log(id, info.mode, info.fullDetailTris, 'source triangles', bytes, 'bytes including JS and maps');
    assert.deepEqual(errors, []);
    assert.ok(bytes < 40000000);
    const assetBytes = scans.reduce((n, [, size]) => n + size, 0);
    assert.ok(bytes > assetBytes && assetBytes > 10000000);
    assert.equal(scans.filter(([name]) => name.endsWith('.jpg')).length, 12);
    assert.equal(scans.filter(([name]) => name.endsWith('_phone.bin')).length, 3);
    assert.equal(scans.filter(([name]) => name.endsWith('.bin')).length, tier === 'phone' ? 3 : 6);
    await page.close();
  }
} finally {
  await browser.close();
  await server.close();
}
