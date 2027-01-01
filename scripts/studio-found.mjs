// Run against Studio, including a dropped model and a world decal outside scene.nodes.
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { createServer, preview } from 'vite';
import { launchGpuBrowser } from './headless-gpu.mjs';

const prod = process.argv.includes('--preview');
const local = { host: '127.0.0.1', port: 0 };
const host = prod
  ? await preview({ preview: local })
  : await createServer({ server: { ...local, hmr: false }, cacheDir: 'node_modules/.vite-found', logLevel: 'error' });
const out = process.env.ROADMAP_SHOTS;
if (out) mkdirSync(out, { recursive: true });
let browser;
async function run(phone) {
  const device = phone ? 'phone' : 'desktop';
  const context = await browser.newContext({
    isMobile: phone,
    hasTouch: phone,
    viewport: phone ? { width: 390, height: 844 } : { width: 1280, height: 800 },
  });
  const page = await context.newPage(),
    errors = [];
  page.setDefaultTimeout(45000);
  const webgl = process.argv.includes('--webgl');
  if (webgl)
    await page.addInitScript(() => {
      if (!location.pathname.endsWith('/studio/shell.html')) return;
      const url = new URL(location.href);
      url.searchParams.set('backend', 'webgl');
      history.replaceState(history.state, '', url);
    });
  page.on('response', (r) => {
    if (r.status() >= 400) errors.push(r.status() + ' ' + new URL(r.url()).pathname);
  });
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => {
    if (m.type() === 'error' || /device lost/i.test(m.text())) errors.push(m.text().slice(0, 150));
  });
  const shot = async (name) => {
    if (out) await page.screenshot({ path: join(out, device + '-' + name + '.jpg'), quality: 92 });
  };
  const act = async (t) => (typeof t === 'string' ? page.locator(t) : t)[phone ? 'tap' : 'click']();
  const btn = (name) => act(page.getByRole('button', { name, exact: true }));
  const panel = async (id) => {
    if (phone && !(await page.locator('#' + id).isVisible())) await act('[data-for=' + id + ']');
    await page.locator('#' + id).waitFor();
  };
  const ready = () =>
    page.waitForFunction(
      () => document.querySelector('#saved')?.textContent === '✓ Saved' && !document.body.hasAttribute('aria-busy'),
    );
  const choose = (name) => act(page.locator('dialog button', { hasText: name }));
  const selected = page.locator('#rows [aria-pressed=true]');
  async function see(label) {
    await selected.filter({ hasText: label }).waitFor({ state: 'attached' });
    await ready();
    if (phone) assert.equal(await page.locator('.panel.open').count(), 0);
    await panel('tree');
    await selected.waitFor();
    assert.match(await selected.innerText(), label);
    assert(
      await selected.evaluate((row) => {
        const b = row.getBoundingClientRect(),
          t = document.querySelector('#tree').getBoundingClientRect();
        return b.top >= t.top + 51 && b.bottom <= t.bottom + 1;
      }),
      'row covered or offscreen',
    );
    return selected.getAttribute('data-node');
  }
  async function add(label) {
    await panel('tree');
    await act('#add');
    await choose(label);
    await selected.filter({ hasText: label }).waitFor({ state: 'attached' });
    await ready();
  }
  const search = async (text) => {
    await panel('tree');
    await page.fill('#search', text);
  };
  try {
    await page.goto(host.resolvedUrls.local[0] + 'studio/home.html');
    await act('#project-new');
    await page.getByLabel('Name', { exact: true }).fill('Found');
    await page.locator('#project-template').selectOption('');
    await btn('Create');
    await btn('Edit in Studio');
    await ready();
    const actual = await page.locator('#backend').textContent();
    if (webgl || process.argv.includes('--webgpu')) assert.equal(actual, webgl ? 'WebGL 2' : 'WebGPU');
    console.log(page.viewportSize().width, actual);
    await act('#new');
    await choose('Blank scene');
    await btn('Create');
    await ready();
    await add('Car');
    await add('Light');
    const light = await see(/Light/);
    await search('light');
    assert.equal(await page.locator('#rows button').count(), 1);
    await search('Missing <bridge>');
    assert((await page.locator('#rows').innerText()).includes('Missing <bridge>'));
    await add('Pine');
    const pine = await see(/Pine/);
    await shot('found');
    await act('#undo');
    assert.equal(await see(/Light/), light);
    await act('#redo');
    assert.equal(await see(/Pine/), pine);
    await panel('inspector');
    await btn('Duplicate');
    const copy = await see(/Pine copy/);
    assert.notEqual(copy, pine);
    await panel('inspector');
    if (phone) {
      await btn('Copy selection');
      await btn('Paste copied objects');
    } else {
      await page.locator('#canvas').focus();
      await page.keyboard.press('Control+c');
      await page.keyboard.press('Control+v');
    }
    assert.notEqual(await see(/Pine copy copy/), copy);
    await act('#undo');
    assert.equal(await see(/Pine copy/), copy);
    console.log(device, 'filtered placement, undo, redo, duplicate, copy, paste');
    await act('#add');
    const picker = page.waitForEvent('filechooser');
    await choose('Import GLB here');
    await (await picker).setFiles('examples/public/studio-samples/park-bench.glb');
    await page.locator('#rows button', { hasText: 'park-bench' }).waitFor({ state: 'attached' });
    await ready();
    await shot('placed');
    await see(/park-bench/);
    await act('#undo');
    assert.equal(await see(/Pine copy/), copy);
    assert.equal(await page.locator('#files button', { hasText: 'park-bench' }).count(), 0);
    if (phone) await act('[data-for=tree]');
    console.log(device, 'GLB asset and placement undo together');
    await act('#new');
    await choose('Night watch');
    await page.locator('#rows button', { hasText: 'West watch' }).waitFor({ state: 'attached' });
    await ready();
    await search('person');
    await page.locator('#rows button', { hasText: 'West watch' }).waitFor();
    assert.equal(await page.locator('#rows button').count(), 2);
    if (phone) await act('[data-for=tree]');
    await act('#new');
    await choose('Trail valley');
    await btn('Create');
    await ready();
    await act('#decals');
    await btn('Choose decal picture');
    await btn('Chalk rocket');
    const box = await page.locator('#canvas').boundingBox();
    await (phone
      ? page.touchscreen.tap(box.x + box.width * 0.44, box.y + box.height * 0.43)
      : page.mouse.click(box.x + box.width * 0.44, box.y + box.height * 0.43));
    await page.waitForFunction(() => document.querySelector('canvas').dataset.decals === '1');
    await act(page.getByRole('region', { name: 'Decal brush' }).getByRole('button', { name: 'Done' }));
    await search('decal');
    await act(page.locator('#rows [data-decal]', { hasText: 'Chalk rocket' }));
    await page.getByRole('region', { name: 'Decal brush' }).waitFor();
    await page.waitForFunction(() => document.querySelector('canvas').dataset.decals === '1');
    await page.getByRole('region', { name: 'Decal brush' }).getByRole('button', { name: 'Edit' }).waitFor();
    assert.equal(
      await page.locator('#canvas').evaluate((canvas) => {
        const b = canvas.getBoundingClientRect();
        return document.elementFromPoint(b.x + b.width / 2, b.y + b.height / 2) === canvas;
      }),
      true,
    );
    await shot('decal');
    assert.deepEqual(errors, []);
    console.log(device, 'person and decal searches');
  } catch (e) {
    console.error(device, errors, (await page.locator('body').innerText()).slice(0, 650));
    await shot('failed');
    throw e;
  } finally {
    await context.close();
  }
}
try {
  if (!prod) await host.listen();
  browser = await launchGpuBrowser();
  await run(true);
  await run(false);
} finally {
  await browser?.close();
  if (prod) host.httpServer.close();
  else await host.close();
}
