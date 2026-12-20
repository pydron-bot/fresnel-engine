// Touch proof for the Studio world selection, stamp, collision and vegetation tools.
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { createServer } from 'vite';
import { launchGpuBrowser } from '../../scripts/headless-gpu.mjs';

const gpu = process.argv.includes('--webgpu');
const server = await createServer({
  root: fileURLToPath(new URL('.', import.meta.url)),
  configFile: false,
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
  browser = gpu ? await launchGpuBrowser('vulkan') : await chromium.launch();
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
  assert.ok(!(await page.evaluate(() => window.__world.gpuFailed())));
  assert.deepEqual(errors, []);
  console.log(
    'Touch authoring passed on',
    await page.evaluate(() => window.__world.backend()),
    '·',
    count - baseline,
    'trees',
  );
} finally {
  await browser?.close();
  await server.close();
}
