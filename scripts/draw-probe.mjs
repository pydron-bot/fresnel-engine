#!/usr/bin/env node
/**
 * Draw probe: finds a benchmark scenario's worst frame, the same one every time, and says what it is made of. Run
 * after `npx vite build` (or `--dist=DIR` for another build).
 *
 *   node scripts/draw-probe.mjs [--page=curbside-city] [--backend=webgl|webgpu] [--tier=phone]
 *     [--scenarios=fpboom] [--seeds=1,2,3] [--dts=50,300] [--sweep=N] [--list=30] [--shots=DIR] [--port=4397]
 *     [--session] [--seconds=N] [--json=FILE]
 *
 * `bench.mjs` runs on the wall clock with real randomness, so a peak shows up in one run and not the next. Here the
 * page's `Math.random` is seeded and its clock advances by a fixed step a frame, whatever the frame took: a run is
 * (seed, step), and repeats. Rasterising is skipped (the draws are counted, then not sent), so many runs fit in the
 * time of one. The scenarios are the page's own, run by its own `__fresnel.bench`.
 *
 * --dts     milliseconds a frame: 50 plays the scenario at its full length, 300 is a software-rendered CI machine.
 *           A dt below 0 is a machine that stutters: each frame between a third of it and all of it, by the seed.
 * --session every scenario in turn for a seed and step, as bench.mjs runs them: what one leaves behind (police, wrecks,
 *           traffic held up) is there for the next. Without it, a scenario's seeds follow one another.
 * --seconds start no more runs after this long (loading included), and report what there is.
 * --sweep=N after each run, hold the scene still and look round it in N directions (every low view of the wreck).
 * --shots   save a picture of the worst frames: drawn for real, with the clock stopped, right after they are counted.
 */
import { spawn } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { setTimeout as sleep } from 'node:timers/promises';
import { launchGpuBrowser } from './headless-gpu.mjs';

const args = Object.fromEntries(process.argv.slice(2).map((a) => {
  const [k, ...v] = a.replace(/^--/, '').split('=');
  return [k, v.length ? v.join('=') : 'true'];
}));
const list = (v, d) => (v ?? d).split(',').filter(Boolean);
const page = args.page ?? 'curbside-city';
const backend = args.backend ?? 'webgl';
const tier = args.tier ?? 'phone';
const scenarios = list(args.scenarios, 'fpboom');
const seeds = list(args.seeds, '1,2,3').map(Number);
const dts = list(args.dts, '50,300').map(Number);
const sweep = Number(args.sweep ?? 0);
const top = Number(args.list ?? 30);
const port = Number(args.port ?? 4397);
if (args.shots) mkdirSync(args.shots, { recursive: true });

const preview = spawn('npx', ['vite', 'preview', '--port', String(port), '--strictPort', ...(args.dist ? ['--outDir', args.dist] : [])], { stdio: 'ignore', detached: true });
const stop = () => { try { process.kill(-preview.pid); } catch { preview.kill(); } };
let ready = false;
for (let i = 0; i < 150 && !ready; i++) {
  try { ready = (await fetch(`http://localhost:${port}/index.html`)).ok; } catch { await sleep(200); }
}
if (!ready) { console.error('vite preview did not start (build first)'); stop(); process.exit(1); }

