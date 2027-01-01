// Smoke the actual feature pages before and after the first user gesture.
import { createServer } from 'vite';
import { launchGpuBrowser } from './headless-gpu.mjs';
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
const out = process.env.ROADMAP_SHOTS,
  gpu = process.argv.includes('--webgpu');
if (out) mkdirSync(out, { recursive: true });
const server = await createServer({ server: { port: 0, host: '127.0.0.1', hmr: false }, logLevel: 'error' });
let browser;
try {
  await server.listen();
  browser = await launchGpuBrowser(gpu ? 'vulkan' : 'swiftshader');
  for (const tier of ['phone', 'high']) {
    for (const name of ['room-sound', 'material-sound', 'living-sound', 'listening-mix']) {
      const phone = tier === 'phone',
        room = name === 'room-sound',
        mat = name === 'material-sound';
      const page = await browser.newPage({
        viewport: phone ? { width: 390, height: 844 } : { width: 1280, height: 720 },
        isMobile: phone,
        hasTouch: phone,
      });
      page.setDefaultTimeout(80000);
      const errors = [];
      page.on('response', (r) => {
        if (r.status() >= 400) console.error(r.status(), r.url());
      });
      page.on('pageerror', (e) => {
        errors.push(e.message);
        console.error(name, e.message);
      });
      page.on('console', (m) => {
        if (m.type() === 'error') {
          errors.push(m.text().slice(0, 200));
          console.error(name, errors.at(-1));
        }
      });
      await page.addInitScript(() => {
        window.sessions = [];
        const Native = window.AudioContext;
        window.AudioContext = class extends Native {
          constructor(...a) {
            super(...a);
            window.sessions.push(this);
          }
        };
      });
      await page.goto(
        server.resolvedUrls.local[0] +
          'features/' +
          name +
          '/index.html?tier=' +
          tier +
          (gpu ? '' : '&backend=webgl'),
      );
      await page.waitForFunction(
        (name) =>
          name === 'material-sound'
            ? window.__ms?.frames > 1
            : name === 'room-sound'
              ? window.__rsFrames > 1
              : window.__fresnel?.stats().frames > 1,
        name,
      );
      assert.equal(
        await page.evaluate(() => window.sessions.length),
        0,
        name + ' created audio before input',
      );
      const hit = async (id) => (phone ? page.tap(id) : page.click(id));
      if (room) {
        await hit('#btnBounce');
        await hit('[data-zone=tunnel]');
        await hit('#btnEq');
        await hit('#btnMode');
        await hit('#btnMode');
      } else if (mat) {
        await hit('#mBefore');
        await hit('#mAfter');
        await hit('#actDrop');
        await hit('#actBreak');
        await hit('#stormBtn');
        assert.match(await page.locator('#stats').textContent(), /24\/24/);
      } else {
        if (phone) await page.touchscreen.tap(191, 381);
        else await page.mouse.click(640, 360);
        await page.waitForFunction(() => {
          const s = window.__fresnel.stats();
          return s.sound === 'running' && (s.ready ?? s.sounds > 0);
        });
        await page.keyboard.press('t');
        await page.keyboard.press('t');
      }
      await page.waitForFunction(
        () => window.sessions.length === 1 && window.sessions[0].state === 'running',
      );
      if (room || mat) await page.locator('#panel').evaluate((p) => (p.scrollTop = 0));
      if (out) await page.screenshot({ path: out + '/' + tier + '-' + name + '.jpg', quality: 86 });
      assert.deepEqual(errors, []);
      console.log(tier, name, 'passed');
      await page.close();
    }
  }
} finally {
  await browser?.close();
  await server.close();
}
