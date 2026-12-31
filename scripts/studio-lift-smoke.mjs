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
      cacheDir: 'node_modules/.vite-lift',
      server: { ...local, hmr: false },
      logLevel: 'error',
    });
const work = mkdtempSync(join(tmpdir(), 'lift-'));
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
  const output = (text) => page.locator('output').filter({ hasText: text }).first().waitFor();
  const ride = async (label) => {
    await output('Walk onto the teal lift');
    await shot(label + '-bottom');
    const point = await btn('Forward').boundingBox();
    const cdp = await page.context().newCDPSession(page);
    if (phone)
      await cdp.send('Input.dispatchTouchEvent', {
        type: 'touchStart',
        touchPoints: [{ x: point.x + 12, y: point.y + 12 }],
      });
    else await page.keyboard.down('w');
    try {
      await output('Going up');
    } finally {
      if (phone) await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
      else await page.keyboard.up('w');
      await cdp.detach();
    }
    await output('At the top');
    await shot(label + '-top');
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
    await act(page.locator('dialog button', { hasText: 'Lift ride' }));
    await ready();
    await inspect();
    await act(btn('Edit code'));
    const source = await field('TypeScript source').inputValue();
    assert.match(source, /game.standing/);
    await act(page.locator('.behaviorDesk').getByRole('button', { name: 'Close', exact: true }));
    await ready();
    if (phone) await act('[data-for=assets]');
    const chooser = page.waitForEvent('filechooser');
    await act('#import');
    await (
      await chooser
    ).setFiles({
      name: 'Shuttle.ts',
      mimeType: 'text/plain',
      buffer: Buffer.from(source.replace('Going up', 'Going up in Shuttle')),
    });
    await page.locator('#files button', { hasText: 'Shuttle' }).waitFor();
    await ready();
    await inspect();
    await field('TypeScript file').selectOption({ label: 'Shuttle' });
    await ready();
    await set('height', 4);
    await set('speed', 2);
    await shot('fields');
    await set('speed', 0);
    await act('#play');
    await act(btn('Cancel'));
    assert.equal(await page.locator('#pad').isVisible(), false);
    await act('#play');
    await act(btn('Allow and play'));
    await output(/Shuttle.*Platform.*Line 4.*speed/);
    await shot('error');
    await act('#play');
    await ready();
    // Publish this revision from another page so we can exercise a runtime failure outside Studio too.
    if (!phone) {
      const files = await page.context().newPage();
      try {
        await files.goto(await page.locator('#project').evaluate((a) => a.href));
        const pending = files.waitForEvent('download');
        await files.getByRole('button', { name: 'Export', exact: true }).click();
        const broken = join(work, 'runtime-error.zip');
        await (await pending).saveAs(broken);
        const out = join(work, 'runtime-error.html');
        execFileSync('npm', ['run', 'export', '--', broken, '--preset', 'single', '--out', out]);
        await files.goto(pathToFileURL(out).href);
        await files.click('#start');
        await files
          .locator('output')
          .filter({ hasText: /Shuttle.*Platform.*Line 4.*speed/ })
          .waitFor();
        assert.ok(await files.locator('#pad').isVisible());
        assert.equal(await files.locator('#cover').isVisible(), false);
      } finally {
        await files.close();
      }
    }
    await act('#undo');
    await ready();
    await inspect();
    assert.equal(await field('speed').inputValue(), '2');
    assert.equal(await field('height').inputValue(), '4');
    await act('#play');
    await ride('studio');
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
    await page.goto(pathToFileURL(out).href);
    await act('#start');
    await ride('game');
    if (!phone) {
      const fresh = await browser.newPage();
      try {
        await fresh.goto(host.resolvedUrls.local[0] + 'studio/home.html');
        const chooser = fresh.waitForEvent('filechooser');
        await fresh.click('#project-import');
        await (await chooser).setFiles(join(work, device + '.zip'));
        await fresh.getByRole('button', { name: 'Edit in Studio', exact: true }).click();
        await fresh.waitForFunction(() => document.getElementById('saved')?.textContent === '✓ Saved');
        assert.equal(await fresh.locator('#pad').isVisible(), false);
        await fresh.click('#play');
        await fresh.getByRole('button', { name: 'Cancel', exact: true }).click();
        assert.equal(await fresh.locator('#pad').isVisible(), false);
      } finally {
        await fresh.close();
      }
    }
    assert.deepEqual(errors, []);
    console.log(
      device,
      'imported, attached, denied, allowed, error, undo, rode twice, identical bytes',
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
