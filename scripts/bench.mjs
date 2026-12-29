#!/usr/bin/env node
/**
 * Headless game benchmark (run after `npm run build:demo`): opens a demo with `?bench=…` in Chromium (WebGPU and/or
 * WebGL 2 on SwiftShader, see scripts/headless-gpu.mjs), waits for `globalThis.__fresnel.bench.done`, prints the
 * engine's report and writes it as JSON.
 *
 *   node scripts/bench.mjs [--page=curbside-city] [--backend=webgpu|webgl|both] [--tiers=phone,medium,high]
 *     [--scenarios=idle,drive] [--isolate] [--quick] [--no-warm] [--query=map=lowkey] [--out=DIR] [--port=4320]
 *     [--ci] [--budget=0] [--node-budget=N] [--load-builds=N] [--load-pipelines=N] [--timeout=900] [--dist=DIR] [--extra=webgpu:high:idle,…] [--viewport=640x360]
 *
 * --extra    more page loads after the main matrix, each `backend:tier:scenario+scenario` (e.g. `webgpu:high:idle`:
 *            the CI's high-tier pass — ambient occlusion, motion blur and the instancing velocity path the phone tier never builds).
 * --isolate  one page load per scenario × tier (no scenario inherits another's compiled pipelines; slower).
 * --ci       exit 1 when a run compiles more than --budget pipelines (or builds more than --node-budget node
 *            materials, default --budget) after warm-up, rebuilds the post chain during play, reports 0 draws, logs a
 *            console error, or does not finish.
 * --load-builds=N / --load-pipelines=N  (with --ci) also fail when more shaders are written (node builds), or more
 *            pipelines compiled, from the page's start to the first measured frame: what a player waits for. They are
 *            counts, so a slow machine does not change them. `--query=instanceTwins=check` fails where a reused shader
 *            isn't the one three writes for the mesh (`src/webgpu/core/instanceTwins.ts`); it counts as it would without.
 * --draw-budget=N / --tri-budget=N  (with --ci) also fail when a phone-tier scenario's peak draws / triangles in any
 *            frame (every pass: shadows, pre-passes, post) go over N (v6.6.2: Curbside's phone budget, 165 / 310k,
 *            checked in the low views too: first person, hood, chase, explosions).
 *
 * Absolute frame times under SwiftShader mean nothing; pipelines compiled after warm-up, post rebuilds and the hitch
 * attribution do not depend on the GPU — those are what this checks.
 */
import { spawn } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { setTimeout as sleep } from 'node:timers/promises';
import { launchGpuBrowser } from './headless-gpu.mjs';

const args = Object.fromEntries(
  process.argv.slice(2).map((a) => {
    const [k, ...v] = a.replace(/^--/, '').split('=');
    return [k, v.length ? v.join('=') : 'true'];
  }),
);
const page = args.page ?? 'curbside-city';
const backends = (args.backend ?? 'webgpu') === 'both' ? ['webgpu', 'webgl'] : [args.backend ?? 'webgpu'];
const tiers = (args.tiers ?? 'phone').split(',').filter(Boolean);
const scenarios = args.scenarios ? args.scenarios.split(',').filter(Boolean) : null;
const port = Number(args.port ?? 4320);
const budget = Number(args.budget ?? 0);
const nodeBudget = Number(args['node-budget'] ?? budget);
const drawBudget = args['draw-budget'] ? Number(args['draw-budget']) : Infinity;
const triBudget = args['tri-budget'] ? Number(args['tri-budget']) : Infinity;
const loadBuilds = args['load-builds'] ? Number(args['load-builds']) : Infinity;
const loadPipelines = args['load-pipelines'] ? Number(args['load-pipelines']) : Infinity;
const timeoutMs = Number(args.timeout ?? 900) * 1000;
const ci = args.ci === 'true';
const out = args.out ?? null;
if (out) mkdirSync(out, { recursive: true });
const viewport = args.viewport
  ? (() => {
      const [w, h] = args.viewport.toLowerCase().split('x').map(Number);
      if (!w || !h) {
        console.error(`Invalid --viewport=${args.viewport} (expected WxH, e.g. 640x360)`);
        process.exit(2);
      }
      return { width: w, height: h };
    })()
  : { width: 960, height: 540 };

const IGNORE = [
  /Failed to load resource: the server responded with a status of/i,
  /GPU stall due to ReadPixels/i,
  /AudioContext was not allowed to start/i,
  /Automatic fallback to software WebGL has been deprecated/i,
];

// `--dist=DIR` serves another build (e.g. a saved baseline) instead of dist-demo/.
const preview = spawn('npx', ['vite', 'preview', '--port', String(port), '--strictPort', ...(args.dist ? ['--outDir', args.dist] : [])], { stdio: 'ignore', detached: true });
// Kill the whole process group (npx → vite): killing npx alone leaves vite serving the port.
const stopPreview = () => { try { process.kill(-preview.pid); } catch { preview.kill(); } };
let ready = false;
for (let i = 0; i < 150 && !ready; i++) {
  try {
    ready = (await fetch(`http://localhost:${port}/index.html`)).ok;
  } catch {
    await sleep(200);
  }
}
if (!ready) {
  console.error('vite preview did not start (run `npm run build:demo` first)');
  stopPreview();
  process.exit(1);
}

