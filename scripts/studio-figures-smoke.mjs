// Give the path to dock-worker.glb as the argument. No fixture goes into a project template.
import assert from 'node:assert/strict';
import { pathToFileURL } from 'node:url';
import { basename, join } from 'node:path';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { createServer } from 'vite';
import { launchGpuBrowser } from './headless-gpu.mjs';

const worker = process.argv[2];
if (!worker) throw Error('Pass the path to dock-worker.glb');
const glb = readFileSync(worker);
const clips = JSON.parse(glb.subarray(20, 20 + glb.readUInt32LE(12)).toString()).animations.map(a => a.name);
// A worker who can also be the player has Curbside's short names beside the library's.
const [stand, walk] = ['Idle', 'Walk'].map(name => clips.includes(name) ? name : name + '_Loop');
const dir = mkdtempSync(join(tmpdir(), 'studio-figures-'));
console.log(dir);
const host = await createServer({ configFile: 'vite.config.ts', cacheDir: join(dir, '.vite'),
  server: { host: '127.0.0.1', port: 0, hmr: false } });
let browser;
try {
  await host.listen();
  browser = await launchGpuBrowser();
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  const field = name => page.getByLabel(name, { exact: true });
  const button = name => page.getByRole('button', { name, exact: true });
  const tap = selector => page.locator(selector).tap();
  const ready = () => page.waitForFunction(() => document.getElementById('saved')?.textContent === '✓ Saved');
  const shot = name => page.screenshot({ path: join(dir, name + '.jpg'), quality: 90 });
  async function publish(name) {
    const tab = await page.context().newPage();
    try {
      await tab.goto(await page.locator('#project').evaluate(a => a.href));
      await tab.getByRole('button', { name: 'Publish game' }).tap();
      await tab.locator('dialog button', { hasText: 'Single file' }).tap();
      await tab.getByText(/Open the downloaded HTML/).waitFor();
      const download = tab.waitForEvent('download');
      await tab.locator('dialog button.primary').tap();
      const path = join(dir, name + '.html');
      await (await download).saveAs(path);
      const text = readFileSync(path);
      const game = JSON.parse(text.toString().split('id="data">')[1].split('</script>')[0]);
      return { size: text.length, path, ...game };
    } finally { await tab.close(); }
  }
  try {
    await page.goto(host.resolvedUrls.local[0] + 'studio/home.html');
    await tap('#project-new');
    await page.getByRole('textbox', { name: 'Name', exact: true }).fill('Watch');
    await button('Start editing').tap();
    await ready();
    await tap('#ground');
    await ready();
    await tap('[data-for=assets]');
    const picker = page.waitForEvent('filechooser');
    await tap('#import');
    await (await picker).setFiles(worker);
    await page.locator('#files').getByText(basename(worker, '.glb'), { exact: true }).waitFor();
    await ready();
    await tap('[data-for=tree]');
    await tap('#add');
    await page.getByRole('dialog').getByRole('button', { name: 'Guard', exact: true }).tap();
    await ready();
    await tap('[data-for=inspector]');
    for (const [axis, v] of [['X', '-1'], ['Z', '-4']]) {
      const input = field('Position ' + axis);
      await input.fill(v);
      await input.press('Enter');
      await ready();
    }
    await button('Draw patrol').tap();
    const canvas = page.locator('#canvas'), rect = await canvas.boundingBox();
    for (const x of [.68, .35]) {
      await canvas.tap({ position: { x: rect.width * x, y: rect.height * .55 } });
      await ready();
    }
    await button('Done').tap();
    const before = await publish('boxes');
    assert.equal(Object.keys(before.models).length, 0);
    console.log('Built-in', before.size);
    if (!await page.locator('#inspector').isVisible()) await tap('[data-for=inspector]');
    await field('Guard figure').selectOption({ index: 1 });
    await ready();
    const label = name => field(name).locator('option:checked').innerText();
    assert.equal(await label('Stand clip'), stand);
    assert.equal(await label('Walk clip'), walk);
    await field('Stand clip').selectOption({ label: 'Idle_Talking_Loop' });
    await ready();
    await field('Height (m)').fill('1.85');
    await field('Height (m)').press('Enter');
    await ready();
    await tap('#focus');
    await shot('inspect');
    await page.reload();
    await ready();
    for (let i = 0; i < 2; i++) {
      await tap('#play');
      await field('Guard inspector').getByText(/Patrol · Target/).waitFor();
      await page.waitForTimeout(900);
      await shot('play' + i);
      await tap('#play');
      await ready();
    }
    const after = await publish('guard');
    assert.equal(Object.keys(after.models).length, 1);
    const guard = after.layout.nodes.find(n => n.patrolPath);
    assert.equal(guard.figure.height, 1.85);
    assert.equal(guard.figure.stand, clips.indexOf('Idle_Talking_Loop'));
    assert.equal(guard.figure.walk, clips.indexOf(walk));
    assert.equal(guard.patrolPath.length, 2);
    assert.ok(Buffer.from(after.models[guard.figure.model].bytes, 'base64').equals(readFileSync(worker)));
    console.log('Custom', after.size, 'extra', after.size - before.size);
    await page.context().setOffline(true);
    await page.goto(pathToFileURL(after.path).href);
    await tap('#start');
    await button('Forward').waitFor();
    await page.waitForTimeout(900);
    await shot('offline');
    // The only orange on this stretch of grass is the worker's vest.
    const shotBytes = await page.screenshot();
    const pixels = await page.evaluate(async data => {
      const img = await createImageBitmap(await (await fetch('data:image/png;base64,' + data)).blob());
      const ctx = new OffscreenCanvas(img.width, img.height).getContext('2d');
      ctx.drawImage(img, 0, 0);
      const rgba = ctx.getImageData(0, 0, img.width, img.height).data;
      let count = 0;
      for (let i = 0; i < rgba.length; i += 4)
        if (rgba[i] > 125 && rgba[i] > rgba[i + 1] * 1.5 && rgba[i] > rgba[i + 2] * 1.8) count++;
      return count;
    }, shotBytes.toString('base64'));
    assert.ok(pixels > 25, 'Expected the orange vest in the offline frame');
    assert.deepEqual(errors, []);
    console.log('Patrol with the embedded GLB, offline');
  } catch (e) {
    console.log(errors, (await page.locator('body').innerText()).slice(0, 700));
    await shot('error');
    throw e;
  }
} finally {
  await browser?.close();
  await host.close();
}
