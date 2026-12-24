// Browser check for GLB models in Studio worlds. WebGL 2 by default; `--webgpu` uses automatic
// backend selection and requires WebGPU. Both render in software unless FRESNEL_GPU=1 asks for the
// machine's own GPU (scripts/headless-gpu.mjs). WORLD_PROOF=dir keeps
// screenshots and metrics.json. MODELS_STRESS_N sets the streaming world size (default 6) and
// MODELS_LAPS the number of round trips across it (default 6).
//
// A lost GPU device or context does not count as a pass or a failure of the editor: the run
// stops, prints UNVERIFIED with the reason and exits with code 3.
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { cpus, tmpdir, totalmem } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';
import { launchGpuBrowser, realGpu } from '../../scripts/headless-gpu.mjs';

const root = fileURLToPath(new URL('.', import.meta.url));
const repo = fileURLToPath(new URL('../../', import.meta.url));
const gpu = process.argv.includes('--webgpu');
const proof = process.env.WORLD_PROOF;
const stressN = Math.max(4, Number(process.env.MODELS_STRESS_N ?? 6) | 0);
const laps = Math.max(1, Number(process.env.MODELS_LAPS ?? 6) | 0);
if (proof) mkdirSync(proof, { recursive: true });
const files = mkdtempSync(join(tmpdir(), 'world-models-'));

// The Blender sample, and renamed variants: different bytes, so different models.
const windmill = readFileSync(join(repo, 'examples/public/studio-samples/trail-windmill.glb'));
function variant(i) {
  const b = Buffer.from(windmill);
  const at = b.indexOf('"Base"', 20);
  b.write(String.fromCharCode(97 + (i % 26)), at + 4);
  return b;
}
const glbFile = (name, bytes) => {
  const path = join(files, name);
  writeFileSync(path, bytes);
  return path;
};

