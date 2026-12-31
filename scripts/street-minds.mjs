import { launchGpuBrowser } from './headless-gpu.mjs';
import { createServer } from 'vite';
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
const shots = process.argv.find((a) => a.startsWith('--shots='))?.slice(8);
if (shots) mkdirSync(shots, { recursive: true });
const server = await createServer({ server: { host: '127.0.0.1', port: 0, hmr: false }, logLevel: 'error' });
await server.listen();
const browser = await launchGpuBrowser();
try {
  for (const small of [true, false]) {
    if (process.argv.includes(small ? '--high' : '--phone')) continue;
    const tier = small ? 'phone' : 'high',
      backend = small ? 'webgl' : 'webgpu';
    const page = await browser.newPage({
      viewport: small ? { width: 390, height: 844 } : { width: 910, height: 570 },
      hasTouch: small,
      isMobile: small,
    });
    page.setDefaultTimeout(60000);
    const errors = [];
    page.on('pageerror', (e) => {
      console.error(e.message);
      errors.push(e.message);
    });
    page.on('console', (m) => {
      if (m.type() === 'error') {
        console.error(m.text().slice(0, 350));
        errors.push(m.text().slice(0, 150));
      }
    });
    const photo = async (name) =>
      shots && page.screenshot({ path: shots + '/' + tier + '-' + name + '.png' });
    const click = async (id) => page[small ? 'tap' : 'click']('#' + id);
    try {
      await page.goto(
        server.resolvedUrls.local[0] +
          'features/street-minds/index.html?probe&backend=' +
          backend +
          '&tier=' +
          tier,
      );
      await page.waitForFunction(() => window.streetProof?.stats().frames > 2);
      const initial = await page.evaluate(() => streetProof.stats());
      console.log(tier, initial);
      assert.ok(
        initial.visible > 4 && initial.triangles > 1000 && initial.draws < 100 && initial.triangles < 310000,
      );
      assert.match(initial.backend, small ? /gl/i : /gpu/i);
      await photo('market');
      await page.keyboard.press('t');
      await page.waitForFunction(() => !streetProof.street.thinking);
      await page.keyboard.press('t');
      await page.waitForFunction(() => streetProof.street.thinking);
      await click('honk');
      await page.waitForFunction(() => streetProof.street.people.some((p) => p.signal.includes('horn')));
      await click('bump');
      await page.waitForFunction(() => streetProof.street.lastBump > 0);
      await click('park');
      await page.waitForFunction(() => streetProof.street.car.state === 'parked');
      await click('crate');
      await page.waitForFunction(() => streetProof.street.people.some((p) => p.signal.includes('crate')));
      await photo('impact');
      await click('door');
      await click('rain');
      await page.locator('#hour').fill('21');
      await page.waitForFunction(
        () => streetProof.street.hour === 21 && streetProof.street.people.some((p) => p.rain),
      );
      await click('thought');
      await page.waitForFunction(() => !document.querySelector('#notes button:not([hidden])'));
      await photo('night');
      const cost = await page.evaluate(async () => {
        const s = streetProof.street;
        const times = [];
        for (let i = 0; i < 120; i++) {
          const start = performance.now();
          for (let j = 0; j < 30; j++) {
            if (j === 0 && i % 5 === 0) s.honk();
            if (j === 0 && i % 13 === 0) s.fall();
            s.tick(1 / 60);
          }
          times.push((performance.now() - start) / 30);
        }
        times.sort((a, b) => a - b);
        return {
          mean: times.reduce((a, b) => a + b) / times.length,
          p95: times[Math.floor(times.length * 0.95)],
        };
      });
      console.log(tier, cost);
      assert.deepEqual(errors, []);
    } catch (e) {
      await photo('error');
      console.log((await page.locator('body').innerText()).slice(0, 340));
      throw e;
    } finally {
      await page.close();
    }
  }
} finally {
  await browser.close();
  await server.close();
}
