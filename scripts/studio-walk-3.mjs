/** One clean browser profile per visitor. Only real buttons and links advance the walkthrough. */
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { createServer, preview } from 'vite';
import { launchGpuBrowser } from './headless-gpu.mjs';
const built = process.argv.includes('--built');
const server = built
  ? await preview({ preview: { port: 0, host: '127.0.0.1' }, logLevel: 'error' })
  : await createServer({ server: { host: '127.0.0.1', port: 0, hmr: false }, logLevel: 'error' });
if (!built) await server.listen();
const browser = await launchGpuBrowser();
const shots = process.env.ROADMAP_SHOTS;
if (shots) mkdirSync(shots, { recursive: true });
const bad = [];
const only = process.env.WALK?.split(',');
// A slow connection can leave the static toolbar on screen before its handlers arrive.
async function firstPaint() {
  const page = await browser.newPage({
    javaScriptEnabled: false,
    viewport: { width: 390, height: 844 },
    isMobile: true,
    hasTouch: true,
  });
  try {
    for (const path of ['home', 'curbside', 'director', 'index', 'world', 'towns', '../tethered/editor']) {
      await page.goto(new URL(path + '.html', server.resolvedUrls.local[0] + 'studio/').href);
      assert.ok(await page.locator('button').count(), path);
      assert.equal(
        await page
          .locator('button:visible, input:visible, select:visible, textarea:visible, [data-tether]:visible')
          .count(),
        0,
        path,
      );
      console.log('pre-script', path, 'pass');
    }
  } finally {
    await page.close();
  }
}
async function visit(phone) {
  const tier = phone ? 'phone' : 'high',
    width = phone ? 390 : 1280;
  const context = await browser.newContext({
    viewport: { width, height: phone ? 844 : 820 },
    hasTouch: phone,
    isMobile: phone,
  });
  if (phone) await context.addInitScript(() => Object.defineProperty(navigator, 'gpu', { value: undefined }));
  const home = server.resolvedUrls.local[0] + 'studio/home.html';
  let project;
  async function run(name, fn) {
    if (only && name !== 'home' && !only.includes(name)) return;
    const page = await context.newPage(),
      errors = [];
    page.setDefaultTimeout(35000);
    page.on('response', (r) => {
      if (r.status() >= 400) console.log(name, r.status(), r.url());
    });
    page.on('pageerror', (e) => errors.push(e.message.slice(0, 155)));
    page.on('console', (m) => {
      if (m.type() === 'error') errors.push(m.text().slice(0, 170));
    });
    const locate = (s) => (typeof s === 'string' ? page.locator(s) : s);
    const act = async (s) => locate(s)[phone ? 'tap' : 'click']();
    const btn = (name, root = page) => root.getByRole('button', { name, exact: true });
    const field = (name) => page.getByLabel(name, { exact: true });
    const wait = async (s) => locate(s).waitFor({ state: 'visible' });
    const choice = (t) => act(page.locator('dialog button', { hasText: t }).first());
    const go = (url) => page.goto(url ? new URL(url, home).href : home);
    const shot = async (label) => {
      await page.waitForTimeout(160);
      const size = await page.evaluate(() => document.documentElement.scrollWidth);
      if (shots)
        await page.screenshot({
          path: shots + '/' + tier + '-' + name + (label ? '-' + label : '') + '.png',
        });
      if (label !== 'fail') assert.ok(size <= width + 1, 'page spills horizontally by ' + (size - width));
    };
    const ready = () =>
      page.waitForFunction(
        () =>
          document.querySelector('#saved')?.textContent === '✓ Saved' &&
          !document.body.hasAttribute('aria-busy'),
      );
    const start = Date.now();
    try {
      await fn({ page, act, btn, field, wait, choice, go, shot, ready });
      await shot();
      assert.deepEqual(errors, []);
      console.log(tier, name, 'pass', Date.now() - start);
    } catch (e) {
      bad.push(tier + '-' + name);
      console.log(
        tier,
        name,
        'FAIL',
        e.message.slice(0, 430),
        errors.slice(0, 2),
        await page
          .locator('body')
          .innerText({ timeout: 1000 })
          .then((t) => t.slice(-260))
          .catch(() => ''),
      );
      await shot('fail').catch(() => {});
    } finally {
      await page.close();
    }
  }
  await run('home', async ({ go, act, field, btn, wait, page, shot }) => {
    await go();
    await wait('#project-new');
    await shot('start');
    await act('#project-new');
    await page.getByRole('combobox', { name: 'Template', exact: true }).selectOption('');
    await field('Name').fill('Shore');
    await act(btn('Create'));
    await wait(btn('Edit in Studio'));
    project = page.url();
    const file = page.waitForEvent('filechooser');
    await act(btn('Add a file'));
    await (await file).setFiles('tools/editor/music/songs/day-astral-drift.json');
    await wait(page.getByText('Score · Astral Drift', { exact: true }).first());
  });
  await run('music', async ({ go, act, field, wait, page }) => {
    await go();
    await act('[href="./music.html"]');
    await wait('#score .mp-play');
    const v = await field('Track name').inputValue();
    await act('#name');
    await field('Track name').fill('The promenade');
    await act('#tempo');
    await act('#undo');
    assert.equal(await field('Track name').inputValue(), v);
  });
  await run('curbside', async ({ go, act, wait, btn, page }) => {
    await go();
    await act(page.locator('#curbside-new a[href*="curbside"]').first());
    await act('#newTown');
    await wait('#newSheet[open]');
    await act(btn('Cancel'));
    await act('#plus');
  });
  await run('director', async ({ go, act, wait, page }) => {
    await go();
    await act('[href="./director.html"]');
    await wait(page.locator('#tabs button').first());
    const v = await page.locator('#zoom').innerText();
    await act('#zoom');
    await page.waitForFunction((old) => document.querySelector('#zoom').innerText !== old, v);
  });
  await run('tether', async ({ go, act, wait }) => {
    await go();
    await act('[href*="editor.html?new"]');
    if (!phone) await act('#ap-launch');
    await wait('#arena-panel[open] .ap-plan');
    await act('#arena-panel [data-tab=look]');
    await wait('.ap-look');
    await act('#arena-panel [data-tab=weapons]');
    await wait('.ap-weapons');
    await act('#arena-panel [data-tab=plan]');
    await wait('.ap-plan');
  });
  await run('world', async ({ go, act, wait }) => {
    await go();
    await act('[href*="world.html?world=sample"]:visible >> nth=0');
    await act('#worldMenu');
    await wait('[data-action=export]');
  });
  await run('scene', async ({ go, act, wait, page }) => {
    await go();
    await act('[href="./index.html"]');
    await wait(phone ? '#sceneTab' : '#add');
    if (!(await page.locator('#add').isVisible())) await act('#sceneTab');
    await act('#add');
    if (phone && !(await page.locator('#undo').isVisible())) await act('#sceneTab');
    await act('#undo');
  });
  await run('town', async ({ go, act, wait }) => {
    await go();
    await act('[href="./towns.html"]');
    await act('#plus');
    await act('#fit');
    await wait('#view[data-ready]:not([data-busy])');
  });
  await run('room', async ({ go, act, wait, page }) => {
    await go('towns.html');
    await page.locator('#address').selectOption('lot5');
    await act('#room');
    await act('#reroll');
    await act('#undoRoom');
    await act('#cancelRoom');
    await wait('#address');
    await wait('#view[data-ready]:not([data-busy])');
  });
  await run('roads', async ({ go, act, wait }) => {
    await go('world.html?world=roads');
    await act('#style');
    await wait('#settings[open]');
    await act('#cancel');
    await act('#light');
  });
  await run('trees', async ({ go, act, btn, wait }) => {
    await go('trees.html');
    await act(btn('Roll seed'));
    await wait(btn('Get GLB'));
    await wait('.treeShop:not([aria-busy=true])');
  });
  for (const [name, button] of [
    ['trees', 'Roll seed'],
    ['building', '⚄ Vary design'],
    ['vehicle', 'Roll dice'],
  ]) {
    await run('model-' + name, async ({ go, act, btn, wait, page, choice }) => {
      await go();
      await act('[data-design=' + name + ']');
      if (project) await choice('Shore');
      await act(btn(button).last());
      await wait(btn('Save ' + (name === 'trees' ? 'tree' : name)).last());
      if (name !== 'vehicle') {
        await wait('.treeShop:not([aria-busy=true])');
        // Shared tree CSS can collapse the building viewport only in bundled pages.
        const pane = await page.locator('.treeShop[open] .treePane').boundingBox();
        assert.ok(pane && pane.height >= 165 && pane.width >= 300, JSON.stringify(pane));
        console.log(tier, name, 'viewport', pane.width, pane.height);
      }
    });
  }
  for (const tool of ['Missions', 'Stories', 'Sound desk', 'Extensions', 'Teamwork', 'Publish game']) {
    await run(tool.toLowerCase().replace(' ', '-'), async ({ go, act, btn, field, wait, choice, page }) => {
      await go(project);
      await act(btn(tool));
      if (tool === 'Missions') {
        await choice('Signal Ridge');
        await field('Reward').fill('325');
        await field('Reward').blur();
        await act(btn('Undo'));
        assert.equal(await field('Reward').inputValue(), '250');
      } else if (tool === 'Stories') {
        await choice('Beacon Pass');
        const branch = page.getByLabel('Branch on').first();
        await branch.selectOption('seconds');
        await act(btn('Undo'));
        assert.equal(await branch.inputValue(), 'reply');
      } else if (tool === 'Sound desk') {
        const root = page.locator('.mix-desk');
        await field('Project sound').selectOption({ label: 'Song · Score · Astral Drift' });
        await act(btn('Before', root));
        await act(btn('After', root));
      } else await wait(page.locator('dialog[open]').last());
    });
  }
  for (const [key, title] of Object.entries({
    hud: 'HUD & menu',
    motion: 'Motion graph',
    behavior: 'TypeScript behavior',
    effects: 'Blank scene',
    components: 'Fleet workshop',
    island: 'Coastal island',
  })) {
    await run(key, async ({ go, act, btn, wait, choice, page, ready }) => {
      await go(project);
      await act(btn('Edit in Studio'));
      await ready();
      await act('#new');
      await choice(title);
      await act(btn('Create'));
      if (!['motion', 'behavior'].includes(key)) await ready();
      if (key === 'motion') {
        await act(btn('Transitions'));
        await act(btn('Add transition'));
        await wait(btn('Preview link 3'));
      }
      if (key === 'behavior') {
        await act(btn('Check'));
        await wait(page.getByText(/Checked|Draft checked/).first());
      }
      if (key === 'hud') {
        await act(btn('Safe areas'));
        await act(btn('Safe areas'));
      }
      if (key === 'components') {
        if (phone) await act('[data-for=inspector]');
        await act(btn('Open prefab'));
      }
      if (key === 'effects') {
        if (phone) await act('[data-for=tree]');
        await act('#add');
        await choice('Box');
        await page.locator('#tree [data-node]').first().waitFor({ state: 'attached' });
        await ready();
        if (phone && !(await page.locator('#inspector.open').count())) await act('[data-for=inspector]');
        await act(btn('Material shelf'));
        await act('[data-recipe=marble]');
        await act(btn('Cancel'));
        await page.locator('.finishes').waitFor({ state: 'detached' });
        await ready();
        if (phone) await act('[data-for=inspector]');
        await act(btn('Effects designer'));
        await wait('.fireDesigner canvas[data-ready=true]');
        await act(btn('Night', page.locator('.fireDesigner')));
      }
      if (key === 'island') {
        await act('#play');
        await wait(page.getByRole('button', { name: /Stop/ }).first());
      }
    });
  }
  await context.close();
}
try {
  await firstPaint();
  for (const phone of [true, false])
    if (!process.argv.includes(phone ? '--high' : '--phone')) await visit(phone);
} finally {
  await browser.close();
  if (built) server.httpServer.close();
  else await server.close();
}
assert.deepEqual(bad, []);
