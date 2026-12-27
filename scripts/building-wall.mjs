// Frame one facade at constant scale, independent of distance and scene fog.
import { createServer } from 'vite';
import { launchGpuBrowser } from './headless-gpu.mjs';
import { PNG } from 'playwright-core/lib/utilsBundle';
import { writeFileSync } from 'node:fs';
import assert from 'node:assert/strict';
const server = await createServer({ server: { host: '127.0.0.1', port: 0, hmr: false }, logLevel: 'error' });
await server.listen();
const browser = await launchGpuBrowser();
try {
  const page = await browser.newPage({ viewport: { width: 600, height: 400 } });
  await page.goto(server.resolvedUrls.local[0] + 'features/buildings/index.html?style=cottage&backend=webgl&tier=phone');
  await page.waitForFunction(() => window.__cottages?.ready);
  await page.evaluate(
    async (path) => {
      const a = window.__cottages;
      await a.renderer.setAnimationLoop(null);
      document.querySelectorAll('body>*:not(canvas)').forEach((el) => (el.style.display = 'none'));
      const render = a.renderer.render.bind(a.renderer);
      if (path) {
        const { villageSteps } = await import(path);
        const gen = villageSteps(Array.from({ length: 5 }, (_, i) => ({ ...a.sites[0], x: i * 1000 })));
        let step = gen.next();
        while (!step.done) step = gen.next();
        const view = step.value;
        a.renderer.render = (scene, camera) => {
          scene.fog = null;
          if (!view.group.parent) {
            scene.children[0].visible = false;
            scene.add(view.group);
          }
          view.update(camera);
          render(scene, camera);
        };
        return;
      }
      a.renderer.render = (scene, camera) => {
        scene.fog = null;
        render(scene, camera);
      };
    },
    process.env.SMALL ? '/@fs' + process.cwd() + '/src/experimental/buildings/village.ts' : null,
  );
  const sheet = new PNG({ width: 524, height: 4 * 152 });
  const means = [];
  for (const [i, d] of [12, 35, 85, 220].entries()) {
    await page.evaluate((d) => {
      const { camera, orbit, draw, sites } = window.__cottages;
      orbit.target.set(0, 1.39, 0);
      camera.position.set(0, 1.39, d);
      camera.zoom =
        (2 * Math.tan((43 * Math.PI) / 360) * (d - (d >= 200 ? 0 : sites[0].house.recipe.depth / 2)) * 60) / 400;
      camera.updateProjectionMatrix();
      orbit.update();
      draw();
    }, d);
    const shot = PNG.sync.read(await page.screenshot());
    PNG.bitblt(shot, sheet, 38, 126, 524, 148, 0, i * 152);
    const mean = [0, 0, 0];
    let n = 0;
    for (let y = 130; y < 270; y++)
      for (let x = 52; x < 548; x++) {
        for (let c = 0; c < 3; c++) mean[c] += shot.data[(600 * y + x) * 4 + c];
        n++;
      }
    means.push(mean.map((v) => Math.round(v / n)));
  }
  console.log(means);
  if (process.env.WALL) writeFileSync(process.env.WALL, PNG.sync.write(sheet));
  assert.ok(means[0][0] > 85);
  for (const rgb of means.slice(1))
    for (const [i, value] of rgb.entries()) assert.ok(Math.abs(value - means[0][i]) <= 6, 'wall colour drift');
} finally {
  await browser.close();
  await server.close();
}
