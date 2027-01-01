// Open a joint file by touch and mouse, commit the cut, revisit it through the saved graph.
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { createServer, preview } from 'vite';
import { launchGpuBrowser } from './headless-gpu.mjs';

const out = process.env.ROADMAP_SHOTS;
if (out) mkdirSync(out, { recursive: true });
const built = process.argv.includes('--built');
const options = { host: '127.0.0.1', port: 0 };
const host = built
  ? await preview({ preview: options })
  : await createServer({ server: { ...options, hmr: false }, logLevel: 'error' });
let browser;
try {
  if (!built) await host.listen();
  browser = await launchGpuBrowser();
  for (const phone of [true, false]) {
    const device = phone ? 'phone' : 'computer';
    const page = await browser.newPage({
      hasTouch: phone,
      isMobile: phone,
      viewport: phone ? { width: 390, height: 844 } : { width: 1280, height: 820 },
    });
    page.setDefaultTimeout(120000);
    const errors = [];
    page.on('pageerror', (e) => {
      errors.push(e.message);
      console.error(e.message);
    });
    page.on('response', (r) => {
      if (r.status() >= 400) errors.push(r.url());
    });
    const press = (locator) => locator[phone ? 'tap' : 'click']();
    const btn = (name) => page.getByRole('button', { name, exact: true });
    const click = (name) => {
      console.log(device, name);
      return press(btn(name));
    };
    const field = (name) => page.getByLabel(name, { exact: true });
    const fill = async (name, value) => {
      const item = field(name);
      await item.fill(String(value));
      await item.blur();
    };
    const ready = () =>
      page.waitForFunction(
        () => document.querySelector('#saved')?.textContent === '✓ Saved' && !document.body.hasAttribute('aria-busy'),
      );
    const shot = async (tag) => {
      if (out) await page.screenshot({ path: join(out, device + '-' + tag + '.jpg'), quality: 92 });
    };
    try {
      await page.goto(host.resolvedUrls.local[0] + 'studio/home.html');
      await click('New project');
      await field('Name').fill('Moving day');
      await page.getByRole('combobox', { name: 'Template', exact: true }).selectOption('');
      await click('Start editing');
      await ready();
      await press(page.locator('#new'));
      await press(page.locator('dialog button', { hasText: 'Motion graph' }));
      await click('Create');
      await click('Joint motion');
      const desk = page.locator('.takeDesk');
      assert.match(await desk.innerText(), /stays on this device/);
      const picker = desk.locator('input[type=file]');
      const uploads = [];
      page.on('request', (r) => {
        if (r.method() !== 'GET' || r.postData()) uploads.push(r.method());
      });
      await picker.setInputFiles({ name: 'empty.json', mimeType: 'application/json', buffer: Buffer.from('{}') });
      await desk.locator('[role=alert]').filter({ hasText: 'Choose' }).waitFor();
      assert(await btn('Use clip').isDisabled());
      for (const path of process.argv.slice(2).filter((v) => !v.startsWith('--'))) {
        await picker.setInputFiles(path);
        await page.locator('.takeDesk:not([aria-busy]) .takeWork').waitFor();
        assert.equal(await desk.locator('[role=alert]').textContent(), '');
        console.log(device, path, await field('New clip name').inputValue());
      }
      await picker.setInputFiles('docs/proof/j336/sit-video.motion.json');
      await page.waitForFunction(
        () => document.querySelector('[aria-label="New clip name"]')?.value === 'Sit down (video)',
      );
      await field('Source clip').selectOption('2');
      assert.match(await field('New clip name').inputValue(), /Stand up/);
      await picker.setInputFiles('examples/curbside-city/people/boardFromVideo.json');
      await page.waitForFunction(() => document.querySelector('[aria-label="New clip name"]')?.value === 'Enter car');
      await field('Source clip').selectOption('1');
      await fill('First frame', 3);
      await fill('Last frame', 55);
      await fill('Speed ×', 1.5);
      await fill('In · seconds', 0.12);
      await fill('Out · seconds', 0.18);
      const jump = async (frame) =>
        field('Source frame').evaluate((e, v) => {
          e.value = String(v);
          e.dispatchEvent(new Event('input'));
        }, frame);
      await jump(16);
      await click('Start pin');
      assert(await btn('Use clip').isDisabled());
      await jump(26);
      await click('Finish from 16');
      await desk.getByText('Left foot · 16–26', { exact: true }).waitFor();
      await click('Undo cut');
      assert.equal(await desk.locator('.takePins button').count(), 0);
      await field('Joint').selectOption('armR');
      await jump(31);
      await click('Start pin');
      await jump(37);
      await click('Finish from 31');
      await desk.getByText('Right hand · 31–37', { exact: true }).waitFor();
      await click('Play');
      await btn('Play').waitFor();
      await desk.getByText(/frames in red/).waitFor();
      await jump(36);
      const note = await desk.locator('.takeWork output').innerText();
      assert.match(note, /1.44 s · 53 frames/);
      assert.equal(await desk.locator('[role=alert]').textContent(), '');
      assert(
        await desk.evaluate(
          (e) =>
            e.scrollWidth <= e.clientWidth + 1 &&
            [...e.querySelectorAll('section')].every((d) => d.scrollWidth <= d.clientWidth + 1),
        ),
      );
      console.log(device, note, await desk.locator('.takeWork small').last().innerText());
      await shot('pin');
      if (await btn('Next hand overlap').isEnabled()) {
        await click('Next hand overlap');
        assert.match(await desk.locator('.takeWarning').innerText(), /overlap/);
        await shot('red');
      }
      await fill('New clip name', 'Getting in');
      assert.deepEqual(uploads, []);
      await shot('edit');
      await click('Use clip');
      await field('Clip').waitFor();
      assert.equal(await field('Clip').inputValue(), 'Getting in');
      await click('Save graph');
      await ready();
      await page.reload();
      await ready();
      await page.locator('#docs').selectOption({ label: 'Walk and sit' });
      await field('Clip').waitFor();
      assert.equal(await field('Clip').inputValue(), 'Getting in');
      await click('Joint motion');
      await click('Project clips');
      assert.equal(await field('Last frame').inputValue(), '52');
      assert.match(await desk.locator('.takeWork output').innerText(), /1.44 s/);
      await click('Cancel');
      await click('Close graph');
      assert.deepEqual(errors, []);
      console.log(device, 'reopened 53 frames · no upload · no page errors');
    } catch (error) {
      console.log((await page.locator('body').innerText()).slice(-700));
      await shot('stop');
      throw error;
    } finally {
      await page.close();
    }
  }
} finally {
  await browser?.close();
  await host.close();
}
