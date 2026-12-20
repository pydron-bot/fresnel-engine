// Run after build:demo. Comparisons require fixed dimensions and a visible browser.
import { chromium } from 'playwright';
import { preview } from 'vite';
import assert from 'node:assert/strict';
const server = process.env.BAY_BASE
  ? null
  : await preview({
      build: { outDir: process.env.BAY_DIST ?? '../dist-demo' },
      preview: { host: '127.0.0.1', port: 0 },
    });
const browser = await chromium.launch({
  headless: false,
  args: [
    '--use-angle=vulkan',
    '--enable-features=Vulkan,VulkanFromANGLE',
    '--disable-features=Vaapi,VaapiVideoDecoder',
  ],
});
try {
  const page = await browser.newPage({ viewport: { width: 852, height: 330 }, hasTouch: true });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text().slice(0, 200));
  });
  const state = () => page.evaluate(() => window.__fresnel.stats());
  let end;
  const url =
    (process.env.BAY_BASE || server.resolvedUrls.local[0]) +
    'bay/index.html?tier=phone' +
    (process.argv.includes('--webgl') ? '&backend=webgl' : '');
  for (const mode of ['dry', 'wet']) {
    await page.goto(url + '&benchmark=' + mode);
    await page.waitForFunction(() => !!window.__fresnel?.stats().comparison, undefined, { timeout: 180000 });
    const r = await state(),
      b = r.comparison;
    console.log(mode, r.carX, r.carZ, b);
    assert.equal(b.route, mode + '-v1');
    assert.equal(b.frames, 600);
    assert.equal(b.work.cpuSamples, 600);
    assert.equal(b.work.gpuSamples === 0, b.work.gpuP95 === null);
    assert.equal(r.rain, mode === 'dry' ? 0 : 0.85);
    assert.ok(r.carX > 5);
    assert.equal(r.governor.enabled, false);
    if (end) assert.ok(Math.hypot(end.carX - r.carX, end.carZ - r.carZ) < 0.001);
    end = r;
  }
  assert.equal(await page.locator('#results li').count(), 2);
  await page.goto(url + '&benchmark=wet');
  await page.waitForFunction(() => window.__fresnel?.stats().frames > 35);
  await page.tap('#menu');
  assert.match(await page.locator('#notice').innerText(), /interrupted/);
  assert.deepEqual(errors, []);
} finally {
  await browser.close();
  await server?.close();
}
