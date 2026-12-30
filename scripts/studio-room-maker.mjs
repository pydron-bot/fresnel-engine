import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createServer, preview } from 'vite';
import { launchGpuBrowser } from './headless-gpu.mjs';
const prod = process.argv.includes('--preview');
const local = { host: '127.0.0.1', port: 0 };
const host = prod
  ? await preview({ preview: local })
  : await createServer({ server: { ...local, hmr: false }, logLevel: 'error' });
const shots = process.env.ROADMAP_SHOTS;
if (shots) mkdirSync(shots, { recursive: true });
const work = mkdtempSync(join(tmpdir(), 'town-'));
let browser;
try {
  if (!prod) await host.listen();
  browser = await launchGpuBrowser();
  for (const phone of [true, false]) {
    const dev = phone ? 'phone' : 'desktop';
    const page = await browser.newPage({
      viewport: phone ? { width: 390, height: 844 } : { width: 1330, height: 825 },
      hasTouch: phone,
      isMobile: phone,
    });
    page.setDefaultTimeout(45000);
    const errors = [];
    page.on('pageerror', (e) => {
      console.log(e.message);
      errors.push(e.message);
    });
    page.on('console', (m) => {
      if (m.type() === 'error' || /device lost/i.test(m.text())) errors.push(m.text().slice(0, 300));
    });
    const tap = (s) => page.locator(s)[phone ? 'tap' : 'click']();
    const shot = async (label) => {
      if (shots) await page.screenshot({ path: join(shots, dev + '-' + label + '.png') });
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), page.viewportSize().width);
    };
    let last = 0;
    const ready = async () => {
      await page.waitForFunction((n) => +document.querySelector('#view')?.dataset.ready > n, last);
      const info = await page.locator('#view').evaluate((v) => ({ ...v.dataset }));
      console.log(dev, info);
      assert.ok(+info.calls > 0 && +info.triangles > 100);
      if (phone) assert.ok(+info.calls <= 165 && +info.triangles <= 310000);
      last = Number(info.ready);
    };
    const data = () => page.evaluate(() => JSON.parse(localStorage['studio:town-design:1']));
    try {
      await page.goto(host.resolvedUrls.local[0] + 'studio/towns.html' + (phone ? '?backend=webgl' : ''));
      await ready();
      const drag = async (selector, dx, dz) => {
        const [from, to] = await page
          .locator(selector)
          .first()
          .evaluate(
            (element, { dx, dz }) => {
              const b = element.getBBox(),
                m = element.getScreenCTM();
              const x = b.x + b.width / 2,
                y = b.y + b.height / 2;
              return [
                [x, y],
                [x + dx, y + dz],
              ].map(([a, b]) => {
                const p = new DOMPoint(a, b).matrixTransform(m);
                return { x: p.x, y: p.y };
              });
            },
            { dx, dz },
          );
        if (phone) {
          const cdp = await page.context().newCDPSession(page);
          for (const [type, touchPoints] of [
            ['touchStart', [from]],
            ['touchMove', [to]],
            ['touchEnd', []],
          ])
            await cdp.send('Input.dispatchTouchEvent', { type, touchPoints });
          await cdp.detach();
        } else {
          await page.mouse.move(from.x, from.y);
          await page.mouse.down();
          await page.mouse.move(to.x, to.y, { steps: 5 });
          await page.mouse.up();
        }
        await ready();
      };
      await tap('#room');
      await ready();
      assert.equal(await page.inputValue('#roomKind'), 'diner');
      await shot('diner');
      const set = async (id, value) => {
        await page.selectOption('#' + id, value);
        await ready();
      };
      await set('angle', 'Door');
      await shot('door');
      await set('angle', 'Inside');
      const booth = await page
        .locator('#piece option')
        .evaluateAll((options) => options.find((o) => o.textContent.includes('Booth')).value);
      await page.selectOption('#piece', booth);
      await set('swap', 'stool');
      await drag('[data-piece="' + booth + '"]', 0, -0.53);
      assert.equal(await page.inputValue('#pz'), '1.3');
      await page.fill('#px', '-1');
      await page.press('#px', 'Enter');
      await page.locator('#status.warn').waitFor();
      assert.ok(Number(await page.inputValue('#px')) > 0);
      await set('finish', 'Cherry');
      await shot('cherry');
      await tap('#reroll');
      await ready();
      await tap('#undoRoom');
      await ready();
      assert.equal(await page.inputValue('#swap'), 'stool');
      await tap('#attach');
      await ready();
      const saved = (await data()).edits.lot5.room;
      assert.equal(saved.edits[booth].z, 1.3);
      await tap('#roll');
      await ready();
      assert.deepEqual((await data()).edits.lot5.room, saved);
      await page.reload();
      last = 0;
      await ready();
      await tap('#room');
      await ready();
      assert.equal(await page.inputValue('#finish'), 'Cherry');
      const fifties = async (label) => {
        const info = await page.locator('#view').evaluate((v) => ({ ...v.dataset }));
        console.log(dev, 'Fifties', label, info.calls, info.triangles);
        await shot('fifties-' + label);
      };
      // Reopening selects the first booth, not the stool we moved.
      await page.selectOption('#piece', booth);
      await set('finish', 'Fifties');
      assert.equal(await page.inputValue('#pz'), '1.3');
      await tap('#undoRoom');
      await ready();
      assert.equal(await page.inputValue('#finish'), 'Cherry');
      await set('finish', 'Fifties');
      await tap('#attach');
      await ready();
      assert.deepEqual((await data()).edits.lot5.room, { ...saved, style: 'Fifties' });
      await page.reload();
      last = 0;
      await ready();
      await tap('#room');
      await ready();
      assert.equal(await page.inputValue('#finish'), 'Fifties');
      await fifties('saved');
      await set('angle', 'Till');
      await fifties('till');
      await set('angle', 'Inside');
      for (const n of ['0', '1', '2']) {
        await set('roomSize', n);
        await fifties(n);
      }
      await set('angle', 'Outside');
      await fifties('seats');
      await set('angle', 'Door');
      await fifties('door');
      await set('roomKind', 'motel');
      assert.equal(await page.locator('#finish option[value=Fifties]').count(), 0);
      assert.equal(await page.inputValue('#finish'), 'Sea glass');
      await tap('#undoRoom');
      await ready();
      assert.equal(await page.inputValue('#finish'), 'Fifties');
      await tap('#cancelRoom');
      await ready();
      await page.selectOption('#address', 'lot0');
      await tap('#room');
      await ready();
      await set('roomSize', '2');
      await set('finish', 'Indigo');
      await shot('bedroom');
      await set('angle', 'Outside');
      await shot('window');
      await set('angle', 'Door');
      await shot('cottage');
      await tap('#attach');
      await ready();
      assert.equal((await data()).edits.lot0.kind, 'cabin');
      await tap('#room');
      await ready();
      await tap('#detach');
      await ready();
      assert.ok(!(await data()).edits.lot0.room);
      await tap('#undo');
      await ready();
      assert.equal((await data()).edits.lot0.room.size, 2);
      const prior = await data();
      await tap('#file');
      await tap('#furnish');
      await ready();
      const batch = await data();
      assert.deepEqual(batch.edits.lot0, prior.edits.lot0);
      const rooms = Object.values(batch.edits).filter((h) => h?.room);
      assert.ok(rooms.length > Object.values(prior.edits).filter((h) => h?.room).length);
      assert.equal(await page.locator('#address option').filter({ hasText: '· Room' }).count(), rooms.length);
      await shot('fitted-town');
      await tap('#undo');
      await ready();
      assert.deepEqual(await data(), prior);
      await tap('#file');
      await tap('#furnish');
      await ready();
      await page.reload();
      last = 0;
      await ready();
      assert.deepEqual(await data(), batch);
      const id = Object.keys(batch.edits).find((key) => !prior.edits[key] && batch.edits[key]?.room);
      await page.selectOption('#address', id);
      await tap('#room');
      await ready();
      assert.equal(await page.inputValue('#finish'), batch.edits[id].room.style);
      await shot('generated-room');
      assert.deepEqual(errors, []);
      console.log(dev, 'room designer passed');
    } catch (e) {
      console.error((await page.locator('body').innerText()).slice(-550));
      await shot('failure');
      throw e;
    } finally {
      await page.close();
    }
  }
} finally {
  await browser?.close();
  if (prod) host.httpServer.close();
  else await host.close();
  rmSync(work, { recursive: true, force: true });
}
