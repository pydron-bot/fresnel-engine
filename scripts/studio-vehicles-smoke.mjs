import assert from 'node:assert/strict';
import { readFileSync, mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { createServer, preview } from 'vite';
import { launchGpuBrowser } from './headless-gpu.mjs';

const prod = process.argv.includes('--preview');
const local = { host: '127.0.0.1', port: 0 };
const host = prod
  ? await preview({ preview: local })
  : await createServer({
      cacheDir: process.env.VEHICLES_CACHE ?? 'node_modules/.vite-vehicles',
      server: { ...local, hmr: false },
      logLevel: 'error',
    });
const work = mkdtempSync(join(tmpdir(), 'vehicles-'));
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
  const backend = process.argv.includes('--webgl') ? 'webgl' : 'webgpu';
  await page.addInitScript((backend) => {
    if (location.pathname.startsWith('/studio/')) {
      const url = new URL(location.href);
      url.searchParams.set('backend', backend);
      history.replaceState(history.state, '', url);
    }
  }, backend);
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
    await field('Name').fill('Road test');
    await page.getByRole('combobox', { name: 'Template', exact: true }).selectOption('');
    await act(btn('Create'));
    await act(btn('Edit in Studio'));
    await ready();
    const panel = page.locator('.vehicleStudio');
    const action = (name) => act(panel.getByRole('button', { name, exact: true }));
    const slot = (k) => panel.locator('.sliders [type=range][aria-label="' + k + '"]');
    const rendered = () => panel.getByText(/triangles/).waitFor();
    await act('#new');
    await act(page.locator('dialog button', { hasText: 'Vehicle designer' }));
    await rendered();
    assert.equal(await panel.evaluate((x) => x.scrollWidth <= x.clientWidth), true);
    await shot('start');
    for (const [axis, k] of [
      ['length', 'Length'],
      ['height', 'Height'],
      ['wheelRadius', 'Wheel radius'],
    ]) {
      const before = await slot(k).inputValue();
      const b = await panel.locator('[data-handle="' + axis + '"]').boundingBox();
      const x = b.x + b.width / 2,
        y = b.y + b.height / 2;
      const to = axis === 'length' ? { x: x + 26, y } : { x, y: y - 30 };
      if (phone) await swipe([{ x, y }], [to]);
      else {
        await page.mouse.move(x, y);
        await page.mouse.down();
        await page.mouse.move(to.x, to.y, { steps: 6 });
        await page.mouse.up();
      }
      assert.notEqual(await slot(k).inputValue(), before, k);
      await action('Undo');
      assert.equal(await slot(k).inputValue(), before);
    }
    await action('Dune');
    await panel.getByLabel('Keep Length').check();
    const length = await slot('Length').inputValue();
    await action('Roll dice');
    assert.equal(await slot('Length').inputValue(), length);
    await panel.getByLabel('Detail').selectOption('close');
    await page.waitForFunction(() =>
      document.querySelector('.vehicleStudio [role=status]').textContent.match(/^[4-8]\d,/),
    );
    await shot('close');
    await action('Test drive');
    const gas = await panel.locator('[value=gas]').boundingBox();
    if (phone) {
      const c = await context.newCDPSession(page);
      await c.send('Input.dispatchTouchEvent', {
        type: 'touchStart',
        touchPoints: [{ x: gas.x + 28, y: gas.y + 25 }],
      });
      await panel.locator('output').filter({ hasText: /[1-9]/ }).waitFor();
      await c.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
      await c.detach();
    } else {
      await page.keyboard.down('w');
      await panel.locator('output').filter({ hasText: /[1-9]/ }).waitFor();
      await page.keyboard.up('w');
    }
    if (!prod) {
      const actual = await page.evaluate(async () =>
        (await (await import('/studio/designerRenderer.ts')).studio()).backend.isWebGPUBackend ? 'webgpu' : 'webgl',
      );
      assert.equal(actual, backend);
    }
    await shot('drive');
    await action('Side view');
    await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));
    await shot('wheels');
    await action('Chase view');
    await action('End drive');
    await download(panel.locator('[data-download]'), 'trial.glb');
    const file = readFileSync(join(work, 'trial.glb'));
    const doc = JSON.parse(file.subarray(20, 20 + file.readUInt32LE(12)).toString());
    assert.deepEqual(doc.asset.extras.fresnelVehicle.levels, ['close', 'near', 'far']);
    await action('Plum');
    const open = page.waitForEvent('filechooser');
    await action('Open GLB');
    await (await open).setFiles(join(work, 'trial.glb'));
    await page.waitForFunction(
      () => document.querySelector('.vehicleStudio [aria-label=Kind]').value === 'pickup',
    );
    await panel.locator('[type=text]').fill('Copper trail');
    await action('Save vehicle');
    await panel.waitFor({ state: 'detached' });
    await ready();
    if (phone) await act('[data-for=assets]');
    await act(page.locator('#files button').filter({ hasText: 'Copper trail' }).first());
    await act(btn('Edit vehicle'));
    await rendered();
    assert.equal(await slot('Length').inputValue(), length);
    assert.equal(await panel.getByLabel('Kind').inputValue(), 'pickup');
    await action('Close');
    assert.deepEqual(errors, []);
    console.log(device, 'three handles, locks, drive, three levels, reopen ok');
  } catch (e) {
    console.log(errors);
    await shot('error');
    throw e;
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
