import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
const shots = process.env.ROADMAP_SHOTS;
if (shots) mkdirSync(shots, { recursive: true });
import { createServer } from 'vite';
import { launchGpuBrowser } from './headless-gpu.mjs';
const server = await createServer({
  configFile: false,
  cacheDir: 'node_modules/.vite-yard',
  optimizeDeps: {
    entries: ['scripts/studio-yard.ts'],
    include: [
      'three',
      'three/webgpu',
      'three/tsl',
      'three/addons/loaders/GLTFLoader.js',
      'three/examples/jsm/csm/CSMShadowNode.js',
      ...['GTAO', 'SSR', 'TRAA', 'DepthOfField', 'Bloom', 'SMAA', 'FXAA'].map(
        (n) => 'three/examples/jsm/tsl/display/' + n + 'Node.js',
      ),
    ],
  },
  server: { host: '127.0.0.1', port: 0, hmr: false },
  plugins: [
    {
      name: 'yard',
      configureServer(s) {
        s.middlewares.use('/yard.html', (_req, res) => {
          res.setHeader('content-type', 'text/html');
          res.end(
            '<meta name="viewport" content="width=device-width, initial-scale=1"><link rel="icon" href="data:,"><body style="margin:0"><script type="module" src="/scripts/studio-yard.ts"></script>',
          );
        });
      },
    },
  ],
});
let browser;
try {
  await server.listen();
  browser = await launchGpuBrowser();
  for (const backend of ['WebGL 2', 'WebGPU']) {
    const page = await browser.newPage({ viewport: { width: 720, height: 405 }, hasTouch: true, isMobile: true });
    const errors = [];
    page.on('pageerror', (e) => {
      errors.push(e.message);
      console.error(e.message);
    });
    page.on('console', (m) => {
      if (m.type() === 'error' || /device lost/i.test(m.text())) {
        errors.push(m.text());
        console.error(m.text().slice(0, 300));
      }
    });
    await page.goto(server.resolvedUrls.local[0] + 'yard.html');
    const result = await page.evaluate(
      async (backend) => (await import('/scripts/studio-yard.ts')).measure(backend),
      backend,
    );
    console.log(result);
    assert.equal(result.backend, backend);
    assert.deepEqual(result.copies, { drawCalls: 4, triangles: 9680 });
    const cdp = await page.context().newCDPSession(page);
    // Discard the baseline renderer before reading yard memory.
    await page.reload();
    await cdp.send('HeapProfiler.collectGarbage');
    const metrics = await page.evaluate(
      async (backend) => (await import('/scripts/studio-yard.ts')).yard(backend),
      backend,
    );
    await cdp.send('HeapProfiler.collectGarbage');
    console.log(metrics, await cdp.send('Runtime.getHeapUsage'));
    if (shots) {
      await page.screenshot({ path: shots + '/' + backend + '.png' });
      await page.evaluate(() => window.closeView());
      await page.screenshot({ path: shots + '/' + backend + '-detail.png' });
    }
    assert.equal(metrics.backend, backend);
    assert.equal(metrics.stats.copies, 300);
    assert.deepEqual(metrics.stats, { copies: 300, before: 1450, draws: 127 });
    assert.ok(metrics.draws > 0 && metrics.draws <= 165);
    assert.ok(metrics.triangles > 100000 && metrics.triangles <= 310000);
    assert.equal(metrics.compiled, 0);
    assert.ok(!metrics.failed);
    assert.deepEqual(errors, []);
    await page.close();
  }
} finally {
  await browser?.close();
  await server.close();
}
