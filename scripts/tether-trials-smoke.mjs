import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { createServer } from 'vite';
import { launchGpuBrowser } from './headless-gpu.mjs';
import sharp from 'sharp';
const dest = process.env.ROADMAP_SHOTS;
if (dest) mkdirSync(dest, { recursive: true });
const server = await createServer({
  cacheDir: 'node_modules/.vite-tether-trials',
  server: { host: '127.0.0.1', port: 0, hmr: false },
  logLevel: 'error',
});
await server.listen();
const browser = await launchGpuBrowser();
try {
  for (const tier of ['phone', 'high']) {
    if ((process.argv.includes('--phone') && tier !== 'phone') || (process.argv.includes('--high') && tier !== 'high'))
      continue;
    const phone = tier === 'phone';
    const page = await browser.newPage({
      viewport: phone ? { width: 393, height: 745 } : { width: 950, height: 570 },
      hasTouch: phone,
    });
    const errors = [];
    page.on('pageerror', (e) => {
      errors.push(e.message);
      console.log(e.stack?.slice(0, 400));
    });
    page.on('console', (m) => {
      if (m.type() === 'error' || /device lost/i.test(m.text())) {
        errors.push(m.text());
        console.log(m.text().slice(0, 240));
      }
    });
    page.on('response', (r) => {
      if (r.status() >= 400) console.log(r.status(), r.url().slice(-120));
    });
    page.setDefaultTimeout(120000);
    if (process.argv.includes('--webgl'))
      await page.addInitScript(() => Object.defineProperty(navigator, 'gpu', { value: undefined }));
    await page.goto(server.resolvedUrls.local[0] + 'tether-trials/index.html?tier=' + tier);
    await page.waitForFunction(
      () =>
        !document.querySelector('#start').disabled || document.querySelector('#state').textContent.includes('stopped'),
    );
    console.log(tier, await page.locator('#state').innerText());
    const read = () => page.evaluate(() => window.trialRead());
    async function shot(name) {
      await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => r()))));
      const data = await page.screenshot(dest ? { path: join(dest, tier + '-' + name + '.png') } : {});
      const patch = await sharp(data).extract({ left: 50, top: 80, width: 260, height: 200 }).png().toBuffer();
      const { channels } = await sharp(patch).stats();
      assert.ok(channels[0].stdev > 7);
      const result = await read();
      console.log(name, JSON.stringify(result));
      return result;
    }
    const initial = await shot('shield');
    assert.ok(initial.enabled);
    assert.match(initial.backend, process.argv.includes('--webgl') ? /WebGL/ : /WebGPU/);
    if (process.argv.includes('--probe')) break;
    const set = async (id, value) =>
      page.evaluate(
        ([id, value]) => {
          const f = document.getElementById(id);
          if (typeof value === 'boolean') f.checked = value;
          else f.value = value;
          f.dispatchEvent(new Event('change'));
        },
        [id, value],
      );
    await set('cue', false);
    const before = await shot('plain');
    assert.equal(before.enabled, false);
    assert.ok(before.triangles > 500);
    await set('cue', true);
    const after = await shot('break');
    assert.ok(after.enabled);
    assert.equal(after.calls - before.calls, 1);
    assert.equal(after.triangles - before.triangles, phone ? 216 : 432);
    console.log('batch us', await page.evaluate(() => [false, true].map((x) => window.trialCost(x))));
    await set('gray', true);
    await set('kind', 'armour');
    assert.ok((await shot('armour')).enabled);
    await set('kind', 'wall');
    assert.equal((await shot('wall')).enabled, false);
    if (phone) await page.setViewportSize({ width: 810, height: 390 });
    await set('camera', 'chase');
    await set('kind', 'shield');
    await set('gray', false);
    assert.ok((await shot('chase')).enabled);
    if (phone) await page.setViewportSize({ width: 393, height: 745 });
    await set('mix', false);
    if (phone) await page.locator('#start').tap();
    else await page.locator('#start').click();
    await page.waitForFunction(() => window.trialRead().playing === 'running');
    assert.equal((await read()).mono, 1);
    const focus = await browser.newPage();
    await focus.bringToFront();
    await page.bringToFront();
    await focus.close();
    await set('mix', true);
    await page.locator('#freeze').click();
    await page.waitForFunction(() => window.trialRead().playing === 'suspended');
    await shot('returned');
    assert.deepEqual(errors, []);
    await page.close();
  }
} finally {
  await browser.close();
  await server.close();
}
