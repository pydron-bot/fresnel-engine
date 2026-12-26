// Time editor queries in Chromium, apart from rendering and disk work.
// Start a new page per mesh to keep compiler and GC history independent.
import { chromium } from 'playwright';
import { createServer } from 'vite';
import { cpus } from 'node:os';
const vite = await createServer({
  configFile: false,
  optimizeDeps: { entries: ['scripts/picking/measure.ts'] },
  cacheDir: 'node_modules/.vite-picking',
  server: { host: '127.0.0.1', port: 0, hmr: false },
  logLevel: 'error',
});
await vite.listen();
const browser = await chromium.launch();
try {
  console.log(cpus()[0].model, await browser.version());
  for (const triangles of [0, 10_000, 100_000, 500_000]) {
    const page = await browser.newPage();
    page.on('pageerror', (e) => console.error(e.message));
    await page.route('**/bench.html', (route) =>
      route.fulfill({ contentType: 'text/html', body: '<!doctype html><title>Studio picking</title>' }),
    );
    await page.goto(vite.resolvedUrls.local[0] + 'bench.html');
    const result = await page.evaluate(
      async (n) => (await import('/scripts/picking/measure.ts')).measure(n),
      triangles,
    );
    console.log(JSON.stringify(result));
    await page.close();
  }
} finally {
  await browser.close();
  await vite.close();
}
