import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';
import { launchGpuBrowser } from '../../scripts/headless-gpu.mjs';

const shots = process.env.ROADMAP_SHOTS;
const gpu = process.argv.includes('--webgpu');
const server = await createServer({
  root: fileURLToPath(new URL('.', import.meta.url)),
  configFile: fileURLToPath(new URL('./vite.config.ts', import.meta.url)),
  logLevel: 'error',
  server: {
    hmr: false,
    host: '127.0.0.1',
    port: 0,
    fs: { allow: [fileURLToPath(new URL('../../', import.meta.url))] },
  },
});
let browser;
try {
  await server.listen();
  browser = await launchGpuBrowser();
  const page = await browser.newPage({ viewport: { width: 390, height: 798 }, isMobile: true, hasTouch: true });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text());
  });
  const shot = async (name) => {
    if (shots) await page.screenshot({ path: shots + '/' + (gpu ? 'webgpu' : 'webgl') + '-' + name + '.png' });
  };
  try {
    await page.goto(server.resolvedUrls.local[0] + 'world.html?world=copies&reset' + (gpu ? '' : '&webgl'));
    const ready = () =>
      page.waitForFunction(
        () => window.__world?.metrics.firstFrameMs !== undefined && window.__world.view.copyStats.copies === 120,
      );
    await ready();
    const finishes = () =>
      page.evaluate(() => [...window.__world.doc.tiles.values()][0].nodes.map((n) => n.variation));
    const start = await finishes();
    assert.match(await page.textContent('#status'), /120 copies · 120 → 1 draw/);
    const stats = () => page.evaluate(() => window.__world.view.copyStats);
    await page.tap('[data-tool=move]');
    const locate = () =>
      page.evaluate(() => {
        const w = window.__world;
        const n = w.doc.node('stone-2');
        return w.project(n.position[0], n.position[1] + 0.25 * n.scale[1], n.position[2]);
      });
    const p = await locate();
    await page.touchscreen.tap(p.x, p.y);
    await page.locator('#vary:visible').waitFor();
    await shot('selection');
    await page.tap('#vary');
    await page.check('#allCopies');
    await page.selectOption('#copyPalette', 'Festival');
    await page.tap('#diceCopies');
    await page.fill('#copySeed', '81');
    await shot('palette');
    await page.tap('#applyTints');
    const changed = await finishes();
    assert.ok(changed.every((v, i) => v && v.tint !== start[i].tint));
    assert.deepEqual(await stats(), { copies: 120, before: 120, draws: 1 });
    await page.tap('#undo');
    assert.deepEqual(await finishes(), start);
    await page.tap('#redo');
    assert.deepEqual(await finishes(), changed);
    await page.tap('#vary');
    await page.check('#allCopies');
    await page.tap('#clearTints');
    assert.ok((await finishes()).every((v) => !v));
    await page.tap('#undo');
    assert.deepEqual(await finishes(), changed);
    const cdp = await page.context().newCDPSession(page);
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [p] });
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: p.x + 36, y: p.y + 11 }] });
    await page.waitForFunction(() => window.__world.view.copyStats.copies === 119);
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await ready();
    assert.notDeepEqual(await locate(), p);
    await page.tap('#undo');
    assert.deepEqual(await locate(), p);
    await page.tap('#surface');
    await page.keyboard.down('d');
    await page.waitForFunction(() => window.__world.view.copyStats.copies === 119);
    await page.keyboard.press('Escape');
    await page.keyboard.up('d');
    await ready();
    assert.deepEqual(await locate(), p);
    await page.tap('#surface');
    await page.evaluate(() => window.__world.save());
    await page.reload();
    await ready();
    assert.deepEqual(await finishes(), changed);
    await shot('garden');
    await page.tap('#play');
    await page.waitForFunction(() => window.__world.playView?.copyStats.copies === 120);
    assert.equal(await page.evaluate(() => window.__world.playView.copyStats.draws), 1);
    await page.waitForTimeout(650);
    await shot('play');
    assert.ok(!(await page.evaluate(() => window.__world.gpuFailed())));
    assert.deepEqual(errors, []);
    console.log(
      await page.evaluate(() => window.__world.backend()),
      '120 rocks, one draw; drag, palette, undo, redo, reset, persistence and play passed',
    );
  } catch (e) {
    console.error(errors, (await page.locator('body').innerText()).slice(-600));
    await shot('error');
    throw e;
  }
} finally {
  await browser?.close();
  await server.close();
}
