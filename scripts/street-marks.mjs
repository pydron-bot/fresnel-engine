// Run after vite build. Photograph the same simulation frame twice, including wet reflections.
import { preview } from 'vite';
import { mkdir } from 'node:fs/promises';
import { launchGpuBrowser } from './headless-gpu.mjs';
import assert from 'node:assert/strict';

const views = [
  ['road', 12, [-240, 1.45, -98.3], [-230, 0.32, -98.2]],
  ['sun', 17.3, [-184.3, 1.48, -92.2], [-174, -0.4, -92.4]],
  ['rain', 22, [-166, 1.48, -98.5], [-156, 0.02, -97]],
  ['quay', 14, [-209, 1.63, -64.8], [-196, 0.6, -68.5]],
  ['wall', 15, [-204, 1.46, -71.37], [-202, 1.29, -71.03]],
  ['bays', 14, [-208, 12.8, -59], [-198, 0, -63]],
  ['parking', 14, [-234, 11, -95], [-229, 0, -101]],
  ['phone', 16, [-227, 1.6, -91.8], [-238, 0.5, -92.3]],
];
const out = process.env.OUT ?? 'docs/proof/j377';
const rainStart = process.argv.includes('--rain-start');
const backend = process.argv.includes('--webgpu') ? 'webgpu' : 'webgl';
const server = await preview({
  build: process.env.DIST ? { outDir: process.env.DIST } : {},
  preview: { port: 0, host: '127.0.0.1' },
  logLevel: 'error',
});
const browser = await launchGpuBrowser(backend === 'webgpu' ? 'vulkan' : 'swiftshader');
const errors = [];
try {
  await mkdir(out, { recursive: true });
  for (const tier of rainStart ? ['high'] : ['phone', 'high', 'off']) {
    if (process.env.ONLY && !process.env.ONLY.split(',').includes(tier)) continue;
    const phone = tier !== 'high';
    const page = await browser.newPage({
      isMobile: phone,
      hasTouch: phone,
      viewport: rainStart ? { width: 800, height: 450 } : { width: phone ? 800 : 1600, height: phone ? 390 : 900 },
      deviceScaleFactor: phone ? 2 : 1,
      serviceWorkers: 'block',
    });
    page.setDefaultTimeout(240000);
    page.on('pageerror', (e) => {
      console.error(e);
      errors.push(e.message);
    });
    page.on('console', (msg) => {
      if (msg.type() === 'error' || /device lost/i.test(msg.text())) {
        errors.push(msg.text().slice(0, 300));
        console.error(errors.at(-1));
      }
    });
    // Count compilation requests from the placed-mark shaders on both paths.
    await page.addInitScript(() => {
      const seen = (window.streetPrograms = { warm: 0, playing: 0 });
      const record = (source) => {
        if (source.includes('aDecalCell')) {
          seen[window.curbsideDemo?.loop?.isRunning ? 'playing' : 'warm']++;
        }
      };
      if (window.GPUDevice) {
        const proto = GPUDevice.prototype;
        const create = proto.createShaderModule;
        proto.createShaderModule = function (desc) {
          record(desc.code);
          return create.call(this, desc);
        };
      }
      const proto = WebGL2RenderingContext.prototype;
      const supply = proto.shaderSource;
      proto.shaderSource = function (shader, source) {
        record(source);
        return supply.call(this, shader, source);
      };
    });
    const sheets = [];
    page.on('response', (r) => {
      const url = r.url();
      if (r.status() >= 400) errors.push(url);
      if (/\/(marks|roughness|normal)(-phone)?-[\w-]+\.webp/.test(url)) sheets.push(url);
    });
    const q =
      'map=sterling&play=1&view=chase&seed=519&' +
      (rainStart ? 'hour=22&rain=1' : 'pace=fixed&hour=13&rain=0') +
      '&backend=' +
      backend +
      '&tier=' +
      (phone ? 'phone' : 'high') +
      (tier === 'off' || rainStart ? '' : '&decals=1');
    console.log('Opening', q);
    await page.goto(server.resolvedUrls.local[0] + 'curbside-city/index.html?' + q, { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(
      () => window.curbsideDemo?.loop?.isRunning && window.__fresnel?.stats?.().frames > 3,
      null,
      { polling: 350 },
    );
    const stats = await page.evaluate(() => {
      const d = window.curbsideDemo,
        mesh = d.scene.getObjectByName('sterling-wear');
      return [d.decals(), d.pipeline.backendName, d.pipeline.tier, mesh?.visible];
    });
    console.log(tier, stats, sheets);
    assert.equal(stats[1], backend === 'webgpu' ? 'WebGPU' : 'WebGL 2');
    assert.equal(stats[2], phone ? 'phone' : 'high');
    if (rainStart) {
      // No game calls, detached cameras, hidden interface or trial marks.
      await page.screenshot({ path: out + '/start-' + backend + '.jpg', quality: 93 });
      await page.waitForFunction(() => window.__fresnel.stats().frames >= 45);
      const weather = await page.evaluate(() => {
        const d = window.curbsideDemo;
        return { rain: d.weather.rainIntensity, hour: d.sky.hour, cloud: d.sky3d() };
      });
      console.log(weather);
      assert(weather.rain > 0 && Math.abs(weather.hour - 22) < 0.05);
      await page.screenshot({ path: out + '/chase-' + backend + '.jpg', quality: 93 });
      if (weather.cloud.active) {
        // At frame 45 only the first panorama may be visible. Let two more
        // pictures finish so the second has completely blended in.
        await page.waitForFunction(() => window.curbsideDemo.sky3d().completedPictures >= 3, null, {timeout: 900000, polling: 500});
        console.log('Settled', await page.evaluate(() => window.curbsideDemo.sky3d()));
        await page.screenshot({ path: out + '/settled-' + backend + '.jpg', quality: 93 });
      }
    }
    if (tier === 'off' || rainStart) {
      assert.equal(stats[0], null);
      assert.equal(sheets.length, 0);
    } else {
      assert(stats[0].count > 100 && stats[0].drawCalls <= 2 && stats[3]);
      assert.equal(sheets.length, 3);
      assert(sheets.every((url) => url.includes('-phone-') === phone));
      for (const [name, hour, eye, aim] of views) {
        if ((name === 'phone') !== phone) continue;
        if (process.env.VIEWS && !process.env.VIEWS.split(',').includes(name)) continue;
        await page.evaluate(
          async ({ name, hour, eye, aim }) => {
            const d = window.curbsideDemo;
            d.setTime(hour);
            d.setWeather(name === 'rain' ? 'rain' : 'clear');
            d.teleport(eye[0] - Math.sign(aim[0] - eye[0]) * 5, eye[2], (Math.sign(aim[0] - eye[0]) * Math.PI) / 2);
            if (name === 'quay' && !d.onFoot) d.toggleOnFoot();
            for (let i = 0; i < 3; i++) await new Promise((r) => requestAnimationFrame(r));
            d.loop.stop();
            const camera = d.camera;
            camera.up.set(0, 1, 0);
            camera.position.set(...eye);
            camera.lookAt(...aim);
            camera.fov = 62;
            camera.updateProjectionMatrix();
            camera.updateMatrixWorld();
            // The island dome follows the chase camera and is culled when looking down.
            // This still uses its own view after the last frame, so carry the dome with it.
            const dome = d.scene.getObjectByName('curbside-sky');
            dome.position.copy(camera.position);
            dome.visible = true;
            d.pipeline.renderer.domElement.id ||= 'street-view';
            const css = document.createElement('style');
            css.textContent =
              'body * { visibility:hidden !important } #' +
              CSS.escape(d.pipeline.renderer.domElement.id) +
              ' {visibility:visible !important}';
            document.head.appendChild(css);
          },
          { name, hour, eye, aim },
        );
        for (const on of [false, true]) {
          const file = out + '/' + name + (on ? '-on' : '-off') + '.jpg';
          const size = await page.evaluate(async (on) => {
            const d = window.curbsideDemo,
              p = d.pipeline;
            d.scene.getObjectByName('sterling-wear').visible = on;
            const canvas = p.renderer.domElement;
            for (let i = 0; i < 2; i++) {
              await new Promise((r) => requestAnimationFrame(r));
              await p.graphicsCaughtUp();
              p.render(0, d.sky.sunDir);
            }
            await p.graphicsCaughtUp();
            return [canvas.width, canvas.height];
          }, on);
          await page.screenshot({ path: file, quality: 93 });
          console.log(file, size);
        }
        await page.evaluate(() => window.curbsideDemo.loop.start());
      }
    }
    const programs = await page.evaluate(() => window.streetPrograms);
    console.log('Placed shader sources', programs);
    if (tier === 'off' || rainStart) assert.equal(programs.warm, 0);
    else assert(programs.warm > 0);
    assert.equal(programs.playing, 0);
    await page.close();
    assert.deepEqual(errors, []);
  }
} finally {
  await browser.close();
  server.httpServer.close();
}
