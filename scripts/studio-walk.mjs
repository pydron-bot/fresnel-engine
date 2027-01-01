// ROADMAP_SHOTS=... node scripts/studio-walk.mjs [--webgl] [brick|sage|indigo]
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { createServer } from 'vite';
import { launchGpuBrowser } from './headless-gpu.mjs';
import sharp from 'sharp';

const out = process.env.ROADMAP_SHOTS;
const gl = process.argv.includes('--webgl');
const cast = process.argv.slice(2).filter((a) => !a.startsWith('--'));
if (!cast.length) cast.push('');
if (out) mkdirSync(out, { recursive: true });
const server = await createServer({ cacheDir: 'node_modules/.vite-walk', server: { host: '127.0.0.1', port: 0, hmr: false }, logLevel: 'error' });
let browser;
try {
  await server.listen();
  browser = await launchGpuBrowser();
  const errors = [];
  for (const id of cast) {
    const page = await browser.newPage({ viewport: { width: 900, height: 960 } });
    page.on('pageerror', (err) => errors.push(err.message));
    page.on('console', (msg) => {
      if (msg.type() === 'error' || /device lost|THREE.TSL/i.test(msg.text())) errors.push(msg.text());
    });
    const url = new URL('studio-person/index.html', server.resolvedUrls.local[0]);
    if (gl) url.searchParams.set('webgl', '');
    if (id) url.searchParams.set('person', id);
    await page.goto(url.href);
    await page.waitForFunction(() => window.streetView);
    assert.equal(await page.locator('#person').inputValue(), id);
    for (const phone of [false, true]) {
      const key = (id || 'bob') + '-' + (phone ? 'phone' : 'high');
      const counts = {};
      let portrait;
      for (const [name, angle, wind] of [
        ['portrait', 0, 0], ['three', 0.67, 0], ['side', Math.PI / 2, 0], ['back', 2.9, 0],
        ...(id && ['sienna', 'petrol', 'cornflower'].includes(id) ? [
          ['half', 0, 0], ['half-three', 0.67, 0], ['half-side', Math.PI / 2, 0],
          ['full', 0, 0], ['full-three', 0.67, 0], ['full-side', Math.PI / 2, 0],
        ] : []),
        ['2m', 0.23, 0], ['5m', 0.23, 0], ['walk', 0.56, 90], ['gust', 2.8, 90], ['wind', 0, 90], ['reset', 0, 0],
      ]) {
        const stats = await page.evaluate(({ name, phone, angle, wind }) => {
          document.querySelector('#wind').value = String(wind);
          if (name.startsWith('half')) return window.halfFigure(phone, angle);
          if (name.startsWith('full')) return window.streetView(phone, 0, 'Rest', 0, angle);
          if (name === '2m' || name === '5m') return window.streetView(phone, Number(name === '5m'), 'Rest', 0, angle);
          if (name === 'walk' || name === 'gust') return window.streetView(phone, 0, 'Walk', 0.22, angle);
          return window.hairline(phone, 1.54, angle, false);
        }, { name, phone, angle, wind });
        assert.equal(stats.backend, gl ? 'WebGL 2' : 'WebGPU');
        assert.ok(stats.triangles > 1000 && stats.triangles < (phone ? 12000 : 150000), JSON.stringify(stats));
        assert.ok(stats.drawCalls <= 12);
        counts[name] = stats.triangles;
        const png = await page.locator('canvas').screenshot();
        const { channels } = await sharp(png).stats();
        assert.ok(channels[0].stdev > 5, key + ' ' + name + ' blank');
        if (name === 'portrait') portrait = png;
        if (name === 'wind') assert.equal(portrait.equals(png), id === 'brick' || id === 'sienna', key + ' wind response');
        if (name === 'reset') assert.ok(portrait.equals(png), key + ' hair drifted at rest');
        if (out) writeFileSync(out + '/' + key + '-' + name + '.png', png);
      }
      console.log(key, JSON.stringify(counts));
    }
    await page.close();
  }
  assert.deepEqual(errors, []);
} finally {
  await browser?.close();
  await server.close();
}
