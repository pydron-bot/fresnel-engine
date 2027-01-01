// No locator.click(), .focus() or pointer navigation. All travel and edits use real keys.
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { createServer, preview } from 'vite';
import { launchGpuBrowser } from './headless-gpu.mjs';

const start = Date.now(),
  out = process.env.ROADMAP_SHOTS;
if (out) mkdirSync(out, { recursive: true });
const prod = process.argv.includes('--preview');
const local = { host: '127.0.0.1', port: 0 };
const host = prod
  ? await preview({ preview: local })
  : await createServer({ server: { ...local, hmr: false }, cacheDir: 'node_modules/.vite-keys', logLevel: 'error' });
if (!prod) await host.listen();
const browser = await launchGpuBrowser();
const page = await browser.newPage({ viewport: { width: 1280, height: 800 }, reducedMotion: 'reduce' });
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
page.on('response', (r) => {
  if (r.status() >= 400) errors.push(r.url());
});
page.on('console', (m) => {
  if (m.type() === 'error' || /device lost/i.test(m.text())) errors.push(m.text().slice(0, 200));
});
page.on('dialog', (d) => d.accept());
page.setDefaultTimeout(60000);
const step = (label) => console.log(label, Math.round((Date.now() - start) / 100) / 10 + 's');
const press = (key) => page.keyboard.press(key);
const shot = async (label) => {
  if (out) await page.screenshot({ path: join(out, label + '.jpg'), quality: 90 });
};
const btn = (name) => page.getByRole('button', { name, exact: true });
const node = (target) => (typeof target === 'string' ? page.locator(target) : target);
async function travel(target, key = 'Tab', limit = 65) {
  const loc = node(target);
  await loc.waitFor();
  for (let i = 0; i <= limit; i++) {
    if (await loc.evaluate((el) => el === document.activeElement)) {
      const visibility = await loc.evaluate((el) => {
        const b = el.getBoundingClientRect(),
          css = getComputedStyle(el);
        const hit = document.elementFromPoint(b.left + b.width / 2, b.top + b.height / 2);
        return {
          covered: !el.contains(hit),
          outline: parseFloat(css.outlineWidth),
          name: el.id || el.getAttribute('aria-label') || el.textContent.slice(0, 40),
        };
      });
      assert(!visibility.covered && visibility.outline >= 2, JSON.stringify(visibility));
      return;
    }
    await press(key);
  }
  throw Error('Tab could not reach ' + loc);
}
const act = async (t) => {
  await travel(t);
  await press('Enter');
};
const option = (name) =>
  page.locator('dialog[open] .choices button').filter({ has: page.getByText(name, { exact: true }) });
async function menu(name) {
  await act('#new');
  await act(option(name));
}
const saved = () =>
  page.waitForFunction(
    () => document.querySelector('#saved')?.textContent === '✓ Saved' && !document.body.hasAttribute('aria-busy'),
  );
