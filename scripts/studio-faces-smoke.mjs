import { launchGpuBrowser } from './headless-gpu.mjs';
import { createServer } from 'vite';
import assert from 'node:assert/strict';
import { readFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
const webgpu = process.argv.includes('--webgpu');
const out = process.env.ROADMAP_SHOTS;
if (out) mkdirSync(out, { recursive: true });
const server = await createServer({
  optimizeDeps: { entries: ['studio/faces.html'] },
  server: { host: '127.0.0.1', port: 0, hmr: false },
  logLevel: 'error',
});
let browser;
try {
  await server.listen();
  browser = await launchGpuBrowser(webgpu ? 'vulkan' : 'swiftshader');
  const page = await browser.newPage({ viewport: { width: 1180, height: 790 }, hasTouch: true });
  page.setDefaultTimeout(35000);
  const errors = [];
  page.on('pageerror', (e) => {
    errors.push(e.message);
    console.error(e.message);
  });
  page.on('console', (m) => {
    if (m.type() === 'error') {
      errors.push(m.text());
      console.error(m.text().slice(0, 450));
    }
  });
  await page.goto(server.resolvedUrls.local[0] + 'studio/faces.html' + (webgpu ? '' : '?backend=webgl'));
  const shot = async (name) => {
    if (out) await page.screenshot({ path: join(out, name + '.png'), fullPage: true });
  };
  await page.waitForFunction(() => !document.querySelector('#backend').textContent.includes('Preparing'));
  const backend = await page.innerText('#backend');
  console.log(backend);
  assert.equal(backend, webgpu ? 'WebGPU' : 'WebGL 2');
  const range = (id, n) =>
    page.locator('#' + id).evaluate((el, n) => {
      el.value = String(n);
      for (const evt of ['input', 'change']) el.dispatchEvent(new Event(evt, { bubbles: true }));
    }, n);
  const stage = () => page.locator('canvas').screenshot();
  const base = await stage();
  assert.ok(base.length > 10000, 'empty portrait');
  await shot('happy');
  await page.fill('#text', 'Mơ, ba!');
  await range('time', 0.412);
  assert.match(await page.innerText('#cue'), /round/);
  await page.locator('#moods button', { hasText: 'afraid' }).tap();
  await range('gazeX', -0.73);
  const looking = await stage();
  assert.notDeepEqual(looking, base);
  await shot('round');
  await range('time', 0.96);
  assert.match(await page.innerText('#cue'), /open/);
  await shot('open');
  const opened = await stage();
  await range('time', 0.3);
  const sealed = await stage();
  // A different image alone misses a broken blend shape that only shifts the head.
  // Keep the eyes open and check the dark interior appears between the lips on "a".
  const interior = (png) =>
    page.evaluate(async (data) => {
      const img = new Image();
      img.src = 'data:image/png;base64,' + data;
      await img.decode();
      const canvas = document.createElement('canvas');
      canvas.width = img.width;
      canvas.height = img.height;
      const ctx = canvas.getContext('2d');
      ctx.drawImage(img, 0, 0);
      const rgb = ctx.getImageData(
        0.46 * img.width,
        0.6 * img.height,
        0.07 * img.width,
        0.09 * img.height,
      ).data;
      let dark = 0;
      for (let i = 0; i < rgb.length; i += 4) if (rgb[i] < 110 && rgb[i + 1] < 74 && rgb[i + 2] < 80) dark++;
      return dark;
    }, png.toString('base64'));
  const apart = await interior(opened),
    together = await interior(sealed);
  console.log('Mouth interior pixels (open / closed)', apart, together);
  assert.ok(apart > together + 140, 'open vowel must show the inside of the mouth');
  await range('time', 0.412);
  await page.tap('#blink');
  assert.equal(await page.locator('#markers button').count(), 1);
  const closed = await stage();
  assert.notDeepEqual(closed, looking);
  await shot('blink');
  await page.tap('#undo');
  assert.equal(await page.locator('#markers button').count(), 0);
  await range('time', 0.412);
  const download = page.waitForEvent('download');
  await page.tap('#save');
  const bytes = readFileSync(await (await download).path());
  const data = JSON.parse(bytes.toString());
  assert.equal(data.mood, 'afraid');
  assert.equal(data.text, 'Mơ, ba!');
  assert.equal(data.gazeX, -0.73);
  await page.fill('#text', 'Test.');
  const open = async (buffer) => {
    const picker = page.waitForEvent('filechooser');
    await page.tap('#open');
    await (await picker).setFiles({ buffer, mimeType: 'application/json', name: 'test.face.json' });
  };
  await open(Buffer.from('{}'));
  await page.locator('#status', { hasText: 'version 1' }).waitFor();
  assert.equal(await page.inputValue('#text'), 'Test.');
  await open(bytes);
  await page.waitForFunction(() => document.querySelector('#text').value === 'Mơ, ba!');
  await range('time', 0.412);
  assert.ok(looking.equals(await stage()), 'reopened frame differs');
  await page.setViewportSize({ width: 390, height: 760 });
  await page.tap('#play');
  await page.waitForFunction(
    () =>
      document.querySelector('#play').textContent === 'Play' && +document.querySelector('#time').value > 1.9,
  );
  await page.locator('#moods button', { hasText: 'calm' }).tap();
  await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
  assert.ok(
    (await page.locator('canvas').boundingBox()).y >= 0,
    'preview stays in view beside lower controls',
  );
  await page.evaluate(() => window.scrollTo(0, 0));
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  await shot('phone');
  assert.equal(await page.locator('#backend[data-failed]').count(), 0);
  assert.deepEqual(errors, []);
  console.log(
    'Pose, gaze, blinking, undo, invalid input, identical reopened frame, phone layout and playback passed.',
  );
} finally {
  await browser?.close();
  await server.close();
}
