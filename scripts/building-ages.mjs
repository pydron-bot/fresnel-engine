import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { createServer, preview } from 'vite';
import { launchGpuBrowser } from './headless-gpu.mjs';

const shots = process.env.ROADMAP_SHOTS;
if (shots) mkdirSync(shots, { recursive: true });
const built = process.argv.includes('--preview');
const local = { host: '127.0.0.1', port: 0 };
const host = built
  ? await preview({ preview: local })
  : await createServer({ server: { ...local, hmr: false }, logLevel: 'error' });
if (!built) await host.listen();
const browser = await launchGpuBrowser();
try {
  for (const phone of [true, false]) {
    if (process.argv.includes(phone ? '--high' : '--phone')) continue;
    const tier = phone ? 'phone' : 'high',
      backend = phone ? 'webgl' : 'webgpu';
    const page = await browser.newPage({
      viewport: phone ? { width: 390, height: 844 } : { width: 1080, height: 700 },
      hasTouch: phone,
      isMobile: phone,
    });
    const errors = [];
    page.on('pageerror', (e) => {
      console.log(e.message);
      errors.push(e.message);
    });
    page.on('console', (m) => {
      if (m.type() === 'error') {
        console.log(m.text().slice(0, 200));
        errors.push(m.text().slice(0, 180));
      }
    });
    page.setDefaultTimeout(50000);
    const click = async (b) => (typeof b === 'string' ? page.locator(b) : b)[phone ? 'tap' : 'click']();
    const btn = (name) => page.getByRole('button', { name, exact: true });
    const field = (name) => page.getByLabel(name, { exact: true });
    const shot = async (tag) => shots && page.screenshot({ path: shots + '/' + tier + '-' + tag + '.png' });
    const base = host.resolvedUrls.local[0];
    const edit = async () => {
      await field('Year built').fill('1500');
      await field('Year viewed').fill('2100');
      await field('Wealth').fill('82');
      await field('Upkeep').fill('8');
    };
    try {
      for (const style of process.argv.includes('--studio-only') ? [] : ['cottage', phone ? 'hospital' : 'yard']) {
        await page.goto(
          base + 'features/buildings/index.html?style=' + style + '&tier=' + tier + '&backend=' + backend,
        );
        const ready = () => page.waitForFunction(() => (window.__district ?? window.__cottages)?.ready);
        await ready();
        await click('#edit');
        await edit();
        await click('#close');
        await page.waitForTimeout(400);
        await ready();
        const metrics = await page.evaluate(() => {
          const p = window.__district ?? window.__cottages;
          const { drawCalls, triangles } = p.renderer.info.render;
          return { drawCalls, triangles, backend: p.renderer.backend.isWebGPUBackend ? 'webgpu' : 'webgl' };
        });
        console.log(tier, style, metrics);
        assert.equal(metrics.backend, backend);
        assert.ok(metrics.drawCalls > 0 && metrics.triangles > 100);
        assert.ok(await page.evaluate(()=>document.querySelector("#edit").getBoundingClientRect().top >= document.querySelector(".lab-bar").getBoundingClientRect().bottom));
        await shot(style);
        await page.keyboard.press('t');
        await page.waitForFunction(() => new URLSearchParams(location.search).get('after') === '0');
        await page.waitForTimeout(350);
        await ready();
        await click('#edit');
        assert.equal(
          await field('Year viewed').evaluate((e) => e.previousElementSibling.textContent),
          'Original',
        );
        await click('#close');
        await page.keyboard.press('t');
        await page.waitForTimeout(350);
        await ready();
        await click('#edit');
        assert.equal(await field('Year viewed').inputValue(), '2100');
        await click('#close');
      }
      await page.goto(base + 'studio/home.html');
      await click('#project-new');
      await field('Name').fill('Through time');
      await page.getByRole('combobox', { name: 'Template', exact: true }).selectOption('');
      await click(btn('Create'));
      await click(btn('Edit in Studio'));
      const ready = () =>
        page.waitForFunction(
          () =>
            document.querySelector('#saved')?.textContent === '✓ Saved' &&
            !document.body.hasAttribute('aria-busy'),
        );
      const grown = () => page.locator('.buildShop:not([aria-busy])').waitFor();
      const choice = (text) => click(page.locator('dialog button', { hasText: text }));
      await ready();
      await click('#new');
      await choice('Trail valley');
      await click(btn('Create'));
      await ready();
      await page.locator('#tree [data-node]').first().waitFor({ state: 'attached' });
      await ready();
      await click('#new');
      await choice('Building designer');
      // A late shared tree stylesheet used to assign the preview row to the style strip.
      await page.locator('.buildShop[open]').waitFor();
      const pane = await page.locator('.buildShop .treePane').boundingBox();
      assert.ok(pane && pane.height >= 165 && pane.width >= 300, JSON.stringify(pane));
      await grown();
      await click('[data-kind=station]');
      await grown();
      await edit();
      await grown();
      await click('.buildShop [data-undo]');
      assert.notEqual(await field('Upkeep').inputValue(), '8');
      await click('.buildShop [data-redo]');
      await grown();
      assert.equal(await field('Upkeep').inputValue(), '8');
      await shot('designer');
      await click('.buildShop [data-save]');
      await page.locator('.buildShop').waitFor({ state: 'hidden' });
      await click(btn('Place in scene'));
      await ready();
      await page.reload();
      await ready();
      if (phone) await click('[data-for=assets]');
      await click(page.locator('#files').getByRole('button', { name: 'Station hall', exact: true }));
      await click(btn('Edit building'));
      await grown();
      assert.equal(await field('Year built').inputValue(), '1500');
      assert.equal(await field('Year viewed').inputValue(), '2100');
      assert.equal(await field('Upkeep').inputValue(), '8');
      assert.equal(await page.locator('[data-kind=station]').getAttribute('aria-pressed'), 'true');
      assert.deepEqual(errors, []);
      console.log(tier, 'reloaded');
    } catch (e) {
      await shot('error');
      console.log((await page.locator('body').innerText()).slice(-420));
      throw e;
    } finally {
      await page.close();
    }
  }
} finally {
  await browser.close();
  if (built) host.httpServer.close();
  else await host.close();
}