const returned = async (selector) => {
  await page.waitForFunction(
    (s) => !document.querySelector('dialog[open]') && document.activeElement?.matches(s),
    selector,
    { timeout: 6000 },
  );
};
async function audit(scope) {
  const issues = await page.locator(scope).evaluate((root) =>
    [...root.querySelectorAll('button,a[href],input,select,textarea')].flatMap((el) => {
      if (!el.getClientRects().length || el.closest('[hidden],[inert]')) return [];
      const title =
        el.getAttribute('aria-label') ||
        el.getAttribute('aria-labelledby') ||
        el.title ||
        el.labels?.[0]?.textContent ||
        (el.matches('button,a') ? el.innerText : '') ||
        el.querySelector('img')?.alt;
      return !title || !/[\p{L}\p{N}]/u.test(title) ? [el.outerHTML.slice(0, 105)] : [];
    }),
  );
  assert.deepEqual(issues, []);
}
try {
  await page.goto(host.resolvedUrls.local[0] + 'studio/home.html');
  await act('#project-new');
  await page.locator('dialog[open] input').waitFor();
  await press('Escape');
  await returned('#project-new');
  await press('Enter');
  await travel('dialog[open] input');
  await press('Control+a');
  await page.keyboard.type('Key walk');
  await act(btn('Create'));
  await act(btn('Edit in Studio'));
  await saved();
  step('Project by keyboard');
  await act('#new');
  await press('Escape');
  await returned('#new');
  await menu('Blank scene');
  await act(btn('Create'));
  await saved();
  await act('#add');
  await act(option('Pine'));
  await page.locator('#rows [aria-pressed=true]').waitFor();
  await saved();
  await press('Control+f');
  await page.keyboard.type('pine');
  await travel('#rows [aria-pressed=true]');
  await shot('hierarchy');
  await travel('#canvas');
  const undoTitle = () => page.locator('#undo').getAttribute('title');
  const previous = await undoTitle();
  await press('Shift+ArrowRight');
  await saved();
  assert.equal(await undoTitle(), previous, 'orbit does not edit the selection');
  await press('ArrowRight');
  await saved();
  assert.equal(await undoTitle(), 'Move selection', 'plain arrows still nudge an object');
  await press('=');
  await press('F6');
  assert(await page.evaluate(() => !!document.activeElement.closest('#inspector')));
  await audit('body');
  step('Hierarchy, view and inspector');
  await page.setViewportSize({ width: 640, height: 400 }); // desktop at 200% browser zoom
  await act('[data-for=tree]');
  await travel('#search');
  await press('Escape');
  await returned('[data-for=tree]');
  await act('#new');
  await travel(option('Motion graph'));
  await shot('zoom');
  await press('Escape');
  await returned('#new');
  step('Drawer and zoom');
  await page.setViewportSize({ width: 390, height: 844 });
  for (const name of ['Building', 'Animal', 'Tree', 'Vehicle']) {
    await menu(name + ' designer');
    const scope = 'dialog[aria-label="' + name + ' designer"]';
    await page
      .locator(scope + ':not([inert]):not([aria-busy=true]) canvas')
      .first()
      .waitFor();
    await travel(scope + ' canvas[tabindex]');
    await press('ArrowRight');
    await press('Shift+ArrowUp');
    await press('-');
    if (name === 'Animal') assert.equal(await page.locator(scope + ' [data-pause]').textContent(), 'Play');
    if (name === 'Tree') assert.equal(await page.locator(scope + ' [data-wind]').inputValue(), '0');
    await audit(scope);
    if (name === 'Vehicle') {
      // A stale camera could draw over the shared canvas one frame after orbit.
      await page.evaluate(
        () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve(true)))),
      );
      const b = await page.locator(scope + ' canvas[tabindex]').boundingBox();
      const clip = { x: b.x + b.width / 2 - 45, y: b.y + b.height / 2 - 25, width: 90, height: 50 };
      const colors = await page.evaluate(
        async (data) => {
          const image = await createImageBitmap(await (await fetch('data:image/png;base64,' + data)).blob());
          const ctx = new OffscreenCanvas(image.width, image.height).getContext('2d');
          ctx.drawImage(image, 0, 0);
          return new Set(new Uint32Array(ctx.getImageData(0, 0, 90, 50).data.buffer)).size;
        },
        (await page.screenshot({ clip })).toString('base64'),
      );
      assert(colors > 10, 'Vehicle preview centre was empty after changing designers');
    }
    await shot(name);
    await press('Escape');
    await returned('#new');
    step(name + ' keyboard preview');
  }
  await menu('Logic graph');
  await act(btn('Create'));
  await travel('.logicName');
  await press('ArrowRight');
  assert.equal(await page.locator('[data-node=start]').evaluate((n) => n.style.left), '40px');
  await press('Escape');
  await act(btn('Discard'));
  await returned('#new');
  await audit('body');
  assert.deepEqual(errors, []);
  step('Logic and return');
  for (const [title, target] of [
    ['Motion graph', '.motionDesk canvas[tabindex]'],
    ['TypeScript behavior', 'textarea[aria-label="TypeScript source"]'],
  ]) {
    await menu(title);
    await act(btn('Create'));
    await travel(target);
    await audit('dialog[open]');
    await press('Escape');
    await returned('#new');
    step(title);
  }
  await page.setViewportSize({ width: 1280, height: 800 });
  await travel('#canvas');
  await press('F6');
  await act(btn('Effects designer'));
  await travel('[data-pause]');
  assert.equal(await page.locator('[data-pause]').innerText(), 'Play');
  await press('Enter');
  await press('Enter');
  await audit('.fireDesigner');
  await press('Escape');
  await page.locator('.fireDesigner').waitFor({ state: 'detached' });
  await act(btn('Material shelf'));
  await act(btn('Layers'));
  await act(btn('Add layer'));
  await travel('[aria-label="Mask 1"]');
  await press('p');
  const paint = page.getByLabel('Paint layer mask');
  await travel(paint);
  await press('ArrowRight');
  await press('Space');
  assert(await paint.evaluate((el) => el === document.activeElement));
  await shot('paint');
  await press('Escape');
  await page.locator('.finishes').waitFor({ state: 'detached' });
  step('Effects and materials');
  assert.deepEqual(errors, []);
} catch (err) {
  console.error(errors, await page.evaluate(() => document.activeElement?.outerHTML.slice(0, 220)));
  await shot('failed');
  throw err;
} finally {
  await browser.close();
  if (prod) host.httpServer.close();
  else await host.close();
}