/** In the page, before its scripts: a clock, a frame source and a random source the probe can take over. */
function takeOver() {
  const now = performance.now.bind(performance);
  const raf = window.requestAnimationFrame.bind(window);
  const caf = window.cancelAnimationFrame.bind(window);
  // Seeded from the first script on: what the map picks while it loads repeats too.
  let held = false, clock = 0, skip = false, state = 1, id = 1e9;
  let queue = new Map();
  performance.now = () => (held ? clock : now());
  window.requestAnimationFrame = (f) => {
    // The probe takes the clock at the first frame after the warm-up, before that frame runs.
    if (!held) return raf((t) => {
      if (!held && globalThis.__fresnel?.bench?.phase === 'settle') { held = true; clock = now() + 1000; }
      if (held) queue.set(++id, f); else f(t);
    });
    queue.set(++id, f);
    return id;
  };
  window.cancelAnimationFrame = (n) => { if (!queue.delete(n)) caf(n); };
  Math.random = () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  // Counted by three before they get here.
  const drop = (proto, names) => { for (const n of names) if (proto?.[n]) { const f = proto[n]; proto[n] = function (...a) { if (!skip) f.apply(this, a); }; } };
  drop(window.WebGL2RenderingContext?.prototype, ['drawArrays', 'drawElements', 'drawArraysInstanced', 'drawElementsInstanced', 'drawRangeElements']);
  drop(window.GPURenderPassEncoder?.prototype, ['draw', 'drawIndexed', 'drawIndirect', 'drawIndexedIndirect']);
  const breathe = () => new Promise((r) => { const c = new MessageChannel(); c.port1.onmessage = () => r(); c.port2.postMessage(0); });
  window.__probe = {
    get held() { return held; },
    seed(n) { state = Math.imul(n, 2654435761) | 0; },
    set skip(v) { skip = v; },
    async frame(ms, after) {
      clock += ms;
      const q = queue;
      queue = new Map();
      for (const f of q.values()) f(clock);
      after?.();
      await breathe();
    },
  };
}

