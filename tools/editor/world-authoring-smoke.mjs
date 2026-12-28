// Touch proof for the Studio world selection, stamp, collision and vegetation tools.
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';
import { launchGpuBrowser } from '../../scripts/headless-gpu.mjs';

const gpu = process.argv.includes('--webgpu');
const server = await createServer({
  root: fileURLToPath(new URL('.', import.meta.url)),
  configFile: fileURLToPath(new URL('./vite.config.ts', import.meta.url)),
  logLevel: 'error',
  server: {
    hmr: false,
    host: '127.0.0.1',
    port: 0,
    fs: { allow: [fileURLToPath(new URL('../../', import.meta.url))] },
  },
});
let browser;
try {
  await server.listen();
  browser = await launchGpuBrowser();
  const page = await browser.newPage({ viewport: { width: 390, height: 798 }, isMobile: true, hasTouch: true });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text());
  });
  await page.goto(server.resolvedUrls.local[0] + 'world.html?world=models&reset' + (gpu ? '' : '&webgl'));
  await page.waitForFunction(
    () => window.__world?.metrics.firstFrameMs !== undefined && window.__world.memory().standIns === 0,
  );
  assert.match(await page.evaluate(() => window.__world.backend()), gpu ? /WebGPU/ : /WebGL/);
  // The view keeps its size whatever the footer says: one that resizes under a finger puts things beside the tap.
  await page.evaluate(() => {
    window.__heights = [];
    new ResizeObserver(([e]) => window.__heights.push(Math.round(e.contentRect.height))).observe(document.querySelector('#viewport'));
  });
  const read = () => page.evaluate(() => window.__world.doc.node('windmill-east'));
  const point = async (x, z, h = 0) => {
    const p = await page.evaluate(
      ([x, z, h]) => window.__world.project(x, window.__world.ground(x, z) + h, z),
      [x, z, h],
    );
    await page.touchscreen.tap(p.x, p.y);
  };
  await page.evaluate(() => window.__world.lookAt(19.5, -6));
  await page.tap('[data-tool=move]');
  await point(19.5, -6, 1.2);
  await page.waitForSelector('#selection:visible');
  assert.equal(await page.textContent('#selected'), 'Windmill east');
  await page.tap('#rightTurn');
  await page.tap('#larger');
  assert.equal((await read()).scale[0], 1.1);
  assert.ok((await read()).rotation[1] < 0);
  if (process.env.WORLD_PROOF) await page.screenshot({ path: process.env.WORLD_PROOF + '/authoring.png' });
  await page.tap('#bounds');
  assert.match(await page.textContent('#usage'), /5 instances/);
  await page.locator('#collision input').first().fill('1.7');
  await page.tap('#collision [type=submit]');
  assert.equal((await read()).collider.size[0], 1.7);
  await page.tap('#undo');
  assert.notEqual((await read()).collider.size[0], 1.7);
  await page.tap('#redo');
  assert.equal((await read()).collider.size[0], 1.7);
  await page.tap('#copy');
  const mills = () =>
    page.evaluate(() => [...window.__world.doc.tiles.values()].flatMap((t) => t.nodes.filter((n) => n.model)));
  assert.equal((await mills()).length, 6);
  await page.tap('#multi');
  await point(19.5, -6, 1.2);
  assert.equal(await page.textContent('#selected'), '2 objects');
  await page.tap('#savePrefab');
  await page.fill('#prefabName', 'Twin mills');
  assert.equal(await page.inputValue('#prefabName'), 'Twin mills');
  await page.tap('#prefabForm button');
  await page.waitForSelector('[data-prefab]');
  await page.tap('#closeLibrary');
  await page.tap('#group');
  await page.selectOption('#snap', '1');
  await point(15.8, -2.2);
  const copies = (await mills()).filter((n) => n.position[2] === -2);
  assert.equal(copies.length, 2);
  assert.deepEqual(copies.map((n) => n.position[0]).sort(), [14, 16]);
  await page.tap('#undo');
  assert.equal((await mills()).length, 6);
  await page.tap('[data-tool=grove]');
  const trees = () =>
    page.evaluate(
      () => [...window.__world.doc.tiles.values()].flatMap((t) => t.nodes.filter((n) => n.prop === 'pine')).length,
    );
  const baseline = await trees();
  await point(19.8, 1);
  const count = await trees();
  assert(count > baseline);
  await page.tap('#undo');
  assert.equal(await trees(), baseline);
  await page.tap('#redo');
  assert.equal(await trees(), count);
  await page.tap('#save');
  await page.waitForFunction(() => document.querySelector('#save').textContent === 'Saved');
  const heights = await page.evaluate(() => window.__heights);
  assert.equal(new Set(heights).size, 1, `the view changed size: ${heights.join(', ')} px`);
  // Place the saved pair in a different world after closing the source.
  await page.goto(server.resolvedUrls.local[0] + 'world.html?world=sample&reset' + (gpu ? '' : '&webgl'));
  await page.waitForFunction(() => window.__world?.metrics.firstFrameMs !== undefined);
  assert.equal((await mills()).length, 0);
  await page.tap('#openLibrary');
  await page.tap('[data-prefab]');
  await page.waitForSelector('#prefabs', { state: 'hidden' });
  await point(0, 6);
  await page.waitForFunction(() => window.__world.memory().standIns === 0 && window.__world.models.size === 1);
  assert.deepEqual(
    (await mills()).map((n) => n.collider.size[0]),
    [1.7, 1.7],
  );
  await page.tap('#save');
  await page.waitForFunction(() => document.querySelector('#save').textContent === 'Saved');
  await page.tap('#openLibrary');
  await page.waitForSelector('[data-prefab]');
  page.once('dialog', (d) => d.accept());
  await page.tap('[aria-label="Delete Twin mills"]');
  await page.waitForSelector('[data-prefab]', { state: 'detached' });
  await page.tap('#closeLibrary');
  await page.reload();
  await page.waitForFunction(
    () => window.__world?.metrics.firstFrameMs !== undefined && window.__world.memory().standIns === 0,
  );
  assert.equal((await mills()).length, 2);
  assert.ok(await page.evaluate(() => window.__world.metrics.preparation.worker > 0));
  // Dense, flat grid. A distant instance should shed triangles without changing the source GLB.
  const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.tap('#importModel')]);
  await chooser.setFiles({ name: 'plane.glb', mimeType: 'model/gltf-binary', buffer: gridGlb() });
  await page.waitForFunction(() => window.__world.metrics.lastModelImport);
  await point(-4, 7);
  await page.waitForFunction(() => window.__world.memory().savedTriangles > 0);
  const savedTriangles = await page.evaluate(() => window.__world.memory().savedTriangles);
  assert.ok(savedTriangles > 400);
  await page.tap('#save');
  await page.waitForFunction(() => document.querySelector('#save').textContent === 'Saved');
  assert.ok(!(await page.evaluate(() => window.__world.gpuFailed())));
  // On any screen the footer takes the same room and stays within it, however much it has to say.
  for (const [width, height] of [
    [390, 798],
    [844, 390],
    [768, 1024],
    [1280, 800],
  ]) {
    await page.setViewportSize({ width, height });
    const sizes = await page.evaluate(() => {
      const status = document.querySelector('#status');
      return ['', 'saved', 'Windmill ridge · not saving: another tab saved first · '.repeat(6)].map((text) => {
        status.textContent = text;
        const r = document.querySelector('#viewport').getBoundingClientRect();
        return `${r.width} x ${Math.round(r.height)}`;
      });
    });
    assert.equal(new Set(sizes).size, 1, `${width} x ${height}: the view changed size: ${sizes.join(', ')}`);
    assert(sizes[0].startsWith(`${width} x`), `${width} x ${height}: the view is ${sizes[0]}`);
  }
  assert.deepEqual(errors, []);
  console.log(
    'Touch authoring passed on',
    await page.evaluate(() => window.__world.backend()),
    '·',
    count - baseline,
    'trees ·',
    savedTriangles,
    'triangles saved',
  );
} finally {
  await browser?.close();
  await server.close();
}

