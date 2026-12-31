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
      cacheDir: process.env.FX_CACHE ?? 'node_modules/.vite-studio-fx',
      server: { ...local, hmr: false },
      logLevel: 'error',
    });
const work = mkdtempSync(join(tmpdir(), 'studio-fx-'));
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
    await field('Name').fill('Fire');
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

    const modal = page.locator('.fireDesigner');
    const action = (name) => act(modal.getByRole('button', { name, exact: true }));
    const open = async (edit = false) => {
      if (phone && !(await page.locator('#inspector.open').count())) await act('[data-for=inspector]');
      await act(btn(edit ? 'Edit campfire' : 'Effects designer'));
      await modal.locator('canvas[data-ready=true]').waitFor();
      await page.waitForTimeout(550);
    };
    const close = async () => {
      await modal.waitFor({ state: 'detached' });
      await ready();
    };
    const drag = async (name, dx, dy) => {
      const b = await modal.getByLabel(name, { exact: true }).boundingBox();
      const pos = { x: b.x + b.width / 2, y: b.y + b.height / 2 };
      await swipe([pos], [{ x: pos.x + dx, y: pos.y + dy }]);
    };
    await open();
    await shot('campfire');
    const starter = field('Starting effect');
    const ids = await starter.locator('option').evaluateAll((options) => options.map((o) => o.value));
    assert.equal(new Set(ids).size, 12);
    for (const [i, id] of ids.entries()) {
      const sky = ['night', 'day', 'rain'][i % 3];
      await starter.selectOption(id);
      await action(sky[0].toUpperCase() + sky.slice(1));
      await modal.locator('canvas[data-preset="' + id + '"][data-sky="' + sky + '"]').waitFor();
      await page.waitForTimeout(230);
      if (i) await shot(id);
      for (const emitter of await field('Emitter')
        .locator('option')
        .evaluateAll((options) => options.map((o) => o.value))) {
        await field('Emitter').selectOption(emitter);
        const value = await modal.locator('[data-size]').innerText();
        await action('Roll dice');
        await action('Undo');
        assert.equal(await modal.locator('[data-size]').innerText(), value);
      }
    }
    await action('Undo');
    assert.equal(await starter.inputValue(), ids.at(-2));
    await starter.selectOption('campfire');
    await action('Night');
    await modal.locator('canvas[data-preset=campfire][data-sky=night]').waitFor();
    const size = modal.locator('[data-size]'),
      time = modal.locator('[data-time]');
    for (const name of ['Size','Color']) {
      const keys = modal.locator('[data-track=' + name.toLowerCase() + '] [data-knob]');
      const n = await keys.count();
      await action('+ ' + name);
      assert.equal(await keys.count(), n+1);
      await action('− ' + name);
      assert.equal(await keys.count(), n);
      await action('Undo');
      assert.equal(await keys.count(), n+1);
      await action('Undo');
      assert.equal(await keys.count(), n);
    }
    await field('Emitter').selectOption('0');
    const before = await size.innerText();
    await drag('Size key 2', 32, -18);
    const edited = await size.innerText();
    assert.notEqual(edited, before);
    await action('Undo');
    assert.equal(await size.innerText(), before);
    await drag('Size key 2', 32, -18);
    await drag('Color stop 2', 45, 0);
    const changed = await time.innerText();
    assert.notEqual(changed, '28%');
    await field('Selected color').fill('#21e8c9');
    await field('Selected color').dispatchEvent('change');
    const wind = modal.locator('.fxSwitches button', { hasText: 'wind' });
    await act(wind);
    assert.equal(await wind.getAttribute('aria-pressed'), 'false');
    const revised = await size.innerText();
    await action('Roll dice');
    assert.notEqual(await size.innerText(), revised);
    await action('Undo');
    assert.equal(await size.innerText(), revised);
    await shot('edited');
    await download(modal.locator('[data-save]'), 'campfire.json');
    const file = JSON.parse(readFileSync(join(work, 'campfire.json'), 'utf8'));
    assert.equal(file.format, 'fresnel-effect');
    assert.equal(file.emitters[0].behaviors[2].enabled, false);
    const rgb = file.emitters[0].color.stops[1].rgb;
    assert.ok(rgb[1] > rgb[0]);
    await action('Roll dice');
    await modal.locator('[type=file]').setInputFiles(join(work, 'campfire.json'));
    await modal.getByText('Opened Campfire.').waitFor();
    assert.equal(await size.innerText(), revised);
    await action('Attach & save');
    await close();
    await page.reload();
    await ready();
    if (phone) await act('[data-for=tree]');
    await act(page.locator('#tree [data-node]', { hasText: 'Box' }).first());
    await open(true);
    assert.equal(await size.innerText(), revised);
    assert.equal(await time.innerText(), changed);
    assert.equal(await wind.getAttribute('aria-pressed'), 'false');
    await action('Cancel');
    await close();
    await act('#play');
    await page.locator('#canvas[data-campfires="1"]').waitFor();
    await page.waitForTimeout(1800);
    await shot('play');
    await act('#play');
    await page.locator('#canvas[data-campfires]').waitFor({ state: 'detached' });
    await ready();
    assert.deepEqual(errors, []);
    console.log(device, 'campfire drag, dice, undo, file, attach, reopen and Play passed');
    await act('#new');
    await choice('Trail valley');
    await act(btn('Create'));
    await ready();
    const marker = async () => {
      if (phone && !(await page.locator('#tree.open').count())) await act('[data-for=tree]');
      await page.fill('#search', 'Marker post');
      await act(btn('Marker post'));
      await inspect();
    };
    const inspect = async () => {
      if (phone && !(await page.locator('#inspector.open').count())) await act('[data-for=inspector]');
    };
    const set = async (title, value) => {
      const input = field(title);
      await input.fill(value);
      await input.press('Enter');
      await ready();
      assert.equal(await input.inputValue(), value);
    };
    await marker();
    await set('Position X', '0');
    await set('Position Y', '0.85');
    await open();
    await starter.selectOption('grinder_sparks');
    await modal.locator('canvas[data-preset=grinder_sparks]').waitFor();
    await action('Attach & save');
    await close();
    await inspect();
    const mode = field('Start effect');
    await mode.selectOption('near');
    await ready();
    await set('Radius (m)', '2.5');
    await page.reload();
    await ready();
    await marker();
    assert.equal(await mode.inputValue(), 'near');
    assert.equal(await field('Radius (m)').inputValue(), '2.5');
    const count = (n) => page.locator('#canvas[data-effects="' + n + '"]').waitFor();
    const begin = async () => {
      await act('#play');
      await page.locator('#telemetry', { hasText: '9 tiles' }).waitFor({ state: 'attached' });
      await count(0);
      await page.locator('#canvas').focus();
    };
    const walk = async (key, n) => {
      await page.keyboard.down(key);
      try {
        await count(n);
      } finally {
        await page.keyboard.up(key);
      }
    };
    await begin();
    await walk('w', 1);
    await page.waitForTimeout(500);
    await shot('near');
    await walk('s', 0);
    await act('#play');
    await ready();
    await inspect();
    await mode.selectOption('hit');
    await ready();
    await set('Duration (s)', '1.5');
    await mode.scrollIntoViewIfNeeded();
    await shot('trigger');
    await begin();
    const b = await page.locator('#canvas').boundingBox();
    const x = b.x + b.width * 0.5,
      y = b.y + b.height * 0.63;
    const hit = async () => {
      if (phone) await page.touchscreen.tap(x, y);
      else await page.mouse.click(x, y);
    };
    await hit();
    await count(1);
    await page.waitForTimeout(460);
    await shot('impact');
    await count(0);
    await page.locator('#canvas').focus();
    await walk('w', 1);
    await count(0);
    await act('#play');
    await ready();
    await inspect();
    await act(btn('Edit grinder sparks'));
    await modal.locator('canvas[data-preset=grinder_sparks]').waitFor();
    await action('Remove');
    await close();
    assert.equal(await mode.count(), 0);
    assert.deepEqual(errors, []);
    console.log(device, '12 starters, weather, world radius, hit, collision, expiry and removal passed');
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
