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
      if (process.argv.includes('--lighting')) {
        await compareLights(page, webgl, phone);
      }
      for (const [label, azimuth] of [
        ['front', 0],
        ['three', 0.69],
        ['side', Math.PI / 2],
        ['nape', 2.6],
      ]) {
        for (const distance of [1.3, 0.5])
          for (const bare of [false, true]) {
            const name = [
              webgl ? 'gl' : 'gpu',
              phone ? 'phone' : 'high',
              label,
              distance === 0.5 ? '50' : '130',
              bare ? 'skin' : 'hair',
            ].join('-');
            const stats = await page.evaluate(
              (args) => window.hairline(...args),
              [phone, distance, azimuth, bare],
            );
            if (label === 'front' && distance === 1.3) console.log(name, stats);
            assert.equal(stats.backend, webgl ? 'WebGL 2' : 'WebGPU');
            assert.ok(stats.triangles > 1500 && stats.triangles <= (phone ? 25000 : 150000));
            if (phone) assert.ok(stats.drawCalls <= 12);
            const image = await page.locator('canvas').screenshot();
            const { width, height, data } = PNG.sync.read(image);
            assert.equal(width, 720);
            assert.equal(height, 720);
            let skin = 0;
            for (let i = 0; i < data.length; i += 4)
              if (data[i] > 110 && data[i] > data[i + 1] + 16 && data[i + 1] > data[i + 2] + 6) skin++;
            if (label !== 'nape' || bare) assert.ok(skin > 7500, name + ' missing skin ' + skin);
            if (shots) writeFileSync(shots + '/' + name + '.png', image);
          }
      }
    }
    assert.deepEqual(errors, []);
    await page.close();
  }
} finally {
  await browser?.close();
  if (prod) server.httpServer.close();
  else await server.close();
}

async function compareLights(page, webgl, phone) {
  for (const [label, azimuth] of [
    ['front', 0],
    ['three', 0.69],
    ['side', Math.PI / 2],
  ]) {
    for (const distance of [0.5, 1.3]) {
      for (const [light, index] of [
        ['sun', 1],
        ['evening', 3],
      ]) {
        const name = [
          webgl ? 'gl' : 'gpu',
          phone ? 'phone' : 'high',
          label,
          distance === 0.5 ? '50' : '130',
          light,
        ].join('-');
        const stats = await page.evaluate(
          (args) => window.hairline(...args),
          [phone, distance, azimuth, false, index],
        );
        assert.equal(stats.backend, webgl ? 'WebGL 2' : 'WebGPU');
        assert.ok(stats.triangles > 1500 && stats.triangles <= (phone ? 25000 : 150000));
        assert.ok(stats.drawCalls <= 12);
        const image = await page.locator('canvas').screenshot();
        const { data } = PNG.sync.read(image);
        // Check contrast in the subject, including blue evening light.
        let low = 255,
          high = 0;
        for (let i = 0; i < data.length; i += 4) {
          low = Math.min(low, data[i]);
          high = Math.max(high, data[i]);
        }
        assert.ok(high - low > 40, name + ' missing contrast');
        if (shots) writeFileSync(shots + '/' + name + '.png', image);
      }
    }
  }
}
