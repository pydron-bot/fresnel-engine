import assert from 'node:assert/strict';
import { createServer } from 'vite';
import { launchGpuBrowser } from './headless-gpu.mjs';
const server = await createServer({
  configFile: false,
  optimizeDeps: {
    entries: ['scripts/studio-yard.ts'],
    include: ['three', 'three/webgpu', 'three/addons/loaders/GLTFLoader.js'],
  },
  server: { host: '127.0.0.1', port: 0, hmr: false },
  plugins: [
    {
      name: 'yard',
      configureServer(s) {
        s.middlewares.use('/yard.html', (_req, res) => {
          res.setHeader('content-type', 'text/html');
          res.end(
            '<link rel="icon" href="data:,"><body style="margin:0"><script type="module" src="/scripts/studio-yard.ts"></script>',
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
    assert.deepEqual(errors, []);
    await page.close();
  }
} finally {
  await browser?.close();
  await server.close();
}
