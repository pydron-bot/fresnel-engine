import { preview } from 'vite';
import { launchGpuBrowser } from '../../scripts/headless-gpu.mjs';
import { mkdirSync } from 'node:fs';
import assert from 'node:assert/strict';
const server = await preview({
  configFile: 'tools/editor/vite.config.ts',
  preview: { host: '127.0.0.1', port: 0 },
});
const browser = await launchGpuBrowser();
const folder = process.env.ROADMAP_SHOTS;
if (folder) mkdirSync(folder, { recursive: true });
try {
  for (const phone of [true, false]) {
    const label = phone ? 'touch' : 'mouse',
      errors = [];
    const page = await browser.newPage({
      hasTouch: phone,
      viewport: phone ? { width: 390, height: 780 } : { width: 1120, height: 740 },
    });
    page.on('pageerror', (e) => {
      errors.push(e.message);
      console.error(e.message);
    });
    await page.addInitScript(() => {
      const gl = WebGL2RenderingContext.prototype,
        { createVertexArray, deleteVertexArray } = gl;
      window.__vertexArrays = 0;
      gl.createVertexArray = function () {
        window.__vertexArrays++;
        return createVertexArray.call(this);
      };
      gl.deleteVertexArray = function (vao) {
        window.__vertexArrays--;
        deleteVertexArray.call(this, vao);
      };
    });
    const session = await page.context().newCDPSession(page);
    const tap = (s) => (phone ? page.tap(s) : page.click(s));
    const ready = () =>
      page.waitForFunction(
        () => window.__roads?.view.metrics.ready && window.__roads.view.metrics.triangles > 5000,
        null,
        { timeout: 60000 },
      );
    async function load(world) {
      await page.goto(
        server.resolvedUrls.local[0] +
          'world.html?world=' +
          world +
          '&probe' +
          (process.argv.includes('--webgpu') ? '' : '&webgl'),
      );
      await ready();
    }
    const capture = async (name) => {
      const m = await page.evaluate(() => window.__roads.view.metrics);
      console.log(label, name, m.draws, m.triangles, m.pipelines);
      assert.ok(!m.failed && m.draws <= 165 && m.triangles <= 310000 && m.pipelines === 0);
      if (process.argv.includes('--webgpu')) assert.equal(m.backend, 'WebGPU');
      if (folder)
        await page.screenshot({ type: 'jpeg', quality: 91, path: folder + '/' + label + '-' + name + '.jpg' });
    };
    const state = () => page.evaluate(() => window.__roads.project.document);
    const screen = (p) =>
      page.evaluate((p) => {
        const { view } = window.__roads,
          [x, y] = view.screen({ ...p, y: 0 }),
          r = view.canvas.getBoundingClientRect();
        return { x: x + r.left, y: y + r.top };
      }, p);
    async function hit(p) {
      const a = await screen(p);
      return phone ? page.touchscreen.tap(a.x, a.y) : page.mouse.click(a.x, a.y);
    }
    await load('town');
    await tap('#edit');
    const home = await page.evaluate(() => window.__roads.project.plan.houses[0]);
    const a = await screen(home),
      b = await screen({ ...home, z: home.z - 1.5 });
    if (phone) {
      for (let i = 0; i <= 5; i++)
        await session.send('Input.dispatchTouchEvent', {
          type: i ? 'touchMove' : 'touchStart',
          touchPoints: [{ x: a.x, y: a.y + ((b.y - a.y) * i) / 5 }],
        });
      await session.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    } else {
      await page.mouse.move(a.x, a.y);
      await page.mouse.down();
      await page.mouse.move(b.x, b.y, { steps: 6 });
      await page.mouse.up();
    }
    await capture('pin');
    await tap('#savePin');
    const pin = (await state()).town.pinned[0];
    assert.equal(pin.id, home.id);
    assert.ok(Math.abs(pin.z - home.z) > 1);
    await ready();
    await hit(pin);
    await tap('#freePin');
    assert.equal((await state()).town.pinned.length, 0);
    const original = await state();
    await tap('#town');
    await tap('#front summary');
    const plan = () => page.evaluate(() => document.querySelector('#lotPlan canvas').toDataURL());
    const before = await plan();
    await page.selectOption('#side', '1');
    await page.fill('#back', '5');
    assert.notEqual(before, await plan());
    assert.deepEqual(await state(), original);
    await capture('preview');
    await tap('#closeTown');
    await tap('#town');
    await tap('#newTown');
    assert.equal((await state()).roads.length, 0);
    await tap('#undo');
    assert.deepEqual(await state(), original);
    // A whole town drawn again and again: WebGL keeps a deleted buffer for as long as a vertex array names it.
    const counts = [];
    for (let i = 0; i < 6; i++) {
      for (const id of ['#redo', '#undo']) {
        await tap(id);
        await page.waitForFunction(() => window.__roads.view.metrics.ready, null, { timeout: 60000 });
      }
      counts.push(await page.evaluate(() => window.__vertexArrays));
    }
    console.log(label, 'vertex arrays after each undo', counts.join(' '));
    assert.ok(counts.at(-1) <= counts[1], 'vertex arrays of earlier towns are kept');
    await tap('#redo');
    await tap('#new');
    await hit({ x: -53, z: 27 });
    await hit({ x: 26, z: 27 });
    await hit({ x: 53, z: 27 });
    // Horizontal SVG paths have a zero-height geometric box even with an 11px stroke.
    await page.waitForFunction(() => {
      const path = document.querySelector('#bridgePreview');
      if (!path || !path.checkVisibility() || path.getTotalLength() < 4) return false;
      const point = path.getPointAtLength(path.getTotalLength() / 2);
      return getComputedStyle(path).strokeWidth === '11px' && path.isPointInStroke(point);
    });
    await capture('bridge');
    await tap('#new');
    assert.ok((await state()).roads[0].points.every((p) => p.y === 0));
    await load('blank');
    assert.equal((await state()).roads.length, 0);
    await load('dockside');
    await capture('dockside');
    assert.ok(await page.evaluate(() => window.__roads.project.plan.houses.some((h) => h.kind === 'factory')));
    await tap('#hour');
    await page.fill('#hour', '20');
    await page.waitForFunction(() => window.__roads.view.metrics.night > 0.98);
    await tap('#eye');
    await capture('mill');
    assert.deepEqual(errors, []);
    await page.close();
  }
} finally {
  await browser.close();
  await server.close();
}
