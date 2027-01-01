// Browser check for Studio worlds. WebGL 2 by default, --webgpu for WebGPU. FRESNEL_GPU=1 uses the
// machine's own GPU (scripts/headless-gpu.mjs).
// WORLD_PROOF=dir saves screenshots. WORLD_STRESS_N picks the stress size (default 16).
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';
import { launchGpuBrowser } from '../../scripts/headless-gpu.mjs';

const root = fileURLToPath(new URL('.', import.meta.url));
const gpu = process.argv.includes('--webgpu');
const proof = process.env.WORLD_PROOF;
const stressN = Number(process.env.WORLD_STRESS_N ?? 16);
if (proof) mkdirSync(proof, { recursive: true });
const server = await createServer({
  root,
  configFile: fileURLToPath(new URL('./vite.config.ts', import.meta.url)),
  logLevel: 'error',
  server: {
    hmr: false,
    host: '127.0.0.1',
    port: 0,
    fs: { allow: [fileURLToPath(new URL('../../', import.meta.url))] },
  },
});
const errors = [];
const results = {};
let browser;
const step = (name) => console.log('·', name, new Date().toISOString().slice(11, 19));
try {
  await server.listen();
  const base = server.resolvedUrls.local[0];
  browser = await launchGpuBrowser('vulkan', { extraArgs: ['--enable-precise-memory-info'] });
  const watch = (page) => {
    page.on('dialog', (d) => d.accept());
    page.on('pageerror', (e) => errors.push(e.message));
    page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  };
  const url = (q) => base + 'world.html?' + q + (gpu ? '' : '&webgl');
  const booted = (page) =>
    page.waitForFunction(() => window.__world?.metrics.firstFrameMs !== undefined, null, { timeout: 120_000 });
  const w = (page, fn, arg) => page.evaluate(fn, arg);
  const screen = (page, x, y, z) => w(page, ([x, y, z]) => window.__world.project(x, y, z), [x, y, z]);
  const shot = async (page, name) => proof && (await page.screenshot({ path: `${proof}/${name}.png` }));

  // ---- phone, touch: the 3 × 3 sample ----------------------------------------------------
  step('phone sample');
  const phone = await browser.newContext({
    viewport: { width: 390, height: 780 },
    deviceScaleFactor: 2,
    isMobile: true,
    hasTouch: true,
  });
  let page = await phone.newPage();
  watch(page);
  await page.goto(url('world=sample&reset'));
  await booted(page);
  if (gpu) await page.waitForFunction(() => document.getElementById('perf')?.textContent.includes('WebGPU'), null, { timeout: 60_000 });
  assert.equal(await w(page, () => window.__world.view.size), 9, 'all nine tiles shown');
  for (const b of await page.locator('#tools button, header button').all()) {
    const box = await b.boundingBox();
    if (box) assert.ok(box.height >= 44, 'touch target height');
  }
  await shot(page, 'phone-sample');

  step('one-finger touch stroke across the 0,0 | 1,0 border');
  await page.tap('[data-tool=raise]');
  await w(page, () => window.__world.lookAt(20, 0));
  const cdp = await phone.newCDPSession(page);
  const touch = async (type, p) =>
    cdp.send('Input.dispatchTouchEvent', { type, touchPoints: p ? [{ x: p.x, y: p.y, id: 1 }] : [] });
  const yAt = (x, z) => w(page, ([x, z]) => window.__world.ground(x, z), [x, z]);
  const a = await screen(page, 16, await yAt(16, -1), -1);
  await touch('touchStart', a);
  for (let i = 1; i <= 12; i++)
    await touch('touchMove', await screen(page, 16 + i * 0.75, await yAt(16 + i * 0.75, -1), -1));
  await touch('touchEnd');
  await page.waitForFunction(() => !window.__world.doc.inTransaction);
  const afterStroke = await w(page, () => ({
    dirty: window.__world.doc.dirtyKeys().sort(),
    undo: window.__world.doc.canUndo,
    message: document.querySelector('#msg').textContent,
  }));
  assert.ok(
    afterStroke.dirty.includes('0,0') && afterStroke.dirty.includes('1,0'),
    'stroke reached both tiles: ' + JSON.stringify(afterStroke),
  );
  const seam = () =>
    w(page, () => {
      const d = window.__world.doc;
      const bad = [];
      for (const [k, t] of d.tiles) {
        const e = d.loaded(`${t.x + 1},${t.z}`);
        if (e)
          for (let r = 0; r <= 64; r++) if (t.terrain.heights[r * 65 + 64] !== e.terrain.heights[r * 65]) bad.push(k);
        const s = d.loaded(`${t.x},${t.z + 1}`);
        if (s) for (let c = 0; c <= 64; c++) if (t.terrain.heights[64 * 65 + c] !== s.terrain.heights[c]) bad.push(k);
      }
      return bad;
    });
  assert.deepEqual(await seam(), [], 'no seams after a touch stroke');

  step('second finger cancels a stroke');
  const before = await w(page, () => window.__world.doc.version);
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: a.x, y: a.y, id: 1 }] });
  await cdp.send('Input.dispatchTouchEvent', {
    type: 'touchStart',
    touchPoints: [
      { x: a.x, y: a.y, id: 1 },
      { x: a.x + 60, y: a.y + 40, id: 2 },
    ],
  });
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  assert.equal(await w(page, () => window.__world.doc.version), before, 'pinch leaves no edit');
  assert.equal(await w(page, () => window.__world.doc.inTransaction), false);

  step('drag the marker post into tile 1,0');
  await page.tap('[data-tool=move]');
  const post = await w(page, () => window.__world.doc.node('marker-post').position);
  const from = await screen(page, post[0], post[1], post[2]);
  await touch('touchStart', from);
  for (let i = 1; i <= 8; i++) {
    const x = post[0] + i * 0.6;
    await touch('touchMove', await screen(page, x, await yAt(x, post[2]), post[2]));
  }
  await touch('touchEnd');
  assert.equal(await w(page, () => window.__world.doc.ownerOf('marker-post')), '1,0', 'post moved across');
  await shot(page, 'phone-moved');

  step('undo and redo across tiles');
  await page.tap('#undo');
  assert.equal(await w(page, () => window.__world.doc.ownerOf('marker-post')), '0,0');
  await page.tap('#redo');
  assert.equal(await w(page, () => window.__world.doc.ownerOf('marker-post')), '1,0');

  step('save writes only changed tiles');
  await page.tap('#save');
  await w(page, () => window.__world.saving());
  const saved = await w(page, () => ({
    gen: window.__world.doc.manifest.generation,
    dirty: window.__world.doc.dirtyKeys(),
    text: document.getElementById('status').textContent,
  }));
  const gen0 = saved.gen;
  assert.ok(gen0 >= 1, 'at least one save committed');
  assert.deepEqual(saved.dirty, []);
  // Autosave may have split the edits into several saves; each wrote at most the four border tiles.
  assert.match(saved.text, /wrote [1-4] tiles?/, saved.text);
  assert.equal(await page.textContent('#save'), 'Saved');

  step('interrupted save rolls back on reload');
  await page.tap('[data-tool=lower]');
  await w(page, () => window.__world.lookAt(0, 0));
  // Arm the failure first: autosave may start as soon as the stroke ends.
  await w(page, () => window.__world.failNextSave(1));
  const c = await screen(page, -10, await yAt(-10, -10), -10);
  await touch('touchStart', c);
  await touch('touchMove', { x: c.x + 20, y: c.y });
  await touch('touchEnd');
  // Let this stroke's autosave be the only attempt. On slow frames a second
  // Save tap can arrive after the injected failure, committing the retry.
  await page.waitForFunction(() => document.getElementById('msg')?.textContent.includes('Save interrupted'), null, {timeout: 12000});
  assert.equal(await w(page, () => window.__world.doc.manifest.generation), gen0, 'no retry before the crash');
  assert.ok(await w(page, () => window.__world.doc.dirtyKeys().length), 'interrupted edit still dirty');
  // Kill the renderer like a crash or a killed tab: no pagehide, so no retry.
  const settle = (p) => Promise.race([p.catch(() => {}), new Promise((r) => setTimeout(r, 3000))]);
  await settle(cdp.send('Page.crash'));
  await settle(page.close());
  page = await phone.newPage();
  watch(page);
  await page.goto(url('world=sample'));
  await booted(page);
  assert.equal(await w(page, () => window.__world.metrics.recovery), 'rolled-back');
  assert.match(await page.textContent('#msg'), /Discarded an interrupted save/);
  assert.equal(await w(page, () => window.__world.doc.ownerOf('marker-post')), '1,0', 'committed state kept');
  assert.equal(await w(page, () => window.__world.doc.manifest.generation), gen0, 'interrupted save did not commit');

  step('touch play on the sample');
  await page.tap('#play');
  await page.waitForFunction(() => window.__world.play?.ready);
  const pad = page.locator('[data-key=KeyW]');
  const z0 = await w(page, () => window.__world.play.player.z);
  const box = await pad.boundingBox();
  await cdp.detach().catch(() => {});
  const cdp2 = await phone.newCDPSession(page);
  await cdp2.send('Input.dispatchTouchEvent', {
    type: 'touchStart',
    touchPoints: [{ x: box.x + 20, y: box.y + 20, id: 3 }],
  });
  await page.waitForTimeout(800);
  await cdp2.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  assert.ok((await w(page, () => window.__world.play.player.z)) < z0 - 0.5, 'walked forward with the pad');
  await shot(page, 'phone-play');
  await page.tap('#play');
  await phone.close();

  // ---- desktop: stress world, first and second open --------------------------------------
  step(`stress ${stressN} × ${stressN}`);
  const desk = await browser.newContext({ viewport: { width: 1280, height: 760 } });
  page = await desk.newPage();
  watch(page);
  await page.goto(url(`world=stress&n=${stressN}&reset`));
  await booted(page);
  const first = await w(page, () => ({ ...window.__world.metrics, tilesInMemory: window.__world.doc.tiles.size }));
  await shot(page, 'stress-edit');
  await page.close();
  page = await desk.newPage();
  watch(page);
  await page.goto(url(`world=stress&n=${stressN}`));
  await booted(page);
  await page.waitForTimeout(1200);
  const second = await w(page, () => ({ ...window.__world.metrics, tilesInMemory: window.__world.doc.tiles.size }));
  assert.ok(second.tilesInMemory <= 25, 'edit mode keeps at most a 5 × 5 ring in memory');

  step('play streams and unloads across the stress world');
  await page.click('#play');
  await page.waitForFunction(() => window.__world.play?.ready);
  const trip = await w(
    page,
    async (n) => {
      const sim = window.__world.play;
      let peak = 0;
      const t0 = performance.now();
      // 30 m/s east to 1.5 tiles before the world's edge; the editor's frame loop steps the simulation.
      const ticks = Math.floor(((n / 2 - 1.5) * 40 - sim.player.x) / 0.5);
      for (let i = 0; i < ticks; i++) {
        sim.teleport(sim.player.x + 0.5, sim.player.z);
        await new Promise((r) => requestAnimationFrame(r));
        peak = Math.max(peak, sim.resident.size);
      }
      return {
        ms: Math.round(performance.now() - t0),
        x: Math.round(sim.player.x),
        peakResident: peak,
        mounted: sim.stats.mounted,
        released: sim.stats.released,
        frames: ticks,
        heapMiB: performance.memory ? Math.round(performance.memory.usedJSHeapSize / 104857.6) / 10 : null,
      };
    },
    stressN,
  );
  assert.equal(await w(page, () => window.__world.play.ready), true, 'still standing on a tile');
  assert.ok(trip.peakResident <= 25 && trip.released > 0, JSON.stringify(trip));
  await shot(page, 'stress-play');
  await page.click('#play');
  Object.assign(results, {
    backend: gpu ? 'auto (WebGPU when available)' : 'WebGL 2',
    stressN,
    firstOpen: first,
    reopen: second,
    playTrip: trip,
  });

  step('classic Studio still boots');
  const classic = await desk.newPage();
  watch(classic);
  await classic.goto(base + (gpu ? '' : '?webgl'));
  await classic.waitForFunction(() => document.querySelector('#msg')?.textContent.includes('Orbit'), null, {
    timeout: 60_000,
  });
  await desk.close();

  const relevant = errors.filter((e) => !/favicon|DevTools/.test(e));
  assert.deepEqual(relevant, [], 'console errors');
  console.log(JSON.stringify(results, null, 2));
  if (proof) writeFileSync(`${proof}/metrics.json`, JSON.stringify(results, null, 2));
  console.log('world smoke passed');
} finally {
  await browser?.close();
  await server.close();
}
