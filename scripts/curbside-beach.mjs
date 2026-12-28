#!/usr/bin/env node
/**
 * Where Curbside's frames get long: a drive (and a walk) along the City's seafront, frame by frame, beside a drive of
 * the same length inland. Run after `npm run build:demo`, or give another build with `--dir`.
 *
 *   node scripts/curbside-beach.mjs [--routes=beach,inland] [--view=chase|overhead] [--rain] [--night] [--tier=phone]
 *     [--backend=webgpu|webgl] [--dir=DIR] [--page=/curbside-city/index.html] [--speed=22] [--seconds=N]
 *     [--profile] [--slow=16] [--list=12] [--json=FILE] [--budget]
 *   node scripts/curbside-beach.mjs --map=city --cross=sterling [--from=750 | --after=X,Z;X,Z;...]
 *   node scripts/curbside-beach.mjs --map=sterling --town [--seconds=150] [--dpr=3] [--still]
 *
 * The probe turns the page's frames over itself: each comes at the first 60 Hz tick after everything the last one left
 * to do is done, as on a phone whose main thread is busy, and `performance.now` runs with the work, not with the waits
 * for a GPU drawn in software. The draws are counted and then not sent. So a frame's time is the page's own: the game,
 * three's bookkeeping, and what is got ready between frames. The car is held on its lane at one speed, the randomness is
 * seeded, and a run repeats but for what comes from outside the page (downloads, compiles).
 *
 * For each frame: ms in the frame and between it and the next, draws, triangles, bytes and calls to the GPU's buffers
 * and textures, pipelines made, garbage collected, the place in town, and which other place is being got ready.
 * --profile samples the main thread, and says which code the slow frames were in and the others weren't. Names need a
 * build that wasn't minified (`npx vite build --config vite.curbside.config.ts --minify false --outDir DIR`, with
 * `--dir=DIR --page=/index.html`).
 * With --profile a frame's time is what the page's thread did in it; without, it includes any stall of the machine's.
 * --budget exits 1 when a pipeline is made in play, the phone's draws or triangles are passed, a place is got ready
 * and thrown away on the way, or, where the route leaves the streets that lead to a bridge, a place is still built or
 * one frame in twenty is over --slow.
 *
 * --cross drives out of town instead, by the town's own roads from about `--from` m before the mouth of that road, and says how long the
 * player was in the fog past the cut before the next place took over. There each frame lasts at least a real 1/60 s, so
 * that downloads and workers have the time they'd have; what the GPU is waited for is still software's.
 * Then it reads the Performance report over there: with --budget it fails if a place in it was never on screen (0 draws),
 * if the town they left is gone from it, or if it tells of a session before this one that never was.
 *
 * --hold makes every pipeline hold the picture for as long as the owner's iPhone took over one of its size (nothing is
 * shown there while one compiles, however it was asked for): `HOLD` ms a character of shader code, one pipeline a frame;
 * --hold=0.03 for a slower phone. The pipelines compiled on the way are listed, the longest first. With --cross and
 * --budget it fails if there are more than three, or any frame was held over 100 ms by one. --back drives home again.
 *
 * --rest stands still first until the shaders of the towns next to this one are compiled (`roadShaders.ts`), as they are
 * for somebody who has been at the title, on the map or at a kerb for a while; --rest=all until every town's are.
 *
 * --after drives through these points first, and then to the road out from the junction at the last of them. Down the
 * main street and up it, another town is begun before they turn off to this one's bridge:
 *   --map=sterling --after='-300,-95;300,-95;0,-95' --cross=city (`npm run test:curbside:leave`)
 *
 * --town drives about inside one place (`TOURS`), on its own roads and by day or night, as somebody playing would: fast
 * down a street and slowly round its corners, up to a bridge and away from it again, turning round, stopping, off the
 * road into something, out of the car and back, and with the police behind them for a while (`DOINGS`; `--still` leaves
 * those out). The page is an iPhone's: 852x393 at three pixels a point, and a browser that doesn't say how much memory
 * it has. Frames last at least a real 1/60 s, as with --cross. With --budget no
 * other place may be begun and thrown away, and at most one frame in 200 may be over 50 ms. In its TABLE line "worked
 * on" is the share of the frames in which a step of another place ran, "begun" the share in which there was one that
 * wasn't ready, put aside or not.
 *
 * A run that ends early says so in one FAILED line with the whole error, what the page last said, and where it was.
 */
