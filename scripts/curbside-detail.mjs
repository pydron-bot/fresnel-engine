// Run against build:demo or a deployed showcase with GAME_BASE ending in /.
import assert from 'node:assert/strict';
import { preview } from 'vite';
import { checkScale, launchGpuBrowser } from './headless-gpu.mjs';

const server = process.env.GAME_BASE
  ? null
  : await preview({
      ...(process.env.DIST ? { build: { outDir: process.env.DIST } } : {}),
      preview: { host: '127.0.0.1', port: 0 },
    });
const base = process.env.GAME_BASE || server.resolvedUrls.local[0];
const webgl = process.argv.includes('--webgl');
const gust = process.argv.includes('--gust');
const battery = process.argv.includes('--battery');
const vehicle = process.env.VEHICLE || 'sports';
const rain = process.argv.includes('--rain');
const hour = rain ? 22 : webgl ? 20 : 16.5;
let browser;
try {
  browser = await launchGpuBrowser();
  const page = await browser.newPage({
    viewport: { width: 844, height: 390 },
    deviceScaleFactor: checkScale,
    hasTouch: true,
    isMobile: true,
    serviceWorkers: 'block',
  });
  page.setDefaultTimeout(240000);
  const errors = [],
    models = new Set(),
    tiles = new Set();
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => {
    if (m.type() === 'error' || /Vertex attribute "(canopyFlex|aPartKind|aPartColor|aWheelPivot|aDecalUv)" not found/.test(m.text()))
      errors.push(m.text().slice(0, 220));
  });
  page.on('response', (r) => {
    const model = r.url().match(/\/(coachwork|facades|canopy|fracture)\.glb/);
    if (model && r.ok()) models.add(model[1]);
    if (r.ok() && r.url().includes('/curbside/materials/')) tiles.add(new URL(r.url()).pathname);
  });
  const shot = async (label) => {
    if (process.env.ROADMAP_SHOTS)
      await page.screenshot({ path: process.env.ROADMAP_SHOTS + '/street-' + hour + '-' + label + '.png' });
  };
  await page.goto(
    base +
      'curbside-city/index.html?detail=1&sport=1&map=city&tier=phone&seed=17&hour=' +
      hour +
      '&backend=' +
      (webgl ? 'webgl' : 'webgpu') +
      (process.argv.includes('--collapse') ? '&collapse=1' : '') +
      (process.argv.includes('--park') ? '&park=1' : '') +
      (gust ? '&breeze=gust' : '') +
      (battery ? '&pace=battery' : '') +
      (rain ? '&rain=1' : '') +
      '&vehicle=' +
      encodeURIComponent(vehicle) + (process.argv.includes('--shop') ? '&shop=cafe' : ''),
  );
  await page.waitForFunction(() => window.__fresnel?.stats?.().frames >= 30);
  const data = await page.evaluate(() => {
    const f = window.curbsideDemo;
    return {
      stats: window.__fresnel.stats(),
      detail: f.detail,
      pacing: f.pacing,
      drive: f.sportDrive,
      wheels: f.sportDrive?.animatedWheels,
      x: f.playerPhys.x,
      z: f.playerPhys.z,
    };
  });
  console.log(data);
  assert.equal(data.stats.backend, webgl ? 'WebGL 2' : 'WebGPU');
  assert.equal(data.pacing.frameCap, battery ? 30 : 0);
  assert(data.pacing.active);
  assert.equal(models.size, 4);
  assert.equal(tiles.size, 7);
  assert([...tiles].some((path) => path.endsWith('/shops-512.webp')));
  assert([...tiles].every((path) => path.endsWith('-512.webp')));
  assert.equal(data.detail.materialSize, 512);
  assert(data.detail.canopy?.batches >= 2);
  assert(data.detail.canopy.time > 0);
  if (gust) assert(data.detail.canopy.x > 0.26);
  for (const count of Object.values(data.detail.finishes)) assert(count > 0);
  assert.equal(data.drive.vehicle, vehicle);
  assert.equal(data.drive.dent.stage, 0);
  assert(data.drive.snapshot.wheelbase > 1 && data.drive.snapshot.track > 0.9);
  assert(data.wheels && data.detail.coachwork && data.detail.fracture);
  assert(data.detail.fronts[8] > 0);
  assert.equal(data.detail.fronts[8], data.detail.fronts[0]);
  const bays = data.detail.fronts[0] + data.detail.fronts[4];
  assert(bays > 0 && bays <= 64);
  assert(data.stats.draws > 0 && data.stats.triangles > 0);
  await shot('start');
  if (process.argv.includes('--park')) {
    const plants = await page.evaluate(() => window.curbsideDemo.scene.getObjectByName('park-flowers')?.visible);
    assert(plants, 'Raised flower bed should be visible during the park shot');
    await page.waitForTimeout(450);
    await shot('garden');
    await page.waitForFunction(() => !window.curbsideDemo.scene.getObjectByName('park-flowers')?.visible);
  }
  if (process.argv.includes('--collapse')) {
    await page.waitForFunction(() => window.curbsideDemo.detail.damage.detached >= 2, undefined, { timeout: 25000 });
    await shot('collapse');
    const damage = await page.evaluate(() => window.curbsideDemo.detail.damage);
    console.log('Broken supports', damage);
    assert(damage.breached > 0 && damage.falling <= 6);
    await page.waitForFunction(() => !window.curbsideDemo.detail.damage.falling);
    await shot('settled');
    await page.waitForFunction(() => window.curbsideDemo.camera.position.distanceTo(window.curbsideDemo.car.position) < 14);
  }
  const impact = await page.evaluate(() => {
    const f = window.curbsideDemo;
    return [f.previewImpact(), f.detail.fragments];
  });
  console.log('Impact', impact);
  assert.equal(impact[0], 'wall');
  assert(impact[1] > 0 && impact[1] <= 54);
  await page.waitForTimeout(240);
  await shot('hit');
  const cdp = await page.context().newCDPSession(page);
  const input = (type, ...touchPoints) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints });
  const gas = await page.locator('.pedal-gas').boundingBox();
  assert(gas);
  await input('touchStart', { id: 1, x: gas.x + gas.width / 2, y: gas.y + gas.height / 2 });
  await page.waitForFunction(
    ({ x, z }) => Math.hypot(window.curbsideDemo.playerPhys.x - x, window.curbsideDemo.playerPhys.z - z) > 6,
    data,
  );
  await input('touchEnd');
  await shot('drive');
  // A second finger gets pointer events, but the browser may never send a click.
  const point = async (selector) => {
    const box = await page.locator(selector).boundingBox();
    assert(box, selector);
    return { x: Math.round(box.x + box.width / 2), y: Math.round(box.y + box.height / 2), id: 2 };
  };
  const view = () => page.getAttribute('#view-btn', 'data-mode');
  const first = { x: 90, y: 310, id: 1 };
  const button = await point('#view-btn');
  assert.equal(
    await page.evaluate(({ x, y }) => document.elementFromPoint(x, y)?.closest('button')?.id, button),
    'view-btn',
  );
  if (process.env.TAP_TRACE)
    await page.evaluate(() => {
      window.record = [];
      for (const name of ['pointerdown', 'pointermove', 'pointerup', 'pointercancel', 'click'])
        for (const capture of [true, false])
          window.addEventListener(
            name,
            (e) =>
              window.record.push([
                name,
                capture,
                e.pointerId,
                e.target.id || e.target.className,
                e.clientX,
                e.clientY,
              ]),
            { capture },
          );
    });
  const modes = [await view()];
  for (let i = 0; i < 3; i++) {
    await input('touchStart', first);
    // At a finger's pace, not the page's: a call returns once the page has handled the touch, and waiting for that on a
    // slow frame would hold the thumb down for longer than a tap.
    const tap = [input('touchStart', first, button)];
    await page.waitForTimeout(40);
    tap.push(input('touchMove', first, { ...button, x: button.x + 5 }));
    await page.waitForTimeout(40);
    tap.push(input('touchEnd'));
    await Promise.all(tap);
    await page.waitForTimeout(80);
    modes.push(await view());
    if (i === 1) {
      await page.waitForTimeout(350);
      await shot('overhead');
    }
  }
  if (process.env.TAP_TRACE)
    console.log('Trace', button, JSON.stringify(await page.evaluate(() => window.record)));
  console.log('Two thumbs', modes);
  assert.deepEqual(modes, ['chase', 'firstPerson', 'overhead', 'chase']);
  await page.tap('#view-btn');
  assert.equal(await view(), 'firstPerson');
  await page.tap('#view-btn');
  assert.equal(await view(), 'overhead');
  await page.tap('#view-btn');
  assert.equal(await view(), 'chase');
  // A thumb that steers is no press (`TAP_HUD` in src/ui/tap.ts): one that goes far, however quickly, and one that goes
  // a little way and stays. (A quick press may roll as far as the second.)
  for (const [far, stays] of [[60, 0], [32, 900]]) {
    await input('touchStart', button);
    await input('touchMove', { ...button, x: button.x + far });
    await page.waitForTimeout(stays);
    await input('touchEnd');
    assert.equal(await view(), 'chase', `a drag of ${far} px should not activate camera`);
  }
  await page.keyboard.press('v');
  assert.equal(await view(), 'firstPerson');
  await page.click('#view-btn');
  assert.equal(await view(), 'overhead');
  assert.deepEqual(errors, []);
} finally {
  await browser?.close();
  await server?.close();
}
