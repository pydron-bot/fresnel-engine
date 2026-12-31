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
  const grown = () => page.locator('.treeShop:not([aria-busy])').waitFor();
  /** One finger, or several, from one place to another in steps. */
  const swipe = async (from, to, steps = 8) => {
    const cdp = await context.newCDPSession(page);
    const send = (type, touchPoints) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints });
    await send('touchStart', from);
    for (let s = 1; s <= steps; s++) {
      await send('touchMove', from.map((a, i) => ({ x: a.x + ((to[i].x - a.x) * s) / steps, y: a.y + ((to[i].y - a.y) * s) / steps })));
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
    if (!prod && phone) {
      // Exercise the actual pre-upgrade GLB and the editor commit boundary.
      await page.route('**/legacy-tree.html',route=>route.fulfill({contentType:'text/html',body:'<meta name="viewport" content="width=device-width"><body></body>'}));
      await page.goto(host.resolvedUrls.local[0]+'legacy-tree.html');
      await page.evaluate(async data=>{
        const {editTree}=await import('/studio/trees/editor.ts');
        const original=Uint8Array.from(atob(data),c=>c.charCodeAt(0)).buffer;
        window.renamed=editTree({manifest:{assets:{tree:{name:'Oak'}}},asset:async()=>original},'tree',async (label,edit)=>{
          await edit({replaceAsset:async(id,bytes,ext,metadata)=>{
            window.sameTree=bytes===original && metadata.name==='Young oak' && id==='tree';
          }});
        });
      },readFileSync('tests/fixtures/oak-rc83.glb').toString('base64'));
      await grown();
      await page.getByText(/Renaming alone keeps it/).waitFor();
      await field('Tree name').fill('Young oak');
      await act(btn('Save tree'));
      assert.equal(await page.evaluate(async()=>{await window.renamed;return window.sameTree;}),true);
    }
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
    // Save at once, while the tree still grows. The tap waits for it.
    await choice('Tree designer');
    await act(btn('Save tree'));
    await page.locator('.treeShop').waitFor({ state: 'detached' });
    await ready();
    await act(btn('Place in scene'));
    const notice = page.locator('#notice', { hasText: 'Open a scene or world first.' });
    await notice.waitFor();
    // It can be read, also over the panel that is open on a phone.
    assert.ok(
      await notice.evaluate((el) => {
        el.style.pointerEvents = 'auto';
        const { x, y, width, height } = el.getBoundingClientRect();
        const top = document.elementFromPoint(x + width / 2, y + height / 2);
        el.style.pointerEvents = '';
        return top === el;
      }),
      'Something covers the notice',
    );
    await shot('notice');
    if (phone) await act('[data-for=inspector]');
    await act('#new');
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
    // Two quick taps open one designer.
    await btn('Edit tree').evaluate((b) => (b.click(), b.click()));
    const panel = page.locator('.treeShop');
    await panel.waitFor();
    await grown();
    const height = field('Height');
    assert.equal(await height.inputValue(), '9');
    // The shade under a young tree stays as it is while the view turns a little at a time.
    const age = field('Age in years');
    await age.fill('5');
    await age.blur();
    await grown();
    const picture = panel.locator('.treePane canvas');
    const view = await picture.boundingBox();
    const shades = [];
    for (let i = 0; i < 8; i++) {
      const { data, width, height: tall } = PNG.sync.read(await picture.screenshot());
      let n = 0;
      for (let p = 4 * width * Math.floor(tall / 2); p < data.length; p += 4)
        if ([160, 182, 144].every((v, k) => Math.abs(data[p + k] - v) < 14)) n++;
      shades.push(n);
      const from = { x: view.x + 40, y: view.y + 60 };
      if (phone) await swipe([from], [{ x: from.x + 6, y: from.y }], 3);
      else {
        await page.mouse.move(from.x, from.y);
        await page.mouse.down();
        await page.mouse.move(from.x + 6, from.y, { steps: 3 });
        await page.mouse.up();
      }
      await page.waitForTimeout(150);
    }
    assert.ok(Math.min(...shades) > 0.8 * Math.max(...shades) && shades[0] > 100, 'The shade flickers: ' + shades);
    const undo = page.locator('.treeShop [data-undo]');
    await act(undo);
    await grown();
    const question = page.locator('dialog', { hasText: 'Leave without saving?' });
    await height.scrollIntoViewIfNeeded();
    const track = await height.boundingBox();
    const on = (v) => ({ x: track.x + track.width * v, y: track.y + track.height / 2 });
    if (phone) {
      // A finger that scrolls the settings and begins on a slider changes nothing.
      const settings = panel.locator('.settings');
      const top = await settings.evaluate((el) => el.scrollTop);
      await swipe([on(0.8)], [{ x: on(0.8).x, y: on(0.8).y - 150 }]);
      await page.waitForFunction((v) => document.querySelector('.treeShop .settings').scrollTop > v + 60, top);
      await page.waitForTimeout(400);
      assert.equal(await height.inputValue(), '9');
      assert.ok(await undo.isDisabled(), 'Scrolling left something to undo');
    } else {
      // Out and back leaves no step, and the next drag keeps its own.
      await page.mouse.move(on(0.5).x, on(0.5).y);
      await page.mouse.down();
      const first = await height.inputValue();
      await page.mouse.up();
      const steps = await undo.isDisabled();
      await page.mouse.move(on(0.5).x, on(0.5).y);
      await page.mouse.down();
      await page.mouse.move(on(0.8).x, on(0.8).y, { steps: 4 });
      await page.mouse.move(on(0.5).x, on(0.5).y, { steps: 4 });
      await page.mouse.up();
      assert.equal(await height.inputValue(), first);
      assert.equal(await undo.isDisabled(), steps);
      await page.mouse.down();
      await page.mouse.move(on(0.8).x, on(0.8).y, { steps: 4 });
      await page.mouse.up();
      assert.notEqual(await height.inputValue(), first);
      await act(undo);
      assert.equal(await height.inputValue(), first);
      await act(undo);
      assert.equal(await height.inputValue(), '9');
      assert.ok(await undo.isDisabled());
    }
    await height.fill('8');
    await page.keyboard.press('Escape');
    await question.waitFor();
    await shot('leave');
    await act(question.getByRole('button', { name: 'Stay', exact: true }));
    await question.waitFor({ state: 'detached' });
    assert.equal(await height.inputValue(), '8');
    await act(undo);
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
    await grown();
    await shot('editor');
    await act(btn('Save tree'));
    await ready();
    await act(btn('Edit tree'));
    assert.equal(await field('Seed').inputValue(), seed);
    assert.equal(await panel.count(), 1);
    await act(panel.getByRole('button', { name: 'Close', exact: true }));
    // Nothing had changed, so nothing is asked.
    await panel.waitFor({ state: 'detached' });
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
    if (phone) {
      // Two fingers move the view and plant nothing.
      const picture = async () => (await page.locator('#canvas').screenshot()).toString('base64');
      const still = await picture();
      await swipe([xy(0.3), xy(0.6)], [{ ...xy(0.3), y: xy(0).y - 120 }, { ...xy(0.6), y: xy(0).y - 120 }]);
      await ready();
      assert.equal(await rows.count(), total);
      assert.notEqual(await picture(), still);
    }
    await act(btn('Finish painting'));
    await act('#undo');
    await rows.nth(4).waitFor({ state: 'detached' });
    await ready();
    assert.equal(await rows.count(), 4);
    await act('#redo');
    await rows.nth(4).waitFor({ state: 'attached' });
    await ready();
    assert.equal(await rows.count(), total);
    // From a document without ground the brush asks for a world. Surface puts it away.
    await act('#new');
    await choice('Blank scene');
    await page.locator('dialog').getByLabel('Name').fill('Workbench');
    await act(btn('Create'));
    await ready();
    await shelf('Wild mint');
    await act(btn('Place in scene'));
    await rows.nth(0).waitFor({ state: 'attached' });
    await ready();
    await shelf('Wild mint');
    await act(btn('Paint forest'));
    await page.locator('dialog', { hasText: 'Paint a forest' }).waitFor();
    await shot('where');
    await choice('Three trees');
    await btn('Finish painting').waitFor();
    assert.equal(await btn('Solid ✓').getAttribute('aria-pressed'), 'true');
    await ready();
    assert.equal(await rows.count(), total);
    await shot('again');
    await act('#surface');
    await btn('Finish painting').waitFor({ state: 'detached' });
    await btn('Drop').waitFor();
    await act('#surface');
    await page.reload();
    await ready();
    assert.equal(await rows.count(), total);
    // The view says what it waits for.
    await page.evaluate(() => {
      const view = document.getElementById('view');
      const look = () => view.innerText.includes('Growing the trees…') && (view.dataset.grew = 'true');
      new MutationObserver(look).observe(view, { childList: true });
    });
    await act('#play');
    await page.locator('#pad').waitFor();
    assert.equal(await page.locator('#view').getAttribute('data-grew'), 'true');
    assert.equal(await page.getByText('Growing the trees…').count(), 0);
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
