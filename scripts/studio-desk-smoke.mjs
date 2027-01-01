import { createServer, preview } from 'vite';
import { chromium } from 'playwright';
import assert from 'node:assert/strict';
import { mkdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const prod = process.argv.includes('--preview');
const host = prod
  ? await preview({ preview: { host: '127.0.0.1', port: 0 } })
  : await createServer({ server: { host: '127.0.0.1', port: 0, hmr: false }, logLevel: 'error' });
const browser = await chromium.launch();
const out = process.argv[2];
mkdirSync(out, { recursive: true });
try {
  if (!prod) await host.listen();
  for (const phone of [true, false]) {
    const width = phone ? 390 : 1250;
    const page = await browser.newPage({
      viewport: { width, height: phone ? 844 : 940 },
      isMobile: phone,
      hasTouch: phone,
    });
    page.setDefaultTimeout(55000);
    const errors = [];
    page.on('pageerror', (e) => {
      errors.push(e.message);
      console.error(e.message);
    });
    page.on('console', (m) => {
      if (m.type() === 'error') console.error(m.text().slice(0, 220));
    });
    const shot = async (label) => page.screenshot({ path: join(out, width + '-' + label + '.jpg'), quality: 92 });
    const click = (b) => (phone ? b.tap() : b.click());
    const button = (name, root = page) => click(root.getByRole('button', { name, exact: true }));
    const panel = page.locator('.mix-desk');
    const use = (name) => button(name, panel);
    const notice = panel.locator('.mix-note');
    const option = (label) => panel.getByLabel(label, { exact: true });
    const ready = () => page.waitForFunction(() => !document.querySelector('.mix-desk')?.inert);
    async function download(label) {
      const wait = page.waitForEvent('download');
      await use(label);
      const file = await wait;
      const data = readFileSync(await file.path());
      assert.equal(data.toString('ascii', 0, 4), 'RIFF');
      assert.equal(data.readInt32LE(40), data.length - 44);
      let peak = 0,
        power = 0;
      for (let i = 44; i < data.length; i += 2) {
        const x = data.readInt16LE(i);
        peak = Math.max(peak, Math.abs(x));
        power += x * x;
      }
      console.log(label, file.suggestedFilename(), peak, data.length);
      assert.ok(peak > 50);
      return power;
    }
    try {
      await page.goto(host.resolvedUrls.local[0] + 'studio/home.html');
      await click(page.locator('#project-new'));
      await page.getByLabel('Name', { exact: true }).fill('Night bus');
      await page.getByRole('combobox', { name: 'Template', exact: true }).selectOption('');
      await button('Create');
      const chooser = page.waitForEvent('filechooser');
      await button('Add a file');
      await (await chooser).setFiles('tools/editor/music/songs/day-astral-drift.json');
      await page.getByText('Score · Astral Drift', { exact: true }).first().waitFor();
      await button('Sound desk');
      await panel.waitFor();
      await ready();
      await shot('empty');
      await option('Project sound').selectOption({ label: 'Song · Score · Astral Drift' });
      await ready();
      console.log(width, 'song', await notice.textContent());
      assert.equal(await notice.textContent(), 'Playing the mix');
      await page.waitForFunction(() => document.querySelector('meter').value > -55);
      const song = await download('Channel WAV');
      const wav = Buffer.alloc(44 + 44100 * 2 * 6);
      wav.write('RIFF');
      wav.writeUInt32LE(wav.length - 8, 4);
      wav.write('WAVEfmt ', 8);
      wav.writeUInt32LE(16, 16);
      wav.writeUInt16LE(1, 20);
      wav.writeUInt16LE(1, 22);
      wav.writeUInt32LE(44100, 24);
      wav.writeUInt32LE(88200, 28);
      wav.writeUInt16LE(2, 32);
      wav.writeUInt16LE(16, 34);
      wav.write('data', 36);
      wav.writeUInt32LE(wav.length - 44, 40);
      for (let i = 44; i < wav.length; i += 2)
        wav.writeInt16LE(Math.round(4200 * Math.sin(((i - 44) * Math.PI * 950) / 44100)), i);
      await panel
        .locator('input[type=file]')
        .setInputFiles({ name: 'Engine.wav', mimeType: 'audio/wav', buffer: wav });
      await ready();
      console.log(width, 'upload', await notice.textContent());
      const dry=await download('Channel WAV');
      await use('Play or stop');
      await ready();
      const scope = panel.locator('canvas');
      const rect = await scope.boundingBox();
      const x = rect.x + 13 + ((rect.width - 26) * Math.log10(950 / 20)) / 3,
        y = rect.y + 12 + (rect.height - 36) / 2;
      if (phone) {
        const cdp = await page.context().newCDPSession(page);
        for (const [type, dy] of [
          ['touchStart', 0],
          ['touchMove', -32],
          ['touchEnd', 0],
        ])
          await cdp.send('Input.dispatchTouchEvent', {
            type,
            touchPoints: type === 'touchEnd' ? [] : [{ x, y: y + dy }],
          });
      } else {
        await page.mouse.move(x, y);
        await page.mouse.down();
        await page.mouse.move(x, y - 32, { steps: 5 });
        await page.mouse.up();
      }
      const eq = () => panel.locator('.mix-eq output').first().textContent();
      const changed = await eq();
      console.log('gesture', changed);
      assert.doesNotMatch(changed, / · 0 dB/);
      await use('Undo');
      await page.waitForFunction(() => document.querySelector('.mix-eq output').textContent === '950 Hz · 0 dB');
      assert.match(await eq(), /950 Hz · 0 dB/);
      await use('Redo');
      await page.waitForFunction((v) => document.querySelector('.mix-eq output').textContent === v, changed);
      assert.equal(await eq(), changed);
      await use('Before');
      await use('After');
      await option('Add effect').selectOption('Compressor');
      await use('Move Compressor up');
      assert.equal(await panel.locator('.mix-effect b').first().textContent(), 'Compressor');
      await use('Save');
      await ready();
      assert.equal(await notice.textContent(), 'Saved in project');
      await use('Done');
      await panel.waitFor({ state: 'detached' });
      await page.reload();
      await button('Edit Sound mix');
      await ready();
      assert.equal(await eq(), '950 Hz · 0 dB');
      await click(panel.locator('.mix-tabs button').nth(1));
      await option('Band').selectOption('Band 2');
      assert.equal(await eq(), changed);
      await use('Play or stop');
      await ready();
      await page.waitForFunction(() => document.querySelector('meter').value > -55);
      await shot('desk');
      assert.ok(await panel.evaluate((e) => e.scrollWidth <= e.clientWidth + 1));
      await use('Solo');
      const solo = await download('Mix WAV');
      const stem = await download('Channel WAV');
      assert.ok(Math.abs(solo - stem) / stem < 0.001);
      assert.ok(Math.abs(stem-dry)/dry>.05,'The saved EQ and compressor must change the recording');
      await use('Solo');
      const mix = await download('Mix WAV');
      assert.ok(mix !== stem && mix !== song);
      await option('Channel preset').selectOption('Megaphone');
      await panel.locator('.mix-stack').scrollIntoViewIfNeeded();
      await shot('order');
      const horn=await download('Channel WAV');
      assert.ok(Math.abs(horn-dry)/dry>.05 && Math.abs(horn-stem)/stem>.05,'Megaphone must change the samples');
      await use('Save');
      await ready();
      await use('Done');
      assert.deepEqual(errors, []);
    } catch (e) {
      console.error((await notice.count()) ? await notice.textContent() : await page.title());
      await shot('failed');
      throw e;
    } finally {
      await page.close();
    }
  }
} finally {
  await browser.close();
  await host.close();
}
