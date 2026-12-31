import assert from 'node:assert/strict';

import { readFileSync, mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { pathToFileURL } from 'node:url';
import { createServer, preview } from 'vite';
import { launchGpuBrowser } from './headless-gpu.mjs';
const work = mkdtempSync(join(tmpdir(), 'logic-'));
const shots = process.env.ROADMAP_SHOTS;
if (shots) mkdirSync(shots, { recursive: true });
const prod = process.argv.includes('--preview');
const host = prod
  ? await preview({ preview: { host: '127.0.0.1', port: 0 } })
  : await createServer({
      cacheDir: 'node_modules/.vite-logic',
      server: { host: '127.0.0.1', port: 0, hmr: false },
      logLevel: 'error',
    });
let browser;
try {
  if (!prod) await host.listen();
  browser = await launchGpuBrowser();
  for (const phone of [true, false]) {
    const device = phone ? 'phone' : 'desktop';
    const options = phone
      ? { hasTouch: true, isMobile: true, viewport: { width: 390, height: 750 } }
      : { viewport: { width: 1220, height: 790 } };
    const context = await browser.newContext(options);
    const page = await context.newPage();
    const errors = [];
    page.setDefaultTimeout(35000);
    page.on('pageerror', (e) => {
      console.error(e.message);
      errors.push(e.message);
    });
    page.on('console', (m) => {
      if (m.type() === 'error') console.error(m.text().slice(0, 250));
    });
    const act = (el) => (typeof el === 'string' ? page.locator(el) : el)[phone ? 'tap' : 'click']();
    const btn = (name) => page.getByRole('button', { name, exact: true });
    const shot = async (label) => {
      if (!shots) return;
      await page.bringToFront();
      await page.screenshot({ path: join(shots, 'logic-' + device + '-' + label + '.png') });
    };
    const ready = () =>
      page.waitForFunction(
        () =>
          document.querySelector('#saved')?.textContent === '✓ Saved' &&
          !document.body.hasAttribute('aria-busy'),
      );
    const download = async (button, name) => {
      const pending = page.waitForEvent('download');
      await act(button);
      await (await pending).saveAs(join(work, name));
    };
    try {
      await page.goto(host.resolvedUrls.local[0] + 'studio/home.html');
      await act('#project-new');
      await page.getByLabel('Name', { exact: true }).fill('Overlook');
      await page.getByRole('combobox', { name: 'Template', exact: true }).selectOption('');
      await act(btn('Create'));
      await act(btn('Edit in Studio'));
      await ready();

      await act('#new');
      await act(page.locator('dialog button', { hasText: 'Bell walk' }));
      await ready();
      console.log(device, 'created');
      await act('#new');
      await act(page.locator('dialog button', { hasText: 'Component scene' }));
      await page.getByLabel('Name', { exact: true }).fill('Landing');
      await act(btn('Create'));
      const inScene = async (label) => {
        await page.waitForFunction((label) => {
          const s = document.getElementById('docs');
          return (
            s.selectedOptions[0]?.label === label &&
            s.value === new URL(location.href).searchParams.get('doc') &&
            !document.body.hasAttribute('aria-busy')
          );
        }, label);
      };
      await inScene('Landing');
      await page.locator('#docs').selectOption({ label: 'Bell walk' });
      await inScene('Bell walk');
      await page.locator('#docs').selectOption({ label: 'Bell gate' });
      const desk = page.locator('.logicDesk');
      await desk.waitFor();
      await act(desk.locator('[data-node=delay] .logicName'));
      await page.getByLabel('Seconds', { exact: true }).fill('0.5');
      await page.getByLabel('Seconds', { exact: true }).press('Tab');
      await act(desk.getByRole('button', { name: 'Undo', exact: true }));
      assert.equal(await page.getByLabel('Seconds', { exact: true }).inputValue(), '1');
      await act(desk.getByRole('button', { name: 'Redo', exact: true }));
      assert.equal(await page.getByLabel('Seconds', { exact: true }).inputValue(), '0.5');
      await shot('editor');
      await page.getByLabel('Block type').selectOption('level');
      await act(btn('Add block'));
      await page.getByLabel('Destination', { exact: true }).selectOption({ label: 'Landing' });
      await act(desk.locator('[data-node=bell] .logicPort'));
      await act(desk.locator('[data-node=b1] .logicName'));
      assert.equal(await desk.locator('[data-wire="bell/next"]').count(), 1);
      await act(btn('Save logic'));
      await inScene('Bell walk');
      console.log(device, 'saved graph');
      await act('#play');
      await act(btn('Allow and play'));
      await act('#liveCode');
      await desk.locator('[data-wire="open/next"][data-fired=yes]').waitFor();
      await shot('live');
      await act(desk.getByRole('button', { name: 'Close', exact: true }));
      await page.locator('canvas[data-logic-stage=Landing]').first().waitFor({ state: 'attached' });
      await act('#play');
      await ready();
      console.log(device, 'scene switch in Play');
      await act('#project');
      await page.waitForURL('**/project.html?id=p-*');
      await act(btn('Publish game'));
      await act(page.locator('dialog button', { hasText: 'Single file' }));
      await download('dialog button.primary', device + '.html');
      const out = join(work, device + '.html');
      const published = readFileSync(out);
      assert(published.includes('fresnel-logic-v1'));
      await page.context().setOffline(true);
      await page.goto(pathToFileURL(out).href);
      await act('#start');
      await page.locator('canvas[data-logic-stage=Landing]').first().waitFor({ state: 'attached' });
      await shot('published');
      assert.deepEqual(errors, []);
      console.log(device, 'published and switched levels offline', published.length);
    } catch (e) {
      console.error((await page.locator('body').innerText()).slice(-900));
      await shot('failure');
      throw e;
    } finally {
      await context.close();
    }
  }
} finally {
  await browser?.close();
  await host.close();
  rmSync(work, { recursive: true, force: true });
}
