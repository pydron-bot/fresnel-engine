// After npm run build:demo, run under a display with Vulkan or xvfb-run -a.
import assert from 'node:assert/strict';
import { preview } from 'vite';
import { chromium } from 'playwright';
const server = process.env.GAME_BASE ? null : await preview({ preview: { host: '127.0.0.1', port: 0 } });
const base = process.env.GAME_BASE || server.resolvedUrls.local[0];
let browser;
try {
  browser = await chromium.launch({
    headless: false,
    args: ['--use-angle=vulkan', '--enable-features=Vulkan,VulkanFromANGLE', '--enable-unsafe-webgpu'],
  });
  for (const backend of ['webgpu', 'webgl']) {
    const page = await browser.newPage({
      viewport: { width: 780, height: 380 },
      isMobile: true,
      hasTouch: true,
      serviceWorkers: 'block',
    });
    page.setDefaultTimeout(90000);
    const errors = [];
    await page.addInitScript(() => {
      window.limits = { counts: [], invalid: [] };
      if (window.GPUDevice) {
        for (const m of ['createRenderPipeline', 'createRenderPipelineAsync']) {
          const fn = GPUDevice.prototype[m];
          GPUDevice.prototype[m] = function (desc) {
            const buf = (desc.vertex.buffers || []).filter(Boolean);
            const n = buf.reduce((sum, b) => sum + b.attributes.length, 0);
            if (buf.length > 8 || n > 16) window.limits.invalid.push([buf.length, n]);
            window.limits.counts.push([buf.length, n]);
            return fn.call(this, desc);
          };
        }
      }
    });
    page.on('pageerror', (e) => errors.push(e.message.slice(0, 320)));
    page.on('console', (m) => {
      if (
        m.type() === 'error' ||
        /GPUValidation|vertex attribute.*not found|uncaptured|device lost/i.test(m.text())
      ) {
        errors.push(m.text().slice(0, 260));
        console.log('Error:', errors.at(-1));
      }
    });
    const vehicle = backend === 'webgpu' ? 'bus' : 'firetruck';
    await page.goto(
      base +
        'curbside-city/index.html?map=city&escape=2&vehicle=' +
        vehicle +
        '&hour=17&view=chase&tier=phone&seed=17&backend=' +
        backend,
    );
    await page.waitForFunction(() => window.curbsideDemo);
    await page.evaluate(() => window.curbsideDemo.curbsideAssetsReady);
    await page.waitForFunction(() => window.__fresnel.stats().frames > 10);
    await page.keyboard.down('KeyW');
    const samples = await page.evaluate(async () => {
      const d = window.curbsideDemo;
      d.applyCurbsideSettingsPatch({ batterySaver: true, reduceMotion: true });
      const cap = d.pacing.frameCap;
      d.applyCurbsideSettingsPatch({ batterySaver: false, reduceMotion: false });
      const restored = d.pacing.frameCap;
      d.simulateCrossingWanted(2);
      const out = [];
      for (let i = 0; i < 24; i++) {
        await new Promise(requestAnimationFrame);
        const active = d.policeUnits.filter((u) => u.active);
        const rolls = active.map((u) => ({
          v: u.speed,
          r: u.frontWheels[0]?.userData.wheelRadius,
          x: u.frontWheels[0]?.rotation.x,
        }));
        let moving = 0,
          missing = 0,
          phase = 0;
        d.scene.traverse((mesh) => {
          if (!mesh.material?.name?.startsWith('fe-glb-traffic') || !mesh.visible || !mesh.count) return;
          const roll = mesh.geometry.getAttribute('aWheelRoll');
          if (!roll) {
            missing++;
            return;
          }
          for (let k = 0; k < mesh.count; k++) {
            phase += roll.getY(k);
            if (Math.abs(roll.getY(k)) > 0.01) moving++;
          }
        });
        out.push({ rolls, moving, missing, phase });
      }
      return {
        out,
        vehicle: d.playerPhys.archetype,
        cap,
        restored,
        backend: window.__fresnel.stats().backend,
        draws: window.__fresnel.stats().draws,
        compiled: window.limits.counts.length,
        maxAttrs: Math.max(0, ...window.limits.counts.map((a) => a[1])),
        maxBuffers: Math.max(0, ...window.limits.counts.map((a) => a[0])),
        invalid: window.limits.invalid,
      };
    });
    await page.keyboard.up('KeyW');
    if (process.env.ROADMAP_SHOTS)
      await page.screenshot({ path: process.env.ROADMAP_SHOTS + '/wheels-' + backend + '.png' });
    console.log(backend, JSON.stringify({ ...samples, out: [samples.out[0], samples.out.at(-1)], errors }));
    assert.equal(samples.backend, backend === 'webgpu' ? 'WebGPU' : 'WebGL 2');
    assert.equal(samples.vehicle, vehicle);
    assert.equal(samples.cap, 30);
    assert.equal(samples.restored, 0);
    assert(new Set(samples.out.map((s) => s.phase)).size > 1, 'Traffic wheel phases should advance');
    assert(
      new Set(samples.out.map((s) => s.rolls[0]?.x).filter(Number.isFinite)).size > 1,
      'Police wheel rotations should advance',
    );
    assert(samples.out.some((x) => x.moving > 0));
    assert(samples.out.every((x) => x.missing === 0));
    assert(samples.out.some((x) => x.rolls.some((u) => Math.abs(u.x) > 0.01 && u.r > 0)));
    assert.equal(samples.invalid.length, 0);
    assert.equal(errors.length, 0);
    await page.close();
  }
} finally {
  await browser?.close();
  server?.httpServer.close();
}
