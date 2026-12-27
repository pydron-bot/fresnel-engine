#!/usr/bin/env node
/**
 * What Curbside's frames make and send, counted instead of timed: the same on a busy machine as on an idle one. Run it
 * on a build whose names are kept:
 *
 *   npx vite build --config vite.curbside.config.ts --minify false --outDir "$PWD/dist-counts"
 *   node scripts/curbside-counts.mjs --dir=dist-counts [--scenes=beach,sterling] [--ways=drive,chase,still]
 *     [--backend=webgpu|webgl] [--tier=phone] [--seconds=60] [--warm=20] [--list=14] [--json=FILE] [--budget]
 *
 * For a minute along the City's seafront (`beach`) and round Port Sterling (`sterling`), and along the seafront at night in rain (`night`), driving, with the police behind
 * the car, and standing still, each after 20 s of the same to warm up:
 *
 *   memory      made per frame, from the browser's own sampling of allocations, what was collected again included; by
 *               the function that makes it; and how often it was collected. Boxed numbers apart (BOXED)
 *   sent        bytes and calls to the GPU's buffers and pictures a frame, by the thing they are for; the largest one
 *   made        pipelines, shaders, buffers, pictures and bind groups in play
 *   the page    styles and layouts worked out again, and writes to the page's elements that changed nothing
 *
 * The page's clock goes on by a 60th of a second a frame whatever the work takes, randomness is seeded and the car is
 * held on its way, so two runs drive the same minute. No other town is got ready meanwhile. Draws are counted, not sent.
 * What still comes when it likes (sounds decoded, a model unpacked, the GPU's answers) makes two runs differ a little:
 * `node scripts/curbside-counts.mjs --twice` runs everything a second time and marks what differs by over a tenth.
 *
 * `--budget` exits 1 when a figure is over its limit in LIMITS (`npm run test:curbside:counts`; build first, not minified:
 * `npx vite build --config vite.curbside.config.ts --minify false --outDir "$PWD/dist-counts"`).
 */
import { writeFile } from 'node:fs/promises';
import { launchGpuBrowser } from './headless-gpu.mjs';
import { drive, ROUTES, serve, takeOver, TOURS } from './curbside-drive.mjs';
import { nameUploads, readSamples, SAMPLE, show } from './frame-counts.mjs';

