import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
const shots = process.env.ROADMAP_SHOTS;
if (shots) mkdirSync(shots, { recursive: true });
import { createServer } from 'vite';
import { launchGpuBrowser } from './headless-gpu.mjs';
const server = await createServer({
  configFile: false,
  cacheDir: 'node_modules/.vite-pbr',
  optimizeDeps: {
    entries: ['scripts/studio-pbr-room.ts'],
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
      name: 'pbr',
      configureServer(s) {
        s.middlewares.use('/pbr.html', (_req, res) => {
          res.setHeader('content-type', 'text/html');
          res.end(
            '<meta name="viewport" content="width=device-width, initial-scale=1"><link rel="icon" href="data:,"><body style="margin:0"><script type="module" src="/scripts/studio-pbr-room.ts"></script>',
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
  for (const backend of ['WebGL 2', 'WebGPU'])
    for (const phone of [true, false]) {
      const page = await browser.newPage({
        viewport: { width: 860, height: 480 },
        hasTouch: phone,
        isMobile: phone,
      });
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
      await page.goto(server.resolvedUrls.local[0] + 'pbr.html');
      const result = await page.evaluate(
        async ({ backend, phone }) => (await import('/scripts/studio-pbr-room.ts')).room(backend, phone),
        { backend, phone },
      );
      console.log(result);
      assert.equal(result.backend, backend);
      assert.equal(result.compiled, 0);
      assert.equal(result.shelfDraws, 1);
      assert.equal(result.draws, 2);
      assert.equal(result.frameDraws, result.resolveDraws + 2);
      assert.equal(result.maps - result.overhead, phone ? 3 : 4);
      assert.equal(result.bytes, (phone ? 3 : 4) * 786424);
      const capture = async (name) => {
        if (shots)
          await page.screenshot({
            path: shots + '/' + backend.replace(' ', '') + '-' + (phone ? 'phone' : 'high') + '-' + name + '.png',
          });
      };
      for (const mode of ['sun', 'shade', 'lamp']) {
        await page.evaluate((mode) => window.light(mode), mode);
        await capture(mode);
      }
      assert.ok((await page.evaluate(() => window.model())) > 1);
      await capture('slots');
      assert.deepEqual(errors, []);
      await page.close();
    }
} finally {
  await browser?.close();
  await server.close();
}
