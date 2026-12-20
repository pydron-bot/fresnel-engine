/** Run against build:demo. Set CLOUD_DIST to point at a different build directory. */
import { chromium } from 'playwright';
import { preview } from 'vite';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
const server = await preview({
  configFile: false,
  build: { outDir: resolve(process.env.CLOUD_DIST ?? 'dist-demo') },
  preview: { host: '127.0.0.1', port: 0 },
});
const browser = await chromium.launch({
  headless: !process.env.DISPLAY,
  args: ['--use-angle=vulkan', '--enable-features=Vulkan,VulkanFromANGLE', '--enable-unsafe-webgpu'],
});
try {
  for (const webgl of [false, true]) {
    const page = await browser.newPage({ viewport: { width: 393, height: 744 }, hasTouch: true });
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    page.on('console', (m) => {
      if (m.type() === 'error') errors.push(m.text().slice(0, 450));
    });
    page.setDefaultTimeout(90000);
    await page.goto(
      server.resolvedUrls.local[0] +
        'cloud-lab/formations.html?tier=phone&pause=1' +
        (webgl ? '&backend=webgl' : ''),
    );
    await page.waitForFunction(() => window.__fresnel?.stats().frames > 6);
    const backend = await page.evaluate(() => window.__fresnel.stats().backend);
    assert.equal(backend, webgl ? 'WebGL 2' : 'WebGPU');
    async function exportPng(button, prefix = '') {
      const [file] = await Promise.all([page.waitForEvent('download'), page.locator('#' + button).click()]);
      const bytes = await readFile(await file.path());
      if (process.env.CLOUD_SHOTS)
        await file.saveAs(resolve(process.env.CLOUD_SHOTS, backend + '-' + prefix + button + '.png'));
      return page.evaluate(
        async ({ src, prefix }) => {
          const image = new Image();
          image.src = 'data:image/png;base64,' + src;
          await image.decode();
          const { width, height } = image;
          const canvas = document.createElement('canvas');
          canvas.width = width;
          canvas.height = height;
          const ctx = canvas.getContext('2d');
          ctx.drawImage(image, 0, 0);
          const { data } = ctx.getImageData(0, 0, width, height);
          let clear = 0,
            solid = 0,
            soft = 0,
            lit = 0;
          for (let i = 0; i < data.length; i += 4) {
            if (!data[i + 3]) clear++;
            else if (data[i + 3] > 240) solid++;
            else soft++;
            if (data[i] + data[i + 1] + data[i + 2] > 80) lit++;
          }
          // Compare the tower region, excluding the moving high deck and controls.
          let changed = 0;
          if (prefix === 'early-') window.earlyStorm = data;
          if (prefix === 'late-') {
            for (let y = Math.floor(height * 0.4); y < height * 0.6; y++) {
              for (let x = Math.floor(width * 0.3); x < width * 0.7; x++) {
                const i = 4 * (width * y + x);
                if (Math.abs(data[i] - window.earlyStorm[i]) > 25) changed++;
              }
            }
          }
          return { width, height, clear, solid, soft, lit, changed };
        },
        { src: bytes.toString('base64'), prefix },
      );
    }
    await page.locator('#tune').tap();
    const alpha = await exportPng('cutout');
    const scene = await exportPng('photo');
    console.log(backend, alpha, scene);
    assert.ok(alpha.clear > alpha.solid && alpha.solid > 1000 && alpha.soft > 100 && alpha.lit > 1000);
    assert.ok(scene.lit > scene.width * scene.height * 0.8 && scene.clear === 0);
    await page.selectOption('#light', 'rim');
    await page.locator('#close').tap();
    for (const shape of ['supercell', 'lenticular', 'anvil']) {
      await page.selectOption('#shape', shape);
      await page.waitForFunction((k) => window.__fresnel.cloud.shape === k, shape);
    }
    await page.locator('#next').tap();
    await page.waitForFunction(
      () => new URLSearchParams(location.search).get('shape') === 'anvil' && window.__fresnel.cloud.seed !== 18,
    );
    await page.setViewportSize({ width: 800, height: 380 });
    await page.locator('#flight').tap();
    await page.waitForFunction(() => window.__fresnel.camera.position.z < 6750);
    await page.locator('#flight').tap();
    await page.setViewportSize({ width: 393, height: 744 });
    await page.waitForFunction(() => window.__fresnel.camera.aspect < 0.6);
    assert.equal(await page.evaluate(() => window.__fresnel.pipeline.failed), null);
    const lab = server.resolvedUrls.local[0] + 'cloud-lab/';
    const options = '?storm=1&tier=phone&pause=1&seed=18' + (webgl ? '&backend=webgl' : '');
    await page.goto(lab + 'formations.html' + options);
    await page.waitForFunction(() => window.__fresnel?.stats().frames > 12);
    assert.equal(await page.evaluate(() => window.__fresnel.stats().backend), backend);
    assert.equal(await page.evaluate(() => window.__fresnel.storm.cells.length), 3);
    await page.locator('#time').fill('3');
    await page.waitForFunction(() => window.__fresnel.storm.time === 3);
    assert.equal(await page.evaluate(() => window.__fresnel.storm.flash), 0);
    await page.tap('#lightning');
    await page.waitForFunction(() => window.__fresnel.storm.flash > 0.1);
    await page.tap('#lightning');
    await page.tap('#tune');
    const early = await exportPng('photo', 'early-');
    await page.locator('#rain').fill('0');
    await page.waitForFunction(() => window.__fresnel.storm.volumes.every((v) => v.shower.value.w === 0));
    await page.tap('#close');
    await page.locator('#time').fill('50');
    await page.waitForFunction(() => {
      const [centre, left, right] = window.__fresnel.storm.cells;
      return centre.growth < Math.max(left.growth, right.growth);
    });
    await page.tap('#tune');
    const late = await exportPng('photo', 'late-');
    console.log(backend, 'changed storm pixels', late.changed);
    assert.ok(late.changed > late.width * late.height * 0.005);
    for (const shot of [early, late]) assert.ok(shot.lit > shot.width * shot.height * 0.5);
    assert.equal(await page.evaluate(() => window.__fresnel.pipeline.failed), null);
    await page.goto(lab + 'index.html' + options + '&at=rain&panel=0&stats=0');
    await page.waitForFunction(() => window.__fresnel?.stats().frames > 8);
    const localRain = await page.evaluate(() => window.__fresnel.sky.effectiveRain);
    console.log(backend, 'local rainfall', localRain);
    assert.ok(localRain > 0.5);
    await page.tap('#togglePanel');
    await page.getByRole('button', { name: 'Valley view' }).tap();
    await page.waitForFunction(() => window.__fresnel.sky.effectiveRain < 0.01);
    await page.getByRole('button', { name: 'Under rain' }).tap();
    await page.waitForFunction(() => window.__fresnel.sky.effectiveRain > 0.5);
    assert.equal(await page.evaluate(() => window.__fresnel.pipeline.failed), null);
    assert.deepEqual(errors, []);
    await page.close();
  }
} finally {
  await browser.close();
  await server.close();
}
