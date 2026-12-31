import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync, mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { pathToFileURL } from 'node:url';
import { createServer, preview } from 'vite';
import { launchGpuBrowser } from './headless-gpu.mjs';
const work = mkdtempSync(join(tmpdir(), 'story-'));
const shots = process.env.ROADMAP_SHOTS;
if (shots) mkdirSync(shots, { recursive: true });
const prod = process.argv.includes('--preview');
const host = prod
  ? await preview({ preview: { host: '127.0.0.1', port: 0 } })
  : await createServer({
      cacheDir: 'node_modules/.vite-story',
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
      if (shots) await page.screenshot({ path: join(shots, 'story-' + device + '-' + label + '.png') });
    };
    const download = async (button, name) => {
      const pending = page.waitForEvent('download');
      await act(button);
      await (await pending).saveAs(join(work, name));
    };
    const walk = async (target) => {
      const cdp = await page.context().newCDPSession(page);
      const b = await btn('Forward').boundingBox();
      if (phone)
        await cdp.send('Input.dispatchTouchEvent', {
          type: 'touchStart',
          touchPoints: [{ x: b.x + b.width / 2, y: b.y + b.height / 2 }],
        });
      else await page.keyboard.down('w');
      try {
        await target.waitFor({ timeout: 100000 });
      } finally {
        if (phone) await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
        else await page.keyboard.up('w');
        await cdp.detach();
      }
    };
    try {
      await page.goto(host.resolvedUrls.local[0] + 'studio/home.html');
      await act('#project-new');
      await page.getByLabel('Name', { exact: true }).fill('Trail radio');
      await page.getByRole('combobox', { name: 'Template', exact: true }).selectOption('');
      await act(btn('Create'));
      await act(btn('Stories'));
      await act(page.locator('dialog button', { hasText: 'Beacon Pass' }).first());
      const branch = page.getByLabel('Branch on').first();
      assert.equal(await branch.inputValue(), 'reply');
      await branch.selectOption('seconds');
      await act(btn('Undo'));
      assert.equal(await branch.inputValue(), 'reply');
      const reply = page.getByLabel('Reply', { exact: true });
      assert.equal(await reply.locator('option:checked').textContent(), 'Go straight through');
      await reply.selectOption({ label: 'Repair the relay' });
      assert.equal(await reply.inputValue(), '1');
      await act(btn('Undo'));
      assert.equal(await reply.inputValue(), '2');
      await shot('graph');
      const wait = page.getByLabel('Wait beyond (m)');
      await wait.fill('3');
      await wait.blur();
      await act(btn('Save'));
      await page
        .locator('.storyEditor [role=status]')
        .filter({ hasText: /^Saved/ })
        .waitFor();
      await act(btn('Play'));
      const frame = page.frameLocator('.missionPreview iframe');
      await act(frame.locator('#start'));
      await frame.getByRole('button', { name: 'Repair the relay' }).waitFor();
      await shot('trial');
      await act(btn('Back to story'));
      await act(btn('Done'));
      console.log(device, 'edited and previewed');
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
      const slots = () =>
        page.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith('studio:mission:')));
      for (const skip of [false, true]) {
        await act('#start');
        const choose = btn(skip ? 'Go straight through' : 'Repair the relay');
        await choose.waitFor();
        // A short walk can finish between two Playwright polls on a busy renderer.
        // Observe before tapping and require both states, in order, on each route.
        await page.locator('#mission').evaluate((root) => {
          const observer = new MutationObserver((changes) => {
            if (root.dataset.guide === 'walking' || changes.some((c) => c.oldValue === 'walking')) {
              root.dataset.sawWalk = 'yes';
              observer.disconnect();
            }
          });
          observer.observe(root, { attributes: true, attributeFilter: ['data-guide'], attributeOldValue: true });
        });
        await act(choose);
        await page.locator('#mission[data-saw-walk=yes]').waitFor();
        await page.locator('#mission[data-guide=waiting]').waitFor({ timeout: 90000 });
        if (!skip) {
          await shot('guide');
        }
        const next = page.locator('#mission[data-chapter="' + (skip ? 3 : 2) + '"][data-mode=play]');
        await walk(next);
        assert.equal((await slots()).length, 1);
        await page.reload();
        await act(btn('Resume checkpoint'));
        await next.waitFor();
        console.log(device, 'resumed chapter', skip ? 3 : 2);
        if (!skip) await walk(page.locator('#mission[data-chapter="3"]'));
        const save = await page.evaluate(() =>
          JSON.parse(localStorage.getItem(Object.keys(localStorage).find((k) => k.startsWith('studio:mission:')))),
        );
        assert.equal(save.trail.length, skip ? 1 : 2);
        if (!skip) assert.ok(JSON.parse(save.step).pawn.z < -20, 'player crossed the tile border');
        if (!skip) await shot('seam');
        await walk(page.getByText('COMPLETE · +' + (skip ? 150 : 300), { exact: true }));
        assert.equal((await slots()).length, 0);
        console.log(device, 'completed', skip ? 'shortcut' : 'relay');
      }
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