import { writeFile } from 'node:fs/promises';
import { launchGpuBrowser } from './headless-gpu.mjs';
import { DOINGS, drive, ROUTES, serve, takeOver, TOURS } from './curbside-drive.mjs';

const args = Object.fromEntries(process.argv.slice(2).map((a) => {
  const [k, ...v] = a.replace(/^--/, '').split('=');
  return [k, v.length ? v.join('=') : 'true'];
}));
const backend = args.backend ?? 'webgpu';
const tier = args.tier ?? 'phone';
const view = args.view ?? 'chase';
const speed = Number(args.speed ?? (args.town ? 19 : 22));
const SLOW = Number(args.slow ?? 16);
const LIST = Number(args.list ?? 12);
/** With --town --budget: at most this share of the frames may be over 50 ms (0.102.2 had 2.5 % in Port Sterling). */
const LONG_SHARE = 0.005;
/** The owner's nine (28 December 2026): 11.7 s for 573,000 characters, between 10 and 41 ms a thousand. */
const HOLD = 0.0204;
const hold = args.hold ? (args.hold === 'true' ? HOLD : Number(args.hold)) : 0;

const { server, origin } = await serve(args.dir ?? 'dist-demo');
const base = `${origin}${args.page ?? '/curbside-city/index.html'}`;

const q = (a, f) => (a.length ? [...a].sort((x, y) => x - y)[Math.min(a.length - 1, Math.floor(a.length * f))] : 0);
const ms = (x) => x.toFixed(1);

/** Where a sampled run spent the frames in `slow`, beside the others: ms a frame, by function (with what it called). */
function readProfile(profile, offset, frames, slow) {
  const nodes = new Map(profile.nodes.map((d) => [d.id, d]));
  const parent = new Map();
  for (const d of profile.nodes) for (const c of d.children ?? []) parent.set(c, d.id);
  const name = (d) => `${d.callFrame.functionName || '(anonymous)'}${d.callFrame.functionName ? '' : `:${d.callFrame.lineNumber + 1}`}`;
  const chains = new Map();
  const chain = (id) => {
    let c = chains.get(id);
    if (!c) {
      const set = new Set();
      for (let k = id; k !== undefined; k = parent.get(k)) set.add(name(nodes.get(k)));
      chains.set(id, (c = { all: [...set], self: name(nodes.get(id)) }));
    }
    return c;
  };
  const isSlow = new Set(slow);
  const total = [new Map(), new Map()], self = [new Map(), new Map()];
  let t = profile.startTime / 1000 + offset, k = 0;
  profile.samples.forEach((id, i) => {
    const dt = profile.timeDeltas[i] / 1000;
    t += dt;
    while (k < frames.length && frames[k].end < t) k++;
    if (k >= frames.length || t < frames[k].real) return;
    const which = isSlow.has(frames[k]) ? 0 : 1, c = chain(id);
    if (c.self === '(idle)' || c.self === '(program)') return;
    for (const f of c.all) total[which].set(f, (total[which].get(f) ?? 0) + dt);
    self[which].set(c.self, (self[which].get(c.self) ?? 0) + dt);
  });
  const count = [slow.length || 1, frames.length - slow.length || 1];
  const rows = (m) => [...m[0]].map(([f, v]) => ({ f, slow: v / count[0], other: (m[1].get(f) ?? 0) / count[1] })).sort((a, b) => b.slow - b.other - (a.slow - a.other));
  return { total: rows(total), self: rows(self), all: [...total[1]].map(([f, v]) => ({ f, ms: v / count[1] })).sort((a, b) => b.ms - a.ms) };
}

