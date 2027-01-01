// Touch editing, undo, saved material copy and a bright red edge in the offline publication.
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { pathToFileURL } from 'node:url';
import sharp from 'sharp';
import { createServer } from 'vite';
import { launchGpuBrowser } from './headless-gpu.mjs';

const gl = process.argv.includes('--webgl');
const host = await createServer({ cacheDir: 'node_modules/.vite-rim', server: { host: '127.0.0.1', port: 0, hmr: false }, logLevel: 'error' });
const temp = mkdtempSync(join(tmpdir(), 'studio-rim-'));
const shots = process.env.ROADMAP_SHOTS;
if (shots) mkdirSync(shots, { recursive: true });
await host.listen();
const browser = await launchGpuBrowser();
const context = await browser.newContext({ hasTouch: true, isMobile: true, viewport: { width: 390, height: 844 } });
const page = await context.newPage();
page.setDefaultTimeout(60000);
const errors = [];
if (gl) await page.addInitScript(() => Object.defineProperty(navigator, 'gpu', { value: undefined }));
page.on('pageerror', (e) => errors.push(e.message));
page.on('console', (m) => {
  if (m.type() === 'error' || /device lost/i.test(m.text())) errors.push(m.text().slice(0, 300));
});
const tap = (s) => page.locator(s).tap();
const button = (name) => page.getByRole('button', { name, exact: true }).tap();
const field = (name) => page.getByLabel(name, { exact: true });
const ready = () => page.waitForFunction(() =>
  document.getElementById('saved')?.textContent === '✓ Saved' && !document.body.hasAttribute('aria-busy'));
const shot = async (name) => {
  if (shots) await page.screenshot({ path: join(shots, name + '.png') });
};
const open = async () => {
  if (!(await page.locator('#inspector.open').count())) await tap('[data-for=inspector]');
  await button('Material shelf');
};
const edit = async () => {
  await button('Edit a copy');
  assert.equal(await page.locator('.rimLight[open]').count(), 0);
  await tap('.rimLight summary');
};
const set = (key, value) => field(key).evaluate((input, v) => {
  input.value = v;
  input.dispatchEvent(new Event('input'));
}, value);
const closed = async () => {
  await page.locator('.finishes').waitFor({ state: 'detached' });
  await ready();
};
const check = async () => {
  assert.equal(await field('Rim color').inputValue(), '#ff1400');
  assert.equal(await field('Rim strength').inputValue(), '3.5');
  assert.equal(await field('Rim width').inputValue(), '10');
};
try {
  await page.goto(host.resolvedUrls.local[0] + 'studio/home.html');
  await tap('#project-new');
  await field('Name').fill('Rim check');
  await page.getByRole('combobox', { name: 'Template', exact: true }).selectOption('');
  await button('Create');
  await button('Edit in Studio');
  await ready();
  await tap('#new');
  await page.locator('dialog button', { hasText: 'Blank scene' }).tap();
  await button('Create');
  await ready();
  await tap('[data-for=tree]');
  await tap('#add');
  await page.locator('dialog button', { hasText: 'Box' }).tap();
  await ready();
  await open();
  await tap('[data-recipe=plastic_matte]');
  await edit();
  assert.ok(await field('Rim strength').isDisabled());
  await button('Enable rim light');
  await button('Preview night');
  await page.locator('.rimLight').evaluate((el) => el.scrollIntoView({ block: 'center' }));
  await page.waitForTimeout(600);
  await shot('controls');
  await set('Rim color', '#ff1400');
  await set('Rim strength', '3.5');
  await set('Rim width', '10');
  await button('Preview noon');
  await field('Preset name').fill('Ember');
  await button('Save & apply');
  await closed();
  await tap('#undo');
  await ready();
  await open();
  assert.ok(await page.locator('[data-edit]').isDisabled());
  await button('Cancel');
  await closed();
  await tap('#redo');
  await ready();
  await page.reload();
  await ready();
  await tap('[data-for=tree]');
  await page.locator('#tree [data-node]', { hasText: 'Box' }).first().tap();
  await open();
  await edit();
  await check();
  await button('Enable rim light');
  assert.ok(await field('Rim width').isDisabled());
  await button('Cancel');
  await closed();
  await open();
  await field('Apply to').selectOption('0:4');
  await field('Family').selectOption('saved');
  await button('Ember');
  await edit();
  await check();
  await button('Copy rim');
  await tap('[data-shelf]');
  await field('Family').selectOption('metal');
  await tap('[data-recipe=steel]');
  await edit();
  assert.ok(await field('Rim strength').isDisabled());
  await button('Paste rim');
  await check();
  await button('Apply');
  await closed();
  await tap('#project');
  await button('Publish game');
  await page.locator('dialog button', { hasText: 'Single file' }).tap();
  const file = join(temp, 'game.html');
  const pending = page.waitForEvent('download');
  await tap('dialog button.primary');
  await (await pending).saveAs(file);
  await context.setOffline(true);
  await page.goto(pathToFileURL(file).href);
  await tap('#start');
  await page.locator('canvas').first().waitFor();
  await page.waitForTimeout(1800);
  await shot('game');
  const data = await sharp(await page.locator('canvas').first().screenshot()).removeAlpha().raw().toBuffer();
  let red = 0;
  for (let i = 0; i < data.length; i += 3)
    if (data[i] > 128 && data[i] > 2 * Math.max(data[i + 1], data[i + 2])) red++;
  assert.ok(red > 1000, 'Missing red rim in offline game: ' + red);
  assert.deepEqual(errors, []);
  console.log('Touch, undo, reload, saved copy and offline play passed.', red, 'red pixels');
} catch (e) {
  console.error(errors, (await page.locator('body').innerText()).slice(-400));
  await shot('failure');
  throw e;
} finally {
  await browser.close();
  await host.close();
  rmSync(temp, { recursive: true, force: true });
}
