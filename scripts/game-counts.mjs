#!/usr/bin/env node
/**
 * What the frames of the other two games make and send, counted as `curbside-counts.mjs` counts Curbside's: TETHER, a
 * bot's own view of a match, and Storm Rescue, its own pilot sailing the story from the pier.
 *
 *   node scripts/game-counts.mjs --game=tether|storm --dir=BUILD [--backend=webgpu|webgl] [--tier=phone] [--map=yard]
 *     [--seconds=30] [--warm=15] [--list=10] [--json=FILE] [--pictures=DIR] [--at=300,900,1500]
 *
 * Builds with their names kept: `npx vite build --config vite.tether.config.ts --minify false --outDir "$PWD/dist-counts-tether"`,
 * and `node scripts/build-storm-rescue.mjs`. The page's clock goes on by a 60th of a second a frame and randomness is
 * seeded, so two builds show the same frames: with `--pictures` those in `--at` (frames; TETHER's
 * own ticks) are drawn and saved, and nothing is counted.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { serve, takeOver } from './curbside-drive.mjs';
import { nameUploads, readSamples, SAMPLE, show } from './frame-counts.mjs';
import { launchGpuBrowser } from './headless-gpu.mjs';

const args = Object.fromEntries(process.argv.slice(2).map((a) => {
  const [k, ...v] = a.replace(/^--/, '').split('=');
  return [k, v.length ? v.join('=') : 'true'];
}));
const { backend = 'webgpu', tier = 'phone', map = 'yard', pictures } = args;
const seconds = Number(args.seconds ?? 30), warm = Number(args.warm ?? 15), LIST = Number(args.list ?? 10);
const at = pictures ? (args.at ?? '300,900,1500').split(',').map(Number) : [];

/** How each game is opened, when it is in play, and where its picture is made. These run in the page. */
const GAMES = {
  tether: {
    query: { autoplay: '1', seed: '71', map, tier, backend },
    of: () => (window.__countOf = () => { const r = window.__tether.renderer; return { pipeline: r.pipeline, scene: r.scene }; }),
    playing: () => window.__tether?.match?.world.tick > 5 && !window.__tether.renderer.busy && window.__tether.renderer.pipeline.stats.draws > 0,
    begin: () => {},
    // (Its match has begun by the time the page is held, by a tick or two more or less.)
    tick: () => window.__tether.match.world.tick,
    where: () => { const { world } = window.__tether.match, c = window.__tether.renderer.camera.position; return `tick ${world.tick}, camera ${c.toArray().map((v) => v.toFixed(2))}`; },
  },
  storm: {
    query: { pilot: '1', governor: '0', tier, backend },
    of: () => (window.__countOf = () => ({ pipeline: window.stormRescue.game.pipeline })),
    playing: () => !!window.stormRescue && document.documentElement.dataset.ready === 'true',
    begin: () => { window.stormRescue.game.begin(); window.stormRescue.pilot(true); },
    where: () => { const s = window.stormRescue.state; return `${s.mode} ${s.stage}, boat ${s.x.toFixed(2)}, ${s.z.toFixed(2)}`; },
  },
};
const game = GAMES[args.game];
if (!game || !args.dir) { console.error('--game=tether|storm and --dir=BUILD'); process.exit(2); }

