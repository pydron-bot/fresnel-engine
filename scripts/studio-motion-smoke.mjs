import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync, mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { pathToFileURL } from 'node:url';
import { createServer, preview } from 'vite';
import { launchGpuBrowser } from './headless-gpu.mjs';
const work = mkdtempSync(join(tmpdir(), 'motion-'));
const shots = process.env.ROADMAP_SHOTS;
if (shots) mkdirSync(shots, { recursive: true });
const prod = process.argv.includes('--preview');
const host = prod
  ? await preview({ preview: { host: '127.0.0.1', port: 0 } })
  : await createServer({
      cacheDir: 'node_modules/.vite-motion',
      server: { host: '127.0.0.1', port: 0, hmr: false },
      logLevel: 'error',
    });
let browser;
try {
  if (!prod) await host.listen();
  browser = await launchGpuBrowser();
  for (const phone of [false, true]) {
    const device = phone ? 'phone' : 'desktop';
    const options = phone
      ? { hasTouch: true, isMobile: true, viewport: { width: 390, height: 750 } }
      : { viewport: { width: 1220, height: 790 } };
    const page = await browser.newPage(options);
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
      if (shots) await page.screenshot({ path: join(shots, 'motion-' + device + '-' + label + '.png') });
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
    const sit = async (label) => {
      await page.getByRole('button', { name: /Walk to seat|Sit down/ }).waitFor();
      await act(page.getByRole('button', { name: /Walk to seat|Sit down/ }));
      await btn('Get up').waitFor();
      await page.waitForTimeout(350);
      await shot(label);
      await act(btn('Get up'));
      await btn('Sit down').waitFor();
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
      await act(page.locator('dialog button', { hasText: 'Park walk' }));
      await ready();
      await page.locator('#docs option', { hasText: 'Park walk' }).waitFor({ state: 'attached' });
      console.log(device, 'park ready', await page.locator('#backend').innerText());
      const graph = async () => {
        await page.locator('#docs').selectOption({ label: 'Walk and sit' });
        await page.locator('.motionDesk canvas').waitFor();
        await page
          .locator('.motionLive output')
          .filter({ hasText: /Stride|Lower|Rest/ })
          .waitFor();
      };
      await graph();
      const scrub = page.getByLabel('Transition time');
      await scrub.focus();
      await page.keyboard.press('Home');
      await page.keyboard.press('PageUp');
      await shot('graph');
      await page.getByLabel('Motion', { exact: true }).selectOption('Blend 2D');
      const pad = page.locator('.motionPad');
      await act(pad);
      await pad.focus();
      await page.keyboard.press('ArrowUp');
      await page.locator('.motionLive output').filter({ hasText: /Cheer/ }).waitFor();
      const picker = page.getByLabel('Preview character');
      const rig = async (name) => {
        const pick = name === 'ella' ? page.waitForEvent('filechooser') : null;
        await picker.selectOption(name);
        if (pick) await (await pick).setFiles(process.env.ELLA_GLB);
        await page.waitForFunction(() => !document.querySelector('.motionRig').disabled);
        assert.equal(await picker.inputValue(), name, await page.locator('.motionLive').innerText());
        await page.waitForTimeout(400);
        await shot(name);
      };
      await rig('curbside');
      if (process.env.ELLA_GLB) await rig('ella');
      await act(btn('Layers'));
      await act(btn('Add layer'));
      assert.equal(await page.getByLabel('Root bone').inputValue(), 'chest');
      await act(btn('Undo graph edit'));
      await act(btn('States'));
      await act(btn('Undo graph edit'));
      assert.equal(await page.getByLabel('Motion', { exact: true }).inputValue(), 'Blend');
      await rig('studio');
      await page.getByLabel('Motion', { exact: true }).selectOption('Blend 2D');
      await act(btn('Save graph'));
      await ready();
      await graph();
      assert.equal(await page.getByLabel('Y axis').inputValue(), 'energy');
      if (process.argv.includes('--graph-only')) {
        assert.deepEqual(errors, []);
        console.log(device, 'graph passed');
        continue;
      }
      if (phone) {
        await page.setViewportSize({ width: 750, height: 390 });
        await page.waitForTimeout(300);
        await shot('landscape');
        const nav = await page.locator('.motionSide nav').boundingBox();
        const fields = await page.locator('.motionFields').boundingBox();
        assert.ok(nav.y + nav.height <= fields.y + 1, 'Graph tabs cover fields');
        await page.setViewportSize(options.viewport);
      }
      await act(btn('Transitions'));
      const fade = page.getByLabel('Fade 1 (s)', { exact: true });
      await fade.fill('0.32');
      await fade.press('Enter');
      await act(btn('Add transition'));
      assert.equal(await btn('Preview link 3').getAttribute('aria-pressed'), 'true');
      await act(btn('Preview link 1'));
      assert.equal(await btn('Preview link 1').getAttribute('aria-pressed'), 'true');
      await act(btn('Undo graph edit'));
      await act(btn('Layers'));
      await act(btn('Add layer'));
      assert.equal(await page.getByLabel('Layer name').inputValue(), 'Upper body');
      await act(btn('Undo graph edit'));
      await act(btn('States'));
      await act(btn('Add state'));
      await page.locator('div[role=alert]', { hasText: 'No path reaches' }).waitFor();
      await act(btn('Undo graph edit'));
      await act(btn('Save graph'));
      await ready();
      await page.reload();
      await ready();
      await graph();
      await act(btn('Transitions'));
      assert.equal(await fade.inputValue(), '0.32');
      await act(btn('Close graph'));
      await ready();
      await act('#play');
      await page.locator('#pad').waitFor();
      if (phone) {
        const cdp = await page.context().newCDPSession(page);
        const b = await btn('Forward').boundingBox();
        await cdp.send('Input.dispatchTouchEvent', {
          type: 'touchStart',
          touchPoints: [{ x: b.x + b.width / 2, y: b.y + b.height / 2 }],
        });
        await page.waitForTimeout(350);
        await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
      } else {
        await page.keyboard.down('w');
        await page.waitForTimeout(350);
        await page.keyboard.up('w');
      }
      await shot('walk');
      await sit('seated');
      await act('#play');
      await ready();
      console.log(device, 'sat and got up in Play');
      const replacement = resolve('examples/public/studio-samples/park-bench-wide.glb');
      const tile = btn('Park bench');
      if (phone) {
        await act('[data-for=assets]');
        await act(tile);
        await act(btn('Parts and points'));
        assert.equal(await page.getByLabel('Point · seat Y', { exact: true }).inputValue(), '0.022');
        await page.getByLabel('Damage group', { exact: true }).fill('planks');
        await shot('setup');
        await act(btn('Save setup'));
        await ready();
        const pick = page.waitForEvent('filechooser');
        await act(btn('Replace file'));
        await (await pick).setFiles(replacement);
      } else {
        const transfer = await page.evaluateHandle(
          (s) => {
            const d = new DataTransfer();
            d.items.add(
              new File([Uint8Array.from(atob(s), (c) => c.charCodeAt(0))], 'wide.glb', {
                type: 'model/gltf-binary',
              }),
            );
            return d;
          },
          readFileSync(replacement, 'base64'),
        );
        await tile.dispatchEvent('drop', { dataTransfer: transfer });
        await transfer.dispose();
      }
      const changes = page.locator('.reviewModel summary');
      await changes.waitFor();
      await shot('review');
      await act(changes);
      await page
        .locator('.reviewModel')
        .getByText(/matched by key/)
        .first()
        .waitFor();
      await act(changes);
      await act('.reviewModel .primary');
      await ready();
      if (phone) {
        await act(btn('Parts and points'));
        assert.equal(await page.getByLabel('Damage group', { exact: true }).inputValue(), 'planks');
        await act('.sheet .quiet');
        await ready();
      }
      await act('#play');
      await sit('wide');
      await act('#play');
      await ready();
      await act('#project');
      await page.waitForURL('**/project.html?id=p-*');
      await download(btn('Export'), device + '.zip');
      await act(btn('Publish game'));
      await act(page.locator('dialog button', { hasText: 'Single file' }));
      await download('dialog button.primary', device + '.html');
      const out = join(work, 'cli-' + device + '.html');
      execFileSync(process.execPath, [
        resolve('dist/cli.mjs'),
        'export',
        join(work, device + '.zip'),
        '--preset',
        'single',
        '--out',
        out,
      ]);
      const published = readFileSync(join(work, device + '.html'));
      assert.ok(published.equals(readFileSync(out)), 'Studio and CLI outputs differ');
      await page.goto(pathToFileURL(out).href);
      await act('#start');
      await sit('published');
      assert.deepEqual(errors, []);
      console.log(device, 'published and played', published.length, 'identical bytes');
    } catch (e) {
      console.error((await page.locator('body').innerText()).slice(-900));
      await shot('failure');
      throw e;
    } finally {
      await page.close();
    }
  }
} finally {
  await browser?.close();
  await host.close();
  rmSync(work, { recursive: true, force: true });
}