/** Time the page's thread had nothing to do isn't its work: in software the browser's own processes hold it up. */
function takeIdleOut(profile, offset, frames) {
  const idle = new Set(profile.nodes.filter((d) => d.callFrame.functionName === '(idle)').map((d) => d.id));
  let t = profile.startTime / 1000 + offset, k = 0;
  profile.samples.forEach((id, i) => {
    const dt = profile.timeDeltas[i] / 1000;
    t += dt;
    while (k < frames.length && frames[k].end < t) k++;
    const f = frames[k];
    if (f && t >= f.real && idle.has(id)) f.idle = (f.idle ?? 0) + Math.min(dt, t - f.real);
  });
  for (const f of frames) if (f.idle) f.after = Math.max(0, f.after - Math.max(0, f.idle - f.waited));
}

/** What ran in one frame, by the function on top, `(idle)` (nothing: the machine) and `(program)` (the browser) too, ms. */
function inFrame(profile, offset, f) {
  const nodes = new Map(profile.nodes.map((d) => [d.id, d]));
  const by = new Map();
  let t = profile.startTime / 1000 + offset;
  profile.samples.forEach((id, i) => {
    const dt = profile.timeDeltas[i] / 1000;
    t += dt;
    if (t < f.real || t > f.end) return;
    const { functionName: n, lineNumber } = nodes.get(id).callFrame, k = n || `(anonymous):${lineNumber + 1}`;
    by.set(k, (by.get(k) ?? 0) + dt);
  });
  return [...by].sort((a, b) => b[1] - a[1]);
}

