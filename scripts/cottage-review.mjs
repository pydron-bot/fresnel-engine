// Keep these views at the phone's native CSS size. Cropping removes the UI only.
import { createServer } from 'vite';
import { launchGpuBrowser } from './headless-gpu.mjs';
import { PNG } from 'playwright-core/lib/utilsBundle';
import { mkdirSync, writeFileSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import assert from 'node:assert/strict';
const out = process.env.ROADMAP_SHOTS;
if (!out) throw Error('Set ROADMAP_SHOTS');
mkdirSync(out, { recursive: true });
const host = await createServer({
  cacheDir: 'node_modules/.vite-cottage-compare',
  server: { host: '127.0.0.1', port: 0, hmr: false },
  logLevel: 'error',
});
await host.listen();
const browser = await launchGpuBrowser();
try {
  const p = await browser.newPage({ viewport: { width: 844, height: 390 }, hasTouch: true });
  const errors = [];
  p.on('pageerror', (e) => errors.push(e.message));
  p.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text().slice(0, 150));
  });
  await p.goto(host.resolvedUrls.local[0] + 'features/buildings/index.html?style=cottage&backend=webgl&tier=phone');
  await p.waitForFunction(() => window.__cottages?.ready);
  const snap = async () => {
    await p.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => r()))));
    return PNG.sync.read(await p.screenshot());
  };
  const save = (name, pic) => writeFileSync(resolve(out, name + '.png'), PNG.sync.write(pic));
  await p.evaluate(() => {
    const { orbit, camera } = window.__cottages;
    orbit.target.set(0, 1.4, 3);
    camera.position.set(-1.1, 1.63, 5.7);
    camera.zoom = 1;
    camera.updateProjectionMatrix();
    orbit.update();
  });
  const doorstep = await snap();
  save('threshold', doorstep);
  const mean = (x, y, w, h) => {
    let sum = 0;
    for (let i = x; i < x + w; i++)
      for (let j = y; j < y + h; j++) sum += doorstep.data[4 * (j * doorstep.width + i) + 1];
    return sum / (w * h);
  };
  console.log('noon floor and plaster', mean(374, 255, 110, 35), mean(465, 155, 25, 60));
  assert.ok(mean(390, 280, 50, 10) > mean(460, 280, 30, 10) + 35, 'daylight should fall across the floor');
  assert.ok(mean(370, 200, 30, 30) > mean(470, 200, 20, 30) + 15, 'the back wall should catch reflected light');
  const strip = new PNG({ width: 3 * 286, height: 2 * 202 });
  // The second row uses village-size atlas slots. Leave the other lots well outside the image.
  for (let i = 0; i < 2; i++) {
    if (i)
      await p.evaluate(
        async (path) => {
          const { villageSteps } = await import(path);
          const a = window.__cottages;
          const gen = villageSteps(Array.from({ length: 5 }, (_, i) => ({ ...a.sites[0], x: i * 2000 })));
          let step = gen.next();
          while (!step.done) step = gen.next();
          const village = step.value,
            r = a.renderer,
            render = r.render.bind(r);
          r.render = (scene, camera) => {
            if (!scene.getObjectByName('small portraits')) {
              scene.children[0].visible = false;
              village.group.name = 'small portraits';
              scene.add(village.group);
            }
            village.update(camera);
            return render(scene, camera);
          };
        },
        '/@fs' + resolve('src/experimental/buildings/village.ts'),
      );
    for (const [j, d] of [25, 60, 140].entries()) {
      await p.evaluate((distance) => window.__cottages.look(distance, -0.29, 0.12, 1), d);
      const pic = await snap();
      assert.equal(await p.evaluate(() => window.__cottages.camera.zoom), 1);
      assert.equal(pic.width, 844);
      PNG.bitblt(pic, strip, 280, 95, 284, 200, 286 * j, 202 * i);
    }
  }
  save('actual-size', strip);
  if (process.env.COTTAGE_BEFORE) {
    const old = PNG.sync.read(readFileSync(process.env.COTTAGE_BEFORE));
    const { width, height } = strip;
    assert.equal(old.width, width);
    assert.equal(old.height, height);
    const panel = new PNG({ width, height: height * 2 + 10 });
    PNG.bitblt(old, panel, 0, 0, width, height, 0, 0);
    PNG.bitblt(strip, panel, 0, 0, width, height, 0, height + 10);
    save('unzoomed', panel);
  }
  // Opposite corners have the same value in a checkerboard. Measure that
  // alternating component inside the facade, excluding the grass and sky.
  for (const row of [0, 202])
    for (const [x, y, w, h] of [
      [400, 103, 72, 16],
      [700, 102, 30, 6],
    ]) {
      const light = (u, v) => strip.data[4 * ((v + row) * strip.width + u) + 1];
      let energy = 0;
      for (let i = x; i < x + w; i++)
        for (let j = y; j < y + h; j++)
          energy += Math.abs(light(i, j) + light(i + 1, j + 1) - light(i + 1, j) - light(i, j + 1));
      console.log(row ? 'village' : 'single', x === 400 ? 60 : 140, energy / (w * h));
      assert.ok(energy / (w * h) < 20, 'visible checker pattern');
    }
  await p.reload();
  await p.waitForFunction(() => window.__cottages?.ready);
  const wear = new PNG({ width: 3 * 408, height: 2 * 260 });
  for (const [i, amount] of [0, 0.5, 1].entries()) {
    await p.evaluate((w) => window.__cottages.set({ seed: 7, wear: w }), amount);
    for (let j = 0; j < 2; j++) {
      await p.evaluate((n) => window.__cottages.look(17, n ? Math.PI - 0.4 : -0.4, 0.32, 1), j);
      const pic = await snap();
      PNG.bitblt(pic, wear, 218, 57, 408, 260, 408 * i, 260 * j);
    }
  }
  save('wear', wear);
  await p.evaluate(() => window.__cottages.set({}, false, 'village'));
  save('bend', await snap());
  await p.evaluate(() => {
    const { camera, orbit, sites } = window.__cottages;
    const { x, y, z, turn } = sites[0];
    orbit.target.set(x, y + 1.7, z);
    camera.position.set(x + Math.sin(turn - 0.4) * 16, y + 4.6, z + Math.cos(turn - 0.4) * 16);
    orbit.update();
  });
  save('garden', await snap());
  assert.deepEqual(errors, []);
} finally {
  await browser.close();
  await host.close();
}
