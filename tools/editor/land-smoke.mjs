import { preview } from 'vite';
import { launchGpuBrowser } from '../../scripts/headless-gpu.mjs';
import { mkdirSync, readFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { execFileSync } from 'node:child_process';
import assert from 'node:assert/strict';
const server = await preview({
  configFile: 'tools/editor/vite.config.ts',
  preview: { host: '127.0.0.1', port: 0 },
});
const browser = await launchGpuBrowser();
const gpu = process.argv.includes('--webgpu'),
  folder = process.env.ROADMAP_SHOTS;
if (folder) mkdirSync(folder, { recursive: true });
try {
  for (const phone of [true, false]) {
    const label = phone ? 'phone' : 'desktop',
      errors = [];
    const page = await browser.newPage({
      hasTouch: phone,
      viewport: phone ? { width: 390, height: 780 } : { width: 1120, height: 740 },
    });
    page.on('pageerror', (e) => {
      errors.push(e.message);
      console.error(e.message);
    });
    page.on('console', (m) => {
      if (m.type() === 'error') {
        errors.push(m.text());
        console.error(m.text().slice(0, 120));
      }
    });
    const tap = (s) => (phone ? page.tap(s) : page.click(s));
    const ready = () =>
      page.waitForFunction(
        () => window.__roads?.view.metrics.ready && window.__roads.view.metrics.triangles > 5000,
        null,
        { timeout: 60000 },
      );
    const state = () => page.evaluate(() => window.__roads.project.town.land ?? { shapes: [], rules: [] });
    const capture = async (name) => {
      await ready();
      const metrics = await page.evaluate(() => window.__roads.view.metrics);
      console.log(label, name, JSON.stringify(metrics));
      assert.ok(!metrics.failed && metrics.draws <= 165 && metrics.triangles <= 310000);
      if (gpu) assert.equal(metrics.backend, 'WebGPU');
      if (folder)
        await page.screenshot({ type: 'jpeg', quality: 91, path: join(folder, label + '-' + name + '.jpg') });
    };
    const screen = (x, z) =>
      page.evaluate(
        (p) => {
          const { view } = window.__roads,
            [u, v] = view.screen(p),
            r = view.canvas.getBoundingClientRect();
          return { x: u + r.left, y: v + r.top };
        },
        { x, z, y: 0 },
      );
    const session = await page.context().newCDPSession(page);
    const touch = (type, points) => session.send('Input.dispatchTouchEvent', { type, touchPoints: points });
    async function line(a, b, cancel = false) {
      const start = await screen(...a),
        end = await screen(...b);
      if (phone) {
        await touch('touchStart', [start]);
        for (let i = 1; i <= 6; i++)
          await touch('touchMove', [
            { x: start.x + ((end.x - start.x) * i) / 6, y: start.y + ((end.y - start.y) * i) / 6 },
          ]);
        if (cancel) await touch('touchStart', [end, start]);
        await touch('touchEnd', []);
      } else {
        await page.mouse.move(start.x, start.y);
        await page.mouse.down();
        await page.mouse.move(end.x, end.y, { steps: 6 });
        if (cancel) await page.keyboard.press('Escape');
        await page.mouse.up();
      }
      await page.waitForSelector('body:not([data-land])');
    }
    const open = async (tool) => {
      await tap('#land');
      await page.selectOption('#shape', '');
      await page.selectOption('#landTool', tool);
    };
    await page.goto(server.resolvedUrls.local[0] + 'world.html?world=town&probe' + (gpu ? '' : '&webgl'));
    await ready();
    await open('ridge');
    await tap('#saveLand');
    await line([-9, -38], [44, -38], true);
    assert.equal((await state()).shapes.length, 0);
    await open('ridge');
    await page.fill('#amountLand', '7');
    await tap('#saveLand');
    await line([-9, -38], [44, -38]);
    const ridge = (await state()).shapes[0];
    assert.equal(ridge.amount, 7);
    await tap('#land');
    await capture('settings');
    await tap('#moveLand');
    await line([-9, -38], [-4, -44]);
    const moved = (await state()).shapes[0];
    assert.equal(ridge.id, moved.id);
    assert.notDeepEqual(moved.points, ridge.points);
    await tap('#undo');
    assert.deepEqual((await state()).shapes[0], ridge);
    await tap('#redo');
    assert.deepEqual((await state()).shapes[0], moved);
    await tap('#land');
    await page.fill('#amountLand', '6');
    await tap('#saveLand');
    assert.equal((await state()).shapes[0].amount, 6);
    await open('river');
    await tap('#saveLand');
    await line([0, 12], [0, 48]);
    assert.ok(
      await page.evaluate(() =>
        window.__roads.project.layout.roads[0].line.some((p) => Math.abs(p.x) < 2 && p.section === 'bridge'),
      ),
    );
    await open('paint');
    await page.fill('#paintLand', '#e7ae55');
    await tap('#saveLand');
    await line([12, -35], [29, -35]);
    await tap('#land');
    await tap('#rulesTab');
    await page.fill('#low', '3');
    await page.fill('#ruleColour', '#d7d2c0');
    await tap('#saveLand');
    assert.equal((await state()).rules.length, 1);
    await open('noise');
    await tap('#saveLand');
    await line([-5, -42], [42, -42]);
    await open('erode');
    await tap('#saveLand');
    await line([8, -38], [38, -38]);
    await capture('map');
    const saved = await state();
    assert.equal(saved.shapes.length, 5);
    await page.reload();
    await ready();
    assert.deepEqual(await state(), saved);
    await capture('play');
    await tap('#town');
    await tap('.town-sheet details:first-of-type summary');
    const download = async (id) => {
      const done = page.waitForEvent('download');
      await tap('#' + id);
      return (await done).path();
    };
    const sketch = await download('sketch'),
      built = await download('gameFile');
    const cli = join(mkdtempSync(join(tmpdir(), 'land-')), 'town.play.json');
    execFileSync(process.execPath, ['scripts/build-town.mjs', sketch, cli]);
    assert.ok(readFileSync(cli).equals(readFileSync(built)));
    console.log(label, 'Matching bytes', readFileSync(cli).length);
    await tap('#closeTown');
    await tap('#edit');
    await tap('#style');
    await tap('#reset');
    assert.equal((await state()).shapes.length, 0);
    await tap('#undo');
    assert.deepEqual(await state(), saved);
    await tap('#land');
    await page.selectOption('#shape', ridge.id);
    await tap('#deleteLand');
    assert.equal((await state()).shapes.length, 4);
    assert.deepEqual(errors, []);
    await page.close();
  }
} finally {
  await browser.close();
  await server.close();
}
