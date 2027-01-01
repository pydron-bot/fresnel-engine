import { createServer, preview } from 'vite';
import { launchGpuBrowser } from './headless-gpu.mjs';
import { PNG } from 'playwright-core/lib/utilsBundle';
import { mkdirSync, writeFileSync } from 'node:fs';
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
      if (process.argv.includes('--body')) {
        const stats = [];
        for (const [name, level, key, t, a] of [
          ['front', 0, 'Rest', 0, 0],
          ['profile', 0, 'Rest', 0, Math.PI / 2],
          ['back', 0, 'Rest', 0, Math.PI],
          ['three', 0, 'Rest', 0, 0.67],
          ['idle', 0, 'Idle', 0.42, 0.18],
          ['walk', 0, 'Walk', 0.22, 0.56],
          ['run', 0, 'Run', 0.12, 1.17],
          ...['Walk', 'Run'].flatMap((key) =>
            Array.from({ length: 4 }, (_, i) => [
              key.toLowerCase() + (i + 1),
              0,
              key,
              ((i + 0.2) * (key === 'Walk' ? 1 : 0.625)) / 4,
              1.15,
            ]),
          ),
          ['turn', 0, 'Turn', 2.37, 0],
          ['5m', 1, 'Walk', 0.44, 0],
          ['15m', 2, 'Run', 0.42, 0],
          ['40m', 3, 'Walk', 0.21, 0],
          ['return', 0, 'Walk', 0.72, 0.56],
        ]) {
          const info = await page.evaluate((args) => window.streetView(...args), [phone, level, key, t, a]);
          assert.equal(info.backend, webgl ? 'WebGL 2' : 'WebGPU');
          stats[level] = [info.triangles, info.drawCalls];
          const png = await page.locator('canvas').screenshot();
          if (shots)
            writeFileSync(
              shots + '/' + (webgl ? 'gl' : 'gpu') + '-' + (phone ? 'phone' : 'high') + '-' + name + '.png',
              png,
            );
          const { data } = PNG.sync.read(png);
          let visible = 0;
          for (let j = 0; j < data.length; j += 4) if (data[j] < 182) visible++;
          assert.ok(visible > [35000, 7500, 720, 105][level], name + ' missing body (' + visible + ')');
        }
        console.log({ webgl, phone, stats });
        for (const [i, [tri, draw]] of stats.entries()) {
          assert.ok(tri <= (i >= 2 ? 3000 : phone ? 25000 : 150000));
          assert.ok(draw <= (i >= 2 ? 4 : 12));
        }
        continue;
      }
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
        'smiling-blink',
        'half-smile',
        'turned-waist',
        'sun',
        'street-lamp',
        'evening',
        'headlights',
        'close',
      ];
      let front;
      let maxT = 0,
        maxD = 0;
      for (const [i, name] of names.entries()) {
        if (quick && !phone && i !== 1) continue;
        const pose = {
          smile: i === 10 ? 0.5 : +((i >= 4 && i <= 6) || i === 9),
          blink: +(i === 7 || i === 9),
          look: i === 8 ? 1 : 0,
          turn: i === 8 ? -0.57 : i === 11 ? 0.57 : 0,
        };
        const info = await page.evaluate(
          ([p, a, o, l]) => window.portrait(p, a, o, l),
          [
            phone,
            i === 16 ? 4 : i >= 12 ? 1 : i === 11 ? 3 : i >= 7 ? 0 : i % 4,
            pose,
            i >= 12 && i <= 15 ? i - 11 : 0,
          ],
        );
        assert.equal(info.backend, webgl ? 'WebGL 2' : 'WebGPU');
        maxT = Math.max(maxT, info.triangles);
        maxD = Math.max(maxD, info.drawCalls);
        const png = await page.locator('canvas').screenshot();
        const { width, height, data } = PNG.sync.read(png);
        assert.equal(width, 720);
        assert.equal(height, 720);
        let skin = 0,
          changed = 0;
        for (let j = 0; j < data.length; j += 4) {
          if (
            i >= 12 && i <= 15
              ? data[j] > 75 && data[j] > data[j + 2]
              : data[j] > data[j + 2] + 35 && data[j] > 110
          )
            skin++;
          if (front && Math.abs(data[j] - front[j]) > 20) changed++;
        }
        assert.ok(skin > 12000, name + ' missing skin');
        if (!i) front = data;
        else if (phone || !quick) assert.ok(changed > 200, name + ' unchanged');
        if (shots)
          writeFileSync(
            shots + '/' + (webgl ? 'gl' : 'gpu') + '-' + (phone ? 'phone' : 'high') + '-' + name + '.png',
            png,
          );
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
