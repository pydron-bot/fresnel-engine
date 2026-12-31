import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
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
      cacheDir: 'node_modules/.vite-guards',
      server: { ...local, hmr: false },
      logLevel: 'error',
    });
const work = mkdtempSync(join(tmpdir(), 'guards-'));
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
  const inspect = async () => {
    if (phone && !(await page.locator('#inspector').isVisible())) await act('[data-for=inspector]');
  };
  const set = async (name, n) => {
    const input = field(name);
    await input.fill(String(n));
    await input.press('Enter');
    await ready();
    assert.equal(await input.inputValue(), String(n));
  };
  const walk = async (target, arrival) => {
    const point = await btn('Forward').boundingBox();
    const cdp = await page.context().newCDPSession(page);
    if (phone)
      await cdp.send('Input.dispatchTouchEvent', {
        type: 'touchStart',
        touchPoints: [{ x: point.x + 12, y: point.y + 12 }],
      });
    else await page.keyboard.down('w');
    try {
      await target.waitFor({ timeout: 90000 });
      // The inspector rounds z to tenths. At -15.0 the player is still outside
      // the gate at -16.6 (1.5 m approach). Keep moving until Play finishes.
      if (arrival) await arrival.waitFor();
    } finally {
      if (phone) await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
      else await page.keyboard.up('w');
      await cdp.detach();
    }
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
    // Exercise an early tap while the scene is loading, reliably even on a fast machine.
    const loading = Promise.withResolvers();
    if (phone && !prod) {
      await page.route('**/guards/sample.ts*', async (route) => {
        await loading.promise;
        await route.continue();
      });
    }
    await act(page.locator('dialog button', { hasText: 'Night watch' }));
    try {
      if (phone) await act('[data-for=inspector]');
    } finally {
      loading.resolve();
    }
    await field('Stop 1 X').waitFor({ state: 'attached' });
    await ready();
    assert.ok(await page.locator('#inspector').isVisible(), 'Inspect closed while the sample loaded');
    await act(btn('Draw patrol'));
    const canvas = page.locator('#canvas');
    const rect = await canvas.boundingBox();
    await canvas[phone ? 'tap' : 'click']({ position: { x: rect.width * 0.52, y: rect.height * 0.47 } });
    await field('Stop 2 X').waitFor({ state: 'attached' });
    await ready();
    await shot('drawing');
    // Solid freight stands left of the guard. A stop inside it is refused with a reason.
    await canvas[phone ? 'tap' : 'click']({
      position: { x: rect.width * 0.5 - rect.height * 0.149, y: rect.height * 0.49 },
    });
    await page.locator('#notice', { hasText: 'stands there' }).waitFor();
    await ready();
    assert.equal(await field('Stop 3 X').count(), 0);
    await act(btn('Done'));
    await inspect();
    await field('Stop 2 X').waitFor();
    await act('#undo');
    await ready();
    await inspect();
    assert.equal(await field('Stop 2 X').count(), 0);
    await set('Hear steps', 10);
    await shot('fields');
    await act('#play');
    const live = page.getByRole('region', { name: 'Guard inspector' });
    await live.getByText(/Patrol · Target/).waitFor();
    assert.ok(!(await page.locator('#notice', { hasText: 'stands there' }).isVisible()), 'A notice about editing covers the game');
    await walk(live.getByText(/Investigate|Chase/));
    await shot('alert');
    await field('Inspect guard').selectOption({ label: 'East watch' });
    assert.match(await live.innerText(), /Route ·[\s\S]*Why ·/);
    await act('#play');
    await ready();
    await act('#undo');
    await ready();
    await page.reload();
    await ready();
    await act('#play');
    await live.getByText(/Patrol · Target/).waitFor();
    await walk(live.getByText(/Player · 0\.0, -1[5-9]/), page.locator('#pad').getByText(/^Finish ·/));
    assert.match(await live.innerText(), /Patrol/);
    await shot('past');
    await act(btn('Again'));
    await live.getByText(/Patrol · Target/).waitFor();
    assert.equal(await live.count(), 1);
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
    assert.ok(!bytes.includes('export function update(game'));
    await context.setOffline(true);
    await page.goto(pathToFileURL(out).href);
    await act('#start');

    await page.getByText('Unseen', { exact: true }).waitFor();
    await shot('published');
    assert.equal(await live.count(), 0);
    await walk(page.getByText(/^FINISH ·/));
    assert.deepEqual(errors, []);
    console.log(
      device,
      'drew, undid, heard footsteps, inspected and slipped past both in Play and export',
      bytes.length,
    );
  } catch (error) {
    console.error(errors, (await page.locator('body').innerText()).slice(-650));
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
