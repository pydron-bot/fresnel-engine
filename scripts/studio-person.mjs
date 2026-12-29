import { createServer, preview } from 'vite';
import { launchGpuBrowser } from './headless-gpu.mjs';
import { mkdirSync } from 'node:fs';
import assert from 'node:assert/strict';
const shots = process.env.ROADMAP_SHOTS;
if (shots) mkdirSync(shots, { recursive: true });
const prod = process.argv.includes('--preview'),
  quick = process.argv.includes('--quick');
const local = { host: '127.0.0.1', port: 0 };
const server = prod
  ? await preview({ preview: local })
  : await createServer({ server: { ...local, hmr: false }, logLevel: 'error' });
let browser;
try {
  if (!prod) await server.listen();
  browser = await launchGpuBrowser();
  for (const webgl of quick ? [true] : [true, false]) {
    const errors = [];
    const page = await browser.newPage({ viewport: { width: 720, height: 840 } });
    page.on('pageerror', (e) => {
      console.error(e.message);
      errors.push(e.message);
    });
    page.on('console', (m) => {
      if (m.type() === 'error' || /device lost|THREE.TSL/.test(m.text())) {
        console.error(m.text().slice(0, 450));
        errors.push(m.text());
      }
    });
    await page.goto(server.resolvedUrls.local[0] + 'studio-person/index.html' + (webgl ? '?webgl' : ''));
    await page.waitForFunction(() => !!window.portrait);
    for (const phone of [true, false]) {
      const names = [
        'front',
        'three',
        'profile',
        'waist',
        'front-smile',
        'three-smile',
        'profile-smile',
        'blink',
        'look',
      ];
      let maxT = 0,
        maxD = 0;
      for (const [i, name] of names.entries()) {
        if (quick && !phone && i !== 1) continue;
        const pose = {
          smile: +(i >= 4 && i <= 6),
          blink: +(i === 7),
          look: i === 8 ? 1 : 0,
          turn: i === 8 ? -0.57 : 0,
        };
        const info = await page.evaluate(
          ([p, a, o]) => window.portrait(p, a, o),
          [phone, i >= 7 ? 0 : i % 4, pose],
        );
        assert.equal(info.backend, webgl ? 'WebGL 2' : 'WebGPU');
        maxT = Math.max(maxT, info.triangles);
        maxD = Math.max(maxD, info.drawCalls);
        if (shots)
          await page
            .locator('canvas')
            .screenshot({
              path: shots + '/' + (webgl ? 'gl' : 'gpu') + '-' + (phone ? 'phone' : 'high') + '-' + name + '.png',
            });
      }
      console.log({ webgl, phone, maxT, maxD });
      assert.ok(maxT > 1000 && maxT <= (phone ? 25000 : 150000));
      if (phone) assert.ok(maxD <= 12);
    }
    assert.deepEqual(errors, []);
    await page.close();
  }
} finally {
  await browser?.close();
  if (prod) server.httpServer.close();
  else await server.close();
}
