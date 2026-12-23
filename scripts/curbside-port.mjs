// Run after vite build --config vite.curbside.config.ts.
import assert from 'node:assert/strict';
import { preview } from 'vite';
import { launchGpuBrowser } from './headless-gpu.mjs';

const backend = process.argv.includes('--webgpu') ? 'webgpu' : 'webgl';
const server = await preview({ configFile: 'vite.curbside.config.ts', preview: { host: '127.0.0.1', port: 0 } });
const browser = await launchGpuBrowser(backend === 'webgl' ? 'swiftshader' : 'vulkan');
const base = server.resolvedUrls.local[0] + 'index.html?tier=phone&backend=' + backend;
const errors = [];
try {
  const page = await browser.newPage({
    isMobile: true,
    hasTouch: true,
    viewport: { width: 852, height: 393 },
    serviceWorkers: 'block',
  });
  page.setDefaultTimeout(240000);
  page.on('pageerror', (e) => {
    errors.push(e.message);
    console.error(e);
  });
  page.on('console', (message) => {
    if (message.type() === 'error' || /dock kit unavailable|device lost/i.test(message.text())) {
      console.error(message.text().slice(0, 350));
      errors.push(message.text().slice(0, 350));
    }
  });
  const previewYard = process.argv.includes('--yard');
  const impact = process.argv.includes('--impact');
  await page.goto(
    base + '&map=sterling&play=1&view=chase&seed=1234&pace=fixed' + (previewYard ? '&hour=16.5&quay=1' : '') + (impact ? '&sport=1&vehicle=sports' : ''),
  );
  await page.waitForFunction(() => window.curbsideDemo && window.__fresnel?.stats?.().frames > 5);
  await page.evaluate(() => window.curbsideDemo.curbsideAssetsReady);
  const shot = async (label) => {
    const sample = await page.evaluate(async () => {
      const d = window.curbsideDemo;
      for (let i = 0; i < 6; i++) await new Promise(requestAnimationFrame);
      const stats = window.__fresnel.stats();
      return {
        backend: stats.backend,
        draws: stats.draws,
        triangles: stats.triangles,
        lamps: d.scene.getObjectByName('quay-light')?.visible,
        freight: d.scene.getObjectByName('port-sterling')?.userData.freight,
        port: !!d.scene.getObjectByName('port-sterling')?.getObjectByName('wharf-signs'),
        nearby: d.scene
          .getObjectByName('port-sterling')
          ?.children.filter((c) => c.name === 'container-detail' && c.visible).length,
        spawn: d.spawn,
        sinking: d.waterState().carSinking,
        y: d.car.position.y,
      };
    });
    console.log(label, sample);
    assert.ok(sample.port && sample.freight && sample.nearby > 0 && sample.nearby < 8);
    if (label === 'rain' || label === 'market') assert.equal(sample.lamps,label === 'rain');
    assert.ok(sample.draws > 0 && sample.draws <= 165);
    assert.ok(sample.triangles > 0 && sample.triangles <= 310000);
    assert.equal(sample.spawn.x, -245);
    assert.equal(sample.sinking, false);
    assert.equal(sample.backend, backend === 'webgl' ? 'WebGL 2' : 'WebGPU');
    if (process.env.ROADMAP_SHOTS)
      await page.screenshot({ path: process.env.ROADMAP_SHOTS + '/' + backend + '-' + label + '.png' });
  };
  if (previewYard) {
    await shot('preview');
    const cameraX = () => page.evaluate(() => window.curbsideDemo.camera.position.x);
    assert.ok(await cameraX() > -212, 'preview did not start over the freight yard');
    await page.keyboard.down('w');
    await page.waitForFunction(() => window.curbsideDemo.camera.position.x < -220);
    await page.keyboard.up('w');
  }
  await shot('quay');
  const street = await page.evaluate(() => window.curbsideDemo.detail);
  console.log('materials', street.finishes, 'fronts', street.fronts);
  assert.ok(street.finishes?.masonry && street.finishes?.paving && street.finishes?.alloy);
  assert.ok(street.fronts?.[8] > 0, 'no shop interiors in view at spawn');
  await page.evaluate(() => {
    const d = window.curbsideDemo;
    d.teleport(-137, -11, 0);
  });
  await shot('bridge');
  await page.evaluate(() => {
    const d = window.curbsideDemo;
    d.setTime(11);
    d.teleport(-223, -100, Math.PI);
  });
  await shot('market');
  await page.evaluate(() => {
    const d = window.curbsideDemo;
    d.teleport(-196, -79, 0);
    d.setLook(Math.PI, .06);
    d.camRig.snap();
  });
  await shot('freight');
  await page.evaluate(() => {
    const d = window.curbsideDemo;
    d.teleport(55, 92, 0);
    d.applyArchetypeVehicle('firetruck');
    d.setTime(20);
    d.setWeather('rain');
  });
  await shot('rain');
  await page.evaluate(() => {
    const d = window.curbsideDemo;
    d.teleport(-74, -78, 0);
    d.setLook(Math.PI - .61,.14);
    d.camRig.snap();
    d.setTime(22);
  });
  await shot('night');
  assert.ok(await page.evaluate(() => window.curbsideDemo.weathering?.glassWet > 0));
  if (impact) {
    const result = await page.evaluate(async () => {
      const d = window.curbsideDemo;
      d.applyArchetypeVehicle('sports');
      d.setTime(12);
      d.setWeather('clear');
      d.teleport(-196, -75.4, 0);
      d.playerPhys.vz = 33;
      for (let j = 0; j < 14 && !d.scene.getObjectByName('exposed-frame'); j++)
        await new Promise(requestAnimationFrame);
      return {
        state: d.sportDrive?.dent,
        visible: d.scene.getObjectByName('exposed-frame')?.visible,
        x: d.playerPhys.x,
        z: d.playerPhys.z,
      };
    });
    console.log('container impact', result);
    assert.equal(result.visible, true);
    await shot('crush');
  }
  assert.deepEqual(errors, []);
} finally {
  await browser.close();
  await server.close();
}
