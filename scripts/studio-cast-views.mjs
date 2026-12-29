import { createServer, preview } from 'vite';
import { launchGpuBrowser } from './headless-gpu.mjs';
import { PNG } from 'playwright-core/lib/utilsBundle';
import { mkdirSync, writeFileSync } from 'node:fs';
import assert from 'node:assert/strict';
const shots = process.env.ROADMAP_SHOTS;
if (shots) mkdirSync(shots, { recursive: true });
const prod = process.argv.includes('--preview'),
  quick = process.argv.includes('--quick');
// One renderer and one adult per process on hosts with little shared
// memory. With no flag the complete matrix runs in one browser.
const shard = process.argv.find((arg) => arg.startsWith('--shard='))?.slice(8);
if (shard !== undefined) assert.match(shard, /^[1-8]$/);
if (shard) assert.ok(!quick);
const local = { host: '127.0.0.1', port: 0 };
const server = prod
  ? await preview({ preview: local })
  : await createServer({ server: { ...local, hmr: false }, logLevel: 'error' });
let browser;
try {
  if (!prod) await server.listen();
  browser = await launchGpuBrowser();
  for (const phone of quick ? [true] : [true, false]) {
    if (shard && phone !== Number(shard) <= 4) continue;
    const errors = [];
    const page = await browser.newPage({ viewport: { width: 720, height: 1040 } });
    page.on('pageerror', (e) => {
      console.error(e.message);
      errors.push(e.message);
    });
    page.on('console', (m) => {
      if (m.type() === 'error' || /device lost|THREE.TSL/.test(m.text())) {
        console.error(m.text().slice(0, 280));
        errors.push(m.text());
      }
    });
    await page.goto(
      server.resolvedUrls.local[0] + 'studio-person/index.html?person=brick' + (phone ? '&webgl' : ''),
    );
    for (const [index, id] of ['brick', 'sage', 'indigo', ''].entries()) {
      if (shard && index !== (Number(shard) - 1) % 4) continue;
      if (id !== 'brick') {
        await Promise.all([
          page.waitForURL((url) => url.searchParams.get('person') === id),
          page.selectOption('#person', id),
        ]);
      }
      await page.waitForFunction(() => !!window.portrait);
      assert.equal(await page.inputValue('#person'), id);
      const views = ['front', 'side', 'three', 'skin', 'body'];
      if (!quick)
        views.push(
          'smile',
          'blink',
          'sun',
          'evening',
          'light',
          'lamp',
          'ear',
          'nape',
          'brow',
          'walk',
          'run',
          'turn',
          'mid',
          'far',
          'tiny',
        );
      for (const name of views) {
        const stats = await page.evaluate(
          ([p, k]) => {
            switch (k) {
              case 'skin':
                return window.hairline(p, 1.3, 0, true);
              case 'ear':
                return window.hairline(p, 1.3, Math.PI / 2, true);
              case 'nape':
                return window.hairline(p, 1.3, Math.PI, true);
              case 'brow':
                return window.hairline(p, 0.5, 0.32, false);
              case 'body':
              case 'walk':
              case 'run':
              case 'turn':
              case 'mid':
              case 'far':
              case 'tiny':
                return window.streetView(
                  p,
                  { mid: 1, far: 2, tiny: 3 }[k] ?? 0,
                  { walk: 'Walk', run: 'Run', turn: 'Turn' }[k] ?? 'Idle',
                  0.21,
                  k === 'body' ? 0 : 0.61,
                );
              default:
                return window.portrait(
                  p,
                  k === 'front' ? 0 : k === 'side' ? 2 : 1,
                  { smile: Number(k === 'smile' || k === 'blink'), blink: Number(k === 'blink') },
                  { sun: 1, lamp: 2, evening: 3, light: 4 }[k] ?? 0,
                );
            }
          },
          [phone, name],
        );
        const label = [id || 'chestnut', phone ? 'phone' : 'high', name].join('-');
        console.log(label, stats.triangles, stats.drawCalls, stats.backend);
        assert.equal(stats.backend, phone ? 'WebGL 2' : 'WebGPU');
        const png = await page.locator('canvas').screenshot();
        if (shots) writeFileSync(shots + '/' + label + '.png', png);
        const { data } = PNG.sync.read(png);
        let count = 0;
        for (let i = 0; i < data.length; i += 4)
          if (Math.abs(data[i] - data[0]) + Math.abs(data[i + 1] - data[1]) + Math.abs(data[i + 2] - data[2]) > 48)
            count++;
        assert.ok(count > 100, label + ' blank');
        assert.ok(stats.triangles > 0 && stats.triangles <= (phone ? 25000 : 150000), label);
        if (name === 'far' || name === 'tiny') assert.ok(stats.triangles <= 3000 && stats.drawCalls <= 4);
      }
    }
    assert.deepEqual(errors, []);
    await page.close();
  }
} finally {
  await browser?.close();
  await server.close();
}