const args = Object.fromEntries(process.argv.slice(2).map((a) => {
  const [k, ...v] = a.replace(/^--/, '').split('=');
  return [k, v.length ? v.join('=') : 'true'];
}));
const tier = args.tier ?? 'phone', backend = args.backend ?? 'webgpu', seconds = Number(args.seconds ?? 60), warm = Number(args.warm ?? 20), LIST = Number(args.list ?? 14);
const SCENES = { beach: { map: 'city', tour: ROUTES.beach.pts }, sterling: { map: 'sterling', tour: TOURS.sterling }, night: { map: 'city', tour: ROUTES.beach.pts, hour: '22', rain: '1' } };
const WAYS = { drive: [], chase: [{ at: 0, for: 1e9, what: 'police' }], still: [{ at: 0, for: 1e9, what: 'stop' }] };
async function run(origin, sceneName, way) {
  const scene = SCENES[sceneName];
  const browser = await launchGpuBrowser('vulkan', { extraArgs: ['--enable-precise-memory-info'] });
  try {
    const context = await browser.newContext({ viewport: { width: 852, height: 393 }, isMobile: true, hasTouch: true, deviceScaleFactor: Number(args.dpr ?? 1), serviceWorkers: 'block' });
    const page = await context.newPage();
    let errors = 0;
    page.on('pageerror', (e) => { errors++; console.log(`pageerror: ${(e.stack ?? e.message).slice(0, 400)}`); });
    await page.addInitScript(takeOver);
    await page.addInitScript(() => Object.defineProperty(Navigator.prototype, 'deviceMemory', { get: () => undefined }));
    // From the first frame of the game on: otherwise the town has lived for as long as the machine took.
    await page.addInitScript(() => (window.__holdWhen = () => !!window.curbsideDemo?.loop?.isRunning && !!window.curbsidePage?.map));
    const params = new URLSearchParams({ map: scene.map, play: '1', tier, hour: scene.hour ?? '14', rain: args.rain ? '1' : scene.rain ?? '0', view: 'chase', seed: '7', ...(backend === 'webgl' ? { backend: 'webgl' } : {}), ...Object.fromEntries(new URLSearchParams(args.query ?? '')) });
    await page.goto(`${origin}${args.page ?? '/index.html'}?${params}`, { waitUntil: 'load', timeout: 120_000 });
    await page.waitForFunction(() => window.curbsideDemo?.loop?.isRunning && window.curbsidePage?.map, null, { timeout: 600_000, polling: 500 });
    await page.evaluate(() => window.curbsideDemo.curbsideAssetsReady);
    await page.waitForTimeout(3000);
    await page.evaluate(async () => { await window.__beach.held; window.curbsideDemo.setCameraMode('chase'); });
    await page.evaluate(nameUploads);
    const cdp = await context.newCDPSession(page);
    await cdp.send('Performance.enable');
    const metrics = async () => Object.fromEntries((await cdp.send('Performance.getMetrics')).metrics.map((m) => [m.name, m.value]));
    let before = null;
    await page.exposeFunction('__countFromHere', async () => {
      before = await metrics();
      await cdp.send('HeapProfiler.enable');
      await cdp.send('HeapProfiler.collectGarbage');
      await cdp.send('HeapProfiler.startSampling', { samplingInterval: SAMPLE, includeObjectsCollectedByMajorGC: true, includeObjectsCollectedByMinorGC: true });
    });
    const first = warm * 60;
    await page.evaluate((first) => {
      window.__beach.each = (f) => {
        if (f.i !== first - 1) return;
        window.__sent.by.clear();
        window.__sent.idle.clear();
        window.__sent.touched.clear();
        return window.__countFromHere();
      };
    }, first);
    // (By the page's clock; half a frame less, so that rounding doesn't make it one more.)
    const r = await page.evaluate(drive, { speed: 19, tour: scene.tour, doings: WAYS[way], seconds: warm + seconds - 0.008 });
    const { profile } = await cdp.send('HeapProfiler.stopSampling');
    const after = await metrics();
    const { by, idle, places, touched } = await page.evaluate(() => ({ by: [...window.__sent.by], idle: [...window.__sent.idle], touched: [...window.__sent.touched], places: window.curbsidePage.next?.map ?? null }));
    if (places) console.log(`  (${places} was being got ready: not a clean count)`);
    const frames = r.frames.slice(first), n = frames.length, sum = (k) => frames.reduce((s, f) => s + f[k], 0), most = (k) => Math.max(...frames.map((f) => f[k]));
    const memory = readSamples(profile, n);
    const rows = by.map(([what, e]) => ({ what, bytes: e.bytes / n, times: e.times / n, most: e.most })).sort((a, b) => b.bytes - a.bytes);
    const pictures = rows.filter((e) => /picture/.test(e.what));
    return {
      frames: n,
      errors,
      figures: {
        'objects made, KB a frame': memory.bytes / 1024,
        'boxed numbers (Chrome only), KB': memory.boxed / 1024,
        'collected, times': frames.filter((f) => f.heap < -262144).length,
        'sent, KB a frame': rows.reduce((s, e) => s + e.bytes, 0) / 1024,
        'of that unchanged, KB': rows.filter((e) => e.what.startsWith('UNCHANGED')).reduce((s, e) => s + e.bytes, 0) / 1024,
        'buffer writes a frame': sum('writes') / n,
        'pictures, KB a frame': pictures.reduce((s, e) => s + e.bytes, 0) / 1024,
        'pictures a frame': sum('pictures') / n,
        'largest sent, KB': Math.max(0, ...rows.map((e) => e.most)) / 1024,
        'most in a frame, KB': most('bytes') / 1024,
        pipelines: sum('pipelines'), shaders: sum('shaders'), 'new buffers': sum('buffers'), 'new pictures': sum('textures'), 'bind groups': sum('binds'),
        'styles a frame': (after.RecalcStyleCount - before.RecalcStyleCount) / n, 'layouts a frame': (after.LayoutCount - before.LayoutCount) / n,
        'writes that changed nothing a frame': idle.reduce((s, [, k]) => s + k, 0) / n,
        'draws, most': most('draws'), 'triangles, most': most('tris'),
      },
      memory, rows, touched: touched.map(([what, k]) => ({ what, times: k / n })).sort((a, b) => b.times - a.times), idle: idle.map(([what, k]) => ({ what, times: k / n })).sort((a, b) => b.times - a.times),
    };
  } finally {
    await browser.close();
  }
}

