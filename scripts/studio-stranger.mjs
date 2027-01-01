// Repeat one visit using the visible controls, including the downloaded game.
import assert from 'node:assert/strict';
import { appendFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { pathToFileURL } from 'node:url';
import { createServer, preview } from 'vite';
import { launchGpuBrowser } from './headless-gpu.mjs';

const prod = process.argv.includes('--preview');
const local = { host: '127.0.0.1', port: 0 };
const host = prod
  ? await preview({ preview: local })
  : await createServer({
      cacheDir: 'node_modules/.vite-stranger',
      server: { ...local, hmr: false },
      logLevel: 'error',
    });
const work = mkdtempSync(join(tmpdir(), 'visitor-'));
const shots = process.env.ROADMAP_SHOTS;
if (shots) mkdirSync(shots, { recursive: true });
let browser;
function measureOutput() {
  const connect = AudioNode.prototype.connect;
  AudioNode.prototype.connect = function (...args) {
    if (this instanceof DynamicsCompressorNode && args[0] === this.context.destination) {
      const a = this.context.createAnalyser();
      a.fftSize = 4096;
      connect.call(this, a);
      const signal = new Float32Array(a.fftSize);
      window.soundMeter = { peak: 0, ctx: a.context };
      const timer = setInterval(() => {
        if (a.context.state === 'closed') return clearInterval(timer);
        a.getFloatTimeDomainData(signal);
        for (const v of signal) window.soundMeter.peak = Math.max(window.soundMeter.peak, Math.abs(v));
      }, 40);
    }
    return connect.apply(this, args);
  };
}
async function visit(phone) {
  const device = phone ? 'phone' : 'desktop';
  const context = await browser.newContext({
    hasTouch: phone,
    isMobile: phone,
    viewport: phone ? { width: 390, height: 844 } : { width: 1280, height: 820 },
  });
  await context.addInitScript(measureOutput);
  const page = await context.newPage();
  page.setDefaultTimeout(60000);
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => {
    if (m.type() === 'error' || /device lost/i.test(m.text())) errors.push(m.text().slice(0, 180));
  });
  const log = shots && join(shots, device + '.txt');
  if (log) writeFileSync(log, '    ms  Action or wait\n');
  const time = async (label, fn) => {
    const start = performance.now();
    try {
      return await fn();
    } finally {
      const line = String(Math.round(performance.now() - start)).padStart(6) + '  ' + label;
      if (log) appendFileSync(log, line + '\n');
      console.log(device, line);
    }
  };
  const btn = (name) => page.getByRole('button', { name, exact: true });
  const field = (name) => page.getByLabel(name, { exact: true });
  const tap = (label, loc = btn(label), opts) => time(label, () => loc[phone ? 'tap' : 'click'](opts));
  const id = (selector) => tap(selector, page.locator(selector));
  const set = (name, value) =>
    time('Set ' + name + ' = ' + value, async () => {
      const input = field(name);
      await input.fill(String(value));
      await input.blur();
    });
  const ready = () =>
    time('Saved', () =>
      page.waitForFunction(
        () => document.getElementById('saved')?.textContent === '✓ Saved' && !document.body.hasAttribute('aria-busy'),
      ),
    );
  const shot = async (label) => {
    if (shots) await page.screenshot({ path: join(shots, device + '-' + label + '.jpg'), quality: 91 });
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), page.viewportSize().width);
  };
  const add = async (name) => {
    if (phone && !(await page.locator('#tree').isVisible())) await id('[data-for=tree]');
    await id('#add');
    if (name === 'House') await shot('add');
    await tap(name);
  };
  const inspect = async () => {
    if (phone && !(await page.locator('#inspector').isVisible())) await id('[data-for=inspector]');
  };
  const sound = async () => {
    await time('Signal at output', () => page.waitForFunction(() => window.soundMeter?.peak > 0.001));
    console.log('Peak', await page.evaluate(() => window.soundMeter.peak));
  };
  try {
    await time('Open Studio', () => page.goto(host.resolvedUrls.local[0] + 'studio/home.html'));
    await id('#project-new');
    await set('Name', 'Quay');
    await tap('Start editing');
    await ready();
    await shot('blank');
    await id('#ground');
    await ready();
    await add('House');
    const built = () => time('Building ready', () => page.locator('.buildShop:not([aria-busy])').waitFor());
    await built();
    await id('[data-kind=cottage]');
    await built();
    await set('Building name', 'Gatehouse');
    await tap('Save building');
    await time('Building saved', () => page.locator('.buildShop').waitFor({ state: 'detached' }));
    await ready();
    await tap('Place in scene');
    await time('House in Tree', () =>
      page.locator('#tree [data-node]', { hasText: 'Gatehouse' }).first().waitFor({ state: 'attached' }),
    );
    await ready();
    await shot('placed');
    await inspect();
    await shot('turn');
    await tap('Turn 90°');
    await ready();
    await inspect();
    assert.ok(Math.abs(Number(await field('Rotation Y').inputValue()) - 90) < 0.1);
    await set('Age original finish (%)', 65);
    await ready();
    if (phone) await tap('Close Inspect');
    await shot('worn');
    await add('Box');
    await ready();
    await inspect();
    for (const [axis, n] of [
      ['X', -4],
      ['Y', 0],
      ['Z', 6],
    ]) {
      await set('Position ' + axis, n);
      await ready();
    }
    await tap('Material shelf');
    await tap('Old Barn Planks');
    await set('Wear', 72);
    await shot('wear');
    const apply = await btn('Apply').boundingBox();
    assert(apply && apply.y >= 0 && apply.y + apply.height <= page.viewportSize().height);
    await tap('Apply');
    await ready();
    await add('Sound point');
    await ready();
    await inspect();
    await time('Choose Harbour bell', () => field('Sound').selectOption('bell'));
    await ready();
    await set('Position X', 2);
    await ready();
    await set('Position Z', 6);
    await ready();
    await shot('audio');
    if (phone) await tap('Close Inspect');
    await add('Guard');
    await ready();
    await inspect();
    if (process.argv.includes('--night')) {
      const style = field('Night uniform');
      assert.equal(await style.inputValue(), 'boxes');
      await style.selectOption('harbour');
      await ready();
      await id('#undo');
      await ready();
      await inspect();
      await page.waitForFunction(() => document.querySelector('[aria-label="Night uniform"]')?.value === 'boxes');
      await style.selectOption('station');
      await ready();
      await inspect();
      await page.waitForFunction(() => document.querySelector('[aria-label="Night uniform"]')?.value === 'station');
    }
    await shot('guard');
    await tap('Draw patrol');
    const canvas = page.locator('#canvas');
    const rect = await canvas.boundingBox();
    for (const [i, [dx, dy]] of [
      [126, 0],
      [126, 70],
      [0, 70],
    ].entries()) {
      const x = Math.round(rect.width / 2 + dx),
        y = Math.round(rect.height / 2 + dy);
      await tap('Canvas ' + x + ', ' + y, canvas, { position: { x, y } });
      await time('Stop ' + (i + 1), () =>
        page
          .locator('#inspector')
          .getByText(i + 1 + ' of 16 stops')
          .waitFor({ state: 'attached' }),
      );
      await ready();
    }
    await shot('round');
    await tap('Done');
    await id('#play');
    const live = page.getByRole('region', { name: 'Guard inspector' });
    await time('Guard moving', () => live.getByText(/Patrol · Target/).waitFor());
    await sound();
    await shot('patrol');
    await id('#play');
    await time('Audio closed', () => page.waitForFunction(() => window.soundMeter?.ctx.state === 'closed'));
    await ready();
    await id('#project');
    await tap('Publish game');
    await tap('Single file', page.locator('dialog button', { hasText: 'Single file' }));
    await time('Download ready', () => page.locator('dialog button.primary').waitFor());
    await shot('publish');
    const pending = page.waitForEvent('download');
    await tap('Download', page.locator('dialog button.primary'));
    const file = join(work, device + '.html');
    await time('File saved', async () => {
      await (await pending).saveAs(file);
    });
    await context.setOffline(true);
    await time('Open offline', () => page.goto(pathToFileURL(file).href));
    await tap('Play');
    await sound();
    await time('Watch present', () => page.getByLabel('Watch', { exact: true }).waitFor({ state: 'attached' }));
    await shot('result');
    assert.deepEqual(errors, []);
  } catch (e) {
    console.error(errors, (await page.locator('body').innerText()).slice(-750));
    await shot('failure');
    throw e;
  } finally {
    await context.close();
  }
}
try {
  if (!prod) await host.listen();
  browser = await launchGpuBrowser();
  for (const phone of [true, false]) await visit(phone);
} finally {
  await browser?.close();
  if (prod) host.httpServer.close();
  else await host.close();
  rmSync(work, { recursive: true, force: true });
}
