import sharp from 'sharp';
import assert from 'node:assert/strict';
import { createServer } from 'vite';
import { launchGpuBrowser } from './headless-gpu.mjs';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';

const dest = process.env.ROADMAP_SHOTS;
if (dest) mkdirSync(dest, { recursive: true });
const gl = process.argv.includes('--webgl');
const server = await createServer({
  cacheDir: 'node_modules/.vite-relief',
  server: { host: '127.0.0.1', port: 0, hmr: false },
  logLevel: 'error',
});
await server.listen();
const browser = await launchGpuBrowser();
try {
  for (const id of ['sienna', 'petrol', 'cornflower']) {
    if (process.argv.includes('--face') && id !== 'sienna') continue;
    if (process.argv.includes('--curls') && id !== 'cornflower') continue;
    const page = await browser.newPage({ viewport: { width: 760, height: 980 } });
    const errors = [];
    page.on('pageerror', (e) => {
      console.error(e.message);
      errors.push(e.message);
    });
    page.on('console', (m) => {
      if (m.type() === 'error' || /device lost|THREE.TSL/i.test(m.text())) {
        console.error(m.text().slice(0, 300));
        errors.push(m.text());
      }
    });
    await page.goto(server.resolvedUrls.local[0] + 'studio-person/index.html?person=' + id + (gl ? '&webgl' : ''));
    await page.waitForFunction(() => !!window.portrait);
    for (const phone of [true, false]) {
      const cheeks = {};
      const views = {
        fit: ['streetView', 0, 'Rest', 0, 0.12],
        walk: ['streetView', 0, 'Walk', 0.33, 0.63],
        back: ['hairline', 1.32, 2.74, false],
        coat: ['halfFigure', 0.37],
        side: ['portrait', 2, {}],
      };
      if (id === 'sienna')
        Object.assign(views, {
          left: ['portrait', 0, {}, 5],
          right: ['portrait', 0, {}, 6],
          rear: ['portrait', 0, {}, 7],
          cheek: ['hairline', 0.84, 0.72, false, 6],
          front: ['portrait', 0, {}],
          distant: ['streetView', 1, 'Walk', 0.33, 0.63],
          hand: ['streetView', 4, 'Rest', 0, 0],
          shoe: ['streetView', 5, 'Rest', 0, 0],
        });
      for (const [view, [fn, ...args]] of Object.entries(views)) {
        if (process.argv.includes('--face') && !['left', 'right', 'rear', 'cheek', 'front'].includes(view)) continue;
        if (process.argv.includes('--curls') && id !== 'cornflower') continue;
        const stats = await page.evaluate(({ fn, phone, args }) => window[fn](phone, ...args), { fn, phone, args });
        assert.equal(stats.backend, gl ? 'WebGL 2' : 'WebGPU');
        const name = [id, phone ? 'phone' : 'high', view].join('-');
        console.log(name, stats.triangles, stats.drawCalls);
        if (phone && (view === 'fit' || view === 'walk')) assert.ok(stats.triangles < 12000);
        const pixels = await page.locator('canvas').screenshot(dest ? { path: join(dest, name + '.png') } : {});
        if (['left', 'right', 'rear'].includes(view)) {
          const {
            data,
            info: { width: w, height: h },
          } = await sharp(pixels).removeAlpha().raw().toBuffer({ resolveWithObject: true });
          if (phone && view !== 'rear') {
            // Two adjacent columns down the bridge of the nose under opposed keys.
            const columns = await sharp(pixels)
              .greyscale()
              .extract({ left: 359, top: 337, width: 2, height: 69 })
              .raw()
              .toBuffer();
            let seam = 0;
            for (let k = 0; k < columns.length; k += 2) seam += Math.abs(columns[k] - columns[k + 1]);
            assert.ok(seam / 69 < 9, `Face centre discontinuity under ${view} key: ${seam / 69}`);
          }
          cheeks[view] = [0.36, 0.64].map((x) => {
            let sum = 0,
              count = 0;
            for (let i = Math.round(w * (x - 0.033)); i < w * (x + 0.033); i++)
              for (let j = Math.round(h * 0.499); j < h * 0.553; j++) {
                const offset = 3 * (j * w + i);
                sum += 0.2126 * data[offset] + 0.7152 * data[offset + 1] + 0.0722 * data[offset + 2];
                count++;
              }
            return Math.round(sum / count);
          });
        }
      }
      if (id === 'sienna') {
        const { left, right, rear } = cheeks;
        console.log('Cheeks', phone ? 'Phone' : 'High', JSON.stringify(cheeks));
        assert.ok(left[0] > left[1] + 20 && right[1] > right[0] + 20);
        assert.ok(Math.max(...rear) < Math.min(left[0], right[1]) - 20);
        assert.ok(Math.abs(rear[0] - rear[1]) < 8);
      }
    }
    await page.close();
    assert.deepEqual(errors, []);
  }
} finally {
  await browser.close();
  await server.close();
}
