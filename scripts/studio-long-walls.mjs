// A consistent 12 m comparison of all finishes in the actual Studio layer renderer.
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { createServer } from 'vite';
import { launchGpuBrowser } from './headless-gpu.mjs';
const joints = process.argv.includes('--joints');
const out = process.env.ROADMAP_SHOTS;
assert(out, 'Set ROADMAP_SHOTS to an output directory');
mkdirSync(out, { recursive: true });
const host = await createServer({
  cacheDir: 'node_modules/.vite-walls',
  server: { port: 0, host: '127.0.0.1', hmr: false },
  logLevel: 'error',
});
await host.listen();
const browser = await launchGpuBrowser();
try {
  for (const phone of [true, false]) {
    const tier = phone ? 'phone' : 'high';
    const page = await browser.newPage({ viewport: { width: 900, height: 660 }, hasTouch: phone, isMobile: phone });
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    page.on('console', (m) => {
      if (m.type() === 'error' || /device lost/i.test(m.text())) errors.push(m.text().slice(0, 180));
    });
    await page.route('**/walls.html', (r) =>
      r.fulfill({ contentType: 'text/html', body: '<link rel="icon" href="data:,"><body></body>' }),
    );
    await page.goto(host.resolvedUrls.local[0] + 'walls.html');
    const { image, counts, backend } = await page.evaluate(
      async ({ phone, root, joints }) => {
        return (await import('/@fs/' + root + '/scripts/studio-wall-view.mjs')).render(phone, joints);
      },
      { phone, root: process.cwd(), joints },
    );
    assert.equal(backend, phone ? 'WebGL' : 'WebGPU');
    assert.equal(Object.keys(counts).length, joints ? 2 : 45);
    assert.deepEqual(errors, []);
    writeFileSync(join(out, tier + '.jpg'), Buffer.from(image.split(',')[1], 'base64'));
    writeFileSync(join(out, tier + '.json'), JSON.stringify(counts, null, 2) + '\n');
    if (process.env.BASELINE) {
      const before = JSON.parse(readFileSync(join(process.env.BASELINE, tier + '.json'), 'utf8'));
      for (const [name, reads] of Object.entries(counts))
        assert(reads <= before[name], tier + ' ' + name + ' samples increased');
    }
    console.log(
      tier,
      backend,
      Object.keys(counts).length,
      'wall/floor pairs, maximum shader texture calls',
      Math.max(...Object.values(counts)),
    );
    await page.close();
  }
} finally {
  await browser.close();
  await host.close();
}
