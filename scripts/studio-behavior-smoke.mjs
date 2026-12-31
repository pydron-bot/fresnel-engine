import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync, mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { pathToFileURL } from 'node:url';
import { createServer, preview } from 'vite';
import { launchGpuBrowser } from './headless-gpu.mjs';
const work = mkdtempSync(join(tmpdir(), 'behavior-'));
const shots = process.env.ROADMAP_SHOTS;
if (shots) mkdirSync(shots, { recursive: true });
const prod = process.argv.includes('--preview');
const host = prod
  ? await preview({ preview: { host: '127.0.0.1', port: 0 } })
  : await createServer({
      cacheDir: 'node_modules/.vite-behavior',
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
      await page.screenshot({ path: join(shots, 'behavior-' + device + '-' + label + '.png') });
    };
    const ready = () =>
      page.waitForFunction(
        () =>
          document.querySelector('#saved')?.textContent === '✓ Saved' && !document.body.hasAttribute('aria-busy'),
      );
    const download = async (button, name) => {
      const pending = page.waitForEvent('download');
      await act(button);
      await (await pending).saveAs(join(work, name));
    };
    const walk = async () => {
      const opened = page.locator('output').filter({ hasText: 'Gate open' }).first();
      const cdp = await page.context().newCDPSession(page);
      const b = await btn('Forward').boundingBox();
      if (phone)
        await cdp.send('Input.dispatchTouchEvent', {
          type: 'touchStart',
          touchPoints: [{ x: b.x + b.width / 2, y: b.y + b.height / 2 }],
        });
      else await page.keyboard.down('w');
      try {
        await page
          .locator('output')
          .filter({ hasText: /Key · brass|Gate open/ })
          .first()
          .waitFor();
      } finally {
        if (phone) await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
        else await page.keyboard.up('w');
      }
      await opened.waitFor();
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
      await act(page.locator('dialog button', { hasText: 'Key walk' }));
      await ready();
      console.log(device, 'scene ready', await page.locator('#backend').innerText());
      if (phone) await act('[data-for=inspector]');
      const radius = page.getByLabel('radius', { exact: true });
      assert.equal(await radius.inputValue(), '3.5');
      await radius.fill('3.75');
      await radius.press('Enter');
      await ready();
      assert.equal(await radius.inputValue(), '3.75');
      await shot('override');
      if (phone) await act(btn('Close Inspect'));
      await page.locator('#docs').selectOption({ label: 'Key gate' });
      const source = page.getByLabel('TypeScript source');
      const original = await source.inputValue();
      await page.context().setOffline(true);
      const replace = (line) => original.slice(0, original.indexOf('  if (')) + line + '\n}';
      await source.fill(replace('game.lift("red");'));
      await act(btn('Save behavior'));
      await page
        .locator('dialog output')
        .filter({ hasText: /Line 9.*number/ })
        .waitFor();
      await shot('wrong');
      await source.fill(replace('while(true) {}'));
      await act(btn('Save behavior'));
      await ready();
      await page.context().setOffline(false);
      await act('#play');
      await act(btn('Cancel'));
      assert.equal(await page.locator('#pad').isVisible(), false);
      await act('#play');
      await act(btn('Allow and play'));
      await page
        .locator('output')
        .filter({ hasText: /Key gate.*Gate.*Line 9.*loop/ })
        .waitFor();
      await shot('loop');
      const update = async (text) => {
        await act('#liveCode');
        await source.fill(text);
        await act(btn('Save behavior'));
        await act(btn('Allow and play'));
        await source.waitFor({ state: 'hidden' });
      };
      await page.context().setOffline(true);
      await update(replace('throw new Error("Trouble");'));
      await page
        .locator('output')
        .filter({ hasText: /Key gate.*Gate.*Line 9.*Trouble/ })
        .waitFor();
      await act('#liveCode');
      await source.fill(replace('game.'));
      await source.evaluate((e) => {
        e.setSelectionRange(e.value.indexOf('game.') + 5, e.value.indexOf('game.') + 5);
      });
      await act(btn('Complete'));
      await btn('game.lift(3)').waitFor();
      await source.fill(original);
      await shot('code');
      await act(btn('Save behavior'));
      await act(btn('Allow and play'));
      await source.waitFor({ state: 'hidden' });
      await walk();
      await shot('fixed');
      await page.context().setOffline(false);
      console.log(device, 'fixed live');
      await act('#play');
      await ready();
      await act('#play');
      await page.locator('#pad').waitFor();
      await act('#play');
      await ready();
      // The same script in two tabs. Neither what was typed nor what was saved may get lost.
      const other = await context.newPage();
      await other.goto(await page.locator('#project').evaluate((a) => a.href));
      await other.waitForFunction(() => window.__project?.current() && !document.body.classList.contains('busy'));
      const elsewhere = (text) =>
        other.evaluate(async (text) => {
          const p = window.__project.current();
          const [id] = Object.entries(p.manifest.documents).find(([, d]) => d.kind === 'behavior');
          await p.commit('Other tab', async (d) => d.write(id, { format: 'fresnel-behavior-v1', source: text }));
        }, text);
      const code = async (label = 'Key gate') => {
        // Choosing the same file again is no change to the picker.
        await page.locator('#docs').evaluate((s, label) => {
          s.value = [...s.options].find((o) => o.label === label || o.text === label).value;
          s.dispatchEvent(new Event('change', { bubbles: true }));
        }, label);
        await source.waitFor();
      };
      const mine = original + '\n// mine';
      await code();
      await source.fill(mine);
      await elsewhere(original + '\n// theirs');
      await act(btn('Save behavior'));
      await btn('Use my draft').waitFor();
      assert.equal(await source.inputValue(), mine);
      assert.ok(await btn('Save behavior').isDisabled());
      await shot('draft');
      await act(btn('Close'));
      await code();
      assert.equal(await source.inputValue(), mine, 'The draft is there after closing, too');
      await act(btn('Use the saved file'));
      assert.match(await source.inputValue(), /theirs$/);
      assert.equal(await btn('Use my draft').isVisible(), false);
      await source.fill(mine);
      // Both at the same moment: this tab has looked and is about to write when the other one does.
      await page.evaluate(() => {
        const request = navigator.locks.request;
        navigator.locks.request = async function (...args) {
          navigator.locks.request = request;
          window.waiting = true;
          await new Promise((go) => (window.go = go));
          return request.apply(navigator.locks, args);
        };
      });
      await act(btn('Save behavior'));
      await page.waitForFunction(() => window.waiting);
      await elsewhere(original + '\n// first');
      await page.evaluate(() => window.go());
      await page.getByText(/Another tab saved .Key gate. first\. Your version is in .Key gate \(other version\)/).waitFor();
      assert.equal(await page.getByText(/Error:/).count(), 0);
      await shot('two');
      await act(page.getByRole('button', { name: /^Open my version/ }));
      assert.equal(await source.inputValue(), mine);
      await act(btn('Close'));
      await elsewhere(original);
      await other.close();
      await ready();
      console.log(device, 'two tabs');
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
      assert.ok(!published.includes('export function update(game'));
      await walk();
      await shot('published');
      assert.deepEqual(errors, []);
      console.log(device, 'published and played', published.length, 'identical bytes');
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
