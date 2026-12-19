import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { preview } from 'vite';
import { readFile } from 'node:fs/promises';
const gpu = process.argv.includes('--webgpu');
const server = await preview({ preview: { host: '127.0.0.1', port: 0 } });
const base = server.resolvedUrls.local[0];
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
  const page = await browser.newPage({ viewport: { width: 1280, height: 820 } });
  page.setDefaultTimeout(120000);
  const errors = [];
  page.on('console', (m) => {
    if (m.type() === 'error') {
      errors.push(m.text());
      if (errors.length < 5) console.error(m.location().url, m.text());
    }
  });
  page.on('pageerror', (e) => {
    errors.push(e.message);
    console.error(e.message);
  });
  page.on('response', (r) => {
    if (r.status() >= 400) console.error(r.status(), r.url());
  });
  const backend = gpu ? '' : '&backend=webgl';
  const shot = async (name) => {
    if (process.env.ROADMAP_SHOTS)
      await page.screenshot({ path: process.env.ROADMAP_SHOTS + '/' + name + '.png' });
  };
  await page.goto(base + 'features/roadmap/index.html?tier=phone' + backend);
  await page.waitForSelector('#hit:enabled');
  await page.waitForFunction(() => document.querySelector('#perf').textContent.includes('draws'));
  assert.ok((await page.textContent('#backend')).startsWith(gpu ? 'WebGPU' : 'WebGL 2'));
  assert.match(await page.textContent('#ray'), /support/);
  await shot('range');
  await page.check('#loss');
  await page.click('#hit');
  assert.match(await page.textContent('#route'), /^Open/);
  assert.equal(await page.textContent('#client'), '15 / 12 blocks');
  await page.click('#sync');
  assert.equal(await page.textContent('#client'), '12 / 12 blocks');
  await page.waitForFunction(() => Number(document.getElementById('feet').textContent) >= 2);
  await page.fill('#rain', '100');
  assert.equal(await page.textContent('#grip'), '60% grip');
  await page.click('#reset');
  const [saved] = await Promise.all([page.waitForEvent('download'), page.click('#save')]);
  const scene = await readFile(await saved.path());
  await page.setViewportSize({ width: 390, height: 820 });
  assert.ok(
    await page.evaluate(() => document.documentElement.scrollWidth === document.documentElement.clientWidth),
  );
  await shot('range-mobile');
  await page.setViewportSize({ width: 1280, height: 820 });
  await page.goto(base + 'studio/index.html?timings' + backend);
  await page.waitForFunction(() => document.getElementById('msg').textContent.includes('Orbit'));
  await page.setInputFiles('#file', { name: 'range.json', mimeType: 'application/json', buffer: scene });
  await page.waitForFunction(() => document.querySelectorAll('#nodes button').length === 15);
  await page.selectOption('#quality', 'medium');
  await page.waitForTimeout(1800);
  await shot('studio');
  const [profile] = await Promise.all([page.waitForEvent('download'), page.click('#perf')]);
  const report = JSON.parse(await readFile(await profile.path(), 'utf8'));
  console.log('Studio', report.version, report.backend, report.quality, report.draws, report.gpuMs);
  assert.equal(report.quality, 'medium');
  assert.ok(report.draws > 0);
  assert.ok(report.gpuMs === null || report.gpuMs > 0);
  assert.deepEqual(errors, []);
  if (process.argv.includes('--games')) {
    await page.setViewportSize({ width: 880, height: 540 });
    for (const [name, params, selector, rx] of [
      ['tethered', 'autoplay=1', '#roadmap-capture-hud', /[1-9]\d* calls/],
      ['curbside-city', 'demo=auto', '#roadmap-weather-hud', /t[1-9]\d{2,} · rain/],
    ]) {
      await page.goto(base + name + '/index.html?roadmap=1&tier=phone&' + params + backend);
      await page.waitForFunction(
        ([selector, pattern]) => new RegExp(pattern).test(document.querySelector(selector)?.textContent ?? ''),
        [selector, rx.source],
      );
      await page.waitForFunction(
        ([selector, initial]) => document.querySelector(selector).textContent !== initial,
        [selector, await page.textContent(selector)],
      );
      console.log(name, await page.textContent(selector));
      await page.waitForTimeout(1400);
      await shot(name);
      assert.deepEqual(errors, []);
    }
  }
  console.log('Showcase checks passed');
} finally {
  await browser?.close();
  await server.close();
}
