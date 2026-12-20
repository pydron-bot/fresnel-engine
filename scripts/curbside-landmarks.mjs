// Check the ordinary chase launch against build:demo or a deployment. No editor hooks or teleporting.
import assert from 'node:assert/strict';
import { preview } from 'vite';
import { chromium } from 'playwright';

const server = process.env.GAME_BASE ? null : await preview({
  ...(process.env.DIST ? { build: { outDir: process.env.DIST } } : {}),
  preview: { host: '127.0.0.1', port: 0 },
});
const base = process.env.GAME_BASE || server.resolvedUrls.local[0];
const folder = process.argv.includes('--standalone') ? 'curbside' : 'curbside-city';
const backend = process.argv.includes('--webgl') ? 'webgl' : 'webgpu';
const places = { testlake: 'TEST LAKE', lowkey: 'LOW KEY', northridge: 'NORTHRIDGE', city: 'GLASS HEIGHTS' };
if (process.env.CITY_MAP) assert.ok(Object.hasOwn(places, process.env.CITY_MAP), 'Unknown CITY_MAP');
let browser;
try {
  browser = await chromium.launch({
    headless: false,
    args: ['--use-angle=vulkan', '--enable-features=Vulkan,VulkanFromANGLE', '--enable-unsafe-webgpu'],
  });
  const page = await browser.newPage({
    viewport: { width: 844, height: 390 },
    hasTouch: true,
    isMobile: true,
    serviceWorkers: 'block',
  });
  page.setDefaultTimeout(150000);
  const issues = [];
  page.on('pageerror', (e) => issues.push(e.message));
  page.on('console', (m) => {
    if (m.type() === 'error' || /optional district art unavailable/i.test(m.text())) issues.push(m.text().slice(0, 240));
  });
  for (const [map, label] of Object.entries(places)) {
    if (process.env.CITY_MAP && process.env.CITY_MAP !== map) continue;
    const options = new URLSearchParams({
      play: '1', tier: 'phone', view: 'chase', seed: '17', map, backend, hour: map === 'city' ? '20' : '16',
    });
    await page.goto(base + folder + '/index.html?' + options);
    await page.waitForFunction(() => window.__fresnel?.stats?.().frames > 20);
    const status = await page.evaluate((name) => {
      const { scene, camera } = window.curbsideDemo;
      const root = scene.getObjectByName('district-landmarks');
      const sign = root?.getObjectByName(name);
      const projected = sign?.position.clone().setY(6.96).project(camera);
      const stats = window.__fresnel.stats();
      return {
        backend: stats.backend,
        draws: stats.draws,
        triangles: stats.triangles,
        plants: root?.getObjectByName('district-understory')?.count,
        onScreen: sign?.visible && projected.toArray().every((v) => Math.abs(v) <= 1),
      };
    }, label);
    console.log(map, status);
    if (process.env.ROADMAP_SHOTS) {
      await page.screenshot({ path: process.env.ROADMAP_SHOTS + '/landmark-' + map + '-' + backend + '.png' });
    }
    assert.deepEqual(issues, []);
    assert.equal(status.backend, backend === 'webgl' ? 'WebGL 2' : 'WebGPU');
    assert.ok(status.onScreen, label + ' should face the launch camera');
    assert.ok(status.plants > 0 && status.plants <= 28);
  }
} finally {
  await browser?.close();
  await server?.close();
}