/** In the page, once it runs: what each frame draws, by pass and object. */
function record() {
  const p = curbsideDemo.pipeline;
  const be = p.renderer.backend, info = p.renderer.info.render;
  let rec = null;
  const draw = be.draw.bind(be);
  be.draw = (ro, inf) => {
    const t0 = info.triangles, d0 = info.drawCalls;
    const r = draw(ro, inf);
    if (rec) {
      const o = ro.object, m = ro.material, cam = ro.camera;
      const pass = o.isQuadMesh ? 'post' : cam?.isOrthographicCamera ? 'shadow' : m?.transparent ? 'blend' : 'opaque';
      let path = o.name || '';
      for (let q = o.parent, up = 0; q && up < 2; q = q.parent) if (q.name) { path = `${q.name}/${path || o.type}`; up++; }
      const key = `${pass} | ${path || o.type} | ${m?.name || m?.type || ''}`;
      const e = rec.get(key) ?? { draws: 0, tris: 0, inst: 0, objects: new Set(), cam };
      e.draws += info.drawCalls - d0; e.tris += info.triangles - t0;
      if (o.isInstancedMesh) e.inst += o.count;
      e.objects.add(o);
      rec.set(key, e);
    }
    return r;
  };
  const M = p.camera.projectionMatrix.constructor;
  const vp = new M(), im = new M();
  /** How much of an entry its camera sees: the share of its instances (or objects) whose bounds touch the view. */
  const seen = (e) => {
    vp.multiplyMatrices(e.cam.projectionMatrix, e.cam.matrixWorldInverse);
    const v = vp.elements;
    const planes = [[1, 0], [-1, 0], [1, 1], [-1, 1]].map(([s, a]) => { const q = [0, 1, 2, 3].map((i) => v[i * 4 + 3] + s * v[i * 4 + a]); const l = Math.hypot(q[0], q[1], q[2]); return q.map((x) => x / l); });
    let n = 0, all = 0;
    for (const o of e.objects) {
      const g = o.geometry;
      if (!g) continue;
      if (!g.boundingSphere) g.computeBoundingSphere();
      const { center: c, radius } = g.boundingSphere;
      const count = o.isInstancedMesh ? o.count : 1;
      for (let i = 0; i < count; i++) {
        if (o.isInstancedMesh) { im.fromArray(o.instanceMatrix.array, i * 16); im.premultiply(o.matrixWorld); } else im.copy(o.matrixWorld);
        const a = im.elements;
        const x = a[0] * c.x + a[4] * c.y + a[8] * c.z + a[12], y = a[1] * c.x + a[5] * c.y + a[9] * c.z + a[13], z = a[2] * c.x + a[6] * c.y + a[10] * c.z + a[14];
        const R = radius * Math.max(Math.hypot(a[0], a[1], a[2]), Math.hypot(a[4], a[5], a[6]), Math.hypot(a[8], a[9], a[10]));
        all++;
        if (R > 0 && planes.every((q) => q[0] * x + q[1] * y + q[2] * z + q[3] > -R)) n++;
      }
    }
    return all ? n / all : 1;
  };
  const rows = (r) => [...r].map(([key, e]) => ({ key, draws: e.draws, tris: Math.round(e.tris), inst: e.inst, objects: e.objects.size, seen: key.startsWith('post') ? 1 : +seen(e).toFixed(2) }));
  /** The worst frame so far over every run (its picture is taken as it comes up). */
  const best = { draws: 0, tris: 0 };
  window.__shots = {};
  /** One run. */
  window.__run = async ({ scenario, seed, dt: step, sweep, quick, shots }) => {
    const P = window.__probe, bench = globalThis.__fresnel.bench;
    P.skip = true;
    P.seed(seed);
    let jitter = seed * 7919 + scenario.length;
    const next = () => { jitter = (jitter * 16807 + 11) % 2147483647; return step < 0 ? -step * (1 / 3 + (jitter / 2147483647) * (2 / 3)) : step; };
    let done = false;
    bench.run([scenario], null, { quick, noWarm: true }).then(() => { done = true; });
    const peak = { draws: { n: 0 }, tris: { n: 0 } };
    let frame = 0, shown = 0, sumD = 0, sumT = 0, measured = 0;
    const one = async (ms, label) => {
      rec = new Map();
      await P.frame(ms);
      const s = p.stats;
      const at = { frame, label, draws: s.draws, tris: Math.round(s.triangles), rows: null };
      if (s.draws > peak.draws.n) peak.draws = { n: s.draws, ...at, rows: rows(rec) };
      if (s.triangles > peak.tris.n) peak.tris = { n: Math.round(s.triangles), ...at, rows: rows(rec) };
      sumD += s.draws; sumT += s.triangles; measured++;
      rec = null;
      const now = { draws: s.draws, tris: s.triangles };
      const by = Object.keys(now).filter((k) => now[k] > best[k]);
      if (!by.length) return;
      Object.assign(best, Object.fromEntries(by.map((k) => [k, now[k]])));
      if (!shots) return;
      // Twice: the first fills the shadow map and the last frame's depth.
      P.skip = false;
      await P.frame(0);
      await P.frame(0, () => { const c = p.renderer.domElement.toDataURL('image/png'); for (const k of by) window.__shots[k] = c; });
      P.skip = true;
    };
    for (; !done && frame < 4000; frame++) {
      const b = globalThis.__fresnel.bench;
      const on = b.phase === 'measure';
      const dt = next();
      if (on) await one(dt, `frame ${++shown}`);
      else await P.frame(dt);
      // The scene at its busiest, looked at from every side: the scenario's own turns only see some of it.
      if (sweep && on && b.phase === 'measure' && frame % Math.max(1, Math.round(1000 / Math.abs(step))) === 0) {
        for (let k = 0; k < sweep; k++) { curbsideDemo.setLook?.(k / sweep * Math.PI * 2, 0); frame++; await one(0.001, `frame ${shown}, look ${k}/${sweep}`); }
      }
    }
    return { peak, frames: measured, avg: { draws: sumD / measured, tris: sumT / measured } };
  };
}