class Unverified extends Error {}
const server = await createServer({
  root,
  configFile: false,
  logLevel: 'error',
  server: { hmr: false, host: '127.0.0.1', port: 0, fs: { allow: [repo] } },
});
const errors = [];
const results = {
  backend: `${gpu ? 'auto (WebGPU required)' : 'WebGL 2'}${realGpu ? '' : ', rendered in software'}`,
  machine: { cpu: cpus()[0]?.model, cores: cpus().length, memoryGiB: Math.round(totalmem() / 2 ** 30) },
};
let browser;
const step = (name) => console.log('·', name, new Date().toISOString().slice(11, 19));
let exitCode = 0;
try {
  await server.listen();
  const base = server.resolvedUrls.local[0];
  browser = await launchGpuBrowser('vulkan', { extraArgs: ['--enable-precise-memory-info', '--js-flags=--expose-gc'] });
  results.browser = browser.version();
  const lost = [];
  const watch = (page, label) => {
    page.on('dialog', (d) => d.accept());
    page.on('pageerror', (e) => errors.push(`${label}: ${e.message}`));
    page.on('console', (m) => {
      const text = m.text();
      if (/device (was )?lost|context lost|CONTEXT_LOST|GPU process|DXGI_ERROR_DEVICE/i.test(text)) lost.push(`${label}: ${text}`);
      else if (m.type() === 'error') errors.push(`${label}: ${text}`);
    });
  };
  const url = (q) => base + 'world.html?' + q + (gpu ? '' : '&webgl');
  const w = (page, fn, arg) => page.evaluate(fn, arg);
  /** Device loss makes the graphics part of the run unverified, not passed. */
  async function gpuOk(page, label) {
    const why = await w(page, () => window.__world?.gpuFailed?.() ?? null).catch(() => 'page gone');
    if (why || lost.length) throw new Unverified(`${label}: ${why ?? lost.join('; ')}`);
  }
  async function open(ctx, q, label) {
    const page = await ctx.newPage();
    watch(page, label);
    await page.goto(url(q));
    await page.waitForFunction(() => window.__world?.metrics.firstFrameMs !== undefined, null, { timeout: 120_000 });
    await page.waitForFunction(() => /WebGPU|WebGL/.test(document.getElementById('perf')?.textContent), null, {
      timeout: 60_000,
    });
    const backend = await w(page, () => window.__world.backend());
    assert.match(backend, gpu ? /WebGPU/ : /WebGL/, label + ' backend');
    results.rendered = backend;
    await settle(page);
    await gpuOk(page, label);
    return page;
  }
  const settle = (page) => w(page, () => window.__world.residency.settled());
  /** Renderer resources and residency, with the heap measured after a full collection. */
  const memory = (page) =>
    w(page, () => {
      window.gc?.();
      return window.__world.memory();
    });
  const shot = async (page, name) => proof && (await page.screenshot({ path: `${proof}/${name}.png` }));
  async function checkFrame(page, label) {
    const png = await page.locator('canvas').first().screenshot({
      style: 'body * { visibility: hidden !important } body canvas { visibility: visible !important }',
    });
    const colors = await page.evaluate(async (data) => {
      const bitmap = await createImageBitmap(await (await fetch('data:image/png;base64,' + data)).blob());
      const ctx = new OffscreenCanvas(96, 64).getContext('2d');
      ctx.drawImage(bitmap, bitmap.width / 4, bitmap.height / 4, bitmap.width / 2, bitmap.height / 2, 0, 0, 96, 64);
      bitmap.close();
      return new Set(new Uint32Array(ctx.getImageData(0, 0, 96, 64).data.buffer)).size;
    }, png.toString('base64'));
    // A lost device draws nothing: that is an unverified run, not a blank editor.
    await gpuOk(page, label);
    assert(colors > 12, label + ' viewport looks blank');
    if (proof) writeFileSync(`${proof}/${label}.png`, png);
    return colors;
  }
  const screen = (page, x, y, z) => w(page, ([x, y, z]) => window.__world.project(x, y, z), [x, y, z]);
  const assetKeys = (page) => w(page, () => window.__world.store.keys('asset:'));

  // ---- phone, by touch ---------------------------------------------------------------------
  step('phone: open Windmill ridge');
  const phone = await browser.newContext({
    viewport: { width: 390, height: 780 },
    deviceScaleFactor: 2,
    isMobile: true,
    hasTouch: true,
  });
  let page = await open(phone, 'world=models&reset', 'phone');
  let m = await memory(page);
  assert.equal(m.catalog, 1, 'one model loaded for five windmills');
  assert.equal(m.standIns, 0, 'no stand-ins');
  assert.equal(await w(page, () => window.__world.doc.manifest.assets.length), 1);
  for (const b of await page.locator('#tools button, #tools label, header button').all()) {
    const box = await b.boundingBox();
    if (box && box.width) assert.ok(box.height >= 44, 'touch target height');
  }
  results.phoneOpen = { ...m, colors: await checkFrame(page, 'phone-windmills') };

  step('phone: import a GLB by touch and place it with a tap');
  const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.tap('#importModel')]);
  await chooser.setFiles(glbFile('blue-mill.glb', variant(1)));
  await page.waitForFunction(() => window.__world.metrics.lastModelImport?.duplicate === false, null, { timeout: 30_000 });
  assert.equal(await page.getAttribute('[data-tool=model]', 'aria-pressed'), 'true');
  await w(page, () => window.__world.lookAt(4, 4));
  const spot = await screen(page, 4, await w(page, () => window.__world.ground(4, 4)), 4);
  const before = await w(page, () => window.__world.doc.tiles.get('0,0').nodes.length);
  await page.touchscreen.tap(spot.x, spot.y);
  await page.waitForFunction((n) => window.__world.doc.tiles.get('0,0').nodes.length === n + 1, before);
  const placed = await w(page, () => {
    const d = window.__world.doc;
    const n = d.tiles.get('0,0').nodes.at(-1);
    return { id: n.id, model: n.model, collider: !!n.collider, name: n.name };
  });
  assert.equal(placed.name, 'blue-mill');
  assert.ok(placed.collider, 'Solid gives a fitted collider');
  await settle(page);
  m = await memory(page);
  assert.equal(m.catalog, 2);

  step('phone: importing the same file again stores nothing new');
  const [again] = await Promise.all([page.waitForEvent('filechooser'), page.tap('#importModel')]);
  await again.setFiles(glbFile('same-windmill.glb', windmill));
  await page.waitForFunction(() => window.__world.metrics.lastModelImport?.duplicate === true, null, { timeout: 30_000 });
  assert.equal((await assetKeys(page)).length, 2);

  step('phone: drag a windmill across the border by touch, keeping its ID and transform');
  await page.tap('[data-tool=move]');
  await w(page, () => window.__world.lookAt(20, -6));
  const node0 = await w(page, () => structuredClone(window.__world.doc.node('windmill-east')));
  const cdp = await phone.newCDPSession(page);
  const touch = (type, p) =>
    cdp.send('Input.dispatchTouchEvent', { type, touchPoints: p ? [{ x: p.x, y: p.y, id: 1 }] : [] });
  const from = await screen(page, 19.5, node0.position[1] + 1.2, -6);
  const to = await screen(page, 23, node0.position[1] + 1.2, -6);
  await touch('touchStart', from);
  for (let i = 1; i <= 10; i++)
    await touch('touchMove', { x: from.x + ((to.x - from.x) * i) / 10, y: from.y + ((to.y - from.y) * i) / 10 });
  await touch('touchEnd');
  await page.waitForFunction(() => window.__world.doc.ownerOf('windmill-east') === '1,0', null, { timeout: 10_000 });
  const node1 = await w(page, () => structuredClone(window.__world.doc.node('windmill-east')));
  assert.deepEqual(node1.rotation, node0.rotation);
  assert.deepEqual(node1.scale, node0.scale);
  assert.deepEqual(node1.collider, node0.collider);
  assert.equal(node1.model, node0.model);
  await page.tap('#undo');
  assert.equal(await w(page, () => window.__world.doc.ownerOf('windmill-east')), '0,0');
  assert.deepEqual(await w(page, () => window.__world.doc.node('windmill-east')), node0);
  await page.tap('#redo');
  assert.equal(await w(page, () => window.__world.doc.ownerOf('windmill-east')), '1,0');
  await settle(page);
  assert.equal((await memory(page)).standIns, 0);
  await page.tap('#save');
  await page.waitForFunction(() => document.getElementById('save').textContent === 'Saved', null, { timeout: 60_000 });
  const manifest = await w(page, () => window.__world.doc.manifest);
  assert.equal(manifest.assets.length, 2);
  assert.deepEqual(manifest.tiles.find((t) => t.x === 1 && t.z === 0).assets, [node0.model]);
  await shot(page, 'phone-after-move');

  step('phone: Play animates the windmills');
  await page.tap('#play');
  await page.waitForFunction(() => window.__world.play?.ready && window.__world.playView?.mixers.length > 0, null, {
    timeout: 60_000,
  });
  await page.evaluate(() => {
    const m0 = window.__world.playView.mixers[0];
    const t = performance.now();
    window.__clip = [];
    const tick = () => { const v = window.__world.playView; window.__clip.push([Math.round(performance.now() - t), v?.mixers.length, v?.mixers[0] === m0, +(v?.mixers[0]?.time ?? -1).toFixed(3)]); requestAnimationFrame(tick); };
    requestAnimationFrame(tick);
  });
  const t0 = await w(page, () => window.__world.playView.mixers[0].time);
  await page.waitForTimeout(600);
  const t1 = await w(page, () => window.__world.playView.mixers[0].time);
  const at = await page.evaluate(() => window.__clip.length);
  if (!(t1 > t0)) await page.waitForTimeout(6000);
  console.log((t1 > t0 ? 'MOVED ' : 'STILL ') + JSON.stringify({ t0, t1, framesInWait: at, first: await page.evaluate(() => window.__clip.slice(0, 14)) }));
  assert.ok(t1 > t0, 'the Turn clip advances');
  results.phonePlay = { mixers: (await memory(page)).mixers, clipSeconds: Math.round((t1 - t0) * 100) / 100 };
  await page.tap('#play');
  await gpuOk(page, 'phone');
  await phone.close();

  // ---- desktop: missing, damaged, interrupted -------------------------------------------
  const desk = await browser.newContext({ viewport: { width: 1280, height: 760 } });
  step('desktop: a missing model shows a stand-in and is repaired by importing it again');
  page = await open(desk, 'world=models&reset', 'missing');
  const id = await w(page, () => window.__world.doc.manifest.assets[0].id);
  const good = await w(page, (id) => window.__world.store.get('asset:' + id), id);
  await w(page, (id) => window.__world.store.delete('asset:' + id), id);
  await page.reload();
  await page.waitForFunction(() => window.__world?.metrics.firstFrameMs !== undefined, null, { timeout: 120_000 });
  await settle(page);
  m = await memory(page);
  assert.equal(m.catalog, 0);
  assert.ok(m.standIns >= 5, 'every windmill shows a stand-in');
  assert.match(await page.textContent('#msg'), /missing/);
  assert.equal(await page.locator('#modelStrip button.failed').count(), 1);
  // Other edits still save and keep the reference.
  await w(page, () => window.__world.apply({ kind: 'spawn', x: 1, z: 7 }));
  await w(page, () => window.__world.save());
  assert.equal(await w(page, () => window.__world.doc.manifest.assets.length), 1);
  await page.setInputFiles('#modelFile', glbFile('trail-windmill.glb', windmill));
  await page.waitForFunction(() => window.__world.memory().standIns === 0, null, { timeout: 30_000 });
  assert.equal(await w(page, (id) => window.__world.store.get('asset:' + id), id), good);
  results.missing = { standIns: m.standIns, repaired: true };

  step('desktop: a damaged model is refused and repaired the same way');
  const flipped = good.slice(0, 300) + (good[300] === 'A' ? 'B' : 'A') + good.slice(301);
  await w(page, ([id, t]) => window.__world.store.put('asset:' + id, t), [id, flipped]);
  await page.reload();
  await page.waitForFunction(() => window.__world?.metrics.firstFrameMs !== undefined, null, { timeout: 120_000 });
  await settle(page);
  assert.match(await page.textContent('#msg'), /damaged/);
  assert.ok((await memory(page)).standIns >= 5);
  await page.setInputFiles('#modelFile', glbFile('trail-windmill.glb', windmill));
  await page.waitForFunction(() => window.__world.memory().standIns === 0, null, { timeout: 30_000 });

  step('desktop: a failed import writes nothing; an interrupted one is swept on the next open');
  await w(page, () => window.__world.failNextSave(0));
  await page.setInputFiles('#modelFile', glbFile('fails.glb', variant(2)));
  await page.waitForFunction(() => /Model not imported/.test(document.getElementById('msg').textContent));
  m = await memory(page);
  assert.equal(m.catalog, 1, 'the failed model was let go');
  assert.equal((await assetKeys(page)).length, 1);
  await page.setInputFiles('#modelFile', glbFile('orphan.glb', variant(3)));
  await page.waitForFunction(() => window.__world.metrics.lastModelImport?.duplicate === false);
  assert.equal((await assetKeys(page)).length, 2, 'written at import');
  const settleP = (p) => Promise.race([p.catch(() => {}), new Promise((r) => setTimeout(r, 3000))]);
  const crashCdp = await desk.newCDPSession(page);
  await settleP(crashCdp.send('Page.crash'));
  await settleP(page.close());
  page = await open(desk, 'world=models', 'after-crash');
  assert.equal((await assetKeys(page)).length, 1, 'the orphaned model was collected');
  assert.equal(await w(page, () => window.__world.metrics.recovery), 'none');
  await gpuOk(page, 'after-crash');

  step('desktop: export with models and import as a new world');
  const [download] = await Promise.all([page.waitForEvent('download'), w(page, () => window.__world.exportFile())]);
  const fworld = join(files, 'windmills.fworld');
  await download.saveAs(fworld);
  const exported = await w(page, () => window.__world.metrics.export);
  await page.setInputFiles('#worldFile', fworld);
  await page.waitForSelector('#sheet:not([hidden]) [data-action=open]', { timeout: 60_000 });
  const imported = await w(page, () => window.__world.metrics.import);
  await Promise.all([page.waitForNavigation(), page.click('#sheet [data-action=open]')]);
  await page.waitForFunction(() => window.__world?.metrics.firstFrameMs !== undefined, null, { timeout: 120_000 });
  await settle(page);
  m = await memory(page);
  assert.equal(m.standIns, 0);
  assert.equal(m.catalog, 1);
  assert.equal(await w(page, () => window.__world.doc.manifest.assets.length), 1);
  results.archive = {
    fileKiB: Math.round(readFileSync(fworld).length / 1024),
    export: exported,
    import: imported,
    colors: await checkFrame(page, 'imported-windmills'),
  };
  await page.close();

  await desk.close();

  // ---- desktop: streaming across borders, memory -----------------------------------------
  step(`desktop: ${stressN} × ${stressN} world, a model per column`);
  const roomy = await browser.newContext({ viewport: { width: 800, height: 500 } });
  page = await open(roomy, `world=stress&n=${stressN}&reset`, 'stress');
  const lo = -Math.floor(stressN / 2);
  const ids = [];
  for (let c = 0; c < stressN; c++) {
    const bytes = c === 0 ? windmill : variant(4 + c);
    const entry = await w(page, ([b64, name]) => window.__world.importModel(Uint8Array.from(atob(b64), (ch) => ch.charCodeAt(0)).buffer, name), [
      bytes.toString('base64'),
      `column-${c}.glb`,
    ]);
    ids.push(entry.id);
  }
  await w(page, () => window.__world.selectModel(undefined));
  for (let tz = lo; tz < lo + stressN; tz++)
    for (let tx = lo; tx < lo + stressN; tx++) {
      await w(page, ([x, z]) => window.__world.lookAt(x, z), [tx * 40, tz * 40]);
      await w(
        page,
        ([x, z, model, key]) => {
          const y = window.__world.ground(x, z) ?? 0;
          window.__world.apply({
            kind: 'place',
            node: {
              id: 'mill-' + key,
              parent: null,
              model,
              name: 'Mill ' + key,
              position: [x, y, z],
              rotation: [0, 0, 0, 1],
              scale: [1, 1, 1],
              collider: { size: [1.4, 3.5, 1.4], offset: [0, 1.75, 0] },
              surface: { color: '#52bba6', roughness: 0.6, metalness: 0.1 },
            },
          });
        },
        [tx * 40 + 9, tz * 40 + 9, ids[tx - lo], `${tx}_${tz}`],
      );
    }
  await w(page, () => window.__world.save());
  await w(page, () => window.__world.lookAt(0, 0));
  await settle(page);
  // Edit mode releases models with the tiles it hides.
  const editModels = (await memory(page)).catalog;
  assert.ok(editModels <= 3, `edit view holds ${editModels} column models for a 3 × 3 window`);

  await w(page, () => document.getElementById('play').click());
  await page.waitForFunction(() => window.__world.play?.ready, null, { timeout: 60_000 });
  const west = lo * 40 + 6,
    east = (lo + stressN - 1) * 40 - 6;
  const samples = [];
  let crossings = 0;
  /** Move 4 m per rendered frame along the row through z = 6, waiting wherever a tile has not
   * streamed in yet, as a fast player would. Runs in the page: one round trip per leg. */
  async function walkTo(x) {
    crossings += await w(
      page,
      async (x) => {
        const sim = window.__world.play;
        const frame = () => new Promise((r) => requestAnimationFrame(r));
        let n = 0;
        for (let guard = 0; guard < 20_000; guard++) {
          const p = sim.player;
          if (sim.ready && Math.abs(p.x - x) < 1) return n;
          if (!sim.ready) {
            await frame();
            continue;
          }
          const next = p.x + Math.sign(x - p.x) * Math.min(4, Math.abs(x - p.x));
          if (Math.floor(p.x / 40 + 0.5) !== Math.floor(next / 40 + 0.5)) n++;
          sim.teleport(next, 6);
          await frame();
        }
        throw Error('The walk did not finish');
      },
      x,
    );
  }
  const p0 = performance.now();
  await walkTo(west);
  await settle(page);
  await page.waitForTimeout(300);
  const baseline = await memory(page);
  for (let lap = 0; lap < laps; lap++) {
    await walkTo(east);
    await settle(page);
    const far = await memory(page);
    await walkTo(west);
    await settle(page);
    await page.waitForTimeout(300);
    const home = await memory(page);
    samples.push({ lap, far: { catalog: far.catalog, geometries: far.geometries }, home: { catalog: home.catalog, geometries: home.geometries, textures: home.textures, heapMiB: home.heapMiB } });
    await gpuOk(page, 'stress lap ' + lap);
  }
  const walkMs = Math.round(performance.now() - p0);
  const end = await memory(page);
  // Back where it started: the same models and the same GPU resources as after the first walk.
  assert.equal(end.catalog, baseline.catalog, 'models resident at home');
  assert.equal(end.geometries, baseline.geometries, 'geometries back to baseline');
  assert.equal(end.textures, baseline.textures, 'textures back to baseline');
  assert.ok(end.stats.releases > 0, 'models were released');
  assert.ok(end.catalog < stressN, 'not every model stays resident');
  assert.equal(end.standIns, 0);
  // After a full collection the heap at home must not climb lap after lap.
  const heapGrowth = samples.at(-1).home.heapMiB - samples[0].home.heapMiB;
  if (samples[0].home.heapMiB !== null) assert.ok(heapGrowth < 4, `heap grew ${heapGrowth} MiB over ${laps} laps`);
  results.stress = {
    tiles: stressN * stressN,
    models: stressN,
    laps,
    crossings,
    walkMs,
    heapGrowthMiB: Math.round(heapGrowth * 10) / 10,
    baseline,
    end,
    editModels,
    lapSamples: samples,
  };
  await w(page, () => document.getElementById('play').click());
  await settle(page);
  await page.waitForTimeout(200);
  const afterPlay = await memory(page);
  assert.equal(afterPlay.mixers, 0);
  assert.ok(afterPlay.catalog <= 3, 'Play released its models');
  results.stress.afterPlay = afterPlay;
  results.stressColors = await checkFrame(page, 'stress-edit');
  await gpuOk(page, 'stress');
  await roomy.close();

  const relevant = errors.filter((e) => !/favicon|DevTools|Simulated|GPU stall/.test(e));
  assert.deepEqual(relevant, [], 'console errors');
  results.graphics = 'verified';
  console.log(JSON.stringify(results, null, 2));
  if (proof) writeFileSync(`${proof}/metrics.json`, JSON.stringify(results, null, 2));
  console.log('world models smoke passed');
} catch (e) {
  if (!(e instanceof Unverified)) throw e;
  results.graphics = 'unverified: ' + e.message;
  console.log(JSON.stringify(results, null, 2));
  if (proof) writeFileSync(`${proof}/metrics.json`, JSON.stringify(results, null, 2));
  console.log('UNVERIFIED graphics run: the GPU device or context was lost (' + e.message + ')');
  exitCode = 3;
} finally {
  await browser?.close();
  await server.close();
  rmSync(files, { recursive: true, force: true });
}
process.exit(exitCode);
