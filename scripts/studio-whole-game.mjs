import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, statSync, readFileSync, rmSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { pathToFileURL } from 'node:url';
import { createServer, preview } from 'vite';
import { launchGpuBrowser } from './headless-gpu.mjs';

const work = mkdtempSync(join(tmpdir(), 'studio-game-'));
const shots = process.argv.find((a) => a.startsWith('--shots='))?.slice(8);
if (shots) mkdirSync(shots, { recursive: true });
const production = process.argv.includes('--preview');
const server = production
  ? await preview({ preview: { host: '127.0.0.1', port: 0 } })
  : await createServer({
      configFile: 'vite.config.ts',
      logLevel: 'error',
      server: { host: '127.0.0.1', port: 0, hmr: false },
    });
const errors = [];
let browser;
const high = process.argv.includes('--high');
const press = high ? 'click' : 'tap';
const phone = high
  ? { viewport: { width: 1080, height: 680 }, hasTouch: false, isMobile: false }
  : { viewport: { width: 390, height: 780 }, hasTouch: true, isMobile: true };
async function photo(page, name) {
  if (shots) await page.screenshot({ path: join(shots, name + '.png') });
}
function log(page) {
  page.setDefaultTimeout(15000);
  page.on('pageerror', (e) => {
    errors.push(e.message);
    console.error(e.stack?.slice(0, 400));
  });
  page.on('console', (m) => {
    if (['warning', 'error'].includes(m.type()))
      console.log(m.type(), m.text().slice(0, 180), m.location().url.slice(-80));
  });
  page.on('requestfailed', (r) => {
    if (r.url().startsWith('file:')) errors.push(r.url());
    console.log('failed', r.url().slice(0, 140));
  });
}
async function author(family) {
  const driving = family === 'curbside';
  const page = await browser.newPage(phone);
  log(page);
  const title = driving ? 'Coast Road' : 'Orbit Cup';
  const click = (name) =>
    (name === 'Whole game' ? page : page.locator('dialog'))
      .getByRole('button', { name, exact: typeof name === 'string' })
      [press]();
  const fill = async (value, next) => {
    await page.locator('dialog input').fill(value);
    await click(next);
  };
  try {
    await page.goto(server.resolvedUrls.local[0] + 'studio/home.html');
    await page[press]('#project-new');
    await fill('New game', 'Create');
    await page.waitForURL('**/project.html?id=p-*');
    await click('Whole game');
    await click(driving ? /^Curbside/ : /^TETHER/);
    for (const [i, name] of (driving ? ['Bay', 'Ridge'] : ['Comet', 'Moon']).entries()) {
      await click(driving ? 'New town' : 'New arena');
      if (!driving) await click(i ? 'Railhead' : 'Refinery Yard');
      await fill(name, 'Add');
      if (!i) {
        await click('Title');
        await fill(title, 'Save');
      }
    }
    if (driving) {
      await click('Link towns');
      await click('Bay');
      await click(/^west/);
      await click(/^east/);
      await click('Add job');
      await click('Bay');
      await fill('Take the coast road', 'Next');
      await click('Add job');
      await click('Place model');
      const chooser = page.waitForEvent('filechooser');
      await click('Ridge');
      await (await chooser).setFiles('examples/public/studio-samples/trail-windmill.glb');
      await click('Place model');
    } else {
      await click('Weapons');
      await click(/^weapons\.carbine\.spawnAmmo/);
      await fill('45', 'Set');
      await click(/^Starts in/);
      await click('Moon');
    }
    await click('Back to project');
    await page.reload();
    await click('Whole game');
    await click(driving ? /^Curbside/ : /^TETHER/);
    await page.getByRole('heading', { name: title }).waitFor();
    await photo(page, family + '-project');
    assert(await page.locator('dialog').evaluate((el) => el.scrollWidth <= el.clientWidth));
    if (!process.argv.includes('--folder-only')) {
      await click('Play');
      const f = page.frameLocator('iframe');
      await f.locator('#game-levels').waitFor({ state: 'attached', timeout: 150000 });
      await ready(
        page.frames().find((f) => f.url().includes('/players/')),
        driving,
      );
      await photo(page, family + '-preview');
      await click('End play');
    }
    await click('Export');
    const link = page.locator('dialog a[download]');
    await link.waitFor({ timeout: 120000 });
    const download = page.waitForEvent('download');
    await link[press]();
    const zip = join(work, family + '.zip');
    await (await download).saveAs(zip);
    const root = join(work, family);
    execFileSync('python3', ['-m', 'zipfile', '-e', zip, root]);
    const size = (p) => statSync(join(root, p)).size;
    console.log(
      family,
      'ZIP',
      statSync(zip).size,
      'page',
      size('index.html'),
      'menu',
      size('settings.js'),
      'player',
      size('players/' + family + '.js') + size('players/' + family + '.html'),
      'levels',
      [0, 1].map((i) => size('levels/' + i + '.js')),
    );
    if (driving) assert(readFileSync(join(root, 'levels/0.js'), 'utf8').includes('Take the coast road'));
    return root;
  } catch (e) {
    console.log((await page.locator('body').innerText()).slice(-530));
    await photo(page, 'failure');
    throw e;
  } finally {
    await page.close();
  }
}
async function ready(frame, driving) {
  await frame.waitForFunction(
    driving
      ? () => window.__fresnel?.stats?.().frames >= 3
      : () => {
          // The custom map ID is assigned while the old view may still cover the arena.
          const app = window.__tether;
          return (
            app?.match?.world?.map?.id?.startsWith('custom:') &&
            app.match.world.time > 1 &&
            !app.renderer.busy &&
            !app.recovery.active &&
            !app.recovery.gaveUp &&
            document.querySelector('#view-status')?.hidden
          );
        },
    null,
    { timeout: 180000 },
  );
}
async function test(family, root) {
  const driving = family === 'curbside';
  const page = await browser.newPage({ ...phone, offline: true });
  log(page);
  const levels = [],
    requests = [];
  page.on('request', (r) => {
    const url = r.url();
    if (url.startsWith('file:') && url.includes('/levels/')) levels.push(url.split('/').at(-1));
    if (url.startsWith('http')) errors.push(url);
    if (url.startsWith('file:')) requests.push(url.split('?')[0]);
  });
  try {
    await page.goto(pathToFileURL(join(root, 'index.html')).href);
    await photo(page, family + '-title');
    await page.getByText('Play', { exact: true })[press]();
    for (const i of driving ? [0, 1] : [1, 0]) {
      const timer = setInterval(async () => {
        try {
          console.log(
            'waiting',
            await page.evaluate(() => [
              document.body.innerText.slice(-140),
              window.__fresnel?.stats?.().frames,
              window.__tether?.match?.world?.map?.id,
            ]),
            requests.length,
          );
        } catch {}
      }, 15000);
      try {
        await ready(page, driving);
      } finally {
        clearInterval(timer);
      }
      assert.deepEqual(levels, [i + '.js']);
      levels.length = 0;
      if (driving) assert.equal(await page.locator('#rotate:visible').count(), 0);
      if (driving && i === 1) {
        await page.waitForFunction(() => window.curbsideDemo.scene.getObjectByName('town-model-0') != null);
        assert((await page.evaluate(() => window.curbsideDemo.carPosition.x)) > 65);
      }
      if (!driving) {
        assert.deepEqual(
          await page.evaluate(() => [
            window.__tether.match.world.map.id,
            window.__tether.tuning.getValue('weapons.carbine.spawnAmmo'),
          ]),
          ['custom:stage-' + i, 45],
        );
      }
      await page.waitForTimeout(1800);
      console.log(
        'level',
        i,
        'local bytes requested',
        [...new Set(requests)].reduce((n, url) => n + statSync(new URL(url)).size, 0),
      );
      requests.length = 0;
      await photo(page, family + '-' + i);
      if (driving && i === 0) {
        await page.locator('.dlg-ok')[press]();
        await page.waitForFunction(
          () => window.curbsideDemo.getActiveJob()?.job.title === 'Take the coast road',
        );
        await photo(page, 'bay-job');
        await page.locator('#game-road')[press]();
      }
      if (!driving && i === 1) {
        await page.locator('#game-levels')[press]();
        await page.getByText('Comet', { exact: true })[press]();
      }
    }
  } finally {
    await page.close();
  }
}
async function both() {
  const page = await browser.newPage(phone);
  log(page);
  page.setDefaultTimeout(75000);
  const click = async (name) =>
    page
      .getByRole('button', { name, exact: typeof name === 'string' })
      .last()
      [press]();
  try {
    await page.goto(server.resolvedUrls.local[0] + 'studio/home.html');
    await page[press]('#project-new');
    await page.getByLabel('Name', { exact: true }).fill('Crossing');
    await page.getByRole('combobox', { name: 'Template', exact: true }).selectOption('');
    await click('Create');
    const chooser = page.waitForEvent('filechooser');
    await click('Add a file');
    await (await chooser).setFiles('tools/editor/music/songs/day-astral-drift.json');
    await page.getByText('Score · Astral Drift', { exact: true }).first().waitFor();
    await click('Whole game');
    await click(/^TETHER/);
    await click('New arena');
    await click('Railhead');
    await page.locator('dialog input').fill('Comet');
    await click('Add');
    await click('Back to project');
    await click('Whole game');
    await click(/^Curbside/);
    await click('Town and rooms');
    await click(/^Furnished sample/);
    await click(/^Soundtrack/);
    await click(/^Score · Astral Drift/);
    await click('Place effect');
    await click('Cedar Bay');
    await page.locator('[data-attach]')[press]();
    await page.locator('dialog form button')[press]();
    await page
      .locator('dialog')
      .getByRole('button', { name: /^Edit .* · Cedar Bay/ })
      .waitFor();
    await click('Back to project');
    await page.reload();
    await click('Whole game');
    await click(/^Curbside/);
    await page
      .locator('dialog')
      .getByRole('button', { name: /^Soundtrack · Score/ })
      .waitFor();
    await photo(page, 'crossing-project');
    await click('Export both');
    const link = page.locator('dialog a[download]');
    await link.waitFor({ timeout: 150000 });
    const download = page.waitForEvent('download');
    await link[press]();
    const zip = join(work, 'crossing.zip'),
      root = join(work, 'crossing');
    await (await download).saveAs(zip);
    execFileSync('python3', ['-m', 'zipfile', '-e', zip, root]);
    console.log('Both ZIP bytes', statSync(zip).size, 'song', statSync(join(root, 'score.js')).size);
    const files = new Set();
    page.on('request', (r) => {
      if (r.url().startsWith('file:')) files.add(r.url().split('?')[0]);
      else if (r.url().startsWith('http')) errors.push(r.url());
    });
    await page.context().setOffline(true);
    await page.goto(pathToFileURL(join(root, 'index.html')).href);
    await page.getByText('Comet', { exact: true }).waitFor();
    await photo(page, 'both-title');
    if (high) await page.getByText('Play', { exact: true }).evaluate((a) => (a.href += '&tier=high'));
    console.log('Starting town');
    await page.getByText('Play', { exact: true })[press]();
    await ready(page, true);
    console.log('Town loaded');
    await page.waitForFunction(() => Number(document.body.dataset.gameEffects) > 0);
    console.log('Game effects active');
    assert.ok(![...files].some((x) => x.endsWith('score.js') || x.endsWith('tether-0.js')));
    await page[press]('#game-levels');
    await page[press]('#game-score');
    await page.waitForFunction(
      () => document.querySelector('#game-score').textContent === 'Stop project sound',
    );
    console.log('Soundtrack playing');
    await photo(page, 'both-menu');
    await page[press]('#game-score');
    await page
      .getByRole('button', { name: /^Visit / })
      .first()
      [press]();
    await page.locator('#game-room canvas').waitFor();
    await page.waitForTimeout(1500);
    await photo(page, 'both-room');
    await page[press]('#game-room button');
    console.log(
      'Town bytes',
      [...files].reduce((n, url) => n + statSync(new URL(url)).size, 0),
    );
    files.clear();
    await click('Arenas · Comet');
    await ready(page, false);
    assert.ok([...files].some((url) => url.endsWith('tether-0.js')));
    console.log(
      'Arena bytes',
      [...files].reduce((n, url) => n + statSync(new URL(url)).size, 0),
    );
    await photo(page, 'both-arena');
    await page[press]('#game-levels');
    await page.getByRole('button', { name: 'Towns · Cedar Bay' }).waitFor();
  } catch (e) {
    console.error((await page.locator('body').innerText()).slice(-560));
    await photo(page, 'both-failed');
    throw e;
  } finally {
    await page.close();
  }
}
try {
  if (!production) await server.listen();
  browser = await launchGpuBrowser();
  if (process.argv.includes('--both')) await both();
  else
    for (const family of ['curbside', 'tether']) {
      if (process.argv.includes('--' + (family === 'tether' ? 'curbside' : 'tether'))) continue;
      console.log(family, 'author');
      const root = await author(family);
      console.log(family, 'offline');
      await test(family, root);
    }
  assert.deepEqual(errors, []);
} finally {
  await browser?.close();
  if (production) server.httpServer.close();
  else await server.close();
  rmSync(work, { force: true, recursive: true });
}
