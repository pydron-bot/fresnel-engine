import { readFile } from 'node:fs/promises';
import { chromium } from 'playwright';
import { createServer } from 'vite';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';
const root = fileURLToPath(new URL('.', import.meta.url));
const server = await createServer({
  root,
  configFile: false,
  server: {
    hmr: false,
    host: '127.0.0.1',
    port: 0,
    fs: { allow: [fileURLToPath(new URL('../../', import.meta.url))] },
  },
});
const webgpu = process.argv.includes('--webgpu');
const expected = webgpu ? 'WebGPU' : 'WebGL 2';
let browser;
try {
  await server.listen();
  browser = await chromium.launch(
    webgpu || process.argv.includes('--vulkan')
      ? {
          headless: false,
          args: [
            '--use-angle=vulkan',
            '--enable-features=Vulkan,VulkanFromANGLE',
            '--disable-features=Vaapi,VaapiVideoDecoder',
          ],
        }
      : { args: ['--enable-unsafe-swiftshader'] },
  );
  const page = await browser.newPage({ deviceScaleFactor: 1.5 });
  page.setDefaultTimeout(30000);
  page.on('console', (m) => {
    if (m.type() === 'error') {
      if (errors.length < 2) console.error(m.text());
      if (errors.length < 5) errors.push(m.text());
    }
  });
  const errors = [];
  page.on('pageerror', (e) => {
    console.error(e.message);
    errors.push(e.message);
  });
  await page.goto(server.resolvedUrls.local[0] + (webgpu ? '' : '?webgl'));
  await page.waitForFunction(() => document.querySelector('#msg').textContent.includes('Orbit'));
  console.log('Renderer', await page.getAttribute('#perf', 'data-backend'));
  assert.equal(await page.getAttribute('#perf', 'data-backend'), expected);
  if (webgpu) {
    const adapter = await page.evaluate(async () => {
      const info = (await navigator.gpu.requestAdapter())?.info;
      return info && { vendor: info.vendor, architecture: info.architecture, fallback: info.isFallbackAdapter };
    });
    console.log(adapter);
    assert.equal(adapter?.fallback, false);
  }
  page.on('dialog', (d) => (d.type() === 'prompt' ? d.accept('Copper') : d.accept()));
  const grip = await page.locator('#leftGrip').boundingBox();
  const width = async () => (await page.locator('canvas').boundingBox()).width;
  const originalWidth = await width();
  await page.mouse.move(grip.x + 3, grip.y + 80);
  await page.mouse.down();
  await page.mouse.move(grip.x + 63, grip.y + 80, { steps: 3 });
  await page.mouse.up();
  assert.ok((await width()) < originalWidth - 45);
  await page.dblclick('#leftGrip');
  await page.selectOption('#quality', 'low');
  await page.selectOption('#quality', 'phone');
  assert.equal(await width(), originalWidth);
  await page.click('#collider');
  await page.click('#handles');
  assert.ok(await page.isDisabled('#rotate'));
  assert.equal(await page.textContent('#translate'), 'Offset');
  await page.click('#focus');
  const startRect = await page.locator('canvas').boundingBox();
  const mx = startRect.x + startRect.width / 2,
    my = startRect.y + startRect.height / 2;
  const dragHandle = async (cancel = false) => {
    await page.evaluate(
      () => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(() => done()))),
    );
    await page.mouse.move(mx + 3, my + 3);
    await page.mouse.down();
    await page.mouse.move(mx + 32, my + 18, { steps: 6 });
    if (cancel) await page.keyboard.press('Escape');
    await page.mouse.up();
  };
  const offset = page.getByLabel('offset X');
  await dragHandle();
  const delta = await offset.inputValue();
  assert.notEqual(delta, '0');
  assert.equal(await page.locator('#props input').first().inputValue(), '0');
  await page.click('#undo');
  assert.equal(await offset.inputValue(), '0');
  await page.click('#redo');
  assert.equal(await offset.inputValue(), delta);
  await page.click('#undo');
  await dragHandle(true);
  assert.equal(await offset.inputValue(), '0');
  await page.click('#scale');
  await dragHandle();
  assert.notEqual(await page.getByLabel('size X').inputValue(), '1');
  assert.equal(await page.locator('#props input').nth(3).inputValue(), '1');
  await page.click('#undo');
  assert.equal(await page.getByLabel('size X').inputValue(), '1');
  await page.keyboard.press('Escape');
  assert.equal(await page.isDisabled('#rotate'), false);
  await page.click('#translate');
  await page.getByLabel('offset Z').fill('4.2');
  await page.getByLabel('offset Z').blur();
  await page.click('#play');
  await page.click('#play');
  await page.keyboard.down('w');
  await page.click('#step');
  await page.keyboard.up('w');
  await page.click('#probe');
  assert.match(await page.textContent('#debugInfo'), /XZ contact Box 1/);
  const [wallHit] = await Promise.all([page.waitForEvent('download'), page.click('#snapshot')]);
  const contact = JSON.parse(await readFile(await wallHit.path(), 'utf8')).contacts[0];
  assert.equal(contact.id, 'Box 1');
  assert.equal(contact.normalZ, 1);
  await page.click('#step');
  assert.match(await page.textContent('#debugInfo'), /No XZ contact/);
  await page.click('#stop');
  await page.click('#undo');
  await page.click('#undo');
  assert.equal(await page.locator('#handles').count(), 0);
  console.log('Collider drag, cancellation, history and contact inspection verified');
  await page.getByLabel('Color pattern').selectOption('bricks');
  await page.keyboard.press('Control+z');
  assert.equal(await page.getByLabel('Color pattern').inputValue(), '');
  await page.click('#add');
  const nodes = page.locator('#nodes button');
  assert.equal(await nodes.count(), 2);
  await page.click('#undo');
  assert.equal(await nodes.count(), 1);
  await page.click('#redo');
  assert.equal(await nodes.count(), 2);
  await nodes.last().click();
  await page.getByText('Create shared preset').click();
  await nodes.first().click();
  await page.getByLabel('Material preset').selectOption('Copper');
  await page.getByLabel('roughness', { exact: true }).fill('0.2');
  await page.getByLabel('roughness', { exact: true }).blur();
  await nodes.last().click();
  assert.equal(await page.getByLabel('roughness', { exact: true }).inputValue(), '0.2');
  await page.click('#undo');
  assert.equal(await page.getByLabel('roughness', { exact: true }).inputValue(), '0.6');
  await nodes.first().click();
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
  await page.click('#fall');
  await page.click('#play');
  await page.keyboard.down('w');
  await page.waitForFunction(() => Number(document.querySelector('#hud').textContent.split(' / ').pop()) < 4.9);
  await page.keyboard.up('w');
  await page.click('#play');
  const tick = async () => Number((await page.textContent('#hud')).match(/tick (\d+)/)[1]);
  const before = await tick();
  await page.click('#probe');
  assert.match(await page.textContent('#debugInfo'), /colliders?/);
  await page.click('#step');
  assert.equal(await tick(), before + 1);
  console.log('Runtime movement, pause and step verified');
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
  await page.waitForFunction(() => document.querySelector('#draft').textContent === 'Autosaved locally');
  await page.reload();
  await page.waitForFunction(() => document.querySelector('#msg').textContent.includes('Orbit'));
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
  console.log('GLB and transforms verified');
  await page.click('#snap');
  assert.equal(await page.getAttribute('#snap', 'aria-pressed'), 'true');
  assert.equal(await page.locator('#assets img').count(), 1);
  await page.locator('#assets button').click();
  assert.equal(await nodes.count(), 4);
  await page.click('#undo');
  await nodes.first().click();
  await nodes.nth(1).click({ modifiers: ['Shift'] });
  assert.equal(await page.locator('#nodes [aria-pressed=true]').count(), 2);
  console.log('Starting hierarchy edits');
  await page.click('#group');
  assert.equal(await nodes.count(), 4);
  await page.getByLabel('Object name').fill('Assembly');
  await page.getByLabel('Object name').press('Enter');
  await page.getByLabel('Object name').blur();
  assert.match(await page.textContent('#nodes'), /Assembly/);
  await page.click('#remove');
  assert.equal(await nodes.count(), 1);
  await page.click('#undo');
  assert.equal(await nodes.count(), 4);
  const firstBox = page.locator('#nodes button').filter({ hasText: 'Box 1' });
  await firstBox.click();
  await page.click('#root');
  await page.click('#collider');
  await page.getByLabel('size X').fill('4');
  await page.getByLabel('size X').blur();
  await page.selectOption('#kind', 'spot');
  await page.click('#light');
  await page.getByLabel('Intensity').fill('12');
  await page.getByLabel('Intensity').blur();
  // Opening a file after a reload does not authorize replacing the unseen main draft.
  await page.waitForFunction(() => document.querySelector('#draft').textContent.includes('recovery copy'));
  await page.click('#draftReview');
  await page.getByRole('button', { name: 'Make main' }).click();
  await page.waitForFunction(() =>
    document.querySelector('#draftNotice').textContent.includes('Main draft updated'),
  );
  await page.click('#draftClose');
  assert.equal(await page.textContent('#draft'), 'Autosaved locally');
  await page.reload();
  await page.waitForFunction(() => document.querySelector('#msg').textContent.includes('Orbit'));
  console.log('Checking autosave');
  await page.click('#restore');
  await page.waitForFunction(() => document.querySelector('#msg').textContent.includes('Restored local autosave'));
  assert.equal(await nodes.count(), 5);
  await page.locator('#nodes button').filter({ hasText: 'spot light' }).click();
  assert.equal(await page.getByLabel('Intensity').inputValue(), '12');
  await firstBox.click();
  assert.equal(await page.getByLabel('size X').inputValue(), '4');
  await page.setViewportSize({ width: 1100, height: 720 });
  await page.waitForFunction(
    () => document.querySelector('canvas').clientWidth === document.querySelector('main').clientWidth,
  );
  const canvas = page.locator('canvas');
  const viewport = await canvas.boundingBox();
  const point = { x: viewport.width / 2, y: viewport.height / 2 };
  for (const mode of ['raise', 'paint', 'pine', 'rock', 'spawn']) {
    await page.selectOption('#brush', mode);
    await canvas.click({ position: point });
  }
  await page.click('#done');
  assert.equal(await nodes.count(), 7);
  await page.click('#undo');
  await page.click('#redo');
  const [saved] = await Promise.all([page.waitForEvent('download'), page.click('#save')]);
  const snapshot = JSON.parse(await readFile(await saved.path(), 'utf8'));
  assert.ok(snapshot.scene.terrain.heights.some((y) => y > -0.5));
  assert.ok(snapshot.scene.terrain.paint.some((c) => c >= 0));
  assert.equal(snapshot.scene.spawn.length, 2);
  if (process.env.EDITOR_SCREENSHOT) await page.screenshot({ path: process.env.EDITOR_SCREENSHOT });
  await page.check('#streamProps');
  await page.click('#play');
  await page.waitForFunction(
    () => Number(document.querySelector('#hud').textContent.match(/tick (\d+)/)[1]) >= 60,
  );
  const waitProps = async (count) =>
    page.waitForFunction(
      (n) =>
        document.querySelector('#hud').textContent.includes('Props ' + n + '/2') &&
        document.querySelector('#hud').textContent.includes('Pending 0'),
      count,
    );
  await waitProps(2);
  await page.keyboard.press('h');
  await waitProps(1);
  const [changes] = await Promise.all([page.waitForEvent('download'), page.click('#saveProps')]);
  await page.click('#stop');
  await page.click('#play');
  await waitProps(2);
  await page.setInputFiles('#propsFile', await changes.path());
  await waitProps(1);
  const bad = JSON.parse(await readFile(await changes.path(), 'utf8'));
  bad.sceneRevision = 'wrong-scene';
  await page.setInputFiles('#propsFile', {
    name: 'wrong.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(bad)),
  });
  await page.waitForFunction(() => document.querySelector('#msg').textContent.includes('Invalid prop checkpoint'));
  await waitProps(1);
  await page.keyboard.press('u');
  await waitProps(2);
  await page.setViewportSize({ width: 390, height: 820 });
  await page.click('#hideProp');
  await waitProps(1);
  await page.click('#undoProp');
  await waitProps(2);
  console.log('Streamed props hide and restore verified');
  await page.click('#play');
  await page.click('#probe');
  const [probe] = await Promise.all([page.waitForEvent('download'), page.click('#snapshot')]);
  const physics = JSON.parse(await readFile(await probe.path(), 'utf8'));
  assert.equal(physics.shapes.length, 1);
  assert.equal(physics.tick, await tick());
  assert.equal(physics.filter, 'all');
  assert.ok(await page.isDisabled('#hideProp'));
  await page.selectOption('#probeFilter', 'hit');
  assert.equal(await tick(), physics.tick);
  await page.click('#step');
  const [filtered] = await Promise.all([page.waitForEvent('download'), page.click('#snapshot')]);
  const result = JSON.parse(await readFile(await filtered.path(), 'utf8'));
  assert.equal(result.tick, physics.tick + 1);
  assert.equal(result.filter, 'hit');
  assert.deepEqual(
    result.shapes.map((shape) => shape.id),
    result.ray.hit ? [result.ray.hit.id] : [],
  );
  await page.setViewportSize({ width: 1100, height: 720 });
  await page.click('#stop');
  const [after] = await Promise.all([page.waitForEvent('download'), page.click('#save')]);
  assert.deepEqual(JSON.parse(await readFile(await after.path(), 'utf8')), snapshot);
  console.log('Terrain, props, spawn and authored scene isolation verified');
  const [capture] = await Promise.all([page.waitForEvent('download'), page.click('#perf')]);
  const report = JSON.parse(await readFile(await capture.path(), 'utf8'));
  assert.equal(report.backend, expected);
  assert.equal(report.gpuMs, null);
  assert.ok(report.scopes.every((s) => s.count > 0 && s.count === s.samplesMs.length));
  await page.click('#add');
  assert.equal(await page.textContent('#save'), 'Export *');
  page.removeAllListeners('dialog');
  page.once('dialog', (d) => d.dismiss());
  await page.click('#new');
  assert.equal(await nodes.count(), 8);
  await page.click('#undo');
  assert.equal(await page.textContent('#save'), 'Export');
  await page.click('#new');
  assert.equal(await nodes.count(), 0);
  await page.setViewportSize({ width: 390, height: 820 });
  await page.click('#sceneTab');
  await page.click('#add');
  await page.click('#inspectTab');
  await page.getByLabel('Object name').fill('Road');
  await page.getByLabel('Object name').press('r');
  assert.equal(await page.getAttribute('#translate', 'aria-pressed'), 'true');
  await page.click('#inspectTab');
  assert.equal(await page.evaluate(() => document.body.scrollWidth), 390);
  await page.click('#play');
  const forward = await page.getByLabel('Forward').boundingBox();
  await page.mouse.move(forward.x + 18, forward.y + 18);
  await page.mouse.down();
  await page.waitForFunction(() => Number(document.querySelector('#hud').textContent.split(' / ').pop()) < 4.9);
  await page.mouse.up();
  await page.click('#stop');
  console.log('Panel resize, high DPI, paused physics and mobile controls verified');
  await page.click('#inspectTab');
  await page.click('#collider');
  await page.click('.rule summary');
  await page.selectOption('#ruleEvent', 'delay');
  await page.fill('#ruleAmount', '0.5');
  await page.selectOption('#ruleAction', 'open');
  await page.click('#ruleApply');
  await page.click('#sceneTab');
  const [prefab] = await Promise.all([page.waitForEvent('download'), page.click('#savePrefab')]);
  await page.setInputFiles('#prefabFile', await prefab.path());
  await page.waitForFunction(() => document.querySelector('#msg').textContent.startsWith('Inserted prefab'));
  assert.equal(await nodes.count(), 2);
  await page.click('#stampPrefab');
  assert.equal(await nodes.count(), 3);
  await page.click('#undo');
  assert.equal(await nodes.count(), 2);
  await page.setViewportSize({ width: 1100, height: 720 });
  const saveDoc = async () => {
    const [archive] = await Promise.all([page.waitForEvent('download'), page.click('#save')]);
    return JSON.parse(await readFile(await archive.path(), 'utf8'));
  };
  const authored = await saveDoc();
  assert.equal(authored.nodes[1].rule.trigger.seconds, 0.5);
  await page.click('#walkTest');
  const [opened] = await Promise.all([page.waitForEvent('download'), page.click('#snapshot')]);
  const trace = JSON.parse(await readFile(await opened.path(), 'utf8'));
  assert.deepEqual(
    trace.firedRules,
    authored.nodes.map((n) => n.id),
  );
  assert.equal(trace.shapes.length, 0);
  await page.click('#stop');
  assert.deepEqual(await saveDoc(), authored);
  console.log('Portable prefabs, visual rules and Play isolation verified');
  await page.goto(server.resolvedUrls.local[0] + '?sample=gate' + (webgpu ? '' : '&backend=webgl'));
  await page.waitForSelector('#ruleApply');
  await page.click('#walkTest');
  const [demo] = await Promise.all([page.waitForEvent('download'), page.click('#snapshot')]);
  const demoFrame = JSON.parse(await readFile(await demo.path(), 'utf8'));
  assert.deepEqual(demoFrame.firedRules, ['Door', 'Signal']);
  assert.equal(demoFrame.shapes.length, 2);
  console.log('Checkpoint sample verified');
  assert.deepEqual(errors, []);
  console.log(expected + ' editor smoke passed');
} finally {
  await browser?.close();
  await server.close();
}
