import { createServer } from 'vite';
import { launchGpuBrowser } from './headless-gpu.mjs';
import { resolve } from 'node:path';
import { writeFileSync, mkdirSync } from 'node:fs';
import assert from 'node:assert/strict';
const out = process.env.ROADMAP_SHOTS;
if (out) mkdirSync(out, { recursive: true });
const host = await createServer({
  cacheDir: 'node_modules/.vite-palms',
  server: { host: '127.0.0.1', port: 0, hmr: false },
  logLevel: 'error',
});
await host.listen();
const browser = await launchGpuBrowser();
try {
  const p = await browser.newPage();
  const errors = [];
  p.on('pageerror', (e) => errors.push(e.message));
  p.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text().slice(0, 150));
  });
  await p.route('**/measure.html', (r) =>
    r.fulfill({ contentType: 'text/html', body: '<link rel="icon" href="data:,">' }),
  );
  await p.goto(host.resolvedUrls.local[0] + 'measure.html');
  for (const tier of ['phone', 'high'])
    for (const preset of ['coconut_palm', 'date_palm', 'fan_palm']) {
      const { ratios, strip, ...metrics } = await p.evaluate(
        async ([file, ...args]) => (await import(file)).compareLight(...args),
        ['/@fs' + resolve('scripts/tree-light.ts'), preset, tier, 0.46],
      );
      const light = ratios.reduce((a, b) => a + b, 0) / ratios.length;
      console.log(tier, preset, JSON.stringify({ light, ...metrics }));
      if (out)
        writeFileSync(resolve(out, tier + '-' + preset + '.png'), Buffer.from(strip.split(',')[1], 'base64'));
      assert.ok(Math.abs(light - 1) < 0.08, preset + ' mid-height brightness');
      assert.ok(Math.abs(metrics.area - 1) < 0.12, preset + ' mid-height silhouette');
      assert.equal(metrics.atlasBytes, tier === 'phone' ? 524288 : 4194304);
    }
  assert.deepEqual(errors, []);
} finally {
  await browser.close();
  await host.close();
}
