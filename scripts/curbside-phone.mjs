// Compare the same third-person autopilot route in two phone weather modes.
// Uses the installed Chromium and local GPU. Touch emulation does not reproduce mobile GPU performance.
import assert from 'node:assert/strict';
import { chromium, devices } from 'playwright';
import { preview } from 'vite';

const server = await preview({ preview: { host: '127.0.0.1', port: 0 } });
const base = server.resolvedUrls.local[0];
const backend = process.argv.includes('--webgl') ? 'webgl' : 'auto';
let browser;
try {
  browser = await chromium.launch({
    headless: false,
    args: [
      '--use-angle=vulkan',
      '--enable-features=Vulkan,VulkanFromANGLE',
      '--disable-features=Vaapi,VaapiVideoDecoder',
    ],
  });
  const pixels = [];
  for (const mode of ['full', 'balanced']) {
    const page = await browser.newPage({
      userAgent: devices['iPhone 15 Pro'].userAgent,
      viewport: { width: 852, height: 393 },
      isMobile: true,
      hasTouch: true,
      deviceScaleFactor: 3,
    });
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    page.on('console', (msg) => {
      if (msg.type() === 'error') errors.push(msg.text());
    });
    const query = new URLSearchParams({
      bench: 'chaseview',
      seed: '1234',
      view: 'chase',
      roadmap: '1',
      backend,
    });
    if (mode === 'full') query.set('weatherQuality', 'full');
    await page.goto(base + 'curbside-city/index.html?' + query);
    await page.waitForFunction(() => window.__fresnel?.bench?.done, null, { timeout: 180000 });
    const { report, width, height, weather } = await page.evaluate(() => {
      const api = window.curbsideDemo;
      const { width, height } = api.pipeline.renderer.domElement;
      return { report: window.__fresnel.bench.report, width, height, weather: api.roadmapWeather.snapshot };
    });
    const [sample] = report.scenarios;
    console.log(mode, report.env, sample.fps, sample.draws, sample.triangles);
    assert.deepEqual(errors, []);
    assert.deepEqual(sample.errors, []);
    assert.equal(sample.name, 'chaseview');
    assert.equal(sample.tier, 'phone');
    assert.ok(sample.frames > 0 && sample.draws.max > 0 && weather.tick > 1);
    assert.equal(sample.afterWarmup.postRebuilds, 0);
    assert.equal(report.pass, true);
    if (backend === 'webgl') assert.equal(sample.backend, 'WebGL 2');
    if (mode === 'balanced') {
      assert.ok(width <= 852 * 1.2 && height <= 393 * 1.2);
    }
    pixels.push(width * height);
    await page.close();
  }
  assert.ok(pixels[1] < pixels[0]);
  console.log('Drawing-buffer pixels per frame', pixels);
} finally {
  await browser?.close();
  await server.close();
}
