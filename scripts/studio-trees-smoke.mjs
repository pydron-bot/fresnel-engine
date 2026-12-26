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
      cacheDir: 'node_modules/.vite-trees',
      server: { ...local, hmr: false },
      logLevel: 'error',
    });
const work = mkdtempSync(join(tmpdir(), 'trees-'));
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
  page.on('pageerror', (e) => errors.push(e.message));
  const act = (b) => (typeof b === 'string' ? page.locator(b) : b)[phone ? 'tap' : 'click']();
  const btn = (name) => page.getByRole('button', { name, exact: true });
  const field = (name) => page.getByLabel(name, { exact: true });
  const ready = () =>
    page.waitForFunction(
      () => document.getElementById('saved')?.textContent === '✓ Saved' && !document.body.hasAttribute('aria-busy'),
    );
  const shot = async (label) => {
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), page.viewportSize().width);
    if (shots) await page.screenshot({ path: join(shots, device + '-' + label + '.png') });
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
    await field('Template').selectOption('');
    await act(btn('Create'));
    await act(btn('Edit in Studio'));
    await ready();
    await act('#new');
    const choice = (text) => act(page.locator('dialog button', { hasText: text }));
    const rows = page.locator('#tree [data-node]');
    await choice('Three trees');
    await rows.nth(2).waitFor({ state: 'attached' });
    await ready();
    assert.equal(await rows.count(), 3);
    await shot('grove');
    const shelf = async (name) => {
      if (phone) await act('[data-for=assets]');
      await act(page.locator('#files').getByRole('button', { name, exact: true }));
    };
    await shelf('Summer oak');
    await act(btn('Edit tree'));
    const panel = page.locator('.treeShop');
    await panel.waitFor();
    await panel.locator('button[data-save]:enabled').waitFor();
    const height = field('Height');
    assert.equal(await height.inputValue(), '9');
    await height.fill('7');
    await act('.treeShop [data-undo]');
    assert.equal(await height.inputValue(), '9');
    await act('.treeShop [data-redo]');
    assert.equal(await height.inputValue(), '7');
    await act(btn('Roll seed'));
    assert.notEqual(await field('Seed').inputValue(), '89');
    // Use the same roll on each screen to make the guide reproducible.
    const seed = '303';
    await field('Seed').fill(seed);
    await field('Seed').blur();
    await act(btn('Middle'));
    await act(btn('Far'));
    await act(btn('Near'));
    await field('Season').selectOption({ label: 'Autumn' });
    await field('Wind').fill('1.5');
    await field('Sun angle').fill('120');
    await panel.locator('.settings').evaluate((el) => (el.scrollTop = 0));
    await panel.locator('button[data-save]:enabled').waitFor();
    await shot('editor');
    await act(btn('Save tree'));
    await ready();
    await act(btn('Edit tree'));
    assert.equal(await field('Seed').inputValue(), seed);
    await act(panel.getByRole('button', { name: 'Close', exact: true }));
    await ready();
    if (phone) await act('[data-for=inspector]');
    await act('#new');
    await choice('Tree designer');
    await field('Preset').selectOption('bush_1');
    await field('Tree name').fill('Wild mint');
    await act(btn('Save tree'));
    await ready();
    await act(btn('Place in scene'));
    await rows.nth(3).waitFor({ state: 'attached' });
    await ready();
    assert.equal(await rows.count(), 4);
    if (phone && (await page.locator('#inspector').isVisible())) await act('[data-for=inspector]');
    await act('#surface');
    await act(btn('Drop'));
    await ready();
    await act('#surface');
    await shelf('Wild mint');
    await act(btn('Paint forest'));
    await act(btn('Solid trunks'));
    assert.equal(await btn('Solid ✓').getAttribute('aria-pressed'),'true');
    const rect = await page.locator('#canvas').boundingBox();
    const xy = (v) => ({ x: rect.x + rect.width * v, y: rect.y + rect.height * 0.51 });
    if (phone) {
      const cdp = await context.newCDPSession(page);
      const send = (type, touchPoints) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints });
      await send('touchStart', [xy(0.14)]);
      for (const v of [0.34, 0.54, 0.74, 0.86]) await send('touchMove', [xy(v)]);
      await send('touchEnd', []);
      await cdp.detach();
    } else {
      const a = xy(0.14),
        b = xy(0.86);
      await page.mouse.move(a.x, a.y);
      await page.mouse.down();
      await page.mouse.move(b.x, b.y, { steps: 7 });
      await page.mouse.up();
    }
    await ready();
    const total = await rows.count();
    assert.ok(total >= 6, 'Only ' + total + ' plants');
    await shot('paint');
    await act(btn('Finish painting'));
    await act('#undo');
    await rows.nth(4).waitFor({ state: 'detached' });
    await ready();
    assert.equal(await rows.count(), 4);
    await act('#redo');
    await rows.nth(4).waitFor({ state: 'attached' });
    await ready();
    assert.equal(await rows.count(), total);
    await page.reload();
    await ready();
    assert.equal(await rows.count(), total);
    await act('#play');
    await page.locator('#pad').waitFor();
    assert.equal(Number(await page.locator('#canvas').getAttribute('data-forest')),total);
    const forward = await btn('Forward').boundingBox();
    const cdp = await context.newCDPSession(page);
    if (phone)
      await cdp.send('Input.dispatchTouchEvent', {
        type: 'touchStart',
        touchPoints: [{ x: forward.x + 15, y: forward.y + 15 }],
      });
    else await page.keyboard.down('w');
    try {
      await page.waitForFunction(
        () => Number(document.getElementById('telemetry')?.textContent.split(' / ')[1]) < 4,
      );
    } finally {
      if (phone) await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
      else await page.keyboard.up('w');
      await cdp.detach();
    }
    await shot('play');
    await act('#play');
    await ready();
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
    await page.locator('canvas[data-forest]').waitFor();
    assert.equal(Number(await page.locator('canvas[data-forest]').getAttribute('data-forest')),total);
    await page.evaluate(
      () => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(() => done()))),
    );
    const { data } = PNG.sync.read(await page.screenshot());
    let foliage = 0;
    for (let i = 0; i < data.length; i += 4)
      if (data[i + 1] > data[i] * 1.25 && data[i + 1] > data[i + 2] * 1.35) foliage++;
    assert.ok(foliage > data.length / 400, 'No green canopy in the offline game');
    await shot('published');
    assert.deepEqual(errors, []);
    console.log(device, total, 'trees, Studio and CLI agree', bytes.length, 'bytes');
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
