import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { preview } from 'vite';
import { checkScale, launchGpuBrowser } from './headless-gpu.mjs';
const server = process.env.GAME_BASE ? null : await preview({ preview: { host: '127.0.0.1', port: 0 } });
const base = process.env.GAME_BASE || server.resolvedUrls.local[0];
let browser;
try {
  browser = await launchGpuBrowser();
  const page = await browser.newPage({ viewport: { width: 390, height: 780 }, deviceScaleFactor: checkScale, hasTouch: true, isMobile: true });
  const errors = [];
  page.on('pageerror', (error) => {
    errors.push(error.message);
    console.error(error);
  });
  const shipped = async (id) => (await page.request.get(base + 'assets/curbside/maps/' + id + '.json')).json();
  const saveFile = async () => {
    const [file] = await Promise.all([page.waitForEvent('download'), page.tap('#export')]);
    return JSON.parse(readFileSync(await file.path(), 'utf8'));
  };
  await page.goto(base + 'studio/curbside.html?map=testlake');
  await page.locator('#catalog button').first().waitFor();
  for (const id of ['city', 'lowkey', 'northridge', 'sterling', 'northpass', 'palmera', 'testlake']) {
    await page.selectOption('#world', id);
    await page.waitForURL('**/curbside.html?map=' + id);
    if (id === 'city') {
      const content = () =>
        page.evaluate(() => JSON.parse(localStorage.getItem('studio:curbside:1:city')).content);
      await page.tap('#jobs');
      const reward = page.getByLabel('Reward');
      const before = await reward.inputValue();
      await reward.fill('577');
      await reward.blur();
      assert.equal((await content()).jobs[0].reward, 577);
      await page.tap('#undo');
      assert.equal(await reward.inputValue(), before);
      await page.getByLabel('Category').selectOption({ label: 'Races · 6' });
      const start = (await content()).races[0].points[0];
      await page.getByText('Move on map', { exact: true }).tap();
      await page.locator('#map').tap({ position: { x: 170, y: 165 } });
      assert.notDeepEqual((await content()).races[0].points[0], start);
      if (process.env.ROADMAP_SHOTS)
        await page.screenshot({ path: process.env.ROADMAP_SHOTS + '/studio-race.png' });
      await page.tap('#undo');
      assert.deepEqual((await content()).races[0].points[0], start);
      // The file for the game: the map as it was, and the street plants beside it, so the game doesn't add them again.
      const { planting, ...file } = await saveFile();
      assert.deepEqual(file, await shipped('city'));
      assert.equal(planting.length, 132);
    }
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
    if (process.env.ROADMAP_SHOTS)
      await page.screenshot({ path: process.env.ROADMAP_SHOTS + '/studio-' + id + '.png' });
  }
  // A draft from before the plants had a mark, one of them moved: Export asks first.
  const old = await shipped('northridge');
  const show = async (id) => {
    await page.selectOption('#world', id);
    await page.waitForURL('**/curbside.html?map=' + id);
  };
  await show('northridge');
  const { planting: plants } = await saveFile();
  old.props.push({ ...plants[0], x: plants[0].x + 1 }, ...plants.slice(1));
  await page.evaluate((text) => localStorage.setItem('studio:curbside:1:northridge', text), JSON.stringify(old));
  await show('testlake');
  await show('northridge');
  const asked = [];
  page.once('dialog', (d) => (asked.push(d.message()), d.dismiss()));
  await page.tap('#export');
  assert.equal(await page.locator('#status').innerText(), 'Not exported');
  page.once('dialog', (d) => (asked.push(d.message()), d.accept()));
  const asDrawn = await saveFile();
  assert.match(asked[0], /96 street plants.*1 of them had been moved/);
  assert.equal(asked.length, 2);
  assert.deepEqual([asDrawn.props.length, asDrawn.planting.length], [old.props.length - 95, 95]);
  await page.evaluate(() => localStorage.removeItem('studio:curbside:1:northridge'));
  await show('testlake');
  await page.fill('#search', 'streetlamp');
  await page.locator('#catalog button').first().tap();
  await page.locator('.preview canvas').waitFor();
  if (process.env.ROADMAP_SHOTS) await page.screenshot({ path: process.env.ROADMAP_SHOTS + '/studio-prop.png' });
  await page.getByLabel('Model', { exact: true }).selectOption('bench');
  const draft = () =>
    page.evaluate(() => JSON.parse(localStorage.getItem('studio:curbside:1:testlake')).props[0].kind);
  assert.equal(await draft(), 'bench');
  await page.tap('#undo');
  assert.equal(await draft(), 'streetlamp');
  await page.tap('#redo');
  assert.equal(await draft(), 'bench');
  await page.reload();
  await page.waitForFunction(() => document.querySelector('#catalog button') !== null);
  assert.equal(await page.locator('#status').innerText(), 'Local draft restored');
  assert.equal(await draft(), 'bench');
  await page.setViewportSize({ width: 852, height: 338 });
  await page.tap('#drive');
  await page.waitForURL('**/curbside-city/index.html?map=custom**');
  await page.waitForFunction(() => window.__fresnel?.stats?.().frames >= 2, undefined, { timeout: 240000 });
  assert.equal(
    await page.evaluate(() => JSON.parse(sessionStorage.getItem('fresnel-curbside-custom-map')).props[0].kind),
    'bench',
  );
  assert.deepEqual(errors, []);
  console.log('Touch editor, seven maps, rewards, checkpoints, files for the game, an old draft, replacement, undo, redo, reload and drive passed');
} finally {
  await browser?.close();
  server?.httpServer.close();
}
