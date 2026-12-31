import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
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
  if (phone) await page.addInitScript(() => Object.defineProperty(navigator, 'gpu', { value: undefined }));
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
        document.getElementById('saved')?.textContent === '✓ Saved' &&
        !document.body.hasAttribute('aria-busy'),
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
        from.map((a, i) => ({
          x: a.x + ((to[i].x - a.x) * s) / steps,
          y: a.y + ((to[i].y - a.y) * s) / steps,
        })),
      );
      await page.waitForTimeout(20);
    }
    await send('touchEnd', []);
    await cdp.detach();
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
    const hit = (name) => act(page.locator('.finishes').getByRole('button', { name, exact: true }).first());
    await hit('Layers');
    await field('Layer example').selectOption('2');
    await hit('Remove');
    await hit('Undo');
    await hit('Add layer');
    await hit('Move layer 2 up');
    assert.equal(await field('Material 1').inputValue(), 'rust');
    await hit('Undo');
    assert.equal(await field('Material 1').inputValue(), 'snow');
    await hit('Redo');
    await hit('Hide');
    await hit('Show');
    await field('Mask 1').selectOption('paint');
    const canvas = page.locator('.stackLayer canvas');
    await canvas.scrollIntoViewIfNeeded();
    const before = await canvas.evaluate((c) => c.toDataURL());
    const rect = await canvas.boundingBox();
    await swipe([{ x: rect.x + 32, y: rect.y + 32 }], [{ x: rect.x + 120, y: rect.y + 135 }]);
    const painted = await canvas.evaluate((c) => c.toDataURL());
    assert.notEqual(painted, before);
    await shot('paint');
    await hit('Undo');
    assert.equal(await canvas.evaluate((c) => c.toDataURL()), before);
    await hit('Redo');
    await hit('Apply');
    await closed();
    console.log(device, 'applied');
    await page.reload();
    await ready();
    if (phone) await act('[data-for=tree]');
    await act(page.locator('#tree [data-node]').first());
    await open();
    await hit('Layers');
    assert.equal(await canvas.evaluate((c) => c.toDataURL()), painted);
    await hit('Add pictures');
    await hit('Brick wall');
    await page.waitForSelector('.setList img');
    await page.waitForFunction(() => !document.querySelector('.textureEditor[aria-busy]'));
    await hit('Use on layer 1');
    await page.locator('.stackLayer').first().getByText('Edit pictures').waitFor();
    await shot('layers');
    await hit('Bake visible layers');
    await page.getByText('Baked', { exact: true }).waitFor();
    await shot('baked');
    await hit('Undo');
    await canvas.waitFor();
    await hit('Redo');
    await hit('Apply');
    await closed();
    await open();
    await hit('Layers');
    await page.getByText('Baked', { exact: true }).waitFor();
    assert.deepEqual(errors, []);
    console.log(device, 'passed');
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
}