const browser = await launchGpuBrowser('vulkan', { extraArgs: ['--enable-precise-memory-info'] });
const result = { backend, tier, view, rain: !!args.rain, routes: {} };
let failed = 0, page = null, closing = false;
/** What the page and the browser said last, for a run that ends early. */
const said = [];
const hear = (text) => { said.push(`${(performance.now() / 1000).toFixed(1)} s ${text}`); if (said.length > 25) said.shift(); };
browser.on('disconnected', () => closing || hear('the browser is gone'));
try {
  const context = await browser.newContext({ viewport: args.town ? { width: 852, height: 393 } : { width: 844, height: 390 }, isMobile: true, hasTouch: true, deviceScaleFactor: Number(args.dpr ?? (args.town ? 3 : 0.5)) });
  page = await context.newPage();
  page.on('crash', () => hear('the page crashed'));
  page.on('close', () => closing || hear('the page was closed'));
  page.on('framenavigated', (f) => f.parentFrame() || hear(`went to ${f.url().slice(0, 200)}`));
  page.on('requestfailed', (q) => hear(`not loaded: ${q.url().slice(0, 160)} (${q.failure()?.errorText})`));
  page.on('console', (m) => ['error', 'warning'].includes(m.type()) && hear(`${m.type()}: ${m.text().slice(0, 300)}`));
  page.on('pageerror', (e) => { failed++; console.log(`pageerror: ${(e.stack ?? e.message).slice(0, 400)}`); });
  if (args.verbose) page.on('console', (m) => console.log(`[console] ${m.text().slice(0, 300)}`));
  await page.addInitScript(takeOver);
  if (hold) await page.addInitScript(`window.__hold = ${hold};`);
  // Safari doesn't say how much memory there is.
  if (args.town) await page.addInitScript(() => Object.defineProperty(Navigator.prototype, 'deviceMemory', { get: () => undefined }));
  const params = new URLSearchParams({ map: args.map ?? 'city', play: '1', tier, hour: args.night ? '22' : '14', rain: args.rain ? '1' : '0', view, ...(backend === 'webgl' ? { backend: 'webgl' } : {}), ...Object.fromEntries(new URLSearchParams(args.query ?? '')) });
  await page.goto(`${base}?${params}`, { waitUntil: 'load', timeout: 120_000 });
  await page.waitForFunction(() => window.curbsideDemo?.loop?.isRunning && window.curbsidePage?.map, null, { timeout: 600_000, polling: 500 });
  await page.waitForTimeout(1500);
  if (args.rest) {
    const t = Date.now(), key = args.rest === 'all' ? 'left' : 'near';
    await page.waitForFunction((key) => !window.curbsidePage.roadShaders || window.curbsidePage.roadShaders[key] === 0, key, { timeout: 600_000, polling: 250 });
    const { told, size, n } = await page.evaluate(() => { const c = window.__beach.compiles.filter((x) => x.label.startsWith('from the shader book')).slice(-(window.curbsidePage.roadShaders?.idle ?? 0) || Infinity); return { told: window.curbsidePage.roadShaders, n: c.length, size: c.reduce((s, x) => s + x.vsLength + x.fsLength, 0) }; });
    console.log(`stood still for ${((Date.now() - t) / 1000).toFixed(0)} s here: ${JSON.stringify(told)}; at an iPhone's pace about ${((size * HOLD) / 1000 + n * 0.4).toFixed(0)} s`);
  }
  await page.evaluate(async (view) => { await window.__beach.hold(); window.curbsideDemo.setCameraMode(view); }, view);
  const cdp = await context.newCDPSession(page);
  await cdp.send('Performance.enable');
  for (const name of args.cross ? [`to ${args.cross}`, ...(args.back ? [`to ${args.map ?? 'city'}`] : [])] : args.town ? [`in ${args.map ?? 'city'}`] : (args.routes ?? 'beach,inland').split(',')) {
    const route = args.cross ? { cross: name.slice(3), from: Number(args.from ?? 750), first: name.slice(3) !== args.cross ? undefined : args.after?.split(';').map((p) => p.split(',').map(Number)) } : args.town ? { tour: TOURS[args.map ?? 'city'], doings: args.still ? [] : DOINGS, seconds: 150 } : ROUTES[name];
    // Between routes: nothing left over from the last one.
    await page.evaluate(() => window.curbsidePage.letGo?.());
    const asked = await page.evaluate(() => window.__beach.compiles.length);
    const metrics = async () => Object.fromEntries((await cdp.send('Performance.getMetrics')).metrics.map((m) => [m.name, m.value]));
    const before = await metrics();
    let offset = 0;
    if (args.profile) {
      await cdp.send('Profiler.enable');
      await cdp.send('Profiler.setSamplingInterval', { interval: 250 });
      await cdp.send('Profiler.start');
      // The profiler's clock against the page's: a function whose start and end are known.
      offset = await page.evaluate(() => { const t = window.__beach.now(); (function __mark() { while (window.__beach.now() - t < 30); })(); return t; });
    }
    const r = await page.evaluate(drive, { speed, seconds: 0, ...route, ...(args.seconds ? { seconds: Number(args.seconds) } : {}) });
    let profile = null;
    if (args.profile) {
      ({ profile } = await cdp.send('Profiler.stop'));
      const marks = new Set(profile.nodes.filter((d) => d.callFrame.functionName === '__mark').map((d) => d.id));
      let t = profile.startTime / 1000, first = null;
      profile.samples.forEach((id, i) => { t += profile.timeDeltas[i] / 1000; if (first === null && marks.has(id)) first = t; });
      offset -= first ?? t;
    }
    const after = await metrics();
    const { frames } = r;
    // With a profile, what a frame spent doing nothing (the machine was busy with something else) is left out.
    if (profile) takeIdleOut(profile, offset, frames);
    const work = frames.map((f) => f.frame + f.after);
    const slow = frames.filter((f) => f.frame + f.after > SLOW);
    const km = frames.at(-1).s / 1000;
    const sum = (k) => frames.reduce((s, f) => s + f[k], 0);
    const peak = (k) => frames.reduce((m, f) => (f[k] > m[k] ? f : m), frames[0]);
    result.routes[name] = { ...r, frames: args.json ? frames : undefined, slow: slow.length };
    console.log(`\n== ${name} · ${view}${args.rain ? ' · rain' : ''}${args.night ? ' · night' : ''} · ${tier}/${backend}: ${frames.length} frames over ${km.toFixed(2)} km, ${(frames.at(-1).at / 1000).toFixed(0)} s`);
    console.log(`  the page's own ms a frame: median ${ms(q(work, 0.5))}, 95% ${ms(q(work, 0.95))}, 99% ${ms(q(work, 0.99))}, most ${ms(Math.max(...work))}; the game's part median ${ms(q(frames.map((f) => f.frame), 0.5))}, most ${ms(peak('frame').frame)}; between frames ${ms(sum('after') / frames.length)} on average, most ${ms(peak('after').after)}`);
    console.log(`  frames over ${SLOW} ms: ${slow.length} (${(slow.length / km).toFixed(0)} a km); over 33: ${work.filter((w) => w > 33).length}; over 50: ${work.filter((w) => w > 50).length}; over 100: ${work.filter((w) => w > 100).length}; over 250: ${work.filter((w) => w > 250).length}`);
    console.log(`  draws median ${q(frames.map((f) => f.draws), 0.5)}, most ${peak('draws').draws} at (${peak('draws').x}, ${peak('draws').z}); triangles median ${Math.round(q(frames.map((f) => f.tris), 0.5) / 1000)}k, most ${Math.round(peak('tris').tris / 1000)}k at (${peak('tris').x}, ${peak('tris').z})`);
    console.log(`  a frame: ${ms(sum('writes') / frames.length)} buffer writes, ${(sum('bytes') / frames.length / 1024).toFixed(0)} KB (most ${(peak('bytes').bytes / 1024).toFixed(0)} KB); pictures ${sum('pictures')} (${(sum('pictureBytes') / 1048576).toFixed(1)} MB); pipelines ${sum('pipelines')}, shaders ${sum('shaders')}, buffers ${sum('buffers')}, textures ${sum('textures')}, bind groups ${sum('binds')}; compiled in play ${r.inPlay}${r.inPlay ? ` (${r.compiled.join(' | ')})` : ''}`);
    console.log(`  garbage: ${(frames.reduce((s, f) => s + Math.max(0, f.heap), 0) / frames.length / 1024).toFixed(0)} KB a frame, collected ${frames.filter((f) => f.heap < -262144).length} times; layouts ${after.LayoutCount - before.LayoutCount}, styles ${after.RecalcStyleCount - before.RecalcStyleCount}; GPU memory ${r.mb} MB; resolution ${JSON.stringify(r.resolution)}`);
    if (r.crossed) {
      const { began, cut, over, how } = r.crossed, s = (x) => (x === null ? 'never' : `${x.toFixed(1)} s`);
      console.log(`  CROSSING to ${route.cross} at ${speed} m/s: begun at ${s(began)}, past the cut at ${s(cut)}, over there at ${s(over)} ${how}: ${over && cut ? `${Math.max(0, over - cut).toFixed(1)} s in the fog` : 'NOT OVER'}`);
      const at = cut === null ? Infinity : cut * 1000;
      for (const [part, some] of [['before the cut', (f) => f.at < at], ['past the cut', (f) => f.at >= at]]) {
        const w = frames.filter(some).map((f) => f.frame + f.after);
        console.log(`    ${part}: ${w.length} frames, over 33: ${w.filter((x) => x > 33).length}; over 50: ${w.filter((x) => x > 50).length}; over 100: ${w.filter((x) => x > 100).length}; most ${ms(Math.max(0, ...w))}`);
      }
      if (r.crossed.tail) console.log(`    the first 4 s over there: over 50: ${r.crossed.tail.over50}; over 100: ${r.crossed.tail.over100}; most ${ms(r.crossed.tail.most)}, held at most ${r.crossed.tail.held}`);
      for (const l of r.crossed.line) console.log(`    ${l}`);
      for (const p of r.crossed.report?.spots ?? []) console.log(`    the report: ${p.map} ${p.x},${p.z}: ${p.slow} of ${p.frames} frames slow, up to ${p.draws} draws`);
      for (const e of r.crossed.report?.events ?? []) console.log(`    the report: ${e}`);
    }
    const compiled = (await page.evaluate((n) => window.__beach.compiles.slice(n), asked)).sort((a, b) => b.vsLength + b.fsLength - a.vsLength - a.fsLength);
    if (args.cross) {
      console.log(`  compiled on the way: ${compiled.length} pipelines, ${Math.round(compiled.reduce((t, c) => t + c.vsLength + c.fsLength, 0) / 1000)}k characters${hold ? `, the picture held for ${ms(compiled.reduce((t, c) => t + c.ms, 0) / 1000)} s, at most ${Math.round(Math.max(0, ...frames.map((f) => f.held)))} ms at once` : ''}`);
      for (const c of compiled.slice(0, LIST)) console.log(`    ${String(c.ms || '').padStart(6)}${c.ms ? ' ms' : ''} ${Math.round((c.vsLength + c.fsLength) / 1000)}k ${c.label}${c.async ? '' : ' (not async)'}`);
    }
    const getting = frames.filter((f) => f.next.endsWith('preparing'));
    const wg = getting.map((f) => f.frame + f.after), wo = frames.filter((f) => !f.next.endsWith('preparing')).map((f) => f.frame + f.after);
    // (Begun is not worked on: put aside, nothing of it runs.)
    const share = (n) => `${(n / frames.length * 100).toFixed(0)} %`, stepped = frames.filter((f, i) => f.next && f.steps > (frames[i - 1]?.next.split(' ')[0] === f.next.split(' ')[0] ? frames[i - 1].steps : 0)).length;
    console.log(`  another place begun and not ready during ${getting.length} frames (${share(getting.length)}), worked on in ${stepped} (${share(stepped)}): while begun median ${ms(q(wg, 0.5))}, 95% ${ms(q(wg, 0.95))}, over 33: ${wg.filter((w) => w > 33).length}; otherwise median ${ms(q(wo, 0.5))}, 95% ${ms(q(wo, 0.95))}, over 33: ${wo.filter((w) => w > 33).length}`);
    for (const p of r.town) console.log(`    at (${p.x}, ${p.z}), ${(p.at / 1000).toFixed(1)} s, the town: ${p.now || 'nothing'}`);
    for (const p of r.places) console.log(`    at (${p.x}, ${p.z}), ${(p.at / 1000).toFixed(1)} s: ${p.from ?? 'nothing'} → ${p.to ?? 'nothing'}`);
    console.log(`    now: ${r.state ?? 'nothing'}${r.pacer ? `, steps ${r.pacer.steps}, longest ${Math.round(r.pacer.longestMs)} ms, together ${Math.round(r.pacer.totalMs)} ms` : ''}`);
    for (const [what, w] of Object.entries(r.work).sort((a, b) => b[1].most - a[1].most).slice(0, LIST)) console.log(`      ${String(Math.round(w.most)).padStart(5)} ms at most  ${what} (${w.times}×, ${Math.round(w.ms)} ms)`);
    if (args.town) {
      const by = {};
      for (const f of frames) if (f.frame + f.after > 33) (by[f.doing || 'driving'] ??= []).push(f);
      console.log(`  over 33 ms while: ${Object.entries(by).map(([k, v]) => `${k} ${v.length}`).join(', ') || 'never'}`);
      const n = r.places.filter((p) => p.to).length, bad = r.places.filter((p) => p.from).length;
      console.log(`TABLE | ${args.label ?? ''} | ${args.map ?? 'city'} | ${view}${args.rain ? ' rain' : ''}${args.night ? ' night' : ''} ${backend} | ${frames.length} | ${work.filter((w) => w > 33).length} | ${work.filter((w) => w > 50).length} | ${ms(q(work, 0.95))} | ${ms(q(work, 0.99))} | worked on ${share(stepped)}, begun ${share(getting.length)} | ${n} begun, ${bad} let go | ${wo.filter((w) => w > 33).length} over 33 otherwise | median ${ms(q(work, 0.5))} | ${(frames.reduce((s, f) => s + Math.max(0, f.heap), 0) / frames.length / 1024).toFixed(0)} KB | ${peak('draws').draws} draws, ${Math.round(peak('tris').tris / 1000)}k | ${r.mb} MB | play ${r.inPlay}`);
    }
    const large = frames.filter((f) => f.big).sort((a, b) => b.bytes - a.bytes);
    console.log(`  frames that wrote a large buffer (over 128 KB): ${large.length}`);
    for (const f of large.slice(0, 5)) console.log(`    ${(f.bytes / 1024).toFixed(0).padStart(7)} KB at (${f.x}, ${f.z}): ${f.big.slice(0, 6).join(', ')}`);
    console.log('  the longest frames:');
    let at = 0;
    for (const f of [...frames].sort((a, b) => b.frame + b.after - a.frame - a.after).slice(0, LIST)) {
      console.log(`    ${ms(f.frame + f.after).padStart(7)} ms (${ms(f.frame)} + ${ms(f.after)}) at (${f.x}, ${f.z}) ${(f.at / 1000).toFixed(1)} s · ${f.draws} draws ${Math.round(f.tris / 1000)}k · ${(f.bytes / 1024).toFixed(0)} KB, ${f.pictures} pictures, ${f.buffers} buffers, ${f.binds} binds, ${f.pipelines} pipelines · heap ${(f.heap / 1048576).toFixed(1)} MB${f.next ? ` · ${f.next}` : ''}${f.doing ? ` · ${f.doing}` : ''}`);
      if (profile && at++ < Number(args.top ?? 5)) console.log(`              ${inFrame(profile, offset, f).slice(0, 7).map(([n, t]) => `${ms(t)} ${n}`).join(', ')}`);
    }
    if (profile) {
      const own = frames.filter((f) => !f.next.endsWith('preparing'));
      const cut = q(own.map((f) => f.frame), 0.97);
      for (const [title, all, some] of [
        [`the frames over ${SLOW} ms`, frames, slow],
        [`the game's slowest frames with nothing being got ready (over ${ms(cut)} ms)`, own, own.filter((f) => f.frame > cut)],
      ]) {
        const p = readProfile(profile, offset, all, some);
        console.log(`  ${title}, ${some.length}: code they spent more in than the others (ms a frame, there / otherwise)`);
        for (const r2 of p.total.slice(0, LIST * 2)) console.log(`    ${ms(r2.slow).padStart(7)} / ${ms(r2.other).padEnd(6)} ${r2.f}`);
        console.log('    in themselves:');
        for (const r2 of p.self.slice(0, LIST)) console.log(`    ${ms(r2.slow).padStart(7)} / ${ms(r2.other).padEnd(6)} ${r2.f}`);
        if (all === own) {
          console.log('  every other frame:');
          for (const r2 of p.all.slice(0, LIST * 4)) console.log(`    ${r2.ms.toFixed(2).padStart(7)}  ${r2.f}`);
        }
      }
    }
    if (args.budget) {
      const wrong = [];
      if (hold && args.cross) {
        const most = Math.max(0, ...frames.map((f) => f.held));
        if (compiled.length > 3) wrong.push(`${compiled.length} pipelines compiled on the road`);
        if (most > 100) wrong.push(`the picture was held for ${Math.round(most)} ms`);
      }
      if (r.inPlay) wrong.push(`${r.inPlay} pipelines compiled in play`);
      if (tier === 'phone' && peak('draws').draws > 165) wrong.push(`${peak('draws').draws} draws`);
      if (tier === 'phone' && peak('tris').tris > 310_000) wrong.push(`${peak('tris').tris} triangles`);
      // Gone over to is not thrown away. After a drive about the town (--after) the one begun there may go, once.
      const gone = r.places.filter((p) => p.from), there = !!r.crossed?.over && gone.at(-1)?.from === route.cross;
      const thrown = gone.length - (there ? 1 : 0);
      if (thrown > (args.after ? 1 : 0)) wrong.push(`${thrown} times a place being got ready was thrown away`);
      if (r.crossed && !r.crossed.over) wrong.push('never got there');
      const { left, report } = r.crossed ?? {};
      if (report) {
        const unseen = report.spots.filter((p) => !p.draws).length + report.empty;
        if (unseen) wrong.push(`${unseen} places or stretches in the report were never on screen`);
        const lost = left.spots.slice(0, 1).filter((p) => !report.spots.some((o) => o.map === p.map && o.x === p.x && o.z === p.z));
        for (const p of lost) wrong.push(`the report lost ${p.map} ${p.x},${p.z}, the slowest place of the town they left`);
        if (!report.events.some((e) => e.startsWith('next place')) || !report.events.some((e) => e.startsWith('map'))) wrong.push('the report does not say when they went where');
        if (report.cutShort !== null) wrong.push('the report tells of a session that was cut short');
      }
      // Inside a town the next one may be made behind the game, but in pieces nobody feels.
      const long = work.filter((w) => w > 50).length;
      if (args.town && long > frames.length * LONG_SHARE) wrong.push(`${long} of ${frames.length} frames over 50 ms`);
      // Past the turn-off: what was begun is put aside (the step under way may end), and frames are short.
      const quiet = route.quiet === undefined ? [] : frames.filter((f) => f.s >= route.quiet);
      if (quiet.length) {
        const steps = quiet.at(-1).steps - quiet[0].steps, late = q(quiet.map((f) => f.frame + f.after), 0.95);
        if (steps > 3) wrong.push(`${steps} steps at another place with nobody on the way there`);
        if (late > SLOW) wrong.push(`one frame in twenty over ${ms(late)} ms where nothing is to be built`);
      }
      if (!sum('writes')) wrong.push('the game never drew a frame: nothing was measured');
      if (wrong.length) { failed++; console.log(`  FAILED: ${wrong.join('; ')}`); }
    }
  }
  if (args.json) await writeFile(args.json, JSON.stringify(result));
} catch (e) {
  // In one line, all of it: whoever reads only the last lines, or those with FAILED in them, still learns what it was.
  failed++;
  const where = await Promise.race([
    page?.evaluate(() => ({ at: window.curbsideDemo && [window.curbsideDemo.playerPhys?.x, window.curbsideDemo.playerPhys?.z].map(Math.round), next: window.curbsidePage?.next?.state ?? null, seconds: Math.round(performance.now() / 1000), mb: Math.round((performance.memory?.usedJSHeapSize ?? 0) / 1048576) })).catch((x) => `the page doesn't answer: ${x.message.split('\n')[0]}`),
    new Promise((r) => setTimeout(r, 5000, "the page doesn't answer")),
  ]);
  const text = [e?.stack ?? String(e), e?.cause && `cause: ${e.cause.stack ?? e.cause}`, `the page: ${JSON.stringify(where)}`, 'last heard:', ...said].filter(Boolean).join('\n');
  // (A browser that goes prints its whole command line first, and every try to reach a desktop that isn't there.)
  console.log(`  FAILED: ended early: ${text.split('\n').filter((l) => !/<launching>|dbus/.test(l)).join('\n').replace(/\s*\n\s*/g, ' / ')}`);
} finally {
  closing = true;
  await browser.close().catch(() => {});
  server.close();
}
process.exit(failed ? 1 : 0);
