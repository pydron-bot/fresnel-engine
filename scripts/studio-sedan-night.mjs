// Mount the gallery sedan inside Night Drive only on this local Vite
// server. The production game, lights, traffic and car selection stay intact.
import { createServer } from 'vite';
import { launchGpuBrowser } from './headless-gpu.mjs';
import { PNG } from 'playwright-core/lib/utilsBundle';
import { mkdirSync, writeFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import { resolve } from 'node:path';

const shots = process.env.ROADMAP_SHOTS;
if (shots) mkdirSync(shots, { recursive: true });
const quick = process.argv.includes('--quick');
const argument = (name) => process.argv.find((a) => a.startsWith('--' + name + '='))?.split('=')[1];
const tier = argument('tier'),
  stop = argument('stop');
assert.ok(!tier || ['phone', 'high'].includes(tier));
assert.ok(!stop || ['town', 'lot'].includes(stop));
const server = await createServer({
  server: { host: '127.0.0.1', port: 0, hmr: false },
  logLevel: 'error',
  plugins: [
    {
      name: 'studio-sedan-comparison',
      enforce: 'pre',
      transformIndexHtml(html) {
        return html.replace('<head>', '<head><link rel="icon" href="data:,">');
      },
      transform(source, id) {
        if (id !== resolve('examples/night-drive/main.ts')) return;
        const mount = 'let car = buildDrivable(currentVeh, phone, false);';
        const position = 'camera.position.copy(vEye);\n  camera.lookAt(vLook);\n  const camOvr';
        assert.ok(source.includes(mount) && source.includes(position));
        return (
          "import { sedanLights } from '../from-pictures/sedanLights';import { sedan as buildStudy } from '../from-pictures/sedan';\n" +
          source
            .replace(
              mount,
              mount +
                `
        const study = buildStudy(phone ? 'Phone' : 'Near');
        study.root.visible = false;
        scene.add(study.root);
        const lightStudy = sedanLights(scene, study.root);
        const lightCurrent = sedanLights(scene, car.root);
        window.comparison = {study:false, rear:false, frames:0, gpu:!!renderer.backend.isWebGPUBackend};
      `,
            )
            .replace(
              position,
              `
        const state = window.comparison;
        const road = exitTown.getNearbyLamps(origin,2);
        const place = activeExitId && driveMode === 'lot' ? placeHost.getPlace(activeExitId) : undefined;
        state.active = lightStudy(origin,uExposure.value,road,place);
        lightCurrent(origin,state.matched ? uExposure.value : 0,road,place);
        study.root.visible = state.study;
        car.root.visible = !state.study;
        study.root.quaternion.copy(car.root.quaternion);
        study.root.position.copy(car.root.position);
        vEye.copy(vFwd).multiplyScalar(state.rear ? -5.4 : 5.4).addScaledVector(vRight,4.6).addScaledVector(vUp,1.85);
        vLook.copy(vUp).multiplyScalar(0.78);
        camera.fov=29;
        camera.updateProjectionMatrix();
        state.frames++;
        ` + position,
            )
        );
      },
    },
  ],
});
let browser;
try {
  await server.listen();
  browser = await launchGpuBrowser();
  for (const gl of tier ? [tier === 'phone'] : quick ? [true] : [true, false]) {
    const errors = [];
    const page = await browser.newPage({ viewport: { width: 880, height: 530 } });
    page.setDefaultTimeout(180000);
    page.on('response', (r) => {
      if (r.status() >= 400) console.error(r.status(), r.url());
    });
    page.on('pageerror', (e) => {
      errors.push(e.message);
      console.error(e.message);
    });
    page.on('console', (m) => {
      if (m.type() === 'error' || /device lost|THREE.TSL/.test(m.text())) {
        errors.push(m.text().slice(0, 240));
        console.error(errors.at(-1), m.location());
      }
    });
    const key = gl ? 'gl-phone' : 'gpu-high';
    const url =
      server.resolvedUrls.local[0] +
      'night-drive/index.html?auto=0&view=chase&scale=1&veh=sedan&paint=silver&' +
      (gl ? 'backend=webgl&tier=phone' : 'tier=high');
    for (const location of stop ? [stop] : ['town', 'lot']) {
      await page.goto(url + (location === 'town' ? '&town=1&townstop=main' : '&lot=1&exit=84-wb&pump=1'));
      await page.addStyleTag({ content: 'body > :not(canvas) {display:none!important}' });
      await page.waitForFunction(() => window.comparison?.frames >= 4);
      assert.equal(await page.evaluate(() => window.comparison.gpu), !gl);
      const active = await page.evaluate(() => window.comparison.active);
      console.log(location, 'active lamps', active);
      assert.equal(active, 2);
      await page.waitForFunction((loc) => window.__nightDriveMode === loc, location);
      for (const rear of quick ? [false] : [false, true]) {
        let first;
        for (const style of ['current', 'matched', 'study']) {
          const study = style === 'study';
          const name = [key, location, rear ? 'back' : 'front', style].join('-');
          await page.evaluate(
            ({ study, matched, rear }) => Object.assign(window.comparison, { study, matched, rear, frames: 0 }),
            {
              matched: style === 'matched',
              study,
              rear,
            },
          );
          await page.waitForFunction(() => window.comparison.frames >= 3);
          const shot = await page.screenshot();
          if (shots) writeFileSync(shots + '/' + name + '.png', shot);
          const { data, width, height } = PNG.sync.read(shot);
          let changed = 0,
            visible = 0;
          for (let y = height * 0.3; y < height * 0.75; y++) {
            for (let x = Math.floor(width * 0.25); x < width * 0.75; x++) {
              const i = (Math.floor(y) * width + x) * 4;
              if (data[i] + data[i + 1] + data[i + 2] > 60) visible++;
              if (first && Math.abs(data[i + 1] - first[i + 1]) > 5) changed++;
            }
          }
          console.log(name, visible, changed);
          assert.ok(visible > 3000, name + ' is dark');
          if (style !== 'current') assert.ok(changed > 4000, name + ' unchanged');
          if (!first) first = data;
        }
      }
    }
    assert.deepEqual(errors, []);
    await page.close();
  }
} finally {
  await browser?.close();
  await server.close();
}
