// Run with a production build, optionally BAY_DIST=/absolute/path or BAY_BASE=https://…/
import { preview } from 'vite';
import { chromium } from 'playwright';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const server = process.env.BAY_BASE
  ? null
  : await preview({
      build: { outDir: process.env.BAY_DIST ?? '../dist-demo' },
      preview: { host: '127.0.0.1', port: 0 },
    });
const base = process.env.BAY_BASE || server.resolvedUrls.local[0];
const webgl = process.argv.includes('--webgl');
const phone = process.argv.includes('--phone');
const browser = await chromium.launch({
  headless: false,
  args: [
    '--use-angle=vulkan',
    '--enable-features=Vulkan,VulkanFromANGLE',
    '--disable-features=Vaapi,VaapiVideoDecoder',
  ],
});
try {
  const page = await browser.newPage({
    viewport: phone ? { width: 852, height: 320 } : { width: 1100, height: 650 },
    hasTouch: true,
  });
  page.setDefaultTimeout(120000);
  const errors = [];
  page.on('pageerror', (e) => {
    console.error(e.message);
    errors.push(e.message);
  });
  page.on('console', (m) => {
    if (m.type() === 'error' && errors.length < 5) {
      errors.push(m.text().slice(0, 500));
      console.error(errors.at(-1));
    }
  });
  const shots = process.env.ROADMAP_SHOTS;
  const shot = async (id) => {
    if (shots) await page.screenshot({ path: shots + '/' + id + '.png' });
  };
  const state = () => page.evaluate(() => window.__fresnel.stats());
  const url = base + 'bay/index.html?tier=' + (phone ? 'phone' : 'high') + (webgl ? '&backend=webgl' : '');
  await page.goto(url);
  await page.waitForFunction(() => window.__fresnel?.stats?.().frames > 70);
  const first = await state();
  console.log(first);
  assert.equal(first.backend, webgl ? 'WebGL 2' : 'WebGPU');
  assert.equal(first.tier, phone ? 'phone' : 'high');
  assert.ok(first.draws > 0);
  await page.waitForFunction(() => window.__fresnel.stats().cells >= 3);
  await shot('tour');
  await page.tap('#walk');
  await page.keyboard.down('w');
  await page.waitForFunction(() => window.__fresnel.stats().z < -5.6);
  await page.keyboard.up('w');
  assert.equal((await state()).mode, 'walk');
  await shot('walk');
  await page.tap('#break');
  await page.waitForFunction(() => window.__fresnel.stats().open && window.__fresnel.stats().fragments === 30);
  await page.tap('#drive');
  const parked = await state();
  await page.keyboard.down('w');
  await page.waitForFunction((x) => window.__fresnel.stats().carX > x + 1, parked.carX, { timeout: 8000 });
  await page.keyboard.up('w');
  await shot('drive');
  await page.tap('#walk');
  const exit = await state();
  assert.ok(Math.hypot(exit.x - exit.carX, exit.z - exit.carZ) < 3);
  await page.tap('#fly');
  await page.tap('#menu');
  await page.locator('#hour').fill('21');
  await page.locator('#rain').fill('0.8');
  assert.equal((await state()).hour, 21);
  assert.equal((await state()).rain, 0.8);
  const [file] = await Promise.all([page.waitForEvent('download'), page.tap('#capture')]);
  const result = JSON.parse(await readFile(await file.path(), 'utf8'));
  assert.equal(result.samplesMs.length, result.count);
  assert.ok(result.count > 0 && result.count <= 600 && result.p95 > 0);
  await page.keyboard.press('Escape');
  await page.waitForFunction((n) => window.__fresnel.stats().frames > n + 8, result.frames);
  await shot('rain');
  await page.tap('#menu');
  await page.tap('#reaction');
  await page.waitForFunction(() => window.__fresnel.stats().reacting > 0);
  await shot('balance');
  if (process.argv.includes('--studio')) {
    await page.tap('#menu');
    await page.tap('#studio');
    await page.waitForSelector('#msg:has-text("Fresnel Bay")');
    if (phone) await page.tap('#sceneTab');
    await page.fill('#searchNodes', 'Beacon');
    const hits = await page.locator('#nodes button:visible').count();
    assert.ok(hits > 2 && hits < 35);
    await shot('studio');
    await page.fill('#searchNodes', '');
    await page.tap('#add');
    assert.equal(await page.locator('#nodes button').count(), first.nodes + 1);
    await page.tap('#bayPreview');
    await page.waitForURL(/bay\/index.html.*edited/);
    await page.waitForFunction(() => window.__fresnel?.stats?.().frames > 24);
    const after = await state();
    assert.ok(after.edited);
    assert.equal(after.nodes, first.nodes + 1);
    assert.equal(after.rain, 0.8);
    assert.equal(after.hour, 21);
    console.log('Studio preview restored', after.nodes, 'nodes');
  }
  assert.deepEqual(errors, []);
  console.log('Bay checks passed');
} finally {
  await browser.close();
  await server?.close();
}