const limit = (made, sent, most) => ({ 'objects made, KB a frame': made, 'sent, KB a frame': sent, 'largest sent, KB': most, pipelines: 0, shaders: 0 });
/** What Job 18 gained, with room (a sixth or so): a figure over its limit is something new that every frame makes or sends. */
const LIMITS = tier !== 'phone' || backend !== 'webgpu' ? {} : {
  'beach drive': limit(130, 110, 180), 'beach chase': limit(155, 160, 200), 'beach still': limit(130, 140, 180),
  'sterling drive': limit(130, 95, 64), 'sterling chase': limit(155, 125, 200), 'sterling still': limit(130, 165, 64),
  'night drive': limit(150, 205, 180),
};

const scenes = (args.scenes ?? 'beach,sterling').split(','), ways = (args.ways ?? 'drive,chase,still').split(',');
const runs = scenes.flatMap((s) => ways.map((w) => [s, w]));
if (!args.scenes && !args.ways) runs.push(['night', 'drive']);
// A check without limits would find everything in order.
const without = args.budget ? runs.map((r) => r.join(' ')).filter((name) => !LIMITS[name]) : [];
if (without.length) { console.error(`--budget: there are no limits for ${without.join(', ')} on ${tier}/${backend}`); process.exit(2); }

const { server, origin } = await serve(args.dir ?? 'dist-counts');
const result = { backend, tier, seconds, scenes: {} };
let failed = 0;
try {
  for (const [scene, way] of runs) {
    const name = `${scene} ${way}`, r = await run(origin, scene, way), again = args.twice ? await run(origin, scene, way) : null;
    result.scenes[name] = args.json ? { ...r, again: again?.figures } : undefined;
    console.log(`\n== ${name} · ${tier}/${backend}: ${r.frames} frames`);
    for (const [k, v] of Object.entries(r.figures)) {
      const w = again?.figures[k], off = again && Math.abs(v - w) > 0.1 * Math.max(v, w), most = LIMITS[name]?.[k];
      if (args.budget && v > most) failed++;
      console.log(`  ${k.padEnd(38)} ${show(v).padStart(9)}${again ? ` ${show(w).padStart(9)}${off ? '  differs' : ''}` : ''}${v > most ? `  OVER ${most}` : ''}`);
    }
    // (A game that stands still or draws nothing keeps every limit.)
    if (args.budget && !(r.figures['buffer writes a frame'] > 0 && r.figures['draws, most'] > 0)) { failed++; console.log('  NOTHING DRAWN OR SENT: nothing was measured'); }
    if (args.budget && r.errors) { failed++; console.log(`  ${r.errors} errors on the page`); }
    console.log('  objects by the function that makes them, bytes a frame:');
    for (const e of r.memory.self.slice(0, LIST)) console.log(`    ${e.bytes.toFixed(0).padStart(8)}  ${e.what}`);
    console.log('  ...and with all it calls:');
    for (const e of r.memory.total.slice(0, LIST * 3)) console.log(`    ${e.bytes.toFixed(0).padStart(8)}  ${e.what}`);
    console.log('  sent, bytes a frame, times a frame, the largest:');
    for (const e of r.rows.slice(0, LIST * 2)) console.log(`    ${e.bytes.toFixed(0).padStart(8)}  ${e.times.toFixed(2).padStart(6)}  ${String(e.most).padStart(8)}  ${e.what}`);
    console.log(`  changed on the page, times a frame: ${r.touched.slice(0, 14).map((e) => `${e.what} ${e.times.toFixed(2)}`).join(', ')}`);
    if (r.idle.length) console.log(`  written though it was the same, times a frame: ${r.idle.slice(0, 10).map((e) => `${e.what} ${e.times.toFixed(2)}`).join(', ')}`);
  }
  if (args.json) await writeFile(args.json, JSON.stringify(result, null, 1));
} finally {
  server.close();
}
if (failed) { console.log(`\n${failed} over their limits, or not measured.`); process.exit(1); }
