import assert from 'node:assert/strict';
import { readFileSync, mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { pathToFileURL } from 'node:url';
import { createServer, preview } from 'vite';
import { launchGpuBrowser } from './headless-gpu.mjs';

const prod = process.argv.includes('--preview');
const local = { host: '127.0.0.1', port: 0 };
const host = prod
  ? await preview({ preview: local })
  : await createServer({
      cacheDir: process.env.MATERIALS_CACHE ?? 'node_modules/.vite-finishes',
      server: { ...local, hmr: false },
      logLevel: 'error',
    });
const work = mkdtempSync(join(tmpdir(), 'finishes-'));
const shots = process.env.ROADMAP_SHOTS;
if (shots) mkdirSync(shots, { recursive: true });
let browser;
async function visit(phone) {
  const device = phone ? 'phone' : 'desktop';
  const context = await browser.newContext({
    hasTouch: phone,
    isMobile: phone,
    viewport: phone ? { width: 390, height: 844 } : { width: 1280, height: 820 },
  });
  const page = await context.newPage();
  page.setDefaultTimeout(45000);
  if (process.argv.includes('--webgl'))
    await page.addInitScript(() => Object.defineProperty(navigator, 'gpu', { value: undefined }));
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
  /** One finger, or several, from one place to another in steps. */
  const swipe = async (from, to, steps = 8) => {
    if (!phone) {
      await page.mouse.move(from[0].x, from[0].y);
      await page.mouse.down();
      await page.mouse.move(to[0].x, to[0].y, { steps });
      await page.mouse.up();
      return;
    }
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
    await field('Name').fill('Finishes');
    await page.getByRole('combobox', { name: 'Template', exact: true }).selectOption('');
    await act(btn('Create'));
    await act(btn('Edit in Studio'));
    await ready();
    await act('#new');
    const choice = (text) => act(page.locator('dialog button', { hasText: text }));
    await choice('Blank scene');
    await act(btn('Create'));
    await ready();
    if (phone) await act('[data-for=tree]');
    await act('#add');
    await choice('Box');
    await page.locator('#tree [data-node]').first().waitFor({ state: 'attached' });
    await ready();
    const open = async () => {
      if (phone && !(await page.locator('#inspector.open').count())) await act('[data-for=inspector]');
      await act(btn('Material shelf'));
      await page.locator('.finishes[open]').waitFor();
    };
    const closed = async () => {
      await page.locator('.finishes').waitFor({ state: 'detached' });
      await ready();
    };
    await open();
    console.log('shelf open');
    const tiles = page.locator('.samples [data-recipe]');
    assert.equal(await tiles.count(), 44);
    await field('Apply to').selectOption('0:4');
    await field('Family').selectOption('stone');
    await act(page.locator('[data-recipe=marble]'));
    await field('Wetness').evaluate((i) => {
      i.value = 68;
      i.dispatchEvent(new Event('input'));
    });
    await field('Preset name').fill('Rain marble');
    await page.evaluate(async () => {
      const img = new Image();
      img.src = getComputedStyle(document.querySelector('.samples i')).backgroundImage.slice(5, -2);
      await img.decode();
      if (img.naturalWidth !== 800 || img.naturalHeight !== 600) throw Error('Missing thumbnails');
    });
    assert.equal(
      await tiles.evaluateAll((bs) => new Set(bs.map((b) => b.querySelector('i').style.backgroundPosition)).size),
      44,
    );
    // Check the actual WebGPU/WebGL output, since a failed subsurface shader can silently draw black.
    const { PNG } = (await import('node:module')).createRequire(import.meta.url)(
      'playwright-core/lib/utilsBundle',
    );
    const frame = PNG.sync.read(await page.screenshot());
    const region = await page.locator('#canvas').boundingBox();
    const pixel =
      4 * (Math.floor(region.y + region.height / 2) * frame.width + Math.floor(region.x + region.width * 0.43));
    assert.ok(frame.data[pixel] > 90 && frame.data[pixel + 1] > 75, 'Marble is dark');
    await shot('shelf');
    await act(btn('Save & apply'));
    await closed();
    await act('#undo');
    await ready();
    await open();
    assert.equal(await tiles.count(), 44);
    await act(btn('Cancel'));
    await closed();
    await act('#redo');
    await ready();
    await page.reload();
    await ready();
    if (phone) await act('[data-for=tree]');
    await act(page.locator('#tree [data-node]', { hasText: 'Box' }).first());
    await open();
    await field('Apply to').selectOption('0:4');
    assert.equal(await field('Wetness').inputValue(), '68');
    await field('Family').selectOption('saved');
    await act(btn('Rain marble'));
    await act(btn('Cancel'));
    await closed();
    await open();
    await field('Apply to').selectOption('pick');
    await field('Family').selectOption('stone');
    const a = await page.locator('[data-recipe=brick]').boundingBox(),
      c = await page.locator('#canvas').boundingBox();
    await swipe([{ x: a.x + a.width / 2, y: a.y + 35 }], [{ x: c.x + c.width / 2, y: c.y + c.height / 2 }]);
    await closed();
    await shot('drop');
    await open();
    await field('Apply to').selectOption('0:4');
    assert.equal(await page.locator('.recipe b').textContent(), 'Red Brick Bond');
    await act(btn('Cancel'));
    await closed();
    await act('#project');
    await act(btn('Publish game'));
    await act(page.locator('dialog button', { hasText: 'Single file' }));
    await download('dialog button.primary', 'game.html');
    const out = join(work, 'game.html');
    assert.ok(readFileSync(out).length > 100000);
    await context.setOffline(true);
    await page.goto(pathToFileURL(out).href);
    await act('#start');
    await page.locator('canvas').first().waitFor();
    await page.waitForTimeout(1500);
    const offline = PNG.sync.read(await page.screenshot());
    let red = 0;
    for (let i = 0; i < offline.data.length; i += 4)
      if (offline.data[i] > 75 && offline.data[i] > offline.data[i + 1] * 1.5) red++;
    assert.ok(red > 2000, 'No red brick in the offline game');
    await shot('offline');
    assert.deepEqual(errors, []);
    console.log(device, '44 pictures, preset, undo/redo, reload, drag and offline game OK');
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
