import { createRequire } from 'node:module';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync, mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { pathToFileURL } from 'node:url';
import { createServer, preview } from 'vite';
import { launchGpuBrowser } from './headless-gpu.mjs';

const { PNG } = createRequire(import.meta.url)('playwright-core/lib/utilsBundle');
const prod = process.argv.includes('--preview');
const local = { host: '127.0.0.1', port: 0 };
const host = prod
  ? await preview({ preview: local })
  : await createServer({
      cacheDir: process.env.BUILDINGS_CACHE ?? 'node_modules/.vite-buildings',
      server: { ...local, hmr: false },
      logLevel: 'error',
    });
const work = mkdtempSync(join(tmpdir(), 'buildings-'));
const shots = process.env.ROADMAP_SHOTS;
if (shots) mkdirSync(shots, { recursive: true });
let browser;
async function visit(phone) {
  const device = phone ? 'phone' : 'desktop';
  const context = await browser.newContext({
    hasTouch: phone,
    isMobile: phone,
    viewport: phone ? { width: 360, height: 740 } : { width: 1280, height: 820 },
  });
  const page = await context.newPage();
  page.setDefaultTimeout(45000);
  const errors = [];
  page.on('console', (m) => {
    if (m.type() === 'error') console.error(m.text().slice(0, 300));
  });
  page.on('requestfailed', (r) => console.log(r.url(), r.failure()));
  page.on('response', (r) => {
    if (r.status() >= 400) console.error(r.url(), r.status());
  });
  page.on('pageerror', (e) => errors.push(e.message));
  const act = (b) => (typeof b === 'string' ? page.locator(b) : b)[phone ? 'tap' : 'click']();
  const btn = (name) => page.getByRole('button', { name, exact: true });
  const field = (name) => page.getByLabel(name, { exact: true });
  const ready = () =>
    page.waitForFunction(
      () =>
        document.getElementById('saved')?.textContent === '✓ Saved' && !document.body.hasAttribute('aria-busy'),
    );
  const shot = async (label) => {
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), page.viewportSize().width);
    if (shots) await page.screenshot({ path: join(shots, device + '-' + label + '.png') });
  };
  const grown = () => page.locator('.buildShop:not([aria-busy])').waitFor();
  /** One finger, or several, from one place to another in steps. */
  const swipe = async (from, to, steps = 8) => {
    const cdp = await context.newCDPSession(page);
    const send = (type, touchPoints) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints });
    await send('touchStart', from);
    for (let s = 1; s <= steps; s++) {
      await send(
        'touchMove',
        from.map((a, i) => ({ x: a.x + ((to[i].x - a.x) * s) / steps, y: a.y + ((to[i].y - a.y) * s) / steps })),
      );
      await page.waitForTimeout(20);
    }
    await send('touchEnd', []);
    await cdp.detach();
  };
  const download = async (b, filename) => {
    const pending = page.waitForEvent('download');
    await act(b);
    await (await pending).saveAs(join(work, filename));
  };
  try {
    await page.goto(host.resolvedUrls.local[0] + 'studio/home.html');
    await act('#project-new');
    await field('Name').fill('Overlook');
    await page.getByRole('combobox', { name: 'Template', exact: true }).selectOption('');
    await act(btn('Create'));
    await act(btn('Edit in Studio'));
    await ready();
    await act('#new');
    const choice = (text) => act(page.locator('dialog button', { hasText: text }));
    const rows = page.locator('#tree [data-node]');
    await choice('Trail valley');
    await act(btn('Create'));
    await ready();
    await rows.first().waitFor({ state: 'attached' });
    await ready();
    const count = await rows.count();
    const houses = rows.filter({ hasText: 'Green house' });
    await act('#new');
    await choice('Building designer');
    const panel = page.locator('.buildShop');
    const action = (label) => act(panel.getByRole('button', { name: label, exact: true }));
    await grown();
    console.log(device, 'designer ready');
    await shot('start');
    for (const key of ['cottage', 'factory', 'garage', 'shop', 'brick', 'apartments', 'stone', 'tower', 'keys']) {
      await act('[data-kind="' + key + '"]');
      await grown();
      assert.equal(await btn('Save building').isEnabled(), true);
      if (['cottage', 'factory', 'tower'].includes(key)) await shot(key);
      if (key === 'tower') {
        for (const view of ['eye', 'car', 'roof', 'fit']) {
          await field('View').selectOption(view);
          await page.waitForFunction(
            (fit) => document.querySelector('.buildShop .handles').hidden === !fit,
            view === 'fit',
          );
          await page.evaluate(
            () => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))),
          );
          if (view !== 'fit') await shot('tower-' + view);
        }
      }
    }
    const width = field('Width');
    const start = await width.inputValue();
    await action('Lock width');
    await action('⚄ Vary design');
    assert.equal(await width.inputValue(), start);
    await action('Undo');
    assert.equal(await field('Seed').inputValue(), '17');
    const handle = await btn('Drag width').boundingBox();
    const from = { x: handle.x + 20, y: handle.y + 20 },
      to = { x: from.x - 60, y: from.y };
    if (phone) await swipe([from], [to], 4);
    else {
      await page.mouse.move(from.x, from.y);
      await page.mouse.down();
      await page.mouse.move(to.x, to.y, { steps: 4 });
      await page.mouse.up();
    }
    assert.notEqual(await width.inputValue(), start);
    await action('Undo');
    assert.equal(await width.inputValue(), start);
    await field('Building name').fill('Green house');
    await action('Save building');
    await panel.waitFor({ state: 'detached' });
    await ready();
    const shelf = async (name) => {
      if (phone) await act('[data-for=assets]');
      await act(page.locator('#files').getByRole('button', { name, exact: true }));
    };
    await act(btn('Place in scene'));
    await houses.first().waitFor({ state: 'attached' });
    await ready();
    assert.equal(await rows.count(), count + 2);
    assert.equal(await houses.count(), 1);
    await shelf('Green house');
    await act(btn('Place with seed'));
    await field('Seed').fill('93');
    await act(btn('Place'));
    await houses.nth(1).waitFor({ state: 'attached' });
    await ready();
    assert.equal(await rows.count(), count + 4);
    assert.equal(await houses.count(), 2);
    await shot('lots');
    await act('#undo');
    await houses.nth(1).waitFor({ state: 'detached' });
    await ready();
    assert.equal(await rows.count(), count + 2);
    await act('#redo');
    await houses.nth(1).waitFor({ state: 'attached' });
    await ready();
    await page.reload();
    await ready();
    assert.equal(await rows.count(), count + 4);
    assert.equal(await houses.count(), 2);
    for (const [name, seed] of [
      ['Green house', '17'],
      ['Green house · 93', '93'],
    ]) {
      await shelf(name);
      await act(btn('Edit building'));
      await grown();
      assert.equal(await field('Seed').inputValue(), seed);
      await action('Close');
      await ready();
      if (phone) await act('[data-for=inspector]');
    }
    await act('#project');
    await download(btn('Export'), device + '.zip');
    await act(btn('Publish game'));
    await act(page.locator('dialog button', { hasText: 'Single file' }));
    await download('dialog button.primary', device + '.html');
    const out = join(work, device + '-cli.html');
    execFileSync(process.execPath, [
      'dist/cli.mjs',
      'export',
      join(work, device + '.zip'),
      '--preset',
      'single',
      '--out',
      out,
    ]);
    const bytes = readFileSync(out);
    assert.ok(bytes.equals(readFileSync(join(work, device + '.html'))), 'Studio and CLI differ');

    assert.ok(bytes.length > 100000);
    await context.setOffline(true);
    await page.goto(pathToFileURL(out).href);
    await act('#start');
    await page.locator('canvas').first().waitFor();
    await page.waitForTimeout(1800);
    const { data } = PNG.sync.read(await page.screenshot());
    let green = 0;
    for (let i = 0; i < data.length; i += 4)
      if (data[i + 1] > data[i] * 1.18 && data[i + 2] > data[i] * 1.1 && data[i + 1] > 85) green++;
    assert.ok(green > data.length / 400, 'Missing teal house offline');
    await shot('published');
    assert.deepEqual(errors, []);
    console.log(device, 'Studio and CLI agree', bytes.length, 'bytes');
  } catch (error) {
    console.error(
      await page
        .locator('#console')
        .allTextContents()
        .catch(() => ''),
      errors,
      (await page.locator('body').innerText()).slice(-650),
    );
    await shot('failure');
    throw error;
  } finally {
    await context.close();
  }
}
try {
  if (!prod) await host.listen();
  browser = await launchGpuBrowser();
  for (const phone of [true, false]) await visit(phone);
} finally {
  await browser?.close();
  if (prod) host.httpServer.close();
  else await host.close();
  rmSync(work, { recursive: true, force: true });
}
