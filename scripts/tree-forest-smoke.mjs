import { createServer } from 'vite';
import { launchGpuBrowser } from './headless-gpu.mjs';
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
const host = await createServer({
  cacheDir: 'node_modules/.vite-tree-small',
  server: { host: '127.0.0.1', port: 0, hmr: false },
  logLevel: 'error',
});
await host.listen();
const shots = process.env.ROADMAP_SHOTS;
if (shots) mkdirSync(shots, { recursive: true });
const browser = await launchGpuBrowser();
try {
  for (const backend of ['webgl', 'webgpu'])
    for (const tier of ['phone', 'high']) {
      const page = await browser.newPage({
        viewport: { width: tier === 'phone' ? 360 : 960, height: tier === 'phone' ? 740 : 640 },
      });
      const errors = [];
      page.on('response', (r) => {
        if (!r.ok() && r.status() >= 400) console.error(r.url(), r.status());
      });
      page.on('pageerror', (e) => {
        console.error(e.message);
        errors.push(e.message);
      });
      page.on('console', (m) => {
        if (m.type() === 'error') {
          console.error(m.text().slice(0, 260));
          errors.push(m.text());
        }
      });
      await page.goto(
        host.resolvedUrls.local[0] +
          'features/tree-designer/index.html?forest=200&tier=' +
          tier +
          '&backend=' +
          backend,
      );
      await page
        .waitForFunction(() => !!window.__orchard, null, { timeout: 125000 })
        .catch(async (e) => {
          console.error((await page.locator('body').innerText()).slice(-480));
          throw e;
        });
      const results = await page.evaluate(async () => {
        const { backend, renderer, detail, stats } = window.__orchard;
        let created = 0;
        const original = renderer.backend.createRenderPipeline;
        renderer.backend.createRenderPipeline = function (...args) {
          created++;
          return original.apply(this, args);
        };
        const levels = [];
        for (const l of [0, 1, 2, 3, -1]) {
          detail(l);
          for (let i = 0; i < 3; i++) await new Promise(requestAnimationFrame);
          levels.push(stats());
        }
        await renderer.setAnimationLoop(null);
        return { backend, created, levels };
      });
      console.log(tier, JSON.stringify(results));
      if (shots) await page.screenshot({ path: shots + '/' + tier + '-' + backend + '.png' });
      assert.equal(results.backend, backend === 'webgl' ? 'WebGL 2' : 'WebGPU');
      for (const [i, s] of results.levels.entries()) {
        if (i < 4) assert.equal(s.counts[i], 200);
        assert.equal(
          s.counts.reduce((a, b) => a + b),
          200,
        );
        assert.ok(s.draws >= 7 && s.triangles > 2400);
        if (tier === 'phone') assert.ok(s.triangles <= 310000 && s.draws <= 165);
      }
      assert.equal(results.created, 0);
      if (tier === 'phone') {
        // Stop a new grove at 24 different moments of its warm-up. All its graphics memory has to come back.
        const memory = await page.evaluate(async () => {
          const file = (name) => performance.getEntriesByType('resource').find((r) => r.name.includes(name)).name;
          const { grove, treeMaps } = await import(file('trees/grove'));
          const { DesignedTree } = await import(file('trees/grow'));
          const { renderer, scene, camera } = window.__orchard;
          const used = [];
          for (let i = 0; i < 24; i++) {
            const maps = treeMaps();
            const groups = ['weeping_willow', 'oak_medium', 'coconut_palm'].map((preset, x) => ({
              tree: DesignedTree.build({ preset, seed: i + 1 }),
              plants: [{ x: x * 5, y: 0, z: 0, yaw: 0, scale: 1 }],
            }));
            const forest = grove(groups, maps);
            scene.add(forest.group);
            // Once only: a second call would tidy up what the first one left behind.
            let stopped = false;
            const stop = () => {
              if (stopped) return;
              stopped = true;
              forest.dispose();
              for (const { tree } of groups) tree.dispose();
              maps.dispose();
            };
            // Every other one while its pictures are taken, the rest while three compiles and uploads.
            const compile = renderer.compileAsync;
            if (i % 2)
              renderer.compileAsync = function (...args) {
                const compiled = compile.apply(this, args);
                if (i % 4 === 1) stop();
                else setTimeout(stop, i % 3);
                return compiled;
              };
            else setTimeout(stop, i * 12);
            await forest.warm(renderer, scene, camera);
            renderer.compileAsync = compile;
            stop();
            renderer.render(scene, camera);
            // The first few make what every grove shares.
            if (i === 3 || i === 23) used.push({ ...renderer.info.memory });
          }
          return used;
        });
        const [before, after] = memory;
        console.log('stopped while warming', backend, before.total, after.total);
        assert.ok(after.total - before.total < 65536, 'A stopped grove keeps memory ' + JSON.stringify(memory));
        assert.equal(after.textures, before.textures);
        assert.equal(after.geometries, before.geometries);
      }
      assert.deepEqual(errors, []);
      await page.close();
    }
} finally {
  await browser.close();
  await host.close();
}
