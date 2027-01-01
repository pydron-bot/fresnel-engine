// Give the path to dock-worker.glb as the argument. No fixture goes into a project template.
import assert from 'node:assert/strict';
import { pathToFileURL } from 'node:url';
import { basename, join } from 'node:path';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { createServer } from 'vite';
import { launchGpuBrowser } from './headless-gpu.mjs';

const worker = process.argv[2];
const plain = process.argv.includes('--plain');
if (!worker) throw Error('Pass the path to dock-worker.glb');
const dir = mkdtempSync(join(tmpdir(), 'studio-dress-'));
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
    if (plain) {
      await button('Place in scene').tap();
    } else {
      await tap('[data-for=tree]');
      await tap('#add');
      await page.getByRole('dialog').getByRole('button', { name: 'Guard', exact: true }).tap();
    }
    await ready();
    await tap('[data-for=inspector]');
    for (const [axis, v] of [['X', '-1'], ['Z', '-4']]) {
      const input = field('Position ' + axis);
      await input.fill(v);
      await input.press('Enter');
      await ready();
    }
    if (!plain) await field('Guard figure').selectOption({ index: 1 });
    await ready();
    await tap('.dress summary');
    // The exporter needs only this file reader operation for an untextured binary mesh.
    globalThis.FileReader = class {
      async readAsArrayBuffer(blob) {
        this.result = await blob.arrayBuffer();
        this.onloadend();
      }
    };
    const { GLTFExporter } = await import('three/addons/exporters/GLTFExporter.js');
    const T = await import('three');
    const hat = new T.Mesh(new T.CylinderGeometry(.13, .16, .15, 16),
      new T.MeshStandardMaterial({ color: 0x05ff10, emissive: 0x03fa05 }));
    const box = Array.from(new Uint8Array(await new GLTFExporter().parseAsync(hat, {binary:true})));
    if (plain) {
      const accessory = page.waitForEvent('filechooser');
      await button('Import GLB…').tap();
      await (await accessory).setFiles({ name: 'Signal.glb', mimeType: 'model/gltf-binary', buffer: Buffer.from(box) });
    } else await button('Crown').evaluate((target, bytes) => {
      const dataTransfer = new DataTransfer();
      dataTransfer.items.add(new File([Uint8Array.from(bytes)], 'Signal.glb', { type:'model/gltf-binary' }));
      target.dispatchEvent(new DragEvent('drop', { bubbles:true, cancelable:true, dataTransfer }));
    }, box);
    await ready();
    const number = async (name, value) => {
      await field(name).fill(value);
      await field(name).press('Enter');
      await ready();
    };
    await number('Move accessory Y', '0.08');
    await number('Turn accessory Z', '15');
    await number('Accessory scale', '1.2');
    await button('Take off').tap();
    await ready();
    assert.equal(await field('Accessory').inputValue(), '');
    await tap('#undo');
    await ready();
    assert.equal(await field('Accessory scale').inputValue(), '1.2');
    await tap('#redo');
    await ready();
    assert.equal(await field('Accessory').inputValue(), '');
    await tap('#undo');
    await ready();
    await button('Left hand').tap();
    await field('Accessory').selectOption({ label: 'Signal' });
    await ready();
    await field('Hand pose').selectOption('pinch');
    await ready();
    await tap('#focus');
    await button('Left hand').scrollIntoViewIfNeeded();
    await shot('places');
    await field('Hand pose').evaluate(el => el.scrollIntoView({ block: 'center' }));
    await shot('hand');
    await button('Crown').tap();
    await field('Turn accessory Z').evaluate(el => el.scrollIntoView({ block: 'center' }));
    await shot('fit');
    await page.reload();
    await ready();
    await tap('#play');
    if (!plain) await field('Guard inspector').getByText(/Patrol · Target/).waitFor();
    await page.waitForTimeout(550);
    await shot('play');
    await tap('#play');
    await ready();
    const after = await publish('outfit');
    assert.equal(Object.keys(after.models).length, 2);
    const { outfit } = after.layout.nodes.find(n => plain ? n.model : n.figure);
    assert.deepEqual(outfit.crown.offset, [0,.08,0]);
    assert.deepEqual(outfit.crown.degrees, [0,0,15]);
    assert.equal(outfit.crown.scale, 1.2);
    assert.equal(outfit.handL.pose, 'pinch');
    assert.equal(outfit.crown.model, outfit.handL.model);
    assert.deepEqual(Buffer.from(after.models[outfit.crown.model].bytes, 'base64'), Buffer.from(box));
    console.log('Saved and embedded', outfit);
    await page.context().setOffline(true);
    await page.goto(pathToFileURL(after.path).href);
    await tap('#start');
    await button('Forward').waitFor();
    await page.waitForTimeout(900);
    await shot('offline');
    // The bright green markers are temporary test props.
    const shotBytes = await page.screenshot();
    const pixels = await page.evaluate(async data => {
      const img = await createImageBitmap(await (await fetch('data:image/png;base64,' + data)).blob());
      const ctx = new OffscreenCanvas(img.width, img.height).getContext('2d');
      ctx.drawImage(img, 0, 0);
      const rgba = ctx.getImageData(0, 0, img.width, img.height).data;
      const rows = new Uint32Array(img.height);
      for (let i = 0; i < rgba.length; i += 4)
        if (rgba[i+1] > 160 && rgba[i+1] > rgba[i] * 1.65 && rgba[i+1] > rgba[i+2] * 1.65)
          rows[Math.floor(i / (4 * img.width))]++;
      // Count separate patches without hard-coding the camera or person height.
      const patches = [];
      rows.forEach((count, y) => {
        if (!count) return;
        if (!rows[y - 1]) patches.push(0);
        patches[patches.length - 1] += count;
      });
      return patches.filter(size => size > 25);
    }, shotBytes.toString('base64'));
    assert.equal(pixels.length, 2, 'Expected separate green crown and hand props in the offline frame');
    assert.deepEqual(errors, []);
    console.log('Dress, offline');
  } catch (e) {
    console.log(errors, (await page.locator('body').innerText()).slice(0, 700));
    await shot('error');
    throw e;
  }
} finally {
  await browser?.close();
  await host.close();
}
