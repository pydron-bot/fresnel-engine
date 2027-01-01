// Drive the two town design lessons without replacing any saved drafts.
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { createServer } from 'vite';
import { launchGpuBrowser } from '../headless-gpu.mjs';

const out = process.env.ROADMAP_SHOTS || mkdtempSync(join(tmpdir(), 'studio-pages-'));
mkdirSync(out, { recursive: true });
const host = await createServer({
  configFile: 'vite.config.ts',
  logLevel: 'error',
  server: { hmr: false, host: '127.0.0.1', port: 0 },
});
let browser;
try {
  await host.listen();
  browser = await launchGpuBrowser();
  for (const mode of ['land', 'building']) {
    if (process.argv[2] && process.argv[2] !== mode) continue;
    const p = await browser.newPage({ viewport: { width: 1280, height: 830 } });
    p.setDefaultTimeout(90000);
    await p.addInitScript(() => {
      if (location.pathname.endsWith('/shell.html')) {
        const u = new URL(location.href);
        u.searchParams.set('backend', 'webgl');
        history.replaceState(null, '', u);
      }
    });
    const errors = [];
    p.on('pageerror', (e) => errors.push(e.message));
    const btn = (name) => p.getByRole('button', { name, exact: true });
    const field = (name) => p.getByLabel(name, { exact: true });
    const capture = async (name) => {
      await p.evaluate(
        () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))),
      );
      await p.screenshot({ path: join(out, name + '.png') });
    };
    const base = host.resolvedUrls.local[0] + 'studio/';
    if (mode === 'land') {
      await p.goto(base + 'world.html?world=town&webgl&probe');
      const ready = () =>
        p.waitForFunction(() => window.__roads?.view.metrics.ready && window.__roads.view.metrics.triangles > 5000);
      await ready();
      await p.click('#land');
      await p.selectOption('#shape', '');
      await p.selectOption('#landTool', 'ridge');
      await p.fill('#amountLand', '7');
      await capture('land-controls');
      await p.click('#saveLand');
      const points = await p.evaluate(() => {
        const { view } = window.__roads,
          r = view.canvas.getBoundingClientRect();
        return [-9, 44].map((x) => {
          const [a, b] = view.screen({ x, y: 0, z: -38 });
          return [a + r.left, b + r.top];
        });
      });
      await p.mouse.move(...points[0]);
      await p.mouse.down();
      await p.mouse.move(...points[1], { steps: 6 });
      await p.mouse.up();
      await ready();
      const amount = () => p.evaluate(() => window.__roads.project.town.land?.shapes[0]?.amount);
      assert.equal(await amount(), 7);
      await p.click('#undo');
      await ready();
      assert.equal(await amount(), undefined);
      await p.click('#redo');
      await ready();
      assert.equal(await amount(), 7);
      await capture('land');
    } else {
      await p.goto(base + 'home.html');
      await p.click('#project-new');
      await field('Name').fill('Overlook');
      await p.getByRole('combobox', { name: 'Template', exact: true }).selectOption('');
      await btn('Create').click();
      await btn('Edit in Studio').click();
      const ready = () =>
        p.waitForFunction(
          () => document.getElementById('saved')?.textContent === '✓ Saved' && !document.body.hasAttribute('aria-busy'),
        );
      await ready();
      const add = async (text) => {
        await p.click('#new');
        await p.locator('dialog button', { hasText: text }).click();
      };
      await add('Trail valley');
      await btn('Create').click();
      await ready();
      const rows = p.locator('#tree [data-node]');
      await rows.first().waitFor({ state: 'attached' });
      await ready();
      await add('Building designer');
      const done = () => p.locator('.buildShop:not([aria-busy])').waitFor();
      await done();
      await p.click('[data-kind="cottage"]');
      await done();
      const panel = p.locator('.buildShop');
      const action = (name) => panel.getByRole('button', { name, exact: true }).click();
      const width = await field('Width').inputValue();
      await action('Lock width');
      await action('⚄ Vary design');
      await done();
      assert.equal(await field('Width').inputValue(), width);
      await field('Building name').fill('Green house');
      await capture('building');
      await action('Save building');
      await panel.waitFor({ state: 'detached' });
      await ready();
      await btn('Place in scene').click();
      await rows.filter({ hasText: 'Green house' }).first().waitFor({ state: 'attached' });
      await ready();
      await capture('placed');
    }
    console.log(mode, errors);
    assert.deepEqual(errors, []);
    await p.close();
  }
} finally {
  await browser?.close();
  await host.close();
}
