// Temporary cameras in a local Vite session. No debug hook in the game bundle.
import { createServer } from 'vite';
import { launchGpuBrowser } from '../../../scripts/headless-gpu.mjs';
import { PNG } from 'playwright-core/lib/utilsBundle';
import { mkdirSync, writeFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import { resolve } from 'node:path';

const shots = process.env.ROADMAP_SHOTS;
if (shots) mkdirSync(shots, { recursive: true });
const phone = !process.argv.includes('--high');
const lot = process.argv.includes('--lot');
const key = (phone ? 'phone' : 'high') + (lot ? '-lot' : '-town');
const server = await createServer({
  server: { host: '127.0.0.1', port: 0, hmr: false },
  logLevel: 'error',
  plugins: [
    {
      name: 'night-lamps-proof',
      enforce: 'pre',
      transformIndexHtml(html) {
        return html.replace('<head>', '<head><link rel="icon" href="data:,">');
      },
      transform(source, id) {
        if (id !== resolve('examples/night-drive/main.ts')) return;
        const position = 'camera.position.copy(vEye);\n  camera.lookAt(vLook);\n  const camOvr';
        const hook = 'sedanLamps.update(origin, uExposure.value, nearbyLamps, lot ?? undefined);';
        assert.ok(source.includes(hook) && source.includes(position));
        return source
          .replace('paintLights: showroom ?', "paintLights: params.has('baseline') || showroom ?")
          .replace(
            hook,
            `
          const state = window.lampStats ??= { rear:false, frames:0 };
          ${hook}
          state.active = sedanLamps.pair.filter(l => l.intensity > 0).length;
          if (state.frames === 4) {
            const start = performance.now();
            for (let n=0;n<10000;n++) { ${hook} }
            state.us = (performance.now()-start)/10;
          }
          state.frames++;
        `,
          )
          .replace(
            position,
            `
          vEye.copy(vFwd).multiplyScalar(window.lampStats?.rear ? -5.4 : 5.4).addScaledVector(vRight,4.6).addScaledVector(vUp,1.85);
          vLook.copy(vUp).multiplyScalar(0.78);
          camera.fov=29;
          camera.updateProjectionMatrix();
          ${position}
        `,
          );
      },
    },
  ],
});
let browser;
try {
  await server.listen();
  browser = await launchGpuBrowser();
  const url =
    server.resolvedUrls.local[0] +
    'night-drive/index.html?auto=0&view=chase&scale=1&veh=sedan&paint=silver&' +
    (phone ? 'backend=webgl&tier=phone' : 'tier=high') +
    (lot ? '&lot=1&exit=84-wb&pump=1' : '&town=1&townstop=main');
  const first = new Map();
  for (const baseline of [true, false]) {
    const page = await browser.newPage({ viewport: { width: 880, height: 530 } });
    const errors = [];
    page.setDefaultTimeout(180000);
    page.on('pageerror', (e) => errors.push(e.message));
    page.on('console', (m) => {
      if (m.type() === 'error' || /device lost|THREE.TSL/.test(m.text())) errors.push(m.text().slice(0, 240));
    });
    await page.goto(url + (baseline ? '&baseline' : ''));
    await page.addStyleTag({ content: 'body > :not(canvas) {display:none!important}' });
    for (const rear of [false, true]) {
      if (rear) await page.evaluate(() => Object.assign(window.lampStats, { rear: true, frames: 0 }));
      await page.waitForFunction(() => window.lampStats?.frames >= 6);
      const name = [key, rear ? 'rear' : 'front', baseline ? 'before' : 'after'].join('-');
      const info = await page.evaluate(() => ({
        ...window.lampStats,
        ...window.__nightDriveTelemetry,
        hero: window.__nightDriveHeroTris,
      }));
      console.log(
        name,
        info.backend,
        info.active,
        info.hero,
        info.draws,
        info.triangles,
        info.compiledPipelinesDelta,
        info.us,
      );
      assert.equal(info.backend, phone ? 'webgl2' : 'webgpu');
      assert.equal(info.active, 2);
      const image = await page.screenshot();
      if (shots) writeFileSync(shots + '/' + name + '.png', image);
      const { data, width, height } = PNG.sync.read(image);
      if (baseline) first.set(rear, { info, data });
      else {
        const old = first.get(rear);
        assert.equal(info.hero, old.info.hero);
        let changed = 0;
        for (let y = height * 0.4; y < height * 0.7; y++)
          for (let x = width * 0.3; x < width * 0.7; x++) {
            const i = 4 * (Math.floor(y) * width + Math.floor(x));
            if (Math.abs(data[i + 1] - old.data[i + 1]) > 5) changed++;
          }
        console.log('body region changed', changed);
        assert.ok(changed > 1500);
      }
    }
    assert.deepEqual(errors, []);
    await page.close();
  }
} finally {
  await browser?.close();
  await server.close();
}
