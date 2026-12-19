import { chromium } from 'playwright';
import { createServer } from 'vite';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';
const root = fileURLToPath(new URL('.', import.meta.url));
const server = await createServer({
  root,
  configFile: false,
  server: { host: '127.0.0.1', port: 0, fs: { allow: [fileURLToPath(new URL('../../', import.meta.url))] } },
});
let browser;
try {
  await server.listen();
  browser = await chromium.launch({ args: ['--enable-unsafe-swiftshader'] });
  const page = await browser.newPage();
  page.setDefaultTimeout(30000);
  page.on('console', (m) => {
    if (m.type() === 'error') console.error(m.text());
  });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(server.resolvedUrls.local[0] + '?webgl');
  await page.waitForFunction(() => document.querySelector('#perf').textContent.length > 0);
  await page.click('#add');
  const nodes = page.locator('#nodes button');
  assert.equal(await nodes.count(), 2);
  await page.click('#undo');
  assert.equal(await nodes.count(), 1);
  await page.click('#redo');
  assert.equal(await nodes.count(), 2);
  const x = page.locator('#props input').first();
  await x.fill('3');
  await x.press('Enter');
  await x.blur();
  const [download] = await Promise.all([page.waitForEvent('download'), page.click('#save')]);
  await page.click('#undo');
  await page.setInputFiles('#file', await download.path());
  await page.waitForFunction(() => document.querySelector('#msg').textContent.startsWith('Opened'));
  assert.equal(await x.inputValue(), '3');

  const y = page.locator('#props input').nth(1);
  await y.fill('5');
  await y.press('Enter');
  await y.blur();
  await page.click('#play');
  await page.click('#play');
  const before = Number((await page.textContent('#msg')).split(' ').pop());
  await page.click('#step');
  assert.equal(await page.textContent('#msg'), 'Gravity · tick ' + (before + 1));
  await page.click('#stop');
  assert.equal(await y.inputValue(), '5');
  // Generate a self-contained triangle without committing a binary fixture.
  const metadata = {
    asset: { version: '2.0' },
    scene: 0,
    scenes: [{ nodes: [0] }],
    nodes: [{ mesh: 0 }],
    meshes: [{ primitives: [{ attributes: { POSITION: 0 } }] }],
    buffers: [{ byteLength: 36 }],
    bufferViews: [{ buffer: 0, byteLength: 36 }],
    accessors: [{ bufferView: 0, componentType: 5126, count: 3, type: 'VEC3', min: [-1, -1, 0], max: [1, 1, 0] }],
  };
  const json = JSON.stringify(metadata),
    len = Math.ceil(json.length / 4) * 4;
  const data = Buffer.alloc(20 + len + 8 + 36);
  [0x46546c67, 2, data.length, len, 0x4e4f534a].forEach((v, i) => data.writeUInt32LE(v, 4 * i));
  data.write(json.padEnd(len), 20);
  data.writeUInt32LE(36, 20 + len);
  data.writeUInt32LE(0x004e4942, 24 + len);
  [-1, -1, 0, 1, -1, 0, 0, 1, 0].forEach((v, i) => data.writeFloatLE(v, 28 + len + i * 4));
  await page.setInputFiles('#glb', { name: 'Triangle.glb', mimeType: 'model/gltf-binary', buffer: data });
  await page.waitForFunction(() => document.getElementById('msg').textContent.startsWith('Imported'));
  assert.equal(await nodes.count(), 3);
  await page.click('#undo');
  assert.equal(await nodes.count(), 2);
  await page.click('#redo');
  assert.equal(await nodes.count(), 3);
  await nodes.last().click();
  await page.click('#rotate');
  assert.equal(await page.getAttribute('#rotate', 'aria-pressed'), 'true');
  const angle = page.locator('#props input').nth(7);
  await angle.fill('45');
  await angle.press('Enter');
  await angle.blur();
  const [project] = await Promise.all([page.waitForEvent('download'), page.click('#save')]);
  await page.reload();
  await page.waitForFunction(() => document.querySelector('#perf').textContent.length > 0);
  await page.setInputFiles('#file', await project.path());
  await page.waitForFunction(() => document.querySelector('#msg').textContent.startsWith('Opened'));
  await nodes.last().click();
  assert.equal(await angle.inputValue(), '45');
  assert.match(await page.textContent('#props'), /Triangle.glb/);
  await page.setInputFiles('#glb', {
    name: 'bad.glb',
    mimeType: 'model/gltf-binary',
    buffer: Buffer.from('broken'),
  });
  await page.waitForFunction(() => document.querySelector('#msg').textContent.includes('Invalid GLB'));
  assert.equal(await nodes.count(), 3);
  await page.click('#focus');
  await page.click('#translate');
  await page.waitForFunction(() => document.querySelector('#translate').getAttribute('aria-pressed') === 'true');
  await page.evaluate(
    () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve(true)))),
  );
  const rect = await page.locator('canvas').boundingBox();
  const cx = rect.x + rect.width / 2,
    cy = rect.y + rect.height / 2;
  const oldX = await x.inputValue();
  await page.mouse.move(cx, cy);
  await page.mouse.down();
  await page.mouse.move(cx + 55, cy + 15, { steps: 5 });
  await page.mouse.up();
  assert.notEqual(await x.inputValue(), oldX);
  await page.click('#undo');
  assert.equal(await x.inputValue(), oldX);
  await page.click('#duplicate');
  assert.equal(await nodes.count(), 4);
  assert.match(await page.textContent('#props'), /Triangle.glb/);
  await page.click('#undo');
  assert.equal(await nodes.count(), 3);
  assert.deepEqual(errors, []);
  console.log('WebGL editor smoke passed');
} finally {
  await browser?.close();
  await server.close();
}
