// node scripts/studio-rehearsal-smoke.mjs
import assert from 'node:assert/strict';
import { mkdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { createServer } from 'vite';
import { launchGpuBrowser } from './headless-gpu.mjs';

const out = process.env.ROADMAP_SHOTS;
if (out) mkdirSync(out, { recursive: true });
const studio = await createServer({
  logLevel: 'error',
  server: { host: '127.0.0.1', port: 0, hmr: false },
});
const portrait = { width: 390, height: 844 };
const landscape = { width: 844, height: 390 };
let browser;
try {
  await studio.listen();
  browser = await launchGpuBrowser();
  const page = await browser.newPage({ viewport: portrait, hasTouch: true, isMobile: true });
  page.setDefaultTimeout(60000);
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => {
    if (m.type() === 'error') console.error(m.text().slice(0, 240));
  });
  const tap = (name) => page.getByRole('button', { name, exact: true }).tap();
  const shot = async (name) => {
    if (out) await page.screenshot({ path: join(out, name + '.png') });
  };
  await page.goto(studio.resolvedUrls.local[0] + 'studio/home.html');
  await page.tap('#project-new');
  await page.getByLabel('Name', { exact: true }).fill('Harbour Sprint');
  await page.getByRole('combobox', { name: 'Template', exact: true }).selectOption('drive');
  await tap('Create');
  await page.waitForURL('**/project.html?id=p-*');
  for (const label of ['Web page', 'Single file', 'Installable web app']) {
    await tap('Publish game');
    await page.locator('dialog button', { hasText: label }).tap();
    await page.locator('dialog summary').tap();
    const download = page.locator('dialog.sheet button.primary');
    const name = await download.textContent();
    await tap('Try on phone');
    const iframe = page.locator('.rehearsal iframe');
    assert.equal(await iframe.getAttribute('sandbox'), 'allow-scripts');
    const game = iframe.contentFrame();
    // The iframe fits the available space with a CSS transform. Aim at the
    // displayed button, including that scale when translating into page pixels.
    const touch = async (control) => {
      const box = await iframe.boundingBox();
      const [x, y] = await control.evaluate((el) => {
        const r = el.getBoundingClientRect();
        return [(r.left + r.width / 2) / innerWidth, (r.top + r.height / 2) / innerHeight];
      });
      await page.touchscreen.tap(box.x + x * box.width, box.y + y * box.height);
    };
    const ready = async () => {
      await game.locator('#start:visible').waitFor();
      assert.equal(await game.locator('h1').textContent(), 'Harbour Sprint');
      assert.equal(
        await game.locator('#tag').textContent(),
        'TIME TRIAL',
        await game.locator('#hint').textContent(),
      );
      assert.equal(await game.locator('body').evaluate(() => window.origin), 'null');
    };
    await ready();
    if (label === 'Web page') {
      await shot('cover');
      await touch(game.locator('#start'));
      const pad = game.locator('#pad');
      await pad.waitFor({ timeout: 20000 }).catch(async (error) => {
        await shot('failed');
        console.error(await game.locator('body').innerText(), errors);
        throw error;
      });
      const check = async (expected) => {
        await page.waitForFunction(
          ({ width }) => +document.querySelector('.rehearsal iframe').width === width,
          expected,
        );
        const actual = await pad.evaluate(() => ({ width: innerWidth, height: innerHeight }));
        assert.deepEqual(actual, expected);
        const box = await iframe.boundingBox();
        const viewport = page.viewportSize();
        assert.ok(
          box.x >= -1 &&
            box.y >= 44 &&
            box.x + box.width <= viewport.width + 1 &&
            box.y + box.height <= viewport.height + 1,
        );
        const forward = game.getByRole('button', { name: 'Forward' });
        await forward.evaluate((el) => el.removeAttribute('aria-pressed'));
        await touch(forward);
        await game.locator('[aria-label=Forward][aria-pressed=false]').waitFor({ timeout: 5000 });
        assert.equal(await forward.getAttribute('aria-pressed'), 'false');
      };
      await check(portrait);
      await shot('drive');
      await tap('Rotate');
      await check(landscape);
      await page.setViewportSize(landscape);
      await check(landscape);
      await shot('wide');
      await page.setViewportSize(portrait);
      await check(portrait);
      const old = await iframe.elementHandle();
      await tap('Restart');
      await old.waitForElementState('hidden');
      await ready();
      // Exercise the player's error screen in an embedded page. Fail while
      // copying the driving scene for play, after the renderer is ready.
      await game.locator('body').evaluate(() => {
        window.structuredClone = () => {
          throw Error('Simulated start failure');
        };
      });
      await touch(game.locator('#start'));
      await game.getByText('COULD NOT PLAY', { exact: true }).waitFor({ timeout: 15000 });
      assert.match(await game.locator('#hint').textContent(), /Restart above/);
      assert.equal(await game.locator('#start').isVisible(), false);
      await tap('Restart');
      await ready();
    }
    await tap('Back to download');
    await iframe.waitFor({ state: 'detached' });
    assert.equal(await page.locator('dialog details[open]').count(), 1);
    assert.equal(await download.textContent(), name);
    const [file] = await Promise.all([page.waitForEvent('download'), download.tap()]);
    assert.ok(file.suggestedFilename().endsWith(label === 'Single file' ? '.html' : '.zip'));
    assert.ok(statSync(await file.path()).size > 1000);
    console.log(label, 'returned to same sheet, downloaded', file.suggestedFilename());
  }
  assert.deepEqual(errors, []);
} finally {
  await browser?.close();
  await studio.close();
}
