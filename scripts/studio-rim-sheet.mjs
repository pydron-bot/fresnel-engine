// ROADMAP_SHOTS=... node scripts/studio-rim-sheet.mjs [--webgl]
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import sharp from 'sharp';
import { build } from 'vite';
import { launchGpuBrowser } from './headless-gpu.mjs';

const dir = process.env.ROADMAP_SHOTS;
const gl = process.argv.includes('--webgl');
const code = await build({
  configFile: false, logLevel: 'error',
  build: { write: false, target: 'esnext', rollupOptions: {
    input: 'scripts/studio-rim-stage.mjs', output: { inlineDynamicImports: true },
  } },
});
const browser = await launchGpuBrowser();
try {
  const page = await browser.newPage({ viewport: { width: 660, height: 540 } });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text().slice(0, 260)); });
  await page.route('http://localhost/**', (r) => r.fulfill({ contentType: 'text/html', body: '<style>body{margin:0}</style><canvas></canvas>' }));
  await page.goto('http://localhost/' + (gl ? '?gl' : ''));
  await page.evaluate(() => {
    window.compiles = 0;
    for (const [api, key] of [[window.GPUDevice, 'createRenderPipeline'], [window.GPUDevice, 'createRenderPipelineAsync'],
      [WebGL2RenderingContext, 'linkProgram']]) {
      if (!api) continue;
      const original = api.prototype[key];
      api.prototype[key] = function (...args) {
        window.compiles++;
        return original.apply(this, args);
      };
    }
  });
  await page.addScriptTag({ type: 'module', content: code.output[0].code });
  await page.waitForFunction(() => !!window.drawRim);
  const layers = [];
  for (let y = 0; y < 2; y++) {
    let count, previous;
    for (let x = 0; x < 3; x++) {
      const backend = await page.evaluate(([y, x]) => window.drawRim(y, x), [y, x]);
      assert.equal(backend, gl ? 'gl' : 'gpu');
      const input = await page.screenshot();
      const compiles = await page.evaluate(() => window.compiles);
      assert.ok(compiles > 0);
      if (x === 2) assert.equal(compiles, count, 'Changing enabled controls compiled a new shader');
      count = compiles;
      const pixels = await sharp(input).removeAlpha().raw().toBuffer();
      if (previous) {
        for (const half of [0, 1]) {
          let brighter = 0;
          for (let j = 0; j < 540; j++) for (let i = 0; i < 330; i++) {
            const k = (660 * j + i + half * 330) * 3;
            if (pixels[k] - previous[k] > 6) brighter++;
          }
          assert.ok(brighter > 500, 'No visible rim on subject ' + half);
        }
      }
      previous = pixels;
      console.log(backend, y ? 'Night' : 'Noon', ['off','soft','strong'][x], compiles, 'pipeline builds so far');
      const left = x * 664, top = y * 592;
      const label = (y ? 'Night' : 'Noon') + '   /   ' + ['Off', 'Soft', 'Strong'][x];
      layers.push({ input, left, top }, { left, top: top + 540, input: Buffer.from(
        '<svg width="660" height="52" xmlns="http://www.w3.org/2000/svg"><text x="22" y="33" font-size="23" font-family="DejaVu Sans" fill="#e0eee7">' + label + '</text></svg>') });
    }
  }
  assert.deepEqual(errors, []);
  if (dir) {
    mkdirSync(dir, { recursive: true });
    await sharp({ create: { width: 1988, height: 1184, channels: 3, background: '#121c2a' } })
      .composite(layers).jpeg({ quality: 94, mozjpeg: true }).toFile(dir + '/rim.jpg');
  }
} finally {
  await browser.close();
}
