// A painted forest on the coastal island in a storm, with a mission through it: in Play, in the mission's own preview
// and in the published game. Needs dist/cli.mjs.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { createServer } from 'vite';
import { launchGpuBrowser } from './headless-gpu.mjs';

const host = await createServer({
  cacheDir: 'node_modules/.vite-forest-mission',
  server: { host: '127.0.0.1', port: 0, hmr: false },
  logLevel: 'error',
});
await host.listen();
const work = mkdtempSync(join(tmpdir(), 'forest-mission-'));
const shots = process.env.ROADMAP_SHOTS;
if (shots) mkdirSync(shots, { recursive: true });
const browser = await launchGpuBrowser();
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 820 } });
  page.setDefaultTimeout(60000);
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text().slice(0, 300)));
  const btn = (name) => page.getByRole('button', { name, exact: true });
  const field = (name) => page.getByLabel(name, { exact: true });
  const pick = (text) => page.locator('dialog button', { hasText: text }).click();
  const ready = () =>
    page.waitForFunction(
      () => document.getElementById('saved')?.textContent === '✓ Saved' && !document.body.hasAttribute('aria-busy'),
    );
  const shot = (name) => shots && page.screenshot({ path: join(shots, 'forest-mission-' + name + '.png') });
  const trees = async (canvas) => Number(await canvas.getAttribute('data-forest'));

  await page.goto(host.resolvedUrls.local[0] + 'studio/home.html');
  await page.click('#project-new');
  await field('Name').fill('Palm watch');
  await page.getByRole('combobox', { name: 'Template', exact: true }).selectOption('');
  await btn('Create').click();
  await btn('Edit in Studio').click();
  await ready();
  await page.click('#new');
  await pick('Coastal island');
  await btn('Create').click();
  await ready();
  // With nothing selected the inspector shows the island's own settings.
  await page.locator('#rows button').first().click({ modifiers: ['Control'] });
  await field('Weather').selectOption('on');
  await ready();
  await page.click('#new');
  await pick('Tree designer');
  await field('Preset').selectOption('coconut_palm');
  await field('Tree name').fill('Palm');
  await btn('Save tree').click();
  await ready();
  const before = await page.locator('#rows button').count();
  await btn('Paint forest').click();
  await btn('Finish painting').waitFor();
  const { x, y, width, height } = await page.locator('#canvas').boundingBox();
  await page.mouse.move(x + width * 0.3, y + height * 0.55);
  await page.mouse.down();
  await page.mouse.move(x + width * 0.7, y + height * 0.6, { steps: 12 });
  await page.mouse.up();
  await page.waitForFunction((n) => document.querySelectorAll('#rows button').length > n, before);
  await ready();
  const planted = (await page.locator('#rows button').count()) - before;
  assert.ok(planted >= 3, 'Only ' + planted + ' palms');
  await btn('Finish painting').click();

  // Stop while the forest grows, then play again at once. The first start must leave nothing behind.
  const play = page.locator('#play');
  for (let i = 0; i < 3; i++) await play.click();
  await page.locator('#canvas[data-forest]').waitFor();
  await page.locator('#pad').waitFor();
  assert.equal(await trees(page.locator('#canvas')), planted);
  assert.equal(await page.locator('#pad button').count(), 4);
  await shot('play');
  await play.click();
  await ready();
  assert.equal(await page.locator('#canvas').getAttribute('data-forest'), null);

  await page.click('#project');
  await btn('Missions').click();
  await pick('Coastal island');
  await page.getByRole('dialog', { name: 'Mission editor' }).waitFor();
  await btn('Play').click();
  const frame = page.frameLocator('iframe');
  await frame.getByRole('button', { name: 'Play', exact: true }).click();
  await frame.locator('#mission[data-mode=intro]').waitFor();
  assert.equal(await trees(frame.locator('canvas[data-forest]')), planted, 'The preview shows another forest');
  await shot('preview');
  await btn('Back to mission').click();
  await btn('Done').click();

  const zip = join(work, 'game.fresnel.zip'),
    html = join(work, 'game.html');
  const pending = page.waitForEvent('download');
  await btn('Export').click();
  await (await pending).saveAs(zip);
  execFileSync(process.execPath, ['dist/cli.mjs', 'export', zip, '--preset', 'single', '--out', html]);
  await page.context().setOffline(true);
  await page.goto(pathToFileURL(html).href);
  await btn('Play').click();
  await page.locator('#mission[data-mode=intro]').waitFor();
  assert.equal(await trees(page.locator('canvas[data-forest]')), planted);
  await shot('published');
  assert.deepEqual(errors, []);
  console.log(planted, 'palms in a storm, in Play, in the mission preview and offline in the published mission');
} finally {
  await browser.close();
  await host.close();
  rmSync(work, { recursive: true, force: true });
}