const b = await launchGpuBrowser('vulkan');
let failed = false;
const t0 = Date.now();
const at = () => `${((Date.now() - t0) / 1000).toFixed(0)}s`;
/** A page loaded and held at the moment its first benchmark ends (its warm-up done, everything compiled). */
async function open() {
  const pg = await (await b.newContext({ viewport: { width: 640, height: 360 } })).newPage();
  pg.on('pageerror', (e) => { failed = true; console.log(`pageerror: ${e.message.split('\n')[0]}`); });
  await pg.addInitScript(takeOver);
  await pg.goto(`http://localhost:${port}/${page}/index.html?bench=idle&benchQuick&tier=${tier}${backend === 'webgl' ? '&backend=webgl' : ''}${args.query ? `&${args.query}` : ''}`, { waitUntil: 'load', timeout: 120_000 });
  await pg.waitForFunction(() => window.__probe.held, null, { timeout: 400_000, polling: 100 });
  await pg.evaluate(() => { window.__probe.seed(1); window.__probe.skip = true; });
  await pg.evaluate(record);
  await pg.evaluate(async () => { while (!globalThis.__fresnel.bench.done) await window.__probe.frame(100); });
  return pg;
}
const results = [];
try {
  const pg = await open();
  console.log(`[${backend}/${tier}] ready (${at()})`);
  const worst = { draws: null, tris: null };
  const plan = [];
  const add = (scenario, dt, seed) => plan.push({ scenario, dt, seed, sweep, quick: Math.abs(dt) > 50, shots: !!args.shots });
  if (args.session) for (const seed of seeds) for (const dt of dts) for (const scenario of scenarios) add(scenario, dt, seed);
  else for (const scenario of scenarios) for (const dt of dts) for (const seed of seeds) add(scenario, dt, seed);
  for (const run of plan) {
    if (args.seconds && (Date.now() - t0) / 1000 > Number(args.seconds)) { console.log(`  out of time: ${plan.length - plan.indexOf(run)} of ${plan.length} runs left`); break; }
    const r = await pg.evaluate((o) => window.__run(o), run);
    results.push({ ...run, ...r });
    if (args.json) writeFileSync(args.json, JSON.stringify(results));
    const { draws, tris } = r.peak;
    console.log(`  ${run.scenario} seed ${run.seed} step ${run.dt} ms: ${r.frames} frames · draws ${r.avg.draws.toFixed(0)} (peak ${draws.draws} at ${draws.label}) · triangles ${(r.avg.tris / 1000).toFixed(0)}k (peak ${(tris.tris / 1000).toFixed(0)}k at ${tris.label}) (${at()})`);
    if (!worst.draws || draws.draws > worst.draws.peak.draws.draws) worst.draws = { run, peak: r.peak };
    if (!worst.tris || tris.tris > worst.tris.peak.tris.tris) worst.tris = { run, peak: r.peak };
  }
  for (const by of ['draws', 'tris']) {
    const { run, peak } = worst[by];
    const f = peak[by];
    console.log(`\nWorst by ${by}: ${run.scenario} seed ${run.seed} step ${run.dt} ms, ${f.label}: ${f.draws} draws, ${(f.tris / 1000).toFixed(1)}k triangles`);
    const passes = new Map();
    for (const r of f.rows) { const k = r.key.split(' | ')[0]; const e = passes.get(k) ?? [0, 0]; e[0] += r.draws; e[1] += r.tris; passes.set(k, e); }
    console.log(`  ${[...passes].map(([k, [d, t]]) => `${k} ${d} draws ${(t / 1000).toFixed(1)}k`).join(' · ')}`);
    for (const r of [...f.rows].sort((x, y) => y[by] - x[by] || y.tris - x.tris).slice(0, top)) console.log(`  ${String(r.draws).padStart(3)} draws ${String(r.tris).padStart(7)} tris${r.inst ? ` ×${r.inst}` : ''}${r.objects > 1 ? ` (${r.objects} objects)` : ''}${r.seen < 1 ? ` in view ${Math.round(r.seen * 100)}%` : ''}  ${r.key}`);
  }
  if (args.shots) {
    for (const [by, url] of Object.entries(await pg.evaluate(() => window.__shots))) writeFileSync(`${args.shots}/${backend}-worst-${by}.png`, Buffer.from(url.split(',')[1], 'base64'));
  }
} finally {
  await b.close();
  stop();
}
process.exit(failed ? 1 : 0);
