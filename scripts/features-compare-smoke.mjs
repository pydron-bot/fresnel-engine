import { launchGpuBrowser } from './headless-gpu.mjs';
import { createServer } from 'vite';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import assert from 'node:assert/strict';
const root = process.env.QUALITY_PREVIEW ?? 'node_modules/.quality';
const shots = process.env.ROADMAP_SHOTS;
if (shots) mkdirSync(shots, { recursive: true });
const server = await createServer({ server: { host: '127.0.0.1', port: 0, hmr: false }, logLevel: 'error' });
await server.listen();
const browser = await launchGpuBrowser();
try {
  for (const phone of [false, true]) {
    const p = await browser.newPage({
      hasTouch: phone,
      isMobile: phone,
      deviceScaleFactor: phone ? 1 : 0.75,
      viewport: phone ? { width: 390, height: 844 } : { width: 1100, height: 720 },
    });
    p.setDefaultTimeout(60000);
    const errors = [],
      requests = [];
    p.on('pageerror', (e) => errors.push(e.message));
    await p.route('**/quality/**', async (r) => {
      const file = new URL(r.request().url()).pathname.split('/quality/')[1];
      if (!/^[a-z0-9/-]+\.(webp|json)$/.test(file)) return r.abort();
      requests.push(file);
      await r.fulfill({ path: join(root, file) });
    });
    const act = (l) => l[phone ? 'tap' : 'click']();
    const btn = (name) => p.getByRole('button', { name, exact: true });
    const shot = async (name) => {
      if (shots) await p.screenshot({ path: join(shots, (phone ? 'phone-' : 'high-') + name + '.png') });
    };
    const home = server.resolvedUrls.local[0] + 'features/';
    await p.goto(home + 'fur/index.html?tier=phone&backend=webgl');
    await p.locator('#lab-loader').waitFor({ state: 'hidden' });
    assert.equal(requests.length, 0);
    if (phone) await act(p.locator('button[title="Controls panel"]'));
    await act(btn('Compare'));
    const d = p.locator('.quality-view');
    await d.locator('.quality-pair').waitFor();
    await p.waitForFunction(() =>
      [...document.querySelectorAll('.quality-pair img')].every((img) => img.naturalWidth),
    );
    await shot('compare');
    assert.ok(await d.evaluate((el) => el.scrollWidth <= el.clientWidth + 1));
    await p.getByLabel('Left quality').selectOption('off');
    await p.waitForFunction(() => document.querySelector('.quality-pair img').src.includes('high-off.webp'));
    const slider = p.getByLabel('Image divider');
    const box = await slider.boundingBox();
    if (phone) await p.touchscreen.tap(box.x + box.width * 0.72, box.y + 45);
    else await slider.press('ArrowRight');
    assert.ok(Number(await slider.inputValue()) > 50);
    await act(btn('Zoom 1×'));
    await act(btn('Full screen'));
    await act(btn('Exit full screen'));
    await act(btn('Test on this device'));
    await p.waitForSelector('iframe[title="Local quality measurement"]', { state: 'attached' });
    if (!phone && process.argv.includes('--sample')) {
      await p.waitForFunction(
        () => document.querySelector('[data-progress]').innerText.includes('phone · off'),
        null,
        { polling: 200, timeout: 76000 },
      );
    }
    await act(btn('Stop test'));
    await p.waitForFunction(
      () => !document.querySelector('iframe') && document.querySelector('[data-copy]')?.disabled === false,
    );
    if (!phone && process.argv.includes('--sample')) {
      await p.context().grantPermissions(['clipboard-read', 'clipboard-write']);
      await act(btn('Copy result'));
      await p.waitForFunction(
        () => document.querySelector('[data-progress]').textContent === 'Result copied.',
      );
      const row = await p.evaluate(async () => JSON.parse(await navigator.clipboard.readText()).rows.phone);
      console.log(row);
      assert.ok(row.on.frames > 0 && row.on.draws > 0);
      assert.equal(row.off.error, 'Stopped');
    }
    await act(btn('Close'));
    await p.goto(home + 'index.html');
    await act(p.locator('summary', { hasText: 'Compare costs' }));
    await p.locator('.quality-list tbody tr').first().waitFor();
    await act(p.locator('.quality-list thead button').nth(1));
    assert.equal(await p.locator('.quality-list thead th').nth(1).getAttribute('aria-sort'), 'descending');
    await shot('table');
    assert.deepEqual(errors, []);
    console.log(phone ? 'phone' : 'desktop', 'passed');
    await p.close();
  }
} finally {
  await browser.close();
  await server.close();
}