/** One page load: returns { report, errors }. */
async function runPage(backend, tier, names) {
  const b = await launchGpuBrowser('vulkan');
  const ctx = await b.newContext({ viewport });
  const pg = await ctx.newPage();
  const errors = [];
  pg.on('pageerror', (e) => errors.push(`pageerror: ${e.message.split('\n')[0]}`));
  pg.on('console', (m) => {
    const t = m.text();
    if (IGNORE.some((r) => r.test(t))) return;
    if (m.type() === 'error' || /validation error|WebGPU.*error|Shader.*error|^\[instanceTwins\] DIFFERENT/i.test(t)) errors.push(`console: ${t.slice(0, 300)}`);
  });
  const q = [
    `bench=${names ? names.join(',') : 'all'}`,
    `tier=${tier}`,
    backend === 'webgl' ? 'backend=webgl' : '',
    args.quick === 'true' ? 'benchQuick' : '',
    args['no-warm'] === 'true' ? 'benchNoWarm' : '',
    args.query ?? '',
  ].filter(Boolean).join('&');
  const url = `http://localhost:${port}/${page}/index.html?${q}`;
  const t0 = Date.now();
  let report = null;
  try {
    await pg.goto(url, { waitUntil: 'load', timeout: 120_000 });
    let lastLog = 0;
    for (;;) {
      const st = await pg.evaluate(() => {
        const b = globalThis.__fresnel?.bench;
        return b ? { phase: b.phase, done: b.done, scenario: b.scenario, index: b.index, total: b.total, t: b.t } : null;
      }).catch(() => null);
      if (st?.done) break;
      if (Date.now() - t0 > timeoutMs) {
        errors.push(`timeout after ${timeoutMs / 1000}s (${JSON.stringify(st)})`);
        break;
      }
      if (Date.now() - lastLog > 30_000) {
        lastLog = Date.now();
        console.log(`  … [${backend}/${tier}] ${st ? `${st.index}/${st.total} ${st.scenario ?? ''} ${st.phase} t=${(st.t ?? 0).toFixed(1)}` : 'loading'} (${((Date.now() - t0) / 1000).toFixed(0)}s)`);
      }
      await sleep(1000);
    }
    report = await pg.evaluate(() => globalThis.__fresnel?.bench?.report ?? null);
    const deferSnap = await pg.evaluate(() => globalThis.curbsideDeferredShaders?.() ?? null).catch(() => null);
    if (ci && deferSnap && !String(args.query ?? '').includes('benchDeferWait=0') && !deferSnap.allReady) {
      errors.push(`deferred shaders not finished before report: pending=[${deferSnap.pending.join(',')}]`);
    }
    if (deferSnap && report) report.deferred = deferSnap;
  } catch (e) {
    errors.push(`navigation: ${String(e).split('\n')[0]}`);
  }
  await ctx.close();
  await b.close();
  return { report, errors, seconds: (Date.now() - t0) / 1000 };
}

