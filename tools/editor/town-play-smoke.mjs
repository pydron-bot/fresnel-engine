import { preview } from 'vite';
import { launchGpuBrowser } from '../../scripts/headless-gpu.mjs';
import { mkdirSync, mkdtempSync, readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createServer } from 'node:http';
import assert from 'node:assert/strict';
import { jpegjs } from 'playwright-core/lib/utilsBundle';
const server = await preview({
  configFile: 'tools/editor/vite.config.ts',
  preview: { host: '127.0.0.1', port: 0 },
});
const browser = await launchGpuBrowser();
const folder = process.env.ROADMAP_SHOTS;
const gpu = process.argv.includes('--webgpu');
if (folder) mkdirSync(folder, { recursive: true });
try {
  for (const phone of [true, false]) {
    const label = phone ? 'touch' : 'desktop',
      errors = [];
    const page = await browser.newPage({
      hasTouch: phone,
      viewport: phone ? { width: 844, height: 390 } : { width: 1120, height: 740 },
    });
    page.on('pageerror', (e) => {
      console.error(e.message);
      errors.push(e.message);
    });
    page.on('console', (m) => {
      if (m.type() === 'error') console.error(m.text().slice(0, 160));
    });
    const session = await page.context().newCDPSession(page);
    const tap = (s) => (phone ? page.tap(s) : page.click(s));
    const ready = () =>
      page.waitForFunction(
        () => window.__roads?.view.metrics.ready && window.__roads.view.metrics.draws > 0,
        null,
        { timeout: 90000 },
      );
    const point = async (s, x = 0, y = 0) => {
      const b = await page.locator(s).boundingBox();
      return { x: b.x + b.width / 2 + x, y: b.y + b.height / 2 + y };
    };
    const touch = (...points) =>
      session.send('Input.dispatchTouchEvent', {
        type: points.length ? 'touchStart' : 'touchEnd',
        touchPoints: points.map((p, id) => ({ ...p, id })),
      });
    async function shot(name) {
      await page.waitForTimeout(400);
      const m = await page.evaluate(() => window.__roads.view.metrics);
      console.log(label, name, m.draws, m.triangles, m.pipelines, m.backend);
      assert.ok(!m.failed && m.draws <= 165 && m.triangles <= 310000 && m.pipelines === 0);
      assert.equal(m.backend, gpu ? 'WebGPU' : 'WebGL 2');
      const bytes = await page.screenshot({
        type: 'jpeg',
        path: folder ? folder + '/' + label + '-' + name + '.jpg' : undefined,
      });
      const { width, height, data } = jpegjs.decode(bytes);
      const colors = new Set();
      for (let x = Math.floor(width / 4); x < width * 0.75; x += 5)
        for (let y = Math.floor(height / 4); y < height * 0.75; y += 5) {
          const i = (y * width + x) * 4;
          colors.add((data[i] >> 3) * 1024 + (data[i + 1] >> 3) * 32 + (data[i + 2] >> 3));
        }
      assert.ok(colors.size > 40, 'empty town viewport');
    }
    const query = '&probe' + (gpu ? '' : '&webgl');
    await page.goto(server.resolvedUrls.local[0] + 'world.html?world=town' + query);
    await ready();
    const sketch = () => page.evaluate(() => window.__roads.project.document);
    const saved = await sketch();
    await tap('#walk');
    async function play(prefix) {
      const pos = () =>
        page.evaluate(() => {
          const s = window.__roads.view.session;
          const { x, y, z } = s.player;
          return { x, y, z, slot: s.slot, near: s.nearby, count: s.count };
        });
      const start = await pos();
      console.log('start', start);
      await shot(prefix + 'walk');
      assert.ok(start.near >= 0);
      if (phone) await tap('#townDoor');
      else await page.keyboard.press('e');
      const seated = await pos();
      assert.equal(seated.slot, start.near);
      if (phone) await touch(await point('#townStick', 6, 0), await point('#gas'));
      else await page.keyboard.down('w');
      await page.waitForFunction((p) => {
        const s = window.__roads.view.session.player;
        return Math.hypot(s.x - p.x, s.z - p.z) > 1.2;
      }, seated);
      if (phone) await touch();
      else await page.keyboard.up('w');
      await shot(prefix + 'drive');
      if (phone) await touch(await point('#brake'));
      else await page.keyboard.down('s');
      await page.waitForFunction(() => {
        const v = window.__roads.view.session.driving;
        return Math.hypot(v.vx, v.vz) < 1;
      });
      if (phone) await touch();
      else await page.keyboard.up('s');
      await tap('#townDoor');
      if ((await pos()).slot >= 0)
        console.log(
          'Exit requested',
          await page.evaluate(() => {
            const s = window.__roads.view.session;
            return [s.driving?.vx, s.driving?.vz, document.querySelector('.townPad output')?.textContent];
          }),
        );
      await page.waitForFunction(() => window.__roads.view.session.slot < 0);
      const exit = await pos();
      if (phone) await touch(await point('#townStick', 0, -32));
      else await page.keyboard.down('w');
      await page.waitForFunction((p) => {
        const s = window.__roads.view.session.player;
        return Math.hypot(s.x - p.x, s.z - p.z) > 0.35;
      }, exit);
      if (phone) await touch();
      else await page.keyboard.up('w');
      if (phone) await page.setViewportSize({ width: 390, height: 780 });
      await shot(prefix + 'exit');
    }
    await play('');
    await tap('#leaveTown');
    if (!phone) {
      // On foot Escape is the same as Stop, once, also held down. Undo has nothing on screen to act on.
      await tap('#walk');
      await page.keyboard.press('Control+z');
      assert.equal(await page.locator('.townPad').count(), 1);
      await page.keyboard.down('Escape');
      await page.keyboard.down('Escape');
      await page.keyboard.up('Escape');
      assert.equal(await page.locator('.townPad').count(), 0);
      assert.equal(await page.evaluate(() => window.__roads.view.mode), 'play');
      for (const id of ['#town', '#walk', '#edit']) assert.ok(await page.locator(id).isVisible(), id);
    }
    assert.deepEqual(await sketch(), saved);
    assert.equal(await page.locator('.townPad').count(), 0);
    if (phone) await page.setViewportSize({ width: 844, height: 390 });
    await page.fill('#hour', '19');
    await tap('#town');
    await page.fill('#people', '9');
    await tap('#saveTown');
    await ready();
    const published = await sketch();
    assert.equal(published.town.people, 9);
    await tap('#town');
    await tap('summary:text-is("Town files")');
    const pending = page.waitForEvent('download', { timeout: 60000 });
    await tap('#exportTown');
    const download = await pending;
    const path = await download.path();
    const extracted = mkdtempSync(join(tmpdir(), 'town-game-'));
    execFileSync('python3', [
      '-c',
      `import zipfile,sys
with zipfile.ZipFile(sys.argv[1]) as z:
 assert sorted(z.namelist())==['index.html','player.js']
 z.extractall(sys.argv[2])`,
      path,
      extracted,
    ]);
    const requests = [];
    const site = createServer((req, res) => {
      const name = req.url.split('?')[0].slice('/games/harbour/'.length);
      if (!['index.html', 'player.js'].includes(name)) {
        res.writeHead(404).end();
        return;
      }
      res.setHeader('Content-Type', name.endsWith('.js') ? 'application/javascript' : 'text/html');
      res.end(readFileSync(join(extracted, name)));
    });
    await new Promise((resolve) => site.listen(0, '127.0.0.1', resolve));
    try {
      const url = 'http://127.0.0.1:' + site.address().port + '/games/harbour/';
      await page.route('**/*', (route) => {
        const address = route.request().url();
        requests.push(address.split('?')[0]);
        return address.startsWith(url) ? route.continue() : route.abort();
      });
      console.log(
        'published bytes',
        readFileSync(join(extracted, 'index.html')).length,
        readFileSync(join(extracted, 'player.js')).length,
      );
      assert.ok(readFileSync(join(extracted, 'index.html')).length < 16000);
      await page.goto(url + 'index.html?standalone' + query);
      await page.waitForSelector('#start', { timeout: 90000 });
      await tap('#start');
      await ready();
      assert.deepEqual(await sketch(), published);
      assert.equal(await page.evaluate(() => window.__roads.view.metrics.hour), 19);
      await play('web-');
      assert.deepEqual(requests, [url + 'index.html', url + 'player.js']);
    } finally {
      site.close();
    }
    assert.deepEqual(errors, []);
    await page.close();
  }
} finally {
  await browser.close();
  await server.close();
}
