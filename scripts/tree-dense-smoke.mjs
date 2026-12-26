import { createServer } from 'vite';
import { launchGpuBrowser } from './headless-gpu.mjs';
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
const host = await createServer({
  cacheDir: 'node_modules/.vite-dense',
  server: { host: '127.0.0.1', port: 0, hmr: false },
  logLevel: 'error',
});
await host.listen();
const shots = process.env.ROADMAP_SHOTS;
if (shots) mkdirSync(shots, { recursive: true });
const browser = await launchGpuBrowser();
try {
  for (const backend of ['webgl', 'webgpu']) {
    const page = await browser.newPage({ viewport: { width: 360, height: 740 }, hasTouch: true });
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    page.on('console', (m) => {
      if (m.type() === 'error') errors.push(m.text().slice(0, 500));
    });
    await page.goto(
      host.resolvedUrls.local[0] + 'features/tree-designer/index.html?tier=phone&forest=2000&backend=' + backend,
    );
    await page.waitForFunction(() => !!window.__orchard);
    const stats = await page.evaluate(async () => {
      const { renderer, scene, camera, forest, draw, backend } = window.__orchard;
      await renderer.setAnimationLoop(null);
      // Re-enter warm as on a replacement device. Count actual commands after the rebuild.
      await forest.warm(renderer, scene, camera, true);
      const create = renderer.backend.createRenderPipeline;
      let created = 0,
        draws = 0,
        triangles = 0;
      renderer.backend.createRenderPipeline = function (...args) {
        created++;
        return create.apply(this, args);
      };

      // Measure the ground and renderer's full-screen output pass separately, in the same scene.
      forest.group.visible = false;
      renderer.info.reset();
      renderer.render(scene, camera);
      const base = { draws: renderer.info.render.drawCalls, triangles: renderer.info.render.triangles };
      forest.group.visible = true;
      for (let i = 0; i < 16; i++) {
        camera.position.set(86 * Math.sin(i * 1.34), 1.65, 51 * Math.cos(i * 0.84));
        camera.lookAt(0, 2, -21);
        const state = forest.update(camera, 1 / 60, 1, i % 4);
        renderer.info.reset();
        renderer.render(scene, camera);
        if (state.counts.reduce((a, b) => a + b) !== 2000) throw Error('Missing trees');
        const info = renderer.info.render;
        if (info.drawCalls !== state.draws + base.draws || info.triangles !== state.triangles + base.triangles)
          throw Error('Incorrect tree counters ' + JSON.stringify([info.drawCalls, info.triangles, state]));
        draws = Math.max(draws, info.drawCalls);
        triangles = Math.max(triangles, info.triangles);
      }
      camera.position.set(0, 1.65, 102);
      camera.lookAt(0, 5, 20);
      renderer.info.reset();
      draw(0.2);
      return { backend, base, draws, triangles, created, bytes: forest.atlasBytes };
    });
    console.log(stats);
    if (shots) await page.screenshot({ path: shots + '/' + backend + '.png' });
    assert.equal(stats.backend, backend === 'webgl' ? 'WebGL 2' : 'WebGPU');
    assert.ok(stats.draws <= 20 && stats.draws >= 5 && stats.triangles <= 60000 && stats.triangles >= 4000);
    assert.equal(stats.bytes, 2621440);
    assert.equal(stats.created, 0);
    assert.deepEqual(errors, []);
    await page.close();
  }
} finally {
  await browser.close();
  await host.close();
}
