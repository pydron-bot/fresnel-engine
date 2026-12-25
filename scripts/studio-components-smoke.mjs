import assert from 'node:assert/strict';
import { createServer } from 'vite';
import { join } from 'node:path';
import { mkdirSync } from 'node:fs';
import { launchGpuBrowser } from './headless-gpu.mjs';
const server = await createServer({
  configFile: 'vite.config.ts',
  cacheDir: 'node_modules/.vite-components',
  logLevel: 'error',
  server: { host: '127.0.0.1', port: 0, hmr: false },
});
const shots = process.env.ROADMAP_SHOTS;
if (shots) mkdirSync(shots, { recursive: true });
let browser;
try {
  await server.listen();
  browser = await launchGpuBrowser();
  const page = await browser.newPage({ viewport: { width: 1400, height: 920 }, hasTouch: true });
  page.setDefaultTimeout(60000);
  const errors = [];
  page.on('pageerror', (e) => {
    errors.push(e.message);
    console.error(e.message);
  });
  page.on('console', (m) => {
    if (m.type() === 'error') {
      errors.push(m.text());
      console.error(m.text());
    }
  });
  const shot = async (name) => {
    if (shots) await page.screenshot({ path: join(shots, name + '.png') });
  };
  const ready = () =>
    page.waitForFunction(() => {
      // The dialog resolves its choice on close. Its handler then queues the save.
      if (document.querySelector('dialog.sheet')) return false;
      if (document.getElementById('saved')?.textContent === 'Check console')
        throw Error(document.getElementById('logs').innerText);
      return (
        document.getElementById('saved')?.textContent === '✓ Saved' && !document.body.hasAttribute('aria-busy')
      );
    });
  const action = (name) => page.getByRole('button', { name, exact: true }).click();
  const edit = async (name, v) => {
    const input = page.getByLabel(name, { exact: true });
    await input.fill(v);
    await input.press('Enter');
    await ready();
  };
  const check = async (name, v) =>
    assert.equal(await page.getByLabel(name, { exact: true }).inputValue(), v, name);
  const btn = (name) => page.getByRole('button', { name, exact: true });
  const open = async (name) => {
    await page.selectOption('#docs', { label: name });
    await ready();
    assert.equal(await page.locator('#docs option:checked').innerText(), name);
  };
  const play = async (name) => {
    await page.tap('#play');
    await page.waitForFunction(
      (name) =>
        document.getElementById('logs').textContent.includes('Driving · ' + name) &&
        document.getElementById('telemetry').innerText.includes('km/h'),
      name,
    );
    await page.waitForTimeout(500);
  };
  await page.goto(server.resolvedUrls.local[0] + 'studio/home.html');
  await page.click('#project-new');
  await page.getByLabel('Name').fill('Motor pool');
  await action('Create');
  await action('Edit in Studio');
  await ready();
  assert.equal(await page.locator('#backend').textContent(), 'WebGPU');
  await page.click('#new');
  await page.locator('.sheet button', { hasText: 'Fleet workshop' }).click();
  await action('Create');
  await ready();
  await btn('Open prefab').waitFor();
  assert.equal(await page.locator('#rows button').count(), 2);
  await btn('Open prefab').press('Enter');
  await ready();
  await edit('Grip', '2.7');
  await check('Grip', '1.3');
  await edit('Grip', '1.18');
  await edit('Body colour hex', '#ffbf24');
  await btn('Rear wing').press('Space');
  await ready();
  await open('Police variant');
  await check('Grip', '1.18');
  await check('Body colour hex', '#1656b6');
  await check('Light bar', 'patrol');
  assert.equal(await btn('Rear wing').getAttribute('aria-pressed'), 'true');
  await shot('comp-variant');
  await open('Fleet workshop');
  await page.locator('#rows button', { hasText: 'Patrol car' }).click();
  await check('Body colour hex', '#1656b6');
  await check('Grip', '1.18');
  await page.waitForTimeout(450);
  await shot('comp-desk');
  await play('Patrol car');
  await shot('comp-play');
  await page.keyboard.press('Escape');
  await edit('Grip', '0.87');
  await action('Revert Grip');
  await ready();
  await check('Grip', '1.18');
  await edit('Grip', '0.91');
  await action('Apply Grip to prefab');
  await action('Apply change');
  await ready();
  assert.equal(await btn('Revert Grip').count(), 0);
  await open('Police variant');
  await check('Grip', '0.91');
  await page.focus('#canvas');
  await page.keyboard.press('Control+z');
  await ready();
  await check('Grip', '1.18');
  await open('Fleet workshop');
  await page.locator('#rows button', { hasText: 'Patrol car' }).click();
  await check('Grip', '0.91');
  await btn('Revert Grip').waitFor();
  await action('Redo');
  await ready();
  assert.equal(await btn('Revert Grip').count(), 0);
  await page.reload();
  await ready();
  const url = new URL(page.url());
  url.searchParams.set('backend', 'webgl');
  await page.goto(url.href);
  await ready();
  assert.equal(await page.locator('#backend').textContent(), 'WebGL 2');
  await page.setViewportSize({ width: 393, height: 700 });
  await page.tap('[data-for=tree]');
  await page.locator('#rows button', { hasText: 'Patrol car' }).tap();
  await check('Grip', '0.91');
  await btn('Open prefab').tap();
  await ready();
  await page.tap('[data-for=inspector]');
  await btn('Revert Grip').tap();
  await ready();
  await check('Grip', '1.18');
  await check('Body colour hex', '#1656b6');
  await shot('comp-phone');
  await btn('Revert Equipment').tap();
  await ready();
  assert.equal(await page.getByLabel('Light bar', { exact: true }).count(), 0);
  await btn('Undo').tap();
  await ready();
  await check('Light bar', 'patrol');
  await page.setViewportSize({ width: 700, height: 393 });
  await play('Patrol car');
  await shot('comp-sideways');
  await page.tap('#play');
  await page.tap('#new');
  await btn('Component scene').tap();
  await btn('Create').tap();
  await ready();
  await page.tap('[data-for=tree]');
  await page.tap('#add');
  await btn('Vehicle').tap();
  await btn('Add').tap();
  await ready();
  await page.tap('[data-for=inspector]');
  await btn('Make prefab').tap();
  await btn('Create').tap();
  await ready();
  await btn('Place prefab').tap();
  await page.locator('.sheet button', { hasText: 'Vehicle prefab' }).tap();
  await ready();
  assert.equal(await page.locator('#rows button').count(), 2);
  await page.tap('[data-for=inspector]');
  await btn('Make variant').tap();
  await btn('Create').tap();
  await ready();
  await btn('Open prefab').tap();
  await ready();
  await page.tap('[data-for=inspector]');
  await btn('Add component').tap();
  await btn('Equipment').tap();
  await ready();
  await check('Light bar', 'patrol');
  await edit('Body colour hex', '#18316a');
  await btn('Open prefab').tap();
  await ready();
  await page.tap('[data-for=inspector]');
  await edit('Grip', '1.22');
  await btn('Add child').tap();
  await btn('Block').tap();
  await btn('Add').tap();
  await ready();
  await page.tap('[data-for=inspector]');
  await edit('Position Y', '1.6');
  await edit('Size Y', '0.25');
  await page.tap('[data-for=inspector]');
  await open('Vehicle variant');
  await page.tap('[data-for=inspector]');
  await check('Grip', '1.22');
  await check('Body colour hex', '#18316a');
  await check('Light bar', 'patrol');
  await page.tap('[data-for=tree]');
  await page.locator('#rows button', { hasText: 'Block' }).tap();
  await check('Size Y', '0.25');
  await edit('Size Y', '0.35');
  await btn('Revert Size').tap();
  await ready();
  await check('Size Y', '0.25');
  await btn('Delete').tap();
  await btn('Delete entity').tap();
  await ready();
  assert.equal(await page.locator('#rows button').count(), 1);
  await page.tap('[data-for=inspector]');
  await btn('Restore Block').tap();
  await ready();
  assert.equal(await page.locator('#rows button').count(), 2);
  await page.tap('[data-for=inspector]');
  await page.focus('#canvas');
  await page.keyboard.press('ArrowLeft');
  await ready();
  await page.tap('[data-for=inspector]');
  await check('Position Y', '0');
  await check('Position X', '-0.25'); // The variant itself. Where its instance stands is the scene's.
  await btn('Unpack').tap();
  await btn('Unpack instance').tap();
  await ready();
  await check('Light bar', 'patrol');
  assert.equal(await btn('Open prefab').count(), 0);
  assert.equal(await page.locator('#logs .error').count(), 0);
  assert.deepEqual(errors, []);
  console.log(
    'Fleet inheritance, field and equipment resets, promotion and multi-file undo/redo, reload, phone placement, extraction, variant, unpack and Play passed.',
  );
} finally {
  await browser?.close();
  await server.close();
}
