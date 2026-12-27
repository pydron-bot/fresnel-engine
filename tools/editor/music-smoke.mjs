import { preview } from 'vite';
import { readFile } from 'node:fs/promises';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { launchGpuBrowser } from '../../scripts/headless-gpu.mjs';

const dir = fileURLToPath(new URL('.', import.meta.url));
const showcase = process.argv.includes('--showcase');
const server = process.env.STUDIO_BASE
  ? null
  : await preview({
      configFile: dir + (showcase ? '../../vite.config.ts' : 'vite.config.ts'),
      preview: { port: 0, host: '127.0.0.1' },
    });
const base = process.env.STUDIO_BASE || server.resolvedUrls.local[0] + (showcase ? 'studio/' : '');
const shots = process.env.ROADMAP_SHOTS;
const browser = await launchGpuBrowser();
try {
  const page = await browser.newPage({
    viewport: { width: 390, height: 820 },
    isMobile: true,
    hasTouch: true,
    deviceScaleFactor: 2,
  });
  page.setDefaultTimeout(60000);
  const errors = [];
  page.on('pageerror', (e) => {
    errors.push(e.message);
    console.error(e.message);
  });
  page.on('dialog', (d) => d.accept());
  await page.addInitScript(() => {
    // Sample the final mix while leaving the real context and destination connected.
    const connect = AudioNode.prototype.connect;
    AudioNode.prototype.connect = function (dest, ...args) {
      if (dest === this.context.destination) {
        const a = (window.meter = this.context.createAnalyser());
        connect.call(this, a);
      }
      return connect.call(this, dest, ...args);
    };
  });
  const audible = async () =>
    page.waitForFunction(() => {
      if (!window.meter) return false;
      const a = new Float32Array(window.meter.fftSize);
      window.meter.getFloatTimeDomainData(a);
      return a.some((x) => Math.abs(x) > 0.0001);
    });
  const draft = () => page.evaluate(() => JSON.parse(localStorage.getItem('fresnel:studio:music:1')));
  const shot = async (name) => {
    if (shots) await page.screenshot({ path: shots + '/' + name + '.png', scale: 'css' });
  };
  const fits = async () =>
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
  await page.goto(base + 'music.html');
  await page.locator('.se-roll').waitFor();
  await shot('music-phone');
  await fits();
  const original = await draft();
  await page.tap('.mp-play');
  await audible();
  await page.waitForSelector('.se-block.on');
  await page.waitForSelector('.se-cell.now');
  await page.tap('.mp-play');
  await page.tap('[title="Move later"]');
  await page.tap('[title="Move later"]');
  assert.equal((await draft()).form, 'A B A A');
  await page.tap('#undo');
  assert.equal((await draft()).form, original.form);
  await page.tap('#redo');
  assert.equal((await draft()).form, 'A B A A');
  await page.tap('.se-cell >> nth=1');
  assert.notDeepEqual((await draft()).drumTracks, original.drumTracks);
  const tapNote = () => page.locator('.se-roll').tap({ position: { x: 19, y: 420 } });
  await tapNote();
  const changed = (await draft()).score;
  assert.notDeepEqual(changed, original.score);
  await page.getByText('Erase', { exact: true }).tap();
  await tapNote();
  assert.notDeepEqual((await draft()).score, changed);
  await page.fill('#name', 'Ferry test');
  await page.locator('#name').blur();
  const edited = await draft();
  await page.reload();
  await page.waitForSelector('.se-roll');
  assert.equal(await page.inputValue('#name'), 'Ferry test');
  await page.setInputFiles('#file', {
    name: 'bad.json',
    mimeType: 'application/json',
    buffer: Buffer.from('{"name":"bad"}'),
  });
  await page.getByText(/Import failed/).waitFor();
  assert.deepEqual(await draft(), edited);
  const download = page.waitForEvent('download');
  await page.tap('#export');
  const path = await (await download).path();
  assert.deepEqual(JSON.parse(await readFile(path, 'utf8')), edited);
  for (let i = 0; i < 8; i++) {
    await page.selectOption('#preset', String(i));
    await page.waitForSelector('#preset:not([aria-busy])');
    assert.equal(
      (await draft()).name,
      await page
        .locator('#preset option')
        .nth(i + 1)
        .textContent(),
    );
  }
  await page.selectOption('#preset', '4');
  await page.waitForSelector('#preset:not([aria-busy])');
  assert.ok(!(await draft()).score);
  {
    await page.tap('.mp-play');
    await page.tap('.mp-skip');
    await page.tap('.mp-play');
    await page.tap('.mp-write');
    assert.ok((await draft()).score.length);
  }
  await page.setInputFiles('#file', {
    name: 'track.json',
    mimeType: 'application/json',
    buffer: await readFile(path),
  });
  await page.waitForFunction(() => document.querySelector('#name').value === 'Ferry test');
  assert.deepEqual(await draft(), edited);
  await page.setViewportSize({ width: 1360, height: 945 });
  await page.evaluate(() => window.scrollTo(0, 0));
  await fits();
  await page.tap('.mp-play');
  await page.waitForSelector('.se-block.on');
  await shot('music-desktop');
  await page.tap('.mp-play');
  console.log('Touch, presets, sequencer, roll, playback, restore, invalid import, score round trip passed');
  await page.setViewportSize({ width: 970, height: 520 });
  await page.goto(base + 'index.html?webgl');
  console.log('Scene loaded');
  await page.waitForFunction(() => document.querySelector('#msg')?.textContent.includes('Orbit'));
  await page.click('#useMusic');
  console.log('Track attached');
  assert.equal(await page.textContent('#track'), edited.name);
  await page.click('#play');
  await audible();
  console.log('Playback detected');
  await page.click('#play');
  await page.waitForFunction(() => window.meter.context.state === 'suspended');
  await page.click('#play');
  await page.waitForFunction(() => window.meter.context.state === 'running');
  await page.click('#stop');
  await page.waitForFunction(() => window.meter.context.state === 'closed');
  const scene = page.waitForEvent('download');
  await page.click('#save');
  assert.deepEqual(JSON.parse(await readFile(await (await scene).path(), 'utf8')).music, edited);
  await page.click('#clearMusic');
  assert.equal(await page.textContent('#track'), 'No score attached');
  await page.click('#undo');
  assert.equal(await page.textContent('#track'), edited.name);
  assert.deepEqual(errors, []);
  console.log('Scene attach, audible mix, pause, resume, teardown, scene export and undo passed');
} finally {
  await browser.close();
  await server?.close();
}
