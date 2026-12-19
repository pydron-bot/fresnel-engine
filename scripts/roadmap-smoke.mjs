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
    console.error(e.stack ?? e.message);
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
  const gapUrl = await page.locator('#editRange').evaluate((a) => a.href);
  await page.click('#reset');
  const wallUrl = await page.locator('#editRange').evaluate((a) => a.href);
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
  // Production HTML processing can change stylesheet order. Check actual panel geometry.
  const desktop = await page.evaluate(() =>
    ['#library', '#leftGrip', 'main', '#rightGrip', '#props'].map((selector) => {
      const { left, right, top, width } = document.querySelector(selector).getBoundingClientRect();
      return { left, right, top, width };
    }),
  );
  assert.equal(desktop[0].left, 0);
  assert.equal(desktop[4].right, 1280);
  assert.ok(desktop[2].width >= 640);
  for (const [i, box] of desktop.entries()) {
    assert.equal(box.top, desktop[0].top);
    if (i) assert.equal(box.left, desktop[i - 1].right);
  }
  await shot('studio');
  const [profile] = await Promise.all([page.waitForEvent('download'), page.click('#perf')]);
  const report = JSON.parse(await readFile(await profile.path(), 'utf8'));
  console.log('Studio', report.version, report.backend, report.quality, report.draws, report.gpuMs);
  assert.equal(report.quality, 'medium');
  assert.ok(report.draws > 0);
  assert.ok(report.gpuMs === null || report.gpuMs > 0);
  await page.setViewportSize({ width: 390, height: 820 });
  assert.equal((await page.locator('main').boundingBox()).width, 390);
  assert.ok(await page.isHidden('#library'));
  assert.ok(await page.isHidden('#props'));
  await page.click('#inspectTab');
  const drawer = await page.locator('#props').boundingBox();
  assert.equal(drawer.x + drawer.width, 390);
  await page.click('#inspectTab');
  assert.ok(await page.isHidden('#props'));
  await shot('studio-mobile');
  await page.click('#play');
  await page.click('#play');
  await page.click('#probe');
  assert.match(await page.textContent('#debugInfo'), /^15 colliders/);
  await page.selectOption('#probeFilter', 'selected');
  const [filtered] = await Promise.all([page.waitForEvent('download'), page.click('#snapshot')]);
  const frame = JSON.parse(await readFile(await filtered.path(), 'utf8'));
  assert.equal(frame.filter, 'selected');
  assert.deepEqual(frame.shapes.map((s) => s.id), ['-2/0']);
  await page.selectOption('#probeFilter', 'hit');
  for (const selector of ['#probe', '#snapshot']) {
    assert.ok(await page.locator(selector).evaluate((el) => el.scrollWidth <= el.clientWidth));
  }
  await shot('studio-physics');
  await page.click('#play');
  assert.ok(await page.isHidden('#probePanel'));
  await page.click('#stop');
  assert.deepEqual(errors, []);
  if (process.argv.includes('--cycles')) {
    // High enables god rays. With the sun out of view the output is sampled but never rendered into.
    await page.setViewportSize({ width: 1280, height: 820 });
    await page.selectOption('#quality', 'high');
    const settle = () => page.evaluate(() => new Promise((resolve) => {
      let frames = 0;
      const next = () => ++frames === 12 ? resolve() : requestAnimationFrame(next);
      requestAnimationFrame(next);
    }));
    await settle();
    const counts = [];
    for (let i = 0; i < 6; i++) {
      await page.click('#play');
      await settle();
      await page.click('#play');
      await page.click('#probe');
      await page.selectOption('#probeFilter', 'hit');
      await page.click('#step');
      await settle();
      await page.click('#stop');
      await settle();
      const [file] = await Promise.all([page.waitForEvent('download'), page.click('#perf')]);
      const { memory, mode } = JSON.parse(await readFile(await file.path(), 'utf8'));
      assert.match(mode, /^edit high /);
      assert.ok(memory.textures > 0 && memory.geometries > 0);
      counts.push([memory.textures, memory.geometries, memory.renderTargets]);
    }
    console.log('High tier texture, geometry and render target counts', counts);
    for (const count of counts.slice(2)) assert.deepEqual(count, counts[1]);
    assert.deepEqual(errors, []);
  }
  const physicsFrame = async () => {
    const [file] = await Promise.all([page.waitForEvent('download'), page.click('#snapshot')]);
    return JSON.parse(await readFile(await file.path(), 'utf8'));
  };
  for (const [url, count] of [[wallUrl, 15], [gapUrl, 12]]) {
    await page.setViewportSize({ width: 1280, height: 820 });
    await page.goto(url);
    await page.waitForFunction(n => document.querySelectorAll('#nodes button').length === n, count);
    assert.equal(await page.inputValue('#rain'), '100');
    await page.click('#walkTest');
    await page.waitForSelector('#viewProbe[aria-pressed="true"]');
    const before = await physicsFrame();
    assert.equal(before.tick, 60);
    assert.equal(before.shapes.length, count);
    assert.equal(before.contacts[0]?.id, count === 15 ? 'support' : undefined);
    assert.ok(Math.abs(before.player.z - (count === 15 ? 0.52 : 0)) < 1e-6);
    await page.evaluate(() => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(() => done()))));
    await shot('studio-walk-' + count);
    const viewport = await page.locator('canvas').boundingBox();
    const x = viewport.x + viewport.width / 2, y = viewport.y + viewport.height / 2;
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x - 80, y + 15, { steps: 5 });
    await page.mouse.up();
    assert.deepEqual(await physicsFrame(), before);
    await page.click('#viewProbe');
    assert.deepEqual(await physicsFrame(), before);
    await page.click('#stop');
    await page.setViewportSize({ width: 390, height: 820 });
    await page.click('#sceneTab');
    await page.click('#walkTest');
    assert.deepEqual(await physicsFrame(), before);
    await page.click('#stop');
    if (count === 12) {
      await page.setViewportSize({ width: 1280, height: 820 });
      await page.locator('#nodes button').filter({ hasText: '-1/0' }).click();
      await page.getByLabel('size X').fill('2.4');
      await page.getByLabel('size X').blur();
      await page.click('#walkTest');
      const edited = await physicsFrame();
      assert.equal(edited.contacts[0].id, '-1/0');
      assert.ok(Math.abs(edited.player.z - 0.52) < 1e-6);
      await page.click('#stop');
      await page.click('#undo');
      await page.click('#walkTest');
      assert.deepEqual(await physicsFrame(), before);
      await page.click('#stop');
    }
    console.log('Walk test', count, 'blocks, z =', before.player.z.toFixed(2));
    assert.deepEqual(errors, []);
  }
  if (process.argv.includes('--games')) {
    await page.setViewportSize({ width: 880, height: 540 });
    for (const [name, params, selector, rx] of [
      ['tethered', 'autoplay=1', '#roadmap-capture-hud', /[1-9]\d* calls/],
      ['curbside-city', 'demo=auto', '#roadmap-weather-hud', /t[1-9]\d{2,} · rain/],
    ]) {
      await page.goto(base + name + '/index.html?roadmap=1&metrics=1&tier=phone&' + params + backend);
      await page.waitForFunction(
        ([selector, pattern]) => new RegExp(pattern).test(document.querySelector(selector)?.textContent ?? ''),
        [selector, rx.source],
      );
      await page.waitForFunction(
        ([selector, initial]) => document.querySelector(selector).textContent !== initial,
        [selector, await page.textContent(selector)],
      );
      if (name === 'tethered') {
        // Exercise the phone tier's empty flash pool without depending on bot weapon choice.
        const budget = await page.evaluate(() => {
          const { renderer } = window.__tether;
          renderer.flash(renderer.camera.position, 0xffc070, 10, 0.06);
          return [renderer.pipeline.tier, renderer.flashLights.length];
        });
        assert.deepEqual(budget, ['phone', 0]);
        await page.waitForFunction(
          (selector) => document.querySelector(selector).textContent.includes('(240/240)'),
          selector,
        );
      }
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