const { server, origin } = await serve(args.dir);
const browser = await launchGpuBrowser('vulkan', { extraArgs: ['--enable-precise-memory-info'] });
const errors = [];
try {
  const context = await browser.newContext({ viewport: { width: 844, height: 390 }, isMobile: true, hasTouch: true, deviceScaleFactor: 1, serviceWorkers: 'block' });
  const page = await context.newPage();
  page.setDefaultTimeout(600_000);
  page.on('pageerror', (e) => errors.push(e.message));
  await page.addInitScript(takeOver);
  await page.addInitScript(`window.__holdWhen = ${game.playing}`);
  await page.goto(`${origin}/index.html?${new URLSearchParams(game.query)}`);
  await page.waitForFunction(game.playing, null, { polling: 500 });
  await page.waitForTimeout(3000);
  await page.evaluate(async () => { while (!window.__beach.held) await new Promise((r) => setTimeout(r, 20)); await window.__beach.held; window.__beach.seed(7); });
  await page.evaluate(game.of);
  await page.evaluate(game.begin);
  if (!pictures) await page.evaluate(nameUploads);
  /** So many frames, and what each did. */
  const go = (n) => page.evaluate(async (n) => {
    const B = window.__beach, { pipeline } = window.__countOf(), frames = [];
    let mark = { ...B.n }, heap = performance.memory?.usedJSHeapSize ?? 0;
    for (let i = 0; i < n; i++) {
      await B.frame();
      const h = performance.memory?.usedJSHeapSize ?? 0, f = { heap: h - heap, draws: pipeline.stats.draws, tris: pipeline.stats.triangles };
      for (const k in B.n) f[k] = B.n[k] - mark[k];
      mark = { ...B.n };
      heap = h;
      frames.push(f);
    }
    return frames;
  }, n);
  if (pictures) {
    mkdirSync(pictures, { recursive: true });
    let done = 0;
    await page.evaluate(() => { window.__paint = true; });
    for (const n of at) {
      if (!done) { await go(200); done = 200; }
      await page.evaluate(() => { window.__paint = false; });
      await go(n - done - 24);
      await page.evaluate(() => { window.__paint = true; });
      if (game.tick) while (await page.evaluate(game.tick) < n) await go(1);
      else await go(24);
      writeFileSync(join(pictures, `${args.game}-${backend}-${n}.png`), await page.screenshot({ type: 'png' }));
      console.log(`${n}: ${await page.evaluate(game.where)}`);
      done = n;
    }
  } else {
    const cdp = await context.newCDPSession(page);
    // (Drawn at first: a game that finds its picture empty starts its renderer anew.)
    await page.evaluate(() => { window.__paint = true; });
    await go(300);
    await page.evaluate(() => { window.__paint = false; });
    await go(warm * 60 - 300);
    await page.evaluate(() => { window.__sent.by.clear(); });
    await cdp.send('HeapProfiler.enable');
    await cdp.send('HeapProfiler.collectGarbage');
    await cdp.send('HeapProfiler.startSampling', { samplingInterval: SAMPLE, includeObjectsCollectedByMajorGC: true, includeObjectsCollectedByMinorGC: true });
    const frames = await go(seconds * 60), n = frames.length;
    const { profile } = await cdp.send('HeapProfiler.stopSampling');
    const by = await page.evaluate(() => [...window.__sent.by]);
    const sum = (k) => frames.reduce((s, f) => s + f[k], 0), most = (k) => Math.max(...frames.map((f) => f[k]));
    const memory = readSamples(profile, n);
    const rows = by.map(([what, e]) => ({ what, bytes: e.bytes / n, times: e.times / n, most: e.most })).sort((a, b) => b.bytes - a.bytes);
    const figures = {
      'objects made, KB a frame': memory.bytes / 1024,
      'boxed numbers (Chrome only), KB': memory.boxed / 1024,
      'sent, KB a frame': rows.reduce((s, e) => s + e.bytes, 0) / 1024,
      'of that unchanged, KB': rows.filter((e) => e.what.startsWith('UNCHANGED')).reduce((s, e) => s + e.bytes, 0) / 1024,
      'largest sent, KB': Math.max(0, ...rows.map((e) => e.most)) / 1024,
      'buffer writes a frame': sum('writes') / n, 'pictures a frame': sum('pictures') / n,
      pipelines: sum('pipelines'), shaders: sum('shaders'), 'new buffers': sum('buffers'), 'new pictures': sum('textures'), 'bind groups': sum('binds'),
      'draws, most': most('draws'), 'triangles, most': most('tris'),
    };
    console.log(`== ${args.game}${args.game === 'tether' ? ` ${map}` : ''} · ${tier}/${backend}: ${n} frames, to ${await page.evaluate(game.where)}`);
    for (const [k, v] of Object.entries(figures)) console.log(`  ${k.padEnd(38)} ${show(v).padStart(9)}`);
    console.log('  objects by the function that makes them, bytes a frame:');
    for (const e of memory.self.slice(0, LIST)) console.log(`    ${e.bytes.toFixed(0).padStart(8)}  ${e.what}`);
    console.log('  sent, bytes a frame, times a frame, the largest:');
    for (const e of rows.slice(0, LIST * 2)) console.log(`    ${e.bytes.toFixed(0).padStart(8)}  ${e.times.toFixed(2).padStart(6)}  ${String(e.most).padStart(8)}  ${e.what}`);
    if (args.json) writeFileSync(args.json, JSON.stringify({ game: args.game, backend, tier, figures, memory, rows }, null, 1));
  }
} finally {
  await browser.close();
  server.close();
}
if (errors.length) { console.log(`page errors: ${errors.join(' | ')}`); process.exit(1); }
