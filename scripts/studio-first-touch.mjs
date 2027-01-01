import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { createServer } from 'vite';
import { launchGpuBrowser } from './headless-gpu.mjs';

const shots = process.env.ROADMAP_SHOTS;
if (shots) mkdirSync(shots, { recursive: true });
const server = await createServer({ server: { port: 0, host: '127.0.0.1', hmr: false }, logLevel: 'error' });
const baseline = process.argv.includes('--baseline');
let browser;
async function audit(width, height) {
  const page = await browser.newPage({ viewport: { width, height }, isMobile: true, hasTouch: true });
  const cdp = await page.context().newCDPSession(page);
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.setDefaultTimeout(30000);
  const home = async () => {
    await page.goto(server.resolvedUrls.local[0] + 'studio/home.html');
    await page.locator('#projects li').first().waitFor();
    await page.evaluate(() => document.fonts.ready);
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), width);
  };
  const hold = async (el, drive = false) => {
    const { x, y, width: w, height: h } = await el.boundingBox();
    await cdp.send('Input.dispatchTouchEvent', {
      type: 'touchStart',
      touchPoints: [{ x: x + w / 2, y: y + h / 2 }],
    });
    await page.waitForTimeout(750);
    if (drive) assert.equal(await el.getAttribute('aria-pressed'), 'true');
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchCancel', touchPoints: [] });
    if (drive) await el.and(page.locator('[aria-pressed="false"]')).waitFor({ timeout: 2000 });
    const sel = await page.evaluate(() => getSelection().toString());
    console.log(width, 'selection', JSON.stringify(sel));
    if (!baseline) assert.equal(sel, '');
  };
  let taps = 0;
  const tap = async (el) => {
    await el.tap();
    taps++;
  };
  const log = (name) => {
    console.log(width, name, taps);
    taps = 0;
  };
  const shot = async (name) => {
    if (shots) await page.screenshot({ path: shots + '/' + width + '-' + name + '.png' });
  };
  const ready = () =>
    page.waitForFunction(
      () =>
        document.querySelector('#saved')?.textContent === '✓ Saved' &&
        !document.body.hasAttribute('aria-busy'),
    );
  const btn = (name) => page.getByRole('button', { name, exact: true });
  await home();
  const start = page.locator('#project-new');
  await hold(start);
  await tap(start);
  await page.locator('#project-template').waitFor();
  await shot('new');
  if (baseline) {
    await tap(btn('Create'));
    await tap(btn('Edit in Studio'));
  } else await tap(btn('Start editing'));
  await ready();
  log('new');
  await home();
  const edit = page.getByLabel('Edit My game', { exact: true });
  await edit.waitFor();
  await shot('home');
  const links = baseline ? '.tools h3 a' : '.quickTools a';
  const positions = await page
    .locator('[data-design], ' + links + ', #projects .row > *')
    .evaluateAll((els) => els.map((e) => [e.textContent, Math.round(e.getBoundingClientRect().bottom)]));
  console.log(width, JSON.stringify(positions));
  if (!baseline)
    for (const [label, bottom] of positions) assert.ok(bottom <= height, label + ' below first screen');
  await tap(edit);
  await ready();
  log('edit');
  await home();
  const download = page.waitForEvent('download');
  await tap(page.getByLabel('Export My game', { exact: true }));
  assert.match((await download).suggestedFilename(), /\.zip$/i);
  log('zip');
  for (const [kind, selector] of [
    ['trees', '.treeShop'],
    ['building', '.buildShop'],
    ['vehicle', '.vehicleStudio'],
    ...(!baseline ? [['animal', '.animalStudio']] : []),
  ]) {
    await home();
    const designer = page.locator('[data-design=' + kind + ']');
    await tap(designer);
    await tap(page.locator('dialog button').filter({ hasText: 'My game' }));
    await page.locator(selector + '[open]').waitFor();
    log(kind);
    if (!baseline && kind === 'vehicle') {
      await btn('Test drive').tap();
      const gas = page.locator('.drivePad [value=gas]');
      await gas.waitFor();
      await hold(gas, true);
      await hold(gas, true);
      await btn('End drive').tap();
      await btn('Test drive').waitFor();
    }
    await shot(kind);
  }
  for (const name of ['Scene', 'Worlds', 'Music', 'Director', ...(baseline ? [] : ['Languages', 'Faces'])]) {
    await home();
    const link = page.locator(links).filter({ hasText: name });
    const url = await link.evaluate((a) => a.href);
    await tap(link);
    await page.waitForURL(url, { waitUntil: 'domcontentloaded' });
    log(name);
  }
  await page.close();
  assert.deepEqual(errors, []);
}
try {
  await server.listen();
  browser = await launchGpuBrowser();
  await audit(390, 844);
  await audit(844, 390);
} finally {
  await browser?.close();
  await server.close();
}
