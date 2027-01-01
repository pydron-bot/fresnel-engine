// Follow the three editor pages on clean profiles. Use the showcase routes.
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { createServer } from 'vite';
import { launchGpuBrowser } from '../headless-gpu.mjs';

const out = process.env.ROADMAP_SHOTS || mkdtempSync(join(tmpdir(), 'studio-pages-'));
mkdirSync(out, { recursive: true });
const host = await createServer({
  configFile: 'vite.config.ts',
  logLevel: 'error',
  server: { hmr: false, host: '127.0.0.1', port: 0 },
});
let browser;
try {
  await host.listen();
  browser = await launchGpuBrowser();
  for (const name of ['scene', 'graph', 'world']) {
    if (process.argv[2] && process.argv[2] !== name) continue;
    const page = await browser.newPage({ acceptDownloads: true, viewport: { width: 1240, height: 820 } });
    page.setDefaultTimeout(60000);
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    page.on('dialog', (d) => d.accept());
    const shot = async (suffix) => {
      await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => r()))));
      await page.screenshot({ path: join(out, name + suffix + '.png') });
    };
    const download = async (locator, ext) => {
      const [file] = await Promise.all([page.waitForEvent('download'), locator.click()]);
      assert.ok(file.suggestedFilename().endsWith(ext), file.suggestedFilename());
      assert.ok(statSync(await file.path()).size > 100);
      console.log(file.suggestedFilename());
      return file;
    };
    const field = (label) => page.getByLabel(label, { exact: true });
    const path =
      name === 'world'
        ? 'world.html?world=sample'
        : name === 'graph'
          ? 'index.html?sample=signals'
          : 'index.html?webgl';
    await page.goto(host.resolvedUrls.local[0] + 'studio/' + path + (name === 'scene' ? '' : '&webgl'));
    console.log('Opened', name);
    if (name === 'scene') {
      await page.click('#add');
      await field('Color pattern').selectOption('bricks');
      await page.click('#undo');
      assert.equal(await field('Color pattern').inputValue(), '');
      await page.click('#redo');
      assert.equal(await field('Color pattern').inputValue(), 'bricks');
      await shot('');
      await page.click('#play');
      await page.click('#stop');
      const file = await download(page.locator('#save'), '.json');
      await page.setInputFiles('#file', await file.path());
      await page.waitForFunction(() => document.querySelector('#msg').textContent.startsWith('Opened'));
      assert.equal(await page.locator('#nodes button').count(), 2);
    } else if (name === 'graph') {
      await page.waitForFunction(() => document.querySelector('#msg').textContent.includes('Signals'));
      await shot('-before');
      await field('New shader node').selectOption('checker');
      await page.click('#graphAdd');
      await field('Paint Mask').selectOption('checker1');
      await page.click('#graphApply');
      await page.waitForFunction(() => document.querySelector('#msg').textContent.includes('Applied shader graph'));
      await field('Paint Mask').scrollIntoViewIfNeeded();
      await shot('');
      await page.click('#undo');
      assert.equal(await field('Paint Mask').inputValue(), 'Stripes');
      await page.click('#redo');
      assert.equal(await field('Paint Mask').inputValue(), 'checker1');
      await download(page.getByRole('button', { name: 'Export preset' }), '.json');
    } else {
      await page.waitForFunction(() => window.__world?.metrics.firstFrameMs !== undefined);
      await page.click('[data-tool=raise]');
      const { x, y, width, height } = await page.locator('canvas').first().boundingBox();
      await page.mouse.move(x + width * 0.43, y + height * 0.55);
      await page.mouse.down();
      await page.mouse.move(x + width * 0.56, y + height * 0.55, { steps: 10 });
      await page.mouse.up();
      await page.click('#undo');
      await page.click('#redo');
      await page.click('#save');
      await shot('');
      await page.click('#worldMenu');
      await download(page.locator('[data-action=export]'), '.fworld');
    }
    assert.deepEqual(errors, []);
    console.log('Passed', name);
    await page.close();
  }
} finally {
  await browser?.close();
  await host.close();
}
