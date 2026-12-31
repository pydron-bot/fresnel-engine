import assert from 'node:assert/strict';
import { createServer } from 'vite';
import { join } from 'node:path';
import { mkdirSync } from 'node:fs';
import { launchGpuBrowser } from './headless-gpu.mjs';
const server = await createServer({
  configFile: 'vite.config.ts',
  cacheDir: 'node_modules/.vite-designer',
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
      if (document.getElementById('saved')?.textContent === 'Check console')
        throw Error(document.getElementById('logs').innerText);
      return (
        document.getElementById('saved')?.textContent === '✓ Saved' &&
        !document.body.hasAttribute('aria-busy')
      );
    });
  const action = (name) => page.getByRole('button', { name, exact: true }).click();
  const edit = async (name, v) => {
    const input = page.getByLabel(name, { exact: true });
    await input.fill(v);
    await input.press('Enter');
    await ready();
  };
  const widget = (id) => page.locator('.hudBoard [data-widget="' + id + '"]');
  const preview = (name, v) => page.getByLabel(name, { exact: true }).selectOption(v);
  await page.goto(server.resolvedUrls.local[0] + 'studio/home.html');
  await page.click('#project-new');
  await page.getByLabel('Name').fill('Summit Run');
  await action('Create');
  await action('Edit in Studio');
  await ready();
  await page.click('#new');
  await page.locator('.sheet button', { hasText: 'HUD & menu' }).click();
  await action('Create');
  await widget('pace').waitFor();
  await ready();
  assert.equal(await widget('pace').getAttribute('aria-valuenow'), '72');
  await edit('Preview value', '36');
  assert.equal(await widget('pace').getAttribute('aria-valuenow'), '36');
  await preview('Preview language', 'longest');
  assert.equal(await widget('settings').innerText(), 'Einstellungen');
  await shot('layout');
  await preview('Preview device', 'portrait');
  assert.equal(await widget('settings').evaluate((b) => b.offsetTop), 63);
  await action('Safe areas');
  assert.equal(await widget('settings').evaluate((b) => b.offsetTop), 16);
  await action('Safe areas');
  await widget('settings').click();
  await action('Customize portrait');
  await ready();
  await edit('Width', '38');
  await page.locator('#fields .warning', { hasText: 'below 44' }).waitFor();
  await edit('Width', '140');
  await action('Duplicate');
  await ready();
  await edit('Y', '42');
  await page.locator('#fields .warning', { hasText: 'Overlapping' }).waitFor();
  await shot('warnings');
  await page.click('#undo');
  await ready();
  assert.equal(await page.locator('#fields .warning').count(), 0);
  await page.click('#undo');
  await ready();
  assert.equal(await page.locator('.hudBoard button').count(), 1);
  await preview('Preview device', 'tablet');
  assert.equal(await widget('settings').evaluate((b) => b.offsetWidth), 146);
  await preview('Preview device', 'portrait');
  assert.equal(await widget('settings').evaluate((b) => b.offsetWidth), 140);
  await preview('Preview language', 'en');
  await preview('Screen', 'menu');
  await page.click('#add');
  await action('Button');
  await page.locator('#fields strong', { hasText: /^Button$/ }).waitFor();
  await ready();
  await edit('Text · en', 'Effects');
  await preview('On press', 'toggle');
  await ready();
  await edit('Binding', 'effects');
  await edit('Y', '144');
  await edit('Height', '44');
  await edit('Width', '252');
  await preview('Screen', 'hud');
  await page.click('#add');
  await action('Text');
  await page.locator('#fields strong', { hasText: /^Text$/ }).waitFor();
  await ready();
  await edit('Text · en', 'Time {value} s');
  await edit('Binding', 'seconds');
  await edit('Preview value', '3');
  const timer = page.locator('.hudBoard [data-widget]', { hasText: 'Time 3 s' });
  const box = await timer.boundingBox();
  assert.ok(box);
  await page.mouse.move(box.x + 20, box.y + 10);
  await page.mouse.down();
  await page.mouse.move(box.x + 20, box.y - 41, { steps: 4 });
  await page.mouse.up();
  await ready();
  const offset = Number(await page.getByLabel('Y', { exact: true }).inputValue());
  assert.ok(offset < 0);
  await page.reload();
  await ready();
  const saved = page.locator('.hudBoard [data-widget]', { hasText: 'Time — s' });
  await saved.click();
  assert.equal(Number(await page.getByLabel('Y', { exact: true }).inputValue()), offset);
  console.log('Saved HUD, menu, labels, bindings, overrides, drag and warnings passed');
  await page.evaluate(() => {
    window.pressed = -1;
    Object.defineProperty(navigator, 'getGamepads', {
      value: () => [
        {
          connected: true,
          axes: [0, 0],
          buttons: Array.from({ length: 16 }, (_, i) => ({ pressed: i === window.pressed })),
        },
      ],
    });
  });
  const pad = async (n) =>
    page.evaluate(async (k) => {
      const tick = () =>
        new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      window.pressed = k;
      await tick();
      window.pressed = -1;
      await tick();
    }, n);
  await page.click('#play');
  await page.keyboard.press('Enter');
  await widget('music').waitFor();
  assert.equal(await widget('title').innerText(), 'Race settings');
  assert.equal(await widget('music').getAttribute('aria-pressed'), 'true');
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Space');
  assert.equal(await widget('vibration').getAttribute('aria-pressed'), 'true');
  await pad(12);
  await pad(0);
  assert.equal(await widget('music').getAttribute('aria-pressed'), 'false');
  await pad(1);
  await widget('settings').waitFor();
  await page.keyboard.press('Enter');
  await page.keyboard.press('Escape');
  await widget('settings').waitFor();
  assert.equal(await page.locator('.running').count(), 1);
  await page.click('#play');
  console.log('Keyboard, toggles and simulated controller input passed');
  await edit('Preview value', '3');
  await page.setViewportSize({ width: 393, height: 700 });
  await preview('Preview device', 'portrait');
  await shot('phone');
  await page.tap('#play');
  await widget('settings').tap();

  const effects = page.getByRole('button', { name: 'Effects', exact: true });
  await effects.tap();
  assert.equal(await effects.getAttribute('aria-pressed'), 'true');
  await page.waitForTimeout(280);
  await shot('menu');
  await page.setViewportSize({ width: 700, height: 393 });
  await page.waitForFunction(() => {
    const r = document.querySelector('.hudBoard [data-widget=resume]')?.getBoundingClientRect();
    return r && r.width >= 240 && r.bottom <= innerHeight;
  });
  const menuBox = await effects.boundingBox();
  assert.ok(menuBox && menuBox.y + menuBox.height <= 393);
  await widget('resume').tap();
  await widget('settings').waitFor();
  await page.waitForTimeout(280);
  await shot('sideways');
  await page.tap('#play');
  await page.locator('[data-for=tree]').tap();
  await page.locator('#rows [data-widget=pace]').tap();
  await page.locator('#fields').getByText('Meter', { exact: true }).waitFor();
  await shot('drawer');
  await page.setViewportSize({ width: 1400, height: 920 });
  await preview('Screen', 'add');
  await action('Create');
  await page.locator('.hudBoard [data-page="screen:Chapters"]').waitFor();
  await ready();
  await page.click('#add');
  await action('List');
  await page.getByLabel('List rows').waitFor();
  await ready();
  const rows = page.getByLabel('List rows', { exact: true });
  await rows.fill('Harbour\nPier lights\nBridge\nOld town\nHillside');
  await rows.press('Tab');
  await ready();
  await preview('Text style', 'number');
  await ready();
  await edit('Binding', 'chapters');
  await page.locator('[data-list] [data-row="4"]').waitFor({ state: 'attached' });
  await shot('chapter-design');
  await page.click('#add');
  await action('Text');
  await page.locator('#fields strong', { hasText: /^Text$/ }).waitFor();
  await ready();
  await edit('Text · en', 'Choose a route');
  await preview('Text style', 'title');
  await ready();
  await edit('Width', '256');
  await edit('Y', '-112');
  await preview('Screen', 'menu');
  await page.click('#add');
  await action('Button');
  await page.locator('#fields strong', { hasText: /^Button$/ }).waitFor();
  await ready();
  await edit('Text · en', 'Chapters');
  await preview('On press', 'open');
  await ready();
  await preview('Destination', 'screen:Chapters');
  await ready();
  await edit('Width', '134');
  await edit('Y', '-150');
  await preview('Screen', 'hud');
  await ready();
  await page.setViewportSize({ width: 393, height: 700 });
  await page.tap('#play');
  await widget('settings').tap();
  const chapters = page.locator('.hudBoard button', { hasText: 'Chapters' });
  await chapters.tap();
  const row = page.locator('.hudBoard [data-row]');
  await row.first().waitFor();
  assert.equal(await row.count(), 5);
  assert.ok((await row.first().boundingBox()).height >= 44);
  await row.first().focus();
  await pad(13);
  await pad(13);
  await page.keyboard.press('ArrowDown');
  assert.equal(await page.evaluate(() => document.activeElement.textContent), 'Old town');
  await pad(0);
  assert.equal(await row.nth(3).getAttribute('aria-pressed'), 'true');
  await shot('chapters');
  await pad(1);
  assert.equal(await page.evaluate(() => document.activeElement.textContent), 'Chapters');
  await page.keyboard.press('Escape');
  await widget('settings').waitFor();
  await page.tap('#play');
  await page.setViewportSize({ width: 1400, height: 920 });
  console.log('Custom nested screen, scrolling list and focus return passed');
  await page.click('#new');
  await action('Test track');
  await page.getByRole('button', { name: 'Clear selection', exact: true }).waitFor();
  await ready();
  await action('Clear selection');
  await page.getByLabel('Play interface', { exact: true }).selectOption({ label: 'Rally HUD' });
  await ready();
  await page.click('#play');
  await action('Test turn');
  const speed = page.locator('.gameHud [data-widget=speed]');
  await page.waitForFunction(
    () => parseInt(document.querySelector('.gameHud [data-widget=speed]')?.textContent) > 0,
  );
  await page.locator('.gameHud [data-widget=settings]').click();
  await page.locator('.gameHud [data-widget=resume]').click();
  await speed.waitFor();
  await page.waitForFunction(
    () => parseInt(document.querySelector('.gameHud [data-widget=speed]')?.textContent) > 0,
  );
  await shot('drive');
  await page.click('#play');
  await speed.waitFor({ state: 'detached' });
  console.log('Project reference and live speed passed');
  // Previously saved menus that have no Back action must still be escapable with a finger.
  await page.setViewportSize({ width: 393, height: 700 });
  await page.evaluate(
    async (url) => {
      const { mountHud } = await import(url);
      const host = document.createElement('div');
      host.id = 'legacyMenu';
      host.style.cssText = 'position:fixed;inset:0;z-index:10000';
      document.body.append(host);
      window.legacyHud = mountHud(host, { version: 1, widgets: [] }, { page: 'menu' });
    },
    '/@fs/' + process.cwd() + '/src/ui/hudRuntime.ts',
  );
  await page.locator('#legacyMenu').getByRole('button', { name: 'Back' }).tap();
  await page.locator('#legacyMenu [data-page=hud]').waitFor({ state: 'attached' });
  assert.equal(await page.locator('#legacyMenu button').count(), 0);
  const live = await page.evaluate(
    async (url) => {
      window.legacyHud.dispose();
      const { mountHud } = await import(url);
      const host = document.getElementById('legacyMenu');
      const list = {
        id: 'spots',
        page: 'hud',
        type: 'list',
        binding: 'places',
        rows: ['A', 'B'],
        animation: 'none',
        color: '#f0efef',
        text: { en: 'Locations' },
        box: { horizontal: 'center', vertical: 'center', x: 0, y: 0, width: 160, height: 112 },
      };
      let pick;
      const hud = mountHud(
        host,
        { version: 1, widgets: [list] },
        { onPick: (_, i, label) => (pick = [i, label]) },
      );
      host.querySelectorAll('button')[1].focus();
      hud.update({ places: 'One\nTwo\nThree' });
      document.activeElement.click();
      hud.update({ score: 3 });
      const result = [pick, document.activeElement.textContent];
      hud.dispose();
      return result;
    },
    '/@fs/' + process.cwd() + '/src/ui/hudRuntime.ts',
  );
  assert.deepEqual(live, [[1, 'Two'], 'Two']);

  assert.deepEqual(errors, []);
  console.log('Touch, rotation and inspector passed');
} finally {
  await browser?.close();
  await server.close();
}
