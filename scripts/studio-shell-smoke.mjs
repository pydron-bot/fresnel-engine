import assert from 'node:assert/strict';
import { createServer } from 'vite';
import { join } from 'node:path';
import { mkdirSync } from 'node:fs';
import { launchGpuBrowser } from './headless-gpu.mjs';

const server = await createServer({
  configFile: 'vite.config.ts',
  cacheDir: 'node_modules/.vite-shell',
  logLevel: 'error',
  server: { host: '127.0.0.1', port: 0, hmr: false },
});
const shots = process.env.ROADMAP_SHOTS;
if (shots) mkdirSync(shots, { recursive: true });
let browser;
try {
  await server.listen();
  const base = server.resolvedUrls.local[0] + 'studio/';
  browser = await launchGpuBrowser();
  for (const backend of ['webgl', 'webgpu'])
    for (const touch of [true, false]) {
      const title = backend + (touch ? '-phone' : '-desktop');
      const page = await browser.newPage({
        viewport: touch ? { width: 393, height: 700 } : { width: 1350, height: 830 },
        deviceScaleFactor: shots ? 1 : 0.5,
        isMobile: touch,
        hasTouch: touch,
      });
      page.setDefaultTimeout(60000);
      const errors = [];
      page.on('pageerror', (e) => {
        errors.push(e.message);
        console.error(e.message);
      });
      page.on('console', (m) => {
        if (m.type() === 'error') {
          errors.push(m.text());
          console.error(m.text());
        }
      });
      const act = async (target) => {
        const b = typeof target === 'string' ? page.locator(target) : target;
        await (touch ? b.tap() : b.click());
      };
      const shot = async (name) => {
        if (shots) await page.screenshot({ path: join(shots, title + '-' + name + '.png') });
      };
      const ready = () =>
        page.waitForFunction(
          () => document.getElementById('saved')?.textContent === '✓ Saved' && !document.body.hasAttribute('aria-busy'),
        );
      const cdp = await page.context().newCDPSession(page);
      const drag = async (locator, dx, dy = 0) => {
        await locator.scrollIntoViewIfNeeded();
        const r = await locator.boundingBox(),
          x = r.x + r.width / 2,
          y = r.y + r.height / 2;
        if (touch) {
          for (const [type, px, py] of [['touchStart', x, y], ['touchMove', x + dx, y + dy], ['touchEnd']])
            await cdp.send('Input.dispatchTouchEvent', { type, touchPoints: px ? [{ x: px, y: py }] : [] });
        } else {
          await page.mouse.move(x, y);
          await page.mouse.down();
          await page.mouse.move(x + dx, y + dy, { steps: 5 });
          await page.mouse.up();
        }
        await ready();
      };
      await page.goto(base + 'home.html');
      await act('#project-new');
      await page.getByLabel('Name').fill('Alpine rally');
      await act(page.getByRole('button', { name: 'Create', exact: true }));
      await page.waitForURL('**/project.html?id=p-*');
      await act(page.getByRole('button', { name: 'Edit in Studio' }));
      await page.waitForURL('**/shell.html*');
      const url = new URL(page.url());
      url.searchParams.set('backend', backend);
      url.searchParams.set('check', '1');
      await page.goto(url.href);
      await ready();
      assert.equal(await page.locator('#backend').textContent(), backend === 'webgl' ? 'WebGL 2' : 'WebGPU');

      const waitFrame = () =>
        page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => r(true)))));
      const value = async (name) => Number(await page.getByLabel(name, { exact: true }).inputValue());
      const capture = async () => {
        await waitFrame();
        return page.evaluate(() => window.studioMemory());
      };
      const listeners = async () => (await cdp.send('Memory.getDOMCounters')).jsEventListeners;
      const turn = async () => {
        await act('#play');
        await act(page.getByText('Test turn', { exact: true }));
        await page.locator('#telemetry', { hasText: 'Finish' }).waitFor();
        const path = (await page.locator('#telemetry').textContent()).match(/X ([-.0-9]+) · Z ([-.0-9]+)/);
        await act('#play');
        await waitFrame();
        return [Number(path[1]), Number(path[2])];
      };
      await act('#sample');
      await ready();
      await waitFrame();
      assert.equal(await value('Position X'), 0);
      if (backend === 'webgl') await shot('track');
      await drag(page.locator('#canvas'), 44, 8);
      const moved = await value('Position X');
      assert.notEqual(moved, 0);
      if (touch) {
        await act('[data-for=inspector]');
        await page.locator('#inspector.open').waitFor();
      }
      await drag(page.locator('.number span', { hasText: 'Grip' }), 65);
      const grip = await value('Grip');
      assert.ok(grip > 1);
      if (touch) {
        if (backend === 'webgl') await shot('handling');
        await act('[data-for=inspector]');
        await page.setViewportSize({ width: 700, height: 393 });
        await waitFrame();
        if (backend === 'webgl') await shot('wide');
      }
      const tuned = await turn();
      assert.equal(await value('Position X'), moved);
      assert.equal(await value('Grip'), grip);
      await act('#undo');
      await ready();
      assert.equal(await value('Grip'), 1);
      await act('#undo');
      await ready();
      assert.equal(await value('Position X'), 0);
      const normal = await turn();
      assert.ok(Math.abs(tuned[0] - moved - normal[0]) > 0.01, 'grip changed lateral travel');
      await page.reload();
      await ready();
      assert.equal(await value('Position X'), 0);
      await act('#redo');
      await ready();
      await act('#redo');
      await ready();
      assert.equal(await value('Grip'), grip);
      assert.equal(await value('Position X'), moved);
      console.log(title, { tuned, normal, moved, grip });
      if (!touch) {
        const samples = [];
        for (let i = 0; i < 10; i++) {
          await act('#play');
          await waitFrame();
          await act('#play');
          await waitFrame();
          if (i === 2 || i === 9) {
            await cdp.send('HeapProfiler.collectGarbage');
            samples.push({ ...(await capture()), listeners: await listeners() });
          }
        }
        console.log(title, samples);
        for (const key of ['textures', 'geometries', 'listeners']) {
          assert.ok(Number.isFinite(samples[0][key]));
          assert.ok(samples[1][key] <= samples[0][key], key + ' grew across Play cycles');
        }
      }
      await page.close();
      assert.deepEqual(errors, []);
    }
} finally {
  await browser?.close();
  await server.close();
}
