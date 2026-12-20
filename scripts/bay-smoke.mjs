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
  const context = await browser.newContext({
    viewport: phone ? { width: 852, height: 320 } : { width: 1100, height: 650 },
    hasTouch: true,
  });
  const page = await context.newPage();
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
  let visitor;
  const relay = process.env.BAY_RELAY;
  if (process.argv.includes('--rooms')) {
    const join = async (p) => {
      await p.tap('#menu');
      await p.tap('summary');
      if (relay) await p.fill('#endpoint', relay);
      await p.tap('#join');
      await p.keyboard.press('Escape');
    };
    await join(page);
    visitor = relay
      ? await browser.newPage({ hasTouch: true, viewport: { width: 640, height: 420 } })
      : await page.context().newPage();
    visitor.on('pageerror', (e) => errors.push(e.message));
    await visitor.goto(url);
    await visitor.waitForFunction(() => window.__fresnel?.stats?.().frames > 8);
    await join(visitor);
    await visitor.waitForFunction(() => window.__fresnel.stats().peers === 1);
    assert.equal(await visitor.evaluate(() => window.__fresnel.stats().connection), relay ? 'online' : 'local');
    await page.bringToFront();
    await page.waitForFunction(() => window.__fresnel.stats().peers === 1);
  }
  await page.tap('#walk');
  await page.keyboard.down('w');
  await page.waitForFunction(() => window.__fresnel.stats().z < -5.6);
  await page.keyboard.up('w');
  assert.equal((await state()).mode, 'walk');
  await shot('walk');
  await page.tap('#break');
  await page.waitForFunction(() => window.__fresnel.stats().open && window.__fresnel.stats().fragments === 30);
  if (visitor) {
    await visitor.bringToFront();
    await visitor.waitForFunction(() => window.__fresnel.stats().open);
    await visitor.close();
    await page.bringToFront();
    await page.waitForFunction(() => window.__fresnel.stats().peers === 0);
    console.log('Room joined, gate synchronized, visitor left', relay ? 'WebSocket' : 'BroadcastChannel');
  }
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
  const storm = process.argv.includes('--storm');
  if (process.argv.includes('--games') || storm) {
    await page.tap('#menu');
    if (storm) {
      await page.locator('#rain').fill('0.2');
      await page.locator('#front').check();
    }
    const launches = await Promise.all(
      ['city', 'match'].map((id) => page.locator('#' + id).evaluate((a) => a.href)),
    );
    for (const href of launches) {
      const game = await browser.newPage({
        viewport: { width: 852, height: 393 },
        isMobile: true,
        hasTouch: true,
      });
      game.on('pageerror', (e) => errors.push(e.message));
      game.on('console', (m) => {
        if (m.type() === 'error' && errors.length < 5) errors.push(m.text().slice(0, 300));
      });
      assert.equal(new URL(href).searchParams.get('front'), storm ? '1' : null);
      await game.goto(href);
      await game.waitForFunction(() => window.curbsideDemo?.bayWeather || window.__tether?.bayWeather, null, {
        timeout: 150000,
      });
      await game.evaluate(async () => {
        for (let i = 0; i < 40; i++) await new Promise(requestAnimationFrame);
      });
      if (storm) await game.waitForFunction(() => (window.curbsideDemo ?? window.__tether).bayWeather.elapsed > 6);
      const weather = await game.evaluate(() => {
        const w = (window.curbsideDemo ?? window.__tether).bayWeather;
        return {
          hour: w.hour,
          rain: w.rain,
          wet: w.wetness,
          cloud: w.cloudCoverage,
          grip: w.grip,
          elapsed: w.elapsed,
          streaks: w.precipitation,
        };
      });
      console.log(href, weather);
      const expected = storm ? 0.6 - 0.4 * Math.cos((weather.elapsed * Math.PI) / 45) : 0.8;
      assert.ok(Math.abs(weather.hour - 21) < 0.01 && Math.abs(weather.rain - expected) < 0.01);
      assert.ok(Math.abs(weather.wet - Math.min(1, expected * 1.25)) < 0.01);
      if (!href.includes('curbside') && storm) assert.ok(weather.streaks > 0);
      if (href.includes('curbside')) {
        assert.ok(weather.grip > 0 && weather.grip < 1);
        assert.equal(await game.locator('.engine-tool:visible, #roadmap-weather-hud').count(), 0);
        await game.tap('#view-btn');
      } else assert.equal(await game.locator('#roadmap-capture-hud').count(), 0);
      if (shots)
        await game.screenshot({ path: shots + (href.includes('curbside') ? '/curbside.png' : '/tethered.png') });
      await game.close();
    }
    await page.bringToFront();
    if (storm) await page.locator('#rain').fill('0.8');
    await page.keyboard.press('Escape');
  }
  if (visitor) {
    await page.tap('#menu');
    await page.tap('#remember');
    await page.tap('#resume');
    await page.waitForURL(/resume=1/);
    await page.waitForFunction(() => window.__fresnel?.stats?.().frames > 12);
    const restored = await state();
    assert.equal(restored.mode, 'fly');
    assert.ok(restored.open);
    assert.equal(restored.rain, 0.8);
    console.log('Local view restored');
  }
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
  if (process.argv.includes('--compare')) {
    for (const tier of ['phone', 'high']) {
      const url = base + 'bay/index.html?benchmark=1&tier=' + tier + (webgl ? '&backend=webgl' : '');
      await page.goto(url);
      await page.waitForFunction(() => window.__fresnel?.stats?.().comparison);
      const report = (await state()).comparison;
      console.log('Quay flight', JSON.stringify(report));
      assert.equal((await state()).governor.enabled, false);
      assert.equal(report.frames, 600);
      assert.equal(report.warmup, 90);
      assert.equal(report.tier, tier);
      assert.ok(report.avgFps > 0 && report.p99 >= report.p95);
      assert.equal(await page.locator('#results li').count(), tier === 'phone' ? 1 : 2);
      await shot('comparison-' + tier);
      const [capture] = await Promise.all([page.waitForEvent('download'), page.tap('#capture')]);
      const data = JSON.parse(await readFile(await capture.path(), 'utf8'));
      assert.deepEqual(data.comparison, report);
      assert.equal(data.comparisonMs.length, 600);
      assert.equal(Math.max(...data.comparisonMs), report.maxMs);
    }
  }
  assert.deepEqual(errors, []);
  console.log('Bay checks passed');
} finally {
  await browser.close();
  await server?.close();
}
