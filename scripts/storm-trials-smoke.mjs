import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { createServer } from 'vite';
import { launchGpuBrowser } from './headless-gpu.mjs';
import sharp from 'sharp';
const dest = process.env.ROADMAP_SHOTS;
if (dest) mkdirSync(dest, { recursive: true });
const gl = process.argv.includes('--webgl');
const phone = !process.argv.includes('--high'),
  tier = phone ? 'phone' : 'high';
const server = await createServer({
  server: { host: '127.0.0.1', port: 0, hmr: false },
  cacheDir: 'node_modules/.vite-squall',
  logLevel: 'error',
});
await server.listen();
const browser = await launchGpuBrowser();
try {
  const page = await browser.newPage({
    viewport: phone ? { width: 393, height: 765 } : { width: 1024, height: 600 },
    hasTouch: phone,
  });
  page.setDefaultTimeout(120000);
  const errors = [];
  page.on('pageerror', (e) => {
    errors.push(e.message);
    console.log(e.stack?.slice(0, 260));
  });
  page.on('console', (m) => {
    if (m.type() === 'error' || /device lost|THREE.TSL/i.test(m.text())) {
      errors.push(m.text());
      console.log(m.text().slice(0, 240));
    }
  });
  await page.goto(server.resolvedUrls.local[0] + 'storm-trials/index.html?tier=' + tier + (gl ? '&webgl' : ''));
  await page.waitForFunction(
    () => window.stormInfo || !document.querySelector('#state').textContent.includes('Loading'),
  );
  console.log(await page.locator('#state').innerText());
  const read = () => page.evaluate(() => window.stormInfo(true));
  const press = async (id) => (phone ? page.locator(id).tap() : page.locator(id).click());
  async function inspect(name) {
    await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => r()))));
    const data = await page.screenshot(dest ? { path: join(dest, tier + '-' + name + '.png') } : {});
    const stats = await read();
    console.log(name, JSON.stringify(stats));
    const { width, height } = await page.locator('canvas').boundingBox();
    const { data: pixels } = await sharp(data)
      .removeAlpha()
      .extract({ left: 0, top: 0, width: Math.floor(width), height: Math.floor(height) })
      .raw()
      .toBuffer({ resolveWithObject: true });
    let jacket = 0,
      lit = 0,
      sum = 0;
    for (let i = 0; i < pixels.length; i += 3) {
      const x = (i / 3) % Math.floor(width),
        y = Math.floor(i / 3 / Math.floor(width));
      const r = pixels[i],
        g = pixels[i + 1],
        b = pixels[i + 2];
      if (
        Math.abs(x - stats.x * width) < width * 0.07 &&
        Math.abs(y - stats.y * height) < height * 0.085 &&
        r > 135 &&
        r > g * 1.38 &&
        r > b * 1.42
      )
        jacket++;
      if (r > 210 && g > 210 && b > 210) lit++;
      sum += r + g + b;
    }
    console.log('jacket', jacket, 'white', lit);
    assert.ok(sum / pixels.length > 10 && sum / pixels.length < 225);
    assert.ok(stats.calls > 0 && stats.tris > 0);
    assert.match(stats.backend, gl ? /WebGL/ : /WebGPU/);
    return { ...stats, jacket, litPixels: lit };
  }
  const gust = await inspect('gust');
  if (!process.argv.includes('--probe')) {
    await press('#front');
    await press('#scatter');
    const plain = await inspect('plain');
    assert.equal(plain.lit, 0);
    assert.equal(plain.tris, gust.tris);
    assert.equal(plain.calls, gust.calls);
    await press('#front');
    const wind = await inspect('wind');
    assert.equal(wind.tris, plain.tris);
    assert.equal(wind.calls, plain.calls);
    await page.locator('#seek').evaluate((input) => {
      input.value = '0';
      input.dispatchEvent(new Event('input'));
    });
    const first = await inspect('entry');
    await press('#scatter');
    const bright = await inspect('entry-lit');
    assert.ok(first.jacket > 0 && bright.jacket >= first.jacket * 0.95);
    await press('#scatter');
    await press('[data-time="1"]');
    await inspect('shelter');
    await press('[data-time="8.4"]');
    const dark = await inspect('dark');
    await press('#scatter');
    const beam = await inspect('beam');
    assert.ok(beam.lit > 0);
    assert.ok(dark.jacket > 10 && beam.jacket >= dark.jacket * 0.95);
    assert.equal(beam.tris, dark.tris);
    assert.equal(beam.calls, dark.calls);
    if (phone) await page.setViewportSize({ width: 810, height: 390 });
    await press('#play');
    await page.waitForFunction(() => window.stormInfo().t > 0.2 && window.stormInfo().t < 3);
    await press('#play');
    await inspect('held');
  }
  assert.deepEqual(errors, []);
} finally {
  await browser.close();
  await server.close();
}
