import { preview } from 'vite';
import { launchGpuBrowser } from './headless-gpu.mjs';
import assert from 'node:assert/strict';
import { mkdirSync, readFileSync } from 'node:fs';
const folder = process.env.ROADMAP_SHOTS;
if (folder) mkdirSync(folder, { recursive: true });
const hub = process.argv.includes('--hub');
const server = await preview({
  configFile: hub ? 'vite.config.ts' : 'vite.tether.config.ts',
  preview: { host: '127.0.0.1', port: 0 },
});
const url = server.resolvedUrls.local[0] + (hub ? 'tethered/' : '');
const browser = await launchGpuBrowser();
try {
  const page = await browser.newPage({ viewport: { width: 390, height: 780 }, isMobile: true, hasTouch: true });
  const errors = [];
  page.context().on('weberror', (err) => {
    errors.push(err.error().message);
    console.log('error', err.error().message);
  });
  page.on('dialog', (d) => d.accept());
  page.setDefaultTimeout(15000);
  const tap = (s) => page.locator(s).tap();
  async function shot(name, p = page) {
    console.log(name);
    if (folder) await p.screenshot({ path: folder + '/' + name + '.png' });
  }
  await page.goto(url + 'editor.html?new');
  await tap('#ap-launch');
  await tap('[data-new]');
  const name = page.getByLabel('Arena name');
  await name.fill('Slipway');
  await name.blur();
  await shot('01-new');
  const plan = page.getByLabel('Arena plan');
  const box = await plan.boundingBox();
  const point = (x, z) => ({ x: box.x + box.width * x, y: box.y + box.height * z });
  async function place(kind, x, z) {
    await tap('[data-add=' + kind + ']');
    const p = point(x, z);
    await page.touchscreen.tap(p.x, p.y);
  }
  await place('shutter', 0.39, 0.38);
  await place('shutter', 0.61, 0.62);
  await place('relay', 0.5, 0.5);
  await place('vehicle', 0.25, 0.65);
  const cdp = await page.context().newCDPSession(page);
  async function swipe(mode, x, z, a, b) {
    await tap('[data-mode=' + mode + ']');
    await page.locator('[data-mode=' + mode + '][aria-pressed=true]').waitFor();
    const gen = await page.evaluate(() => window.__editor.st.gen);
    const send = (type, ...touchPoints) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints });
    await send('touchStart', point(x, z));
    for (let k = 1; k <= 5; k++) await send('touchMove', point(x + ((a - x) * k) / 5, z + ((b - z) * k) / 5));
    await send('touchEnd');
    await page.waitForFunction((before) => window.__editor.st.gen > before, gen);
  }
  await swipe('move', 0.25, 0.65, 0.28, 0.67);
  await swipe('turn', 0.28, 0.57, 0.38, 0.67);
  // A vehicle stands on a point: nothing in a match would use a size for its pad.
  assert.equal(await page.locator('[data-mode=size]').isDisabled(), true);
  await page.getByLabel('Plan item').selectOption({ label: 'Relay 1' });
  assert.equal(await page.locator('[data-mode=turn]').isDisabled(), true);
  await page.getByLabel('Plan item').selectOption({ label: 'Breakable gate 1' });
  await tap('.ap-scale button:last-child');
  const gate = () => page.evaluate(() => structuredClone(window.__editor.st.doc.authored.shutters[0].box));
  const width = (b) => b.max.x - b.min.x;
  const wide = width(await gate());
  await swipe('size', 0.41, 0.38, 0.45, 0.38);
  assert.ok(width(await gate()) > wide);
  await shot('02-plan');
  await tap('[data-tab=look]');
  await page.locator('[data-look=night]').selectOption('true');
  assert.equal(await plan.isVisible(), false);
  await shot('03-look');
  await tap('[data-tab=weapons]');
  const damage = page.locator('.ap-weapons td input').first();
  await damage.fill('31');
  await damage.blur();
  await tap('[data-try]');
  assert.equal(await plan.isVisible(), false);
  await shot('04-weapons');
  const download = page.waitForEvent('download');
  await tap('[data-export]');
  const path = await (await download).path();
  const raw = JSON.parse(readFileSync(path, 'utf8'));
  console.log(raw.vehicles, raw.arsenal);
  assert.equal(raw.id, 'custom:slipway');
  assert.equal(raw.look.night, true);
  assert.equal(raw.arsenal.carbine.damage, 31);
  assert.equal(raw.relays.length, 1);
  assert.equal(raw.shutters.length, 2);
  assert.ok(Math.abs(raw.vehicles[0].yaw) > 1);
  assert.ok(width(raw.shutters[0].box) > wide);
  await tap('[data-new]');
  await page.locator('#arena-panel input[type=file]').setInputFiles(path);
  await page.waitForFunction(() => window.__editor.st.doc.name === 'Slipway');
  await tap('[data-save]');
  assert.deepEqual(await page.evaluate(() => JSON.parse(localStorage['tethered.maps'])['custom:slipway']), raw);
  await page.goto(url + 'editor.html?map=custom:slipway');
  await tap('#ap-launch');
  const restored = await page.evaluate(() => window.__editor.st.doc);
  assert.deepEqual(restored.arsenal, raw.arsenal);
  assert.deepEqual(restored.look, raw.look);
  assert.deepEqual(restored.authored.vehicles, raw.vehicles);
  await page.setViewportSize({ width: 844, height: 390 });
  await shot('05-import');
  const opened = page.waitForEvent('popup', { timeout: 30000 });
  await tap('[data-watch]');
  console.log(await page.locator('#arena-panel footer output').innerText());
  const game = await opened;
  await game.waitForFunction(() => window.__tether?.match?.world?.tick > 30, null, { timeout: 100000 });
  const result = await game.evaluate(() => {
    const w = window.__tether.match.world;
    return {
      id: w.map.id,
      tick: w.tick,
      players: w.players.length,
      look: w.map.look,
      arsenal: w.map.arsenal,
      relays: w.map.relays,
      vehicles: w.map.vehicles,
    };
  });
  console.log(result);
  assert.equal(result.id, raw.id);
  assert.ok(result.players >= 2);
  assert.deepEqual(result.look, raw.look);
  assert.deepEqual(result.arsenal, raw.arsenal);
  assert.deepEqual(result.vehicles, raw.vehicles);
  // The look and the weapon values of the file hold in a match on this device, and only while it takes a step.
  const feel = await game.evaluate(async () => {
    const t = window.__tether;
    const real = t.match.step;
    const damage = () => t.tuning.getValue('carbine.damage');
    const inside = await new Promise((done) => {
      t.match.step = function (...a) {
        t.match.step = real;
        done(damage());
        return real.apply(this, a);
      };
    });
    return { night: t.renderer.isNightMap(), inside, outside: damage() };
  });
  console.log(feel);
  assert.equal(feel.night, true);
  assert.equal(feel.inside, 31);
  assert.notEqual(feel.outside, 31);
  await shot('06-match', game);
  await game.evaluate(() => {
    const maps = JSON.parse(localStorage['tethered.maps']);
    maps['custom:slipway'].spawns[0][0].pos.y = 'not a number';
    localStorage.setItem('tethered.maps', JSON.stringify(maps));
  });
  await game.reload();
  const notice = game.getByRole('alertdialog');
  await notice.waitFor({ timeout: 40000 });
  assert.match(await notice.textContent(), /spawns/);
  await notice.getByRole('button').tap();
  await game.waitForFunction(() => window.__tether?.match?.world?.tick > 0, null, { timeout: 100000 });
  assert.notEqual(await game.evaluate(() => window.__tether.match.world.map.id), raw.id);
  console.log('A bad arena explained the spawn error and the fallback match continued.');
  assert.deepEqual(errors, []);
} finally {
  await browser.close();
  await server.close();
}
