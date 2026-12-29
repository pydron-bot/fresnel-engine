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
    await page.goto(server.resolvedUrls.local[0] + 'from-pictures/index.html' + (webgl ? '?webgl' : ''));
    await page.waitForFunction(() => !!window.study);
    const index = Number(process.argv.find((a) => a.startsWith('--item='))?.split('=')[1] ?? 0);
    const views = [
      ['side', 0, 0, 0, Math.PI / 2, 0, 0, false],
      ['front', 0, 0, 0, 0, 0, 0, false],
      ['three', 0, 0, 0, 0.88, 0.17, 0, false],
      ['back', 0, 0, 0, Math.PI, 0, 0, false],
      ['action', 0, 0, 0, 1.12, 0.26, 0.41, true],
      ['phone', 0, 1, 0, 0.88, 0.17, 0, false],
      ['current', 1, 0, 0, 0.88, 0.17, 0, false],
      ['middle', 0, 2, 0, 0.88, 0.17, 0, false],
      ['far', 0, 3, 0, 0.88, 0.17, 0, false],
      ['sun', 0, 0, 1, 0.88, 0.17, 0, false],
      ['lamp', 0, 0, 2, 0.88, 0.17, 0, false],
      ['compare', 2, 1, 0, 0.64, 0.09, 0, false],
      ['dusk', 0, 0, 3, 0.88, 0.17, 0, false],
    ];
    const captures = quick ? views.slice(0, 7) : views;
    if (index === 2)
      for (const part of ['bench', 'stool', 'till', 'sign']) {
        for (const [name, angle, elevation] of [
          ['front', 0, 0],
          ['three', 0.69, 0.17],
          ['side', Math.PI / 2, 0],
        ]) {
          captures.push([part + '-' + name, 0, 0, 0, angle, elevation, 0, false]);
        }
      }
    for (const [label, ...args] of captures) {
      const selected = ['bench', 'stool', 'till', 'sign'].findIndex((s) => String(label).startsWith(s + '-'));
      const stats = await page.evaluate(
        (args) => window.study(...args),
        [selected < 0 ? index : 3 + selected, ...args],
      );
      assert.equal(stats.gpu, !webgl);
      assert.ok(stats.triangles > 0);
      const png = await page.locator('canvas').screenshot();
      if (shots) writeFileSync(shots + '/' + (webgl ? 'gl' : 'gpu') + '-' + label + '.png', png);
      const { data, width, height } = PNG.sync.read(png);
      const sample = (8 * width + 8) * 4;
      let count = 0;
      for (let i = width * 4; i < (height - 1) * width * 4; i += 4)
        if (
          Math.abs(data[i] - data[sample]) +
            Math.abs(data[i + 1] - data[sample + 1]) +
            Math.abs(data[i + 2] - data[sample + 2]) >
          60
        )
          count++;
      console.log(label, stats.triangles, stats.drawCalls, count);
      assert.ok(count > 2700, label + ' is empty');
    }
    assert.deepEqual(errors, []);
    await page.close();
  }
} finally {
  await browser?.close();
  if (prod) server.httpServer.close();
  else await server.close();
}