const all = [];
let failures = 0;
/** [backend, tier, scenario names | null] page loads: the main matrix, then `--extra`. */
const plan = [];
for (const backend of backends) {
  for (const tier of tiers) {
    const groups = args.isolate === 'true' ? (scenarios ?? (await listScenarios(backend, tier))).map((s) => [s]) : [scenarios];
    for (const names of groups) plan.push([backend, tier, names]);
  }
}
for (const spec of (args.extra ?? '').split(',').filter(Boolean)) {
  const [backend, tier, names] = spec.split(':');
  if (!['webgpu', 'webgl'].includes(backend) || !tier) {
    console.error(`bad --extra entry "${spec}" (backend:tier[:scenario+scenario])`);
    stopPreview();
    process.exit(1);
  }
  plan.push([backend, tier, names ? names.split('+').filter(Boolean) : scenarios]);
}
for (const [backend, tier, names] of plan) {
  const { report, errors, seconds } = await runPage(backend, tier, names);
  const label = `[${backend}/${tier}] ${names ? names.join(',') : 'all'}`;
  if (report) {
    all.push({ backend, tier, report });
    const { totals } = report;
    console.log(`\n${label} (${seconds.toFixed(0)}s)\n${await textOf(report)}`);
    if (ci) {
      if (report.load.nodeBuilds > loadBuilds) errors.push(`${report.load.nodeBuilds} shaders written while loading (budget ${loadBuilds})`);
      if (report.load.pipelines > loadPipelines) errors.push(`${report.load.pipelines} pipelines compiled while loading (budget ${loadPipelines})`);
      for (const s of report.scenarios) {
        const p = s.afterWarmup.pipelines + s.afterWarmup.computePipelines;
        if (p > budget) errors.push(`${s.name}@${s.tier}: ${p} pipelines compiled after warm-up (budget ${budget}): ${s.afterWarmup.compiled.filter((c) => c.kind !== 'node').slice(0, 6).map((c) => c.label).join(', ')}`);
        if (s.afterWarmup.postRebuilds > 0) errors.push(`${s.name}@${s.tier}: ${s.afterWarmup.postRebuilds} post rebuilds during play (${s.afterWarmup.rebuildReasons.join(', ')})`);
        // A node-material build after warm-up is a main-thread stall even when its pipeline is cached.
        if (s.afterWarmup.nodeBuilds > nodeBudget) errors.push(`${s.name}@${s.tier}: ${s.afterWarmup.nodeBuilds} node-material builds after warm-up (budget ${nodeBudget}): ${s.afterWarmup.compiled.filter((c) => c.kind === 'node').slice(0, 12).map((c) => `${c.label}${c.count > 1 ? ` ×${c.count}` : ''}`).join(', ')}`);
        // The renderer's draw counter must reach the report (6.5.0 read 0 on the high tier).
        if (!(s.draws.max > 0)) errors.push(`${s.name}@${s.tier}: 0 draws reported (pipeline.stats)`);
        if (s.errors.length) errors.push(`${s.name}@${s.tier}: ${s.errors.join(' | ')}`);
        if (s.tier === 'phone' && s.draws.max > drawBudget) errors.push(`${s.name}@${s.tier}: ${s.draws.max} draws at peak (phone budget ${drawBudget})`);
        if (s.tier === 'phone' && s.triangles.max > triBudget) errors.push(`${s.name}@${s.tier}: ${Math.round(s.triangles.max / 1000)}k triangles at peak (phone budget ${Math.round(triBudget / 1000)}k)`);
      }
    }
    void totals;
  } else {
    errors.push('no report');
  }
  if (errors.length) {
    failures++;
    console.log(`FAIL ${label}`);
    for (const e of [...new Set(errors)].slice(0, 10)) console.log(`     ${e}`);
  }
}

if (out) {
  writeFileSync(`${out}/bench-${page}-${Date.now()}.json`, JSON.stringify(all, null, 1));
  console.log(`\nwrote ${out}`);
}
stopPreview();
console.log(failures ? `\n${failures} benchmark run(s) failed` : '\nbenchmark clean');
process.exit(failures ? 1 : 0);

/** The demo's scenario names (from a page that has `__fresnel.bench` without running it). */
async function listScenarios(backend, tier) {
  const b = await launchGpuBrowser('vulkan');
  const pg = await (await b.newContext({ viewport: { width: 640, height: 360 } })).newPage();
  await pg.goto(`http://localhost:${port}/${page}/index.html?tier=${tier}${backend === 'webgl' ? '&backend=webgl' : ''}`, { waitUntil: 'load', timeout: 120_000 });
  await pg.waitForFunction(() => globalThis.__fresnel?.bench?.scenarios?.length > 0, null, { timeout: 240_000, polling: 500 });
  const names = await pg.evaluate(() => globalThis.__fresnel.bench.scenarios);
  await b.close();
  return names;
}

/** The report's text, formatted by the page's own formatter when available (else a minimal summary). */
async function textOf(report) {
  const rows = report.scenarios.map((s) => {
    const p = s.afterWarmup.pipelines + s.afterWarmup.computePipelines;
    const worst = s.worstHitches[0] ? ` worst ${s.worstHitches[0].text}` : '';
    const compiled = s.afterWarmup.compiled.length ? `\n      compiled: ${s.afterWarmup.compiled.slice(0, 10).map((c) => `${c.label}${c.count > 1 ? ` ×${c.count}` : ''}`).join(', ')}` : '';
    const rebuilds = s.afterWarmup.postRebuilds ? `\n      rebuilds: ${s.afterWarmup.rebuildReasons.join(', ')}` : '';
    const paused = s.paused?.count ? ` · paused (tab hidden) ${(s.paused.ms / 1000).toFixed(1)} s — not trustworthy` : '';
    return `  ${s.name.padEnd(8)} ${s.tier.padEnd(7)} frames ${String(s.frames).padStart(4)}${paused} · draws ${Math.round(s.draws.avg)} (peak ${s.draws.max}, ${Math.round(s.triangles.max / 1000)}k tris) · pipelines after warm-up ${String(p).padStart(3)} · node builds ${s.afterWarmup.nodeBuilds} · post rebuilds ${s.afterWarmup.postRebuilds} · hitches >50/250/1k ${s.hitches.over50}/${s.hitches.over250}/${s.hitches.over1000} · warm-up ${s.warmup.pipelines} pipes${worst}${compiled}${rebuilds}${s.errors.length ? `\n      errors: ${s.errors.join(' | ')}` : ''}`;
  });
  return `${report.env.backend} · prewarm ${report.env.prewarm} · ${report.pass ? 'PASS' : 'FAIL'} · loading: ${report.load.nodeBuilds} shaders written, ${report.load.pipelines} pipelines\n${rows.join('\n')}`;
}
