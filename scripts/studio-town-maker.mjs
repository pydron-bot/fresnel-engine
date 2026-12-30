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
      if (m.type() === 'error' || /device lost/i.test(m.text())) console.log(m.text().slice(0, 300));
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
      last = Number(info.ready);
    };
    const data = () => page.evaluate(() => JSON.parse(localStorage['studio:town-design:1']));
    try {
      await page.goto(host.resolvedUrls.local[0] + 'studio/towns.html' + (phone ? '?backend=webgl' : ''));
      await ready();
      await shot('start');
      await tap('#aerial');
      await page.waitForTimeout(480);
      await shot('above');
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
      await drag('[data-lot=lot0]', 11, 0);
      assert.ok((await data()).edits.lot0);
      await tap('#undo');
      await ready();
      await drag('[data-road=cross0]', 0, 10);
      assert.ok((await data()).streets.cross0 > 0);
      await tap('#undo');
      await ready();
      await page.selectOption('#kind', 'Port');
      await ready();
      await page.selectOption('#size', 'Large');
      await ready();
      assert.match(await page.innerText('#budget'), /Over phone/);
      if ((await page.innerText('#aerial')) === 'Above') {
        await tap('#aerial');
        await page.waitForTimeout(460);
      }
      await shot('port');
      await page.selectOption('#address', 'lot0');
      await page.selectOption('#use', 'shop');
      await ready();
      const set = async (id, value) => {
        await page.fill(id, value);
        await page.press(id, 'Enter');
        await ready();
      };
      await set('#sign', 'SUN & SEA');
      assert.equal(await page.locator('#view').getAttribute('data-rebuilt'), '1');
      await tap('#turn');
      await ready();
      const x = Number(await page.inputValue('#x'));
      await set('#x', String(x + 1));
      await tap('#next');
      const removed = await page.inputValue('#address');
      await tap('#remove');
      await ready();
      await page.selectOption('#address', 'cross1');
      await page.locator('#pull').press('ArrowRight');
      await ready();
      const changes = await data();
      assert.equal(changes.edits.lot0.sign, 'SUN & SEA');
      assert.equal(changes.edits[removed], null);
      assert.equal(changes.streets.cross1, 0.5);
      await tap('#roll');
      await ready();
      const next = await data();
      assert.notEqual(next.seed, changes.seed);
      assert.deepEqual(next.edits, changes.edits);
      assert.deepEqual(next.streets, changes.streets);
      await page.selectOption('#address', 'lot0');
      await tap('#plus');
      await page.waitForTimeout(500);
      await shot('edited');
      await tap('#file');
      const download = page.waitForEvent('download');
      await tap('#save');
      const path = join(work, dev + '.json');
      await (await download).saveAs(path);
      await tap('#undo');
      await ready();
      await tap('#file');
      await page.locator('#import').setInputFiles(path);
      await ready();
      assert.deepEqual(await data(), next);
      await page.reload();
      last = 0;
      await ready();
      assert.deepEqual(await data(), next);
      await tap('#open');
      await page.waitForURL('**/studio/curbside.html?map=town-*');
      await page.locator('#drive').waitFor();
      await page.waitForTimeout(680);
      await shot('map');
      const map = await page.evaluate(() =>
        JSON.parse(localStorage['studio:curbside:1:' + new URLSearchParams(location.search).get('map')]),
      );
      assert.equal(map.lots.find((h) => h.id === 'lot0').sign, 'SUN & SEA');
      assert.ok(!map.lots.some((h) => h.id === removed));
      assert.ok(map.lots.length <= 40);
      if (phone) {
        await page.setViewportSize({ width: 844, height: 390 });
        await tap('#drive');
        await page.waitForURL('**/curbside-city/index.html?map=custom**');
        await page.waitForFunction(() => window.__fresnel?.stats?.().frames >= 3, null, { timeout: 240000 });
        await shot('drive');
        console.log('Curbside position', await page.evaluate(() => window.curbsideDemo.carPosition));
      }
      assert.deepEqual(errors, []);
      console.log(dev, 'town creation and handoff passed');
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
