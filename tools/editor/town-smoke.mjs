import { jpegjs } from 'playwright-core/lib/utilsBundle';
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
const folder = process.env.ROADMAP_SHOTS;
if (folder) mkdirSync(folder, { recursive: true });
try {
  for (const phone of [true, false]) {
    const start = Date.now();
    const label = phone ? 'phone' : 'desktop';
    const page = await browser.newPage({
      hasTouch: phone,
      viewport: phone ? { width: 844, height: 390 } : { width: 1120, height: 740 },
    });
    const errors = [];
    page.on('pageerror', (e) => {
      errors.push(e.message);
      console.error(e.message);
    });
    page.on('console', (m) => {
      if (m.type() === 'error') console.error(m.text().slice(0, 250));
    });
    const click = async (id) => (phone ? page.tap('#' + id) : page.click('#' + id));
    const ready = () =>
      page.waitForFunction(
        () => window.__roads?.view.metrics.draws > 0 && window.__roads.view.metrics.ready,
        null,
        { timeout: 60000 },
      );
    const frame = () =>
      page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => r()))));
    const state = () => page.evaluate(() => window.__roads.view.metrics);
    const shot = async (name) => {
      await frame();
      const m = await state();
      console.log(label, name, JSON.stringify(m));
      assert.equal(m.pipelines, 0);
      if (process.argv.includes('--webgpu')) assert.match(m.backend, /webgpu/i);
      const capture = await page.screenshot({
        type: 'jpeg',
        path: folder ? folder + '/' + label + '-' + name + '.jpg' : undefined,
        quality: 94,
      });
      if (name.endsWith('-car')) {
        // The hood may be visible. A solid wall of cabin trim must not be.
        const { width, height, data } = jpegjs.decode(capture);
        const shades = new Set();
        for (let y = Math.floor(height * 0.32); y < height * 0.57; y += 4)
          for (let x = 20; x < width - 20; x += 4) {
            const i = (y * width + x) * 4;
            shades.add((data[i] >> 4) * 256 + (data[i + 1] >> 4) * 16 + (data[i + 2] >> 4));
          }
        assert.ok(shades.size > 28, 'Car view obscured');
      }
      assert.ok(m.draws > 0 && m.draws <= 165 && m.triangles > 0 && m.triangles <= 310000 && !m.failed);
    };
    await page.goto(
      server.resolvedUrls.local[0] +
        'world.html?world=town&probe' +
        (process.argv.includes('--webgpu') ? '' : '&webgl'),
    );
    await ready();
    console.log(label, Date.now() - start, 'ms to first frame');
    await click('play');
    for (const light of ['day', 'dusk']) {
      if (light === 'dusk') {
        const time = (await state()).time;
        await click('light');
        await page.waitForFunction(() => window.__roads.view.metrics.night >= 0.99);
        assert.ok((await state()).time > time, 'Switching lights reset traffic');
        await ready();
        await frame();
        await click('play');
      }
      for (const view of ['above', 'street', 'car']) {
        await shot(light + '-' + view);
        await click('eye');
      }
    }
    await click('edit');
    await click('town');
    const tap = (s) => (phone ? page.tap(s) : page.click(s));
    await tap('.town-sheet details:first-of-type summary');
    const download = async (id) => {
      const done = page.waitForEvent('download');
      await click(id);
      return (await done).path();
    };
    const source = await download('sketch'),
      file = await download('gameFile');
    const built = join(mkdtempSync(join(tmpdir(), 'town-')), 'town.play.json');
    execFileSync(process.execPath, ['scripts/build-town.mjs', source, built]);
    const bytes = readFileSync(file);
    assert.ok(bytes.equals(readFileSync(built)));
    console.log('Identical game file', bytes.length);
    await click('closeTown');
    await click('town');
    await tap('#front summary');
    await page.selectOption('#side', '1');
    await page.fill('#lamps', '10');
    await tap('#front summary'); // collapsing a section must not discard edits
    await click('saveTown');
    const document = () => page.evaluate(() => window.__roads.project.document);
    assert.equal((await document()).town.fronts[0].side, 1);
    await click('town');
    await page.setInputFiles('#townFile', source);
    await page.waitForSelector('.town-sheet', { state: 'detached' });
    assert.equal((await document()).town.fronts[0].side, -1);
    await click('town');
    await tap('.town-sheet summary:text-is("Individual houses")');
    await page.fill('#paint', '1.5');
    await click('pin');
    assert.match(await page.textContent('#townError'), /whole numbers/);
    await page.fill('#paint', '3');
    await click('pin');
    assert.equal((await document()).town.pinned[0].palette, 3);
    await click('undo');
    assert.equal((await document()).town.pinned.length, 0);
    await click('town');
    await page.locator('#cars').fill('0');
    await page.locator('#people').fill('0');
    await click('saveTown');
    await click('play');
    await frame();
    assert.equal((await state()).cars, 0);
    assert.equal((await state()).walkers, 0);
    await click('undo');
    await click('play');
    await frame();
    assert.ok((await state()).cars > 0 && (await state()).walkers > 0);
    if (process.argv.includes('--draw')) {
      // Rebuild on the same coast using only editor gestures, without injecting a sketch.
      await click('edit');
      for (let n = 0; n < 3; n++) {
        await click('style');
        await click('delete');
      }
      assert.equal((await document()).roads.length, 0);
      await click('town');
      await tap('.town-sheet summary:text-is("Woodland")');
      await click('clearWood');
      for (const line of [
        [
          [-55, 27],
          [-31, 23],
          [0, 23],
          [10, 23],
          [46, 24],
          [55, 25],
        ],
        [
          [-16, 49],
          [-16, 23],
          [-16, -13],
          [-16, -53],
        ],
        [
          [-55, -13],
          [-16, -13],
          [17, -13],
          [53, -20],
        ],
      ]) {
        await click('new');
        for (const [x, z] of line) {
          const [px, py] = await page.evaluate(
            (p) => {
              const { view } = window.__roads,
                [u, v] = view.screen(p),
                r = view.canvas.getBoundingClientRect();
              return [u + r.left, v + r.top];
            },
            { x, z, y: 0 },
          );
          await (phone ? page.touchscreen.tap(px, py) : page.mouse.click(px, py));
        }
        await click('new');
        await click('style');
        await page.fill('#threshold', '1.5');
        await click('apply');
        await click('town');
        await tap('#front summary');
        if (line[0][1] === 27) await page.selectOption('#side', '-1');
        await click('saveTown');
      }
      await click('town');
      await tap('.town-sheet summary:text-is("Woodland")');
      for (const [id, v] of Object.entries({ cx: 28, cz: -41, radius: 17, spacing: 4.1 }))
        await page.fill('#' + id, String(v));
      await click('plant');
      await click('play');
      await ready();
      const facts = await page.evaluate(() => {
        const { plan, town } = window.__roads.project;
        return [
          plan.layout.crossings.length,
          plan.layout.roads[0].line.some((p) => p.section === 'bridge'),
          plan.houses.length,
          town.woods.length,
        ];
      });
      console.log('Drawn by controls', label, facts);
      assert.ok(facts[0] === 2 && facts[1] && facts[2] > 10 && facts[3] === 1);
    }
    assert.deepEqual(errors, []);
    await page.close();
  }
} finally {
  await browser.close();
  await server.close();
}
