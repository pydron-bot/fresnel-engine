// Browser check for whole-world files and two-tab conflicts in Studio worlds.
// Headless WebGL 2 by default. Run --webgpu on a display (xvfb-run -a on Linux).
// WORLD_PROOF=dir keeps screenshots, the exported file and
// metrics. WORLD_STRESS_N picks the large world (default 16, i.e. 256 tiles).
import assert from 'node:assert/strict';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { cpus, totalmem } from 'node:os';
import { fileURLToPath } from 'node:url';
import { gunzipSync } from 'node:zlib';
import { chromium } from 'playwright';
import { createServer } from 'vite';

const root = fileURLToPath(new URL('.', import.meta.url));
const gpu = process.argv.includes('--webgpu');
const headed = gpu || process.argv.includes('--headed');
const proof = process.env.WORLD_PROOF;
const stressN = Number(process.env.WORLD_STRESS_N ?? 16);
if (proof) mkdirSync(proof, { recursive: true });
const server = await createServer({
  root,
  configFile: false,
  logLevel: 'error',
  server: {
    hmr: false,
    host: '127.0.0.1',
    port: 0,
    fs: { allow: [fileURLToPath(new URL('../../', import.meta.url))] },
  },
});
const errors = [];
const results = {
  machine: { cpu: cpus()[0]?.model, cores: cpus().length, memoryGiB: Math.round(totalmem() / 2 ** 30) },
};
let browser;
const t00 = Date.now();
const step = (name) => console.log('·', name, `${((Date.now() - t00) / 1000).toFixed(1)} s`);
try {
  await server.listen();
  const base = server.resolvedUrls.local[0];
  browser = await chromium.launch({
    headless: !headed,
    args: [
      '--enable-precise-memory-info',
      ...(headed ? ['--use-angle=vulkan', '--enable-features=Vulkan,VulkanFromANGLE'] : []),
      ...(gpu ? ['--enable-unsafe-webgpu'] : []),
    ],
  });
  results.browser = browser.version();
  const watch = (page, label) => {
    page.on('pageerror', (e) => errors.push(`${label}: ${e.message}`));
    page.on('console', (m) => m.type() === 'error' && errors.push(`${label}: ${m.text()}`));
  };
  const url = (q) => base + 'world.html?' + q + (gpu ? '' : '&webgl');
  const booted = (page) =>
    page.waitForFunction(() => window.__world?.metrics.firstFrameMs !== undefined, null, { timeout: 120_000 });
  const w = (page, fn, arg) => page.evaluate(fn, arg);
  const shot = async (page, name) => proof && (await page.screenshot({ path: `${proof}/${name}.png` }));
  const sheetOpen = (page, action) =>
    page.waitForSelector(`#sheet:not([hidden]) [data-action=${action}]`, { timeout: 60_000 });
  // Hide the HTML tile grid and controls so a blank viewport fails even with a live HUD.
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
    assert(colors > 12, label + ' viewport looks blank');
    if (proof) writeFileSync(proof + '/' + label + '.png', png);
    return colors;
  }
  const backendOf = (page) => w(page, () => document.getElementById('perf').textContent.trim());
  async function open(ctx, q, label) {
    const page = await ctx.newPage();
    watch(page, label);
    await page.goto(url(q));
    await booted(page);
    await page.waitForFunction(() => /WebGPU|WebGL/.test(document.getElementById('perf')?.textContent), null, {
      timeout: 60_000,
    });
    return page;
  }
  const worlds = (page) => w(page, () => window.__world.listWorlds());
  const crash = async (ctx, page) => {
    const cdp = await ctx.newCDPSession(page);
    const settle = (p) => Promise.race([p.catch(() => {}), new Promise((r) => setTimeout(r, 3000))]);
    await settle(cdp.send('Page.crash'));
    await settle(page.close());
  };

  // ---- phone: menu, export and import by touch -----------------------------------------
  step('phone: export the sample through the World menu');
  const phone = await browser.newContext({
    viewport: { width: 390, height: 780 },
    deviceScaleFactor: 2,
    isMobile: true,
    hasTouch: true,
  });
  let page = await open(phone, 'world=sample&reset', 'phone');
  assert(!new URL(page.url()).searchParams.has('reset'), 'reload must not repeat a reset');
  results.backend = (await backendOf(page)).replace(/^· /, '').split(' · ')[0];
  results.adapter = await w(page, async () => {
    const a = await navigator.gpu?.requestAdapter();
    return a ? `${a.info?.vendor} ${a.info?.architecture}` : 'no WebGPU adapter';
  });
  if (gpu) assert.match(results.backend, /WebGPU/, 'WebGPU backend selected');
  // An unsaved edit that must travel with the file.
  await w(page, () => {
    const d = window.__world.doc;
    d.apply({ kind: 'move', id: 'marker-post', x: 21, y: 0, z: 2 });
  });
  await page.tap('#worldMenu');
  await sheetOpen(page, 'export');
  for (const b of await page.locator('#sheetActions button').all())
    assert.ok((await b.boundingBox()).height >= 48, 'sheet buttons are at least 48 px tall');
  await shot(page, 'phone-menu');
  const [download] = await Promise.all([page.waitForEvent('download'), page.tap('[data-action=export]')]);
  const phoneFile = readFileSync(await download.path());
  assert.equal(download.suggestedFilename(), 'Trail-valley-3-3.fworld');
  assert.deepEqual([...phoneFile.subarray(0, 2)], [0x1f, 0x8b], 'gzip file');
  const lines = gunzipSync(phoneFile).toString().trim().split('\n');
  assert.equal(lines.length, 11, 'header, nine tiles and the end marker');
  assert.equal(JSON.parse(lines[0]).format, 'fresnel-world-archive');
  const sampleRevs = await w(page, () => window.__world.doc.snapshot().manifest.tiles.map((t) => t.rev));

  step('phone: import it back as a new world and open it');
  await page.tap('#worldMenu');
  await sheetOpen(page, 'import');
  const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.tap('[data-action=import]')]);
  await chooser.setFiles({ name: 'sample.fworld', mimeType: 'application/gzip', buffer: phoneFile });
  await sheetOpen(page, 'open');
  await shot(page, 'phone-imported');
  const sourceGen = await w(page, () => window.__world.doc.manifest.generation);
  await Promise.all([page.waitForNavigation(), page.tap('[data-action=open]')]);
  await booted(page);
  await page.waitForFunction(() => document.getElementById('worldPick').value === window.__world.slot);
  results.importedColors = await checkFrame(page, 'imported-view');
  const imported = await w(page, () => ({
    slot: window.__world.slot,
    revs: window.__world.doc.manifest.tiles.map((t) => t.rev),
    owner: window.__world.doc.ownerOf('marker-post'),
    origin: window.__world.doc.manifest.origin,
    name: window.__world.doc.manifest.name,
    picker: document.getElementById('worldPick').value,
  }));
  assert.match(imported.slot, /^w-/);
  assert.deepEqual(imported.revs, sampleRevs, 'every tile identical, including the unsaved move');
  assert.equal(imported.owner, '1,0', 'unsaved move travelled with the file');
  assert.equal(imported.origin.generation, sourceGen);
  assert.equal(imported.picker, imported.slot, 'the new world is listed in the picker');
  await phone.close();

  // ---- desktop: the large world ---------------------------------------------------------
  const desk = await browser.newContext({ viewport: { width: 1280, height: 760 } });
  step(`desktop: export ${stressN * stressN} tiles while editing and saving`);
  page = await open(desk, `world=stress&n=${stressN}&reset`, 'stress');
  const expected = await w(page, async () => {
    const W = window.__world;
    // Unsaved edits across a border; most tiles stay unloaded in storage.
    W.doc.apply({ kind: 'stamp', mode: 'raise', x: 20, z: 0, radius: 5, target: 0 });
    W.doc.apply({ kind: 'spawn', x: 3, z: 4 });
    return W.doc.snapshot().manifest;
  });
  const [bigDownload, exportMetrics] = await Promise.all([
    page.waitForEvent('download', { timeout: 120_000 }),
    w(page, async () => {
      const W = window.__world;
      const running = W.exportFile();
      // Keep editing and saving while the file is written.
      W.doc.apply({ kind: 'stamp', mode: 'lower', x: -20, z: 0, radius: 5, target: 0 });
      await W.save();
      W.doc.apply({ kind: 'stamp', mode: 'smooth', x: 0, z: 20, radius: 5, target: 0 });
      await running;
      return W.metrics.export;
    }),
  ]);
  const bigFile = readFileSync(await bigDownload.path());
  if (proof) writeFileSync(`${proof}/stress.fworld`, bigFile);
  assert.equal(exportMetrics.tiles, stressN * stressN);
  assert.ok(exportMetrics.fromStore > stressN * stressN - 30, 'unloaded tiles read from storage');
  assert.ok(exportMetrics.unsavedTiles >= 2, 'unsaved tiles included');
  const sourceState = await w(page, () => ({
    gen: window.__world.doc.manifest.generation,
    dirty: window.__world.doc.dirtyKeys().length,
  }));
  assert.ok(sourceState.dirty > 0, 'edits made during the export are still pending in the source');

  step('desktop: corrupt and truncated files are refused');
  const corrupt = Buffer.from(bigFile);
  corrupt[corrupt.length >> 1] ^= 0xff;
  const truncated = bigFile.subarray(0, bigFile.length - 4096);
  const plain = gunzipSync(bigFile).toString().split('\n');
  plain[0] = plain[0].replace('"version":1', '"version":7');
  const before = await worlds(page);
  for (const [name, buf, why] of [
    ['corrupt.fworld', corrupt, /damaged|not valid JSON|checksum|Tile/],
    ['truncated.fworld', truncated, /damaged|truncated|incomplete/],
    ['future.fworld', Buffer.from(plain.join('\n')), /newer Fresnel/],
    ['scene.json', Buffer.from(JSON.stringify({ version: 1, nodes: [] })), /single scene/],
  ]) {
    await w(
      page,
      (b) => window.__world.importFile(new Blob([Uint8Array.from(atob(b), (c) => c.charCodeAt(0))]), 'x'),
      buf.toString('base64'),
    );
    const msg = await page.textContent('#msg');
    assert.match(msg, /Import failed/, name);
    assert.match(msg, why, name + ': ' + msg);
    assert.match(msg, /No world was created or changed/);
  }
  assert.deepEqual(await worlds(page), before, 'no slot written by a refused import');

  step('desktop: import the large file and compare');
  const importMetrics = await w(
    page,
    async (b) => {
      const W = window.__world;
      const done = W.importFile(new Blob([Uint8Array.from(atob(b), (c) => c.charCodeAt(0))]), 'stress.fworld');
      await new Promise((r) => {
        const t = setInterval(() => document.querySelector('#sheet [data-action=stay]') && (clearInterval(t), r()), 50);
      });
      document.querySelector('#sheet [data-action=stay]').click();
      await done;
      return W.metrics.import;
    },
    bigFile.toString('base64'),
  );
  const copyStore = await w(
    page,
    async ([slot, n]) => {
      const { worlds } = await window.__world.listWorlds();
      const m = worlds.find((x) => x.slot === slot);
      return { tiles: m?.tiles, n };
    },
    [importMetrics.slot, stressN],
  );
  assert.equal(copyStore.tiles, stressN * stressN);
  let check = await desk.newPage();
  watch(check, 'imported stress');
  await check.goto(url('world=' + importMetrics.slot));
  await booted(check);
  const importedManifest = await w(check, () => window.__world.doc.manifest);
  assert.deepEqual(
    importedManifest.tiles.map((t) => [t.x, t.z, t.rev]),
    expected.tiles.map((t) => [t.x, t.z, t.rev]),
    'all tiles identical to the state when the export started',
  );
  assert.deepEqual(importedManifest.spawn, [3, 4]);
  assert.equal(importedManifest.origin.id, expected.id);
  await check.close();

  step('desktop: an import interrupted by a crash leaves no world and is swept');
  const worker = await open(desk, 'world=sample', 'import-crash');
  const beforeCrash = (await worlds(worker)).worlds.map((x) => x.slot).sort();
  await w(worker, () => window.__world.setWriteDelay(150));
  void w(
    worker,
    (b) => window.__world.importFile(new Blob([Uint8Array.from(atob(b), (c) => c.charCodeAt(0))]), 'stress.fworld'),
    bigFile.toString('base64'),
  ).catch(() => {});
  await worker.waitForFunction(
    () => /Writing tile (6[4-9]|[7-9]\d|1\d\d)/.test(document.getElementById('sheetText')?.textContent),
    null,
    {
      timeout: 120_000,
    },
  );
  await crash(desk, worker);
  const leftovers = (await worlds(page)).abandoned;
  assert.equal(leftovers.length, 1, 'partial slot left by the crash, without a manifest');
  const slotsNow = (await worlds(page)).worlds.map((x) => x.slot).sort();
  assert.deepEqual(slotsNow, beforeCrash, 'no world added by the crash');
  const sweeper = await open(desk, 'world=sample', 'sweeper');
  await sweeper.waitForFunction(() => window.__world.metrics.sweptSlots !== undefined);
  assert.equal(await w(sweeper, () => window.__world.metrics.sweptSlots), 1);
  assert.deepEqual((await worlds(sweeper)).abandoned, []);
  await sweeper.close();

  step('desktop: cancel an import part-way');
  await w(page, () => window.__world.setWriteDelay(150));
  void w(
    page,
    (b) => window.__world.importFile(new Blob([Uint8Array.from(atob(b), (c) => c.charCodeAt(0))]), 'stress.fworld'),
    bigFile.toString('base64'),
  );
  await page.waitForFunction(() =>
    /Writing tile (4\d|[5-9]\d)/.test(document.getElementById('sheetText')?.textContent),
  );
  await page.click('#sheet [data-action=cancel]');
  await page.waitForFunction(() => /Import cancelled/.test(document.getElementById('msg').textContent));
  await w(page, () => window.__world.setWriteDelay(0));
  const afterCancel = await worlds(page);
  assert.deepEqual(afterCancel.abandoned, []);
  assert.deepEqual(afterCancel.worlds.map((x) => x.slot).sort(), beforeCrash, 'only the completed import was added');
  // The source world was never touched by any of this.
  assert.equal(await w(page, () => window.__world.doc.manifest.generation), sourceState.gen);

  step('desktop: a stale tab saves a 256-tile copy of its own version');
  await w(page, () => window.__world.save());
  const stale = await open(desk, `world=stress&n=${stressN}`, 'stress-b');
  await w(page, async () => {
    window.__world.doc.apply({ kind: 'stamp', mode: 'raise', x: 0, z: 0, radius: 6, target: 0 });
    await window.__world.save();
  });
  await sheetOpen(stale, 'reload'); // told by the other tab's broadcast
  await w(stale, () =>
    window.__world.doc.apply({ kind: 'stamp', mode: 'paint', x: 0, z: 0, radius: 3, target: 0xff00ff }),
  );
  await stale.click('#sheet [data-action=later]');
  await stale.click('#save');
  await sheetOpen(stale, 'copy');
  const staleSnap = await w(stale, () => window.__world.doc.snapshot().manifest.tiles.map((t) => t.rev));
  const c0 = Date.now();
  await Promise.all([stale.waitForNavigation({ timeout: 120_000 }), stale.click('#sheet [data-action=copy]')]);
  await booted(stale);
  results.staleCopyMs = Date.now() - c0;
  assert.deepEqual(
    await w(stale, () => window.__world.doc.manifest.tiles.map((t) => t.rev)),
    staleSnap,
    'the copy is the stale tab’s version, unloaded tiles included',
  );
  await stale.close();
  results.export = exportMetrics;
  results.import = importMetrics;
  results.fileMiB = Math.round((bigFile.length / 1048576) * 100) / 100;
  await shot(page, 'stress-after');
  await page.close();

  // ---- two tabs racing on the sample ----------------------------------------------------
  async function race(ctx, label, how) {
    const reset = await open(ctx, 'world=sample&reset', label + '-reset');
    await reset.close();
    const a = await open(ctx, 'world=sample', label + '-a');
    const b = await open(ctx, 'world=sample', label + '-b');
    // Through the editor's edit path, which also schedules autosave.
    await Promise.all([
      w(a, () => window.__world.apply({ kind: 'stamp', mode: 'paint', x: -40, z: -40, radius: 4, target: 0xff0000 })),
      w(b, () => window.__world.apply({ kind: 'move', id: 'marker-post', x: 21, y: 0, z: 2 })),
    ]);
    if (how === 'slow') {
      // Slow tile writes, so both saves pass the early check before either commits.
      await Promise.all([a, b].map((p) => w(p, () => window.__world.setWriteDelay(400))));
      await Promise.all([a, b].map((p) => w(p, () => window.__world.save())));
    }
    if (how === 'manual') {
      // Hold the journal lock until both buttons are pressed. Otherwise the first save's
      // broadcast can open the conflict dialog directly over the second button.
      await w(
        a,
        () =>
          new Promise((resolve) => {
            void navigator.locks.request(
              'fresnel-world:' + window.__world.slot,
              () =>
                new Promise((release) => {
                  window.releaseSaves = release;
                  resolve();
                }),
            );
          }),
      );
      try {
        await Promise.all([a.click('#save'), b.click('#save')]);
      } finally {
        await w(a, () => window.releaseSaves());
      }
    }
    // Otherwise autosave: both tabs' timers fire 1.5 s after their edit.
    await Promise.all(
      [a, b].map((p) =>
        p.waitForFunction(() => window.__world.conflict || window.__world.doc.dirtyKeys().length === 0, null, {
          timeout: 30_000,
        }),
      ),
    );
    await Promise.all([a, b].map((p) => w(p, () => window.__world.saving())));
    const state = await Promise.all(
      [a, b].map((p) =>
        w(p, () => ({
          conflict: !!window.__world.conflict,
          dirty: window.__world.doc.dirtyKeys(),
          gen: window.__world.doc.manifest.generation,
        })),
      ),
    );
    assert.equal(
      state.filter((s) => s.conflict).length,
      1,
      `${label}: exactly one tab conflicts ` + JSON.stringify(state),
    );
    const [winner, loser] = state[0].conflict ? [b, a] : [a, b];
    const loserState = state[0].conflict ? state[0] : state[1];
    assert.ok(loserState.dirty.length > 0, `${label}: the loser keeps its edits`);
    await sheetOpen(loser, 'copy');
    const committed = await w(winner, () => window.__world.doc.manifest.generation);
    assert.equal(committed, 2, `${label}: one commit`);
    const stashes = await w(loser, async () => (await window.__world.store.keys('stash:')).length);
    assert.equal(stashes, 1, `${label}: the loser's edits are backed up`);
    // The committed world is complete.
    const missing = await w(winner, async () => {
      const W = window.__world;
      const have = new Set(await W.store.keys('tile:'));
      return W.doc.manifest.tiles.map((t) => `tile:${t.x},${t.z}:${t.rev}`).filter((k) => !have.has(k));
    });
    assert.deepEqual(missing, [], `${label}: every committed tile exists`);
    const at = await w(loser, () => window.__world.metrics.conflictAt);
    return { a, b, winner, loser, loserIsA: state[0].conflict, at };
  }
  const expectEdits = async (page, { paint, moved }) => {
    const s = await w(page, () => ({
      paint: window.__world.doc.loaded('-1,-1')?.terrain.paint.includes(0xff0000) ?? null,
      owner: window.__world.doc.ownerOf('marker-post'),
    }));
    assert.equal(s.paint, paint, 'paint ' + JSON.stringify(s));
    assert.equal(s.owner, moved ? '1,0' : '0,0', 'post ' + JSON.stringify(s));
  };
  const raceLog = [];

  step('two tabs, manual Save at the same moment; the loser saves a copy');
  let r = await race(desk, 'manual', 'manual');
  await shot(r.loser, 'conflict-sheet');
  await Promise.all([r.loser.waitForNavigation(), r.loser.click('#sheet [data-action=copy]')]);
  await booted(r.loser);
  await expectEdits(r.loser, { paint: r.loserIsA, moved: !r.loserIsA }); // only the loser's own edit
  assert.match(await w(r.loser, () => window.__world.slot), /^w-/);
  raceLog.push({ round: 'manual save', winner: r.loserIsA ? 'B' : 'A', detectedAt: r.at, loser: 'save a copy' });
  await r.a.close();
  await r.b.close();

  step('two tabs autosaving; the loser reloads');
  r = await race(desk, 'autosave', 'auto');
  await Promise.all([r.loser.waitForNavigation(), r.loser.click('#sheet [data-action=reload]')]);
  await booted(r.loser);
  await expectEdits(r.loser, { paint: !r.loserIsA, moved: r.loserIsA }); // the winner's edit only
  assert.equal(
    await w(r.loser, async () => (await window.__world.store.keys('stash:')).length),
    0,
    'reload drops the backup',
  );
  raceLog.push({ round: 'autosave', winner: r.loserIsA ? 'B' : 'A', detectedAt: r.at, loser: 'reload' });
  await r.a.close();
  await r.b.close();

  step('two tabs without Web Locks: the IndexedDB compare-and-set alone decides');
  const nolocks = await browser.newContext({ viewport: { width: 1280, height: 760 } });
  await nolocks.addInitScript(() => Object.defineProperty(Navigator.prototype, 'locks', { get: () => undefined }));
  r = await race(nolocks, 'no-locks', 'slow');
  assert.ok(r.at.includes('commit'), 'the loser was stopped by the atomic commit: ' + r.at);
  assert.equal(await w(r.a, () => window.isSecureContext && !navigator.locks), true);
  raceLog.push({ round: 'overlapping saves, no Web Locks', winner: r.loserIsA ? 'B' : 'A', detectedAt: r.at });
  step('no Web Locks: a third tab must not sweep another tab’s partially written import');
  await w(r.a, async () => {
    const temp = new window.__world.store.constructor('w-importing');
    await temp.putAll([['tile:0,0:partial', 'first batch']]);
    await temp.put('pending', 'newer save');
    await temp.clearPending('older save');
  });
  const observer = await open(nolocks, 'world=sample', 'observer');
  await observer.waitForFunction(() => window.__world.metrics.sweptSlots !== undefined);
  assert.deepEqual(
    await w(observer, async () => {
      const temp = new window.__world.store.constructor('w-importing');
      return temp.getAll(['tile:0,0:partial', 'pending']);
    }),
    ['first batch', 'newer save'],
  );
  await nolocks.close();

  step('the loser closes its tab: it is asked first, and the edits come back in the next tab');
  r = await race(desk, 'close', 'manual');
  let asked = false;
  r.loser.on('dialog', (d) => {
    asked = d.type() === 'beforeunload';
    void d.accept();
  });
  await r.loser.close({ runBeforeUnload: true });
  await new Promise((res) => r.loser.once('close', res));
  assert.ok(asked, 'beforeunload prompt shown with conflicting edits');
  // The winner keeps working; the backed-up tiles must survive its saves.
  await w(r.winner, async () => {
    window.__world.doc.apply({ kind: 'stamp', mode: 'raise', x: 40, z: 40, radius: 5, target: 0 });
    window.__world.doc.apply({ kind: 'stamp', mode: 'raise', x: 0, z: 0, radius: 5, target: 0 });
    await window.__world.save();
  });
  let next = await open(desk, 'world=sample', 'close-next');
  await sheetOpen(next, 'copy');
  assert.match(await next.textContent('#sheetTitle'), /closed tab/);
  await shot(next, 'stash-recovery');
  await Promise.all([next.waitForNavigation(), next.click('#sheet [data-action=copy]')]);
  await booted(next);
  await expectEdits(next, { paint: r.loserIsA, moved: !r.loserIsA });
  raceLog.push({ round: 'tab closed', recovered: 'copy' });
  await next.close();
  await r.winner.close();

  step('the loser crashes: its edits come back in the next tab');
  r = await race(desk, 'crash', 'manual');
  await crash(desk, r.loser);
  await w(r.winner, async () => {
    window.__world.doc.apply({ kind: 'stamp', mode: 'lower', x: 40, z: -40, radius: 5, target: 0 });
    await window.__world.save();
  });
  await r.winner.close();
  next = await open(desk, 'world=sample', 'crash-next');
  await sheetOpen(next, 'copy');
  await Promise.all([next.waitForNavigation(), next.click('#sheet [data-action=copy]')]);
  await booted(next);
  await expectEdits(next, { paint: r.loserIsA, moved: !r.loserIsA });
  raceLog.push({ round: 'tab crashed', recovered: 'copy' });
  results.races = raceLog;

  step('classic Studio still boots');
  const classic = await desk.newPage();
  watch(classic, 'classic');
  await classic.goto(base + (gpu ? '' : '?webgl'));
  await classic.waitForFunction(() => document.querySelector('#msg')?.textContent.includes('Orbit'), null, {
    timeout: 60_000,
  });
  const classicBackend = await classic.locator('#perf').getAttribute('data-backend');
  assert.match(classicBackend, gpu ? /WebGPU/ : /WebGL/);
  results.classicColors = await checkFrame(classic, 'classic-view');
  await desk.close();

  const relevant = errors.filter((e) => !/favicon|DevTools|Simulated/.test(e));
  assert.deepEqual(relevant, [], 'console errors');
  console.log(JSON.stringify(results, null, 2));
  if (proof) writeFileSync(`${proof}/metrics.json`, JSON.stringify(results, null, 2));
  console.log('world portability smoke passed');
} finally {
  await browser?.close();
  await server.close();
}