function gridGlb() {
  const n = 32;
  const positions = [],
    indices = [];
  for (let y = 0; y <= n; y++)
    for (let x = 0; x <= n; x++) {
      const i = y * (n + 1) + x;
      positions.push(x / n, 0, y / n);
      if (y < n && x < n) indices.push(i, i + n + 1, i + 1, i + 1, i + n + 1, i + n + 2);
    }
  const pos = Buffer.from(new Float32Array(positions).buffer),
    idx = Buffer.from(new Uint16Array(indices).buffer);
  const json = JSON.stringify({
    asset: { version: '2.0' },
    scene: 0,
    scenes: [{ nodes: [0] }],
    nodes: [{ mesh: 0 }],
    meshes: [{ primitives: [{ attributes: { POSITION: 0 }, indices: 1 }] }],
    accessors: [
      {
        componentType: 5126,
        type: 'VEC3',
        count: positions.length / 3,
        bufferView: 0,
        min: [0, 0, 0],
        max: [1, 0, 1],
      },
      { componentType: 5123, type: 'SCALAR', count: indices.length, bufferView: 1 },
    ],
    bufferViews: [
      { buffer: 0, byteLength: pos.length },
      { buffer: 0, byteLength: idx.length, byteOffset: pos.length },
    ],
    buffers: [{ byteLength: pos.length + idx.length }],
  });
  const meta = Buffer.from(json.padEnd(Math.ceil(json.length / 4) * 4));
  const length = pos.length + idx.length;
  return Buffer.concat([
    Buffer.from(new Uint32Array([0x46546c67, 2, 28 + meta.length + length, meta.length, 0x4e4f534a]).buffer),
    meta,
    Buffer.from(new Uint32Array([length, 0x004e4942]).buffer),
    pos,
    idx,
  ]);
}
