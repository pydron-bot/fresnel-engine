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
      cacheDir: process.env.MATERIALS_CACHE ?? 'node_modules/.vite-pictures',
      server: { ...local, hmr: false },
      logLevel: 'error',
    });
const work = mkdtempSync(join(tmpdir(), 'finishes-'));
const shots = process.env.ROADMAP_SHOTS;
if (shots) mkdirSync(shots, { recursive: true });
let browser;
// The offline player fits by height on both screens. Check the front face only,
// away from the top, grass and controls. See docs/roadmap/brick-r188.md.
function checkBrick({ data, width, height }) {
  const half = Math.round(height * 0.07);
  const mid = Math.floor(width / 2);
  let n = 0, red = 0, green = 0, blue = 0, redSquared = 0, warm = 0;
  for (let y = Math.round(height * 0.62); y < Math.round(height * 0.75); y++) {
    for (let x = mid - half; x < mid + half; x++) {
      const i = (width * y + x) * 4;
      const r = data[i], g = data[i + 1], b = data[i + 2];
      n++;
      red += r;
      green += g;
      blue += b;
      redSquared += r * r;
      if (r - g > 15 && g - b > 2) warm++;
    }
  }
  // brick_Color.webp has sRGB mean 99.74/73.89/59.37 and red deviation 25.3.
  // Sky reflections add some blue on r188. Keep the red bias and the
  // mortar contrast, even when fewer individual pixels exceed R/G = 1.5.
  const mean = red / n;
  const spread = Math.sqrt(redSquared / n - mean * mean);
  const relative = red / green / (99.74 / 73.89);
  const info = [mean, green / n, blue / n, spread, warm / n].map((v) => v.toFixed(2)).join(' ');
  console.log('Brick RGB, red deviation and warm fraction', info);
  assert.ok(mean > 70 && mean < 90 && relative > 0.92 && relative < 1.04 && green - blue > 5 * n,
    'Brick color or lighting changed');
  assert.ok(warm > 0.45 * n, 'Brick does not cover the center of the view');
  assert.ok(spread > 17 && spread < 27, 'Brick texture lost its contrast or clipped');
}

async function visit(phone) {
  const device = phone ? 'phone' : 'desktop';
  const context = await browser.newContext({
    hasTouch: phone,
    isMobile: phone,
    viewport: phone ? { width: 390, height: 844 } : { width: 1280, height: 820 },
  });
  const page = await context.newPage();
  page.setDefaultTimeout(90000);
  if (process.argv.includes('--webgl'))
    await page.addInitScript(() => Object.defineProperty(navigator, 'gpu', { value: undefined }));
  const errors = [];
  page.on('console', (m) => {
    if (m.type() === 'error' || /device lost/i.test(m.text())) {
      console.error(m.text().slice(0, 500));
      errors.push(m.text().slice(0, 300));
    }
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
    const { PNG } = (await import('node:module')).createRequire(import.meta.url)(
      'playwright-core/lib/utilsBundle',
    );
    const slider = async (name, n) =>
      field(name).evaluate((i, n) => {
        i.value = String(n);
        i.dispatchEvent(new Event('input'));
      }, n);
    await open();
    await act(btn('My pictures'));
    await act(btn('Deck boards'));
    await field('Use deck_ORM.png as').waitFor();
    await act(btn('Brick wall'));
    await field('Use brick_ORM.png as').waitFor();
    const picker = page.locator('.textureEditor input[type=file]');
    await picker.evaluate((input) => {
      const drop = new DataTransfer();
      drop.items.add(new File([new Uint8Array(24 * 1024 * 1024 + 1)], 'large_Color.jpg', { type: 'image/jpeg' }));
      input.files = drop.files;
      input.dispatchEvent(new Event('change'));
    });
    await page.getByText(/exceeds 24 MiB/).waitFor();
    await picker.setInputFiles(
      ['Color.webp', 'NormalGL.png', 'ORM.png', 'Height.png'].map((k) => 'examples/studio/shell/sets/brick_' + k),
    );
    await page.locator('.setList img').nth(3).waitFor();
    await page.waitForFunction(() => !document.querySelector('.textureEditor').hasAttribute('aria-busy'));
    const slot = field('Use brick_ORM.png as');
    assert.equal(await slot.inputValue(), 'orm');
    await slot.selectOption('metalness');
    await slot.selectOption('orm');
    assert.equal(await field('Use brick_NormalGL.png as').inputValue(), 'normal');
    await act(field('DirectX normal · invert green'));
    await act(field('DirectX normal · invert green'));
    await slider('Rotation (°)', 12);
    await slider('Repeat (m)', 1.7);
    const memory = await page.locator('.setMemory').innerText();
    assert.equal(memory.includes('Height off'), phone);
    console.log(device, memory);
    await page.waitForFunction(() => document.querySelector('.setMemory').textContent.includes('MiB'));
    await page.waitForTimeout(1300);
    await shot('maps');
    await act(page.locator('.textureEditor summary', { hasText: /^More$/ }));
    await slider('Clear coat', 0.25);
    await slider('Normal strength', 0.83);
    await field('Clear coat').scrollIntoViewIfNeeded();
    await page.waitForTimeout(800);
    await shot('more');
    await slider('Dust', 12);
    await field('Preset name').fill('Wall study');
    await act(btn('Save & apply'));
    await closed();
    await act('#undo');
    await ready();
    await open();
    assert.equal(await page.locator('.samples [data-recipe]').count(), 44);
    await act(btn('Cancel'));
    await closed();
    await act('#redo');
    await ready();
    await page.reload();
    await ready();
    if (phone) await act('[data-for=tree]');
    await act(page.locator('#tree [data-node]', { hasText: 'Box' }).first());
    await open();
    assert.equal(await field('Dust').inputValue(), '12');
    await field('Family').selectOption('saved');
    await act(btn('Wall study'));
    await act(btn('Edit a copy'));
    assert.equal(await field('Clear coat').inputValue(), '0.25');
    assert.equal(await field('Normal strength').inputValue(), '0.83');
    assert.equal(await field('Rotation (°)').inputValue(), '12');
    assert.equal(await page.locator('.setList img').count(), 4);
    await shot('reload');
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
    await page.waitForTimeout(2200);
    const offline = PNG.sync.read(await page.screenshot());
    checkBrick(offline);
    await shot('offline');
    assert.deepEqual(errors, []);
    console.log(device, 'Mapped pictures, saved preset, undo/redo, reload and offline game OK');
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
  for (const phone of process.argv.includes('--phone') ? [true] : [true, false]) await visit(phone);
} finally {
  await browser?.close();
  if (prod) host.httpServer.close();
  else await host.close();
  rmSync(work, { recursive: true, force: true });
}
