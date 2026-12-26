#!/usr/bin/env node
/**
 * What the simulation costs the processor, with nothing drawn (`scripts/sim-bench/scenarios.ts`): ms a 60 Hz step by
 * system and how the steps differ, bytes left for the garbage collector a step, and a fingerprint of everybody's exact position at the end.
 * About half a minute, and twice that or more with --against.
 *
 *   node scripts/sim-bench.mjs [--only=city,bodies] [--rounds=2] [--against=DIR] [--profile=DIR] [--json=FILE]
 *
 * --against  another checkout of the repo (`git worktree add DIR REF`): the same script on both, turn and turn about so
 *            a busy machine slows both alike, with the times side by side. Exits 1 if a fingerprint differs: the
 *            two simulated something different.
 * --profile  writes a V8 CPU profile and a heap sampling profile of each scenario there (open in Chrome DevTools:
 *            Performance, Memory).
 *
 * Times are the best of the rounds, on this machine: compare them with each other, not with a phone. How the steps
 * differ is told from the best round of each single step, so with few rounds on a busy machine it is an upper limit.
 */
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { cpus, tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const HERE = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const args = Object.fromEntries(process.argv.slice(2).map((a) => {
  const [k, ...v] = a.replace(/^--/, '').split('=');
  return [k, v.length ? v.join('=') : 'true'];
}));

/** One round of one scenario, in a process of its own (`--run`). */
async function runOne() {
  const { SCENARIOS } = await import(pathToFileURL(args.bundle).href);
  const s = SCENARIOS[Number(args.run)];
  const run = s.start(args.root);
  for (let i = 0; i < s.warm; i++) run.step();
  for (const k in run.parts) run.parts[k] = 0;
  let session = null;
  if (args.cpuprofile) {
    const { Session } = await import('node:inspector/promises');
    session = new Session();
    session.connect();
    await session.post('Profiler.enable');
    await session.post('Profiler.setSamplingInterval', { interval: 200 });
    await session.post('Profiler.start');
  }
  // (By the systems' own times: reading everybody for the fingerprint, every twentieth step, takes longer than they do.)
  const took = new Array(s.steps);
  for (let i = 0, spent = 0; i < s.steps; i++) {
    run.step();
    let all = 0;
    for (const k in run.parts) all += run.parts[k];
    took[i] = all - spent;
    spent = all;
  }
  if (session) {
    const { profile } = await session.post('Profiler.stop');
    writeFileSync(args.cpuprofile, JSON.stringify(profile));
  }
  const parts = {};
  for (const k in run.parts) if (run.parts[k] > 0) parts[k] = run.parts[k] / s.steps;
  const fingerprint = run.fingerprint();
  const seen = run.seen?.();
  run.recording = false;
  if (args.heapprofile) {
    const { Session } = await import('node:inspector/promises');
    const sampler = new Session();
    sampler.connect();
    await sampler.post('HeapProfiler.startSampling', { samplingInterval: 4096, includeObjectsCollectedByMinorGC: true, includeObjectsCollectedByMajorGC: true });
    for (let i = 0; i < 300; i++) run.step();
    const { profile } = await sampler.post('HeapProfiler.stopSampling');
    writeFileSync(args.heapprofile, JSON.stringify(profile));
  }
  // The young generation is made big enough that nothing is collected within a second's steps, so the growth is the garbage.
  let garbage = 0;
  for (let k = 0; k < 5; k++) {
    globalThis.gc();
    const before = process.memoryUsage().heapUsed;
    for (let i = 0; i < 60; i++) run.step();
    garbage += Math.max(0, process.memoryUsage().heapUsed - before) / 300;
  }
  process.stdout.write(JSON.stringify({ parts, total: Object.values(parts).reduce((a, b) => a + b, 0), garbage, fingerprint, took, seen }));
}

async function bundle(root, out) {
  const { build } = await import('esbuild');
  await build({
    entryPoints: [join(HERE, 'scripts/sim-bench/scenarios.ts')],
    outfile: out,
    bundle: true,
    format: 'esm',
    platform: 'node',
    target: 'es2022',
    logLevel: 'warning',
    // The scenarios are this checkout's; the engine and the game they run are `root`'s.
    plugins: [{
      name: 'other-checkout',
      setup(b) {
        b.onResolve({ filter: /^\.\.\/\.\.\/(src|examples)\// }, (a) => a.importer.includes('/sim-bench/')
          ? b.resolve('./' + a.path.slice(6), { resolveDir: root, kind: a.kind })
          : undefined);
      },
    }],
  });
}

const once = (bundled, root, i, extra = []) => {
  const r = spawnSync(process.execPath, [
    '--expose-gc', '--max-semi-space-size=128', '--min-semi-space-size=128',
    fileURLToPath(import.meta.url), `--run=${i}`, `--bundle=${bundled}`, `--root=${root}`, ...extra,
  ], { encoding: 'utf8', maxBuffer: 1 << 26 });
  if (r.status !== 0) throw new Error(r.stderr || `round ended with ${r.status ?? r.signal}`);
  return JSON.parse(r.stdout);
};

/** The better round of two, with the shorter time of each step: every round does the same, so the rest was the machine's. */
function better(a, b) {
  if (!a) return b;
  const took = a.took.map((t, i) => Math.min(t, b.took[i]));
  return { ...(b.total < a.total ? b : a), took };
}

/** How the steps differ, ms. */
function spread(took) {
  const s = took.slice().sort((a, b) => a - b), at = (p) => s[Math.min(s.length - 1, Math.floor(s.length * p))];
  return { median: at(0.5), p95: at(0.95), p99: at(0.99), longest: at(1) };
}

async function main() {
  const rounds = Math.max(1, Number(args.rounds ?? 2));
  const only = args.only?.split(',').filter(Boolean);
  const dir = mkdtempSync(join(tmpdir(), 'sim-bench-'));
  try {
    const now = join(dir, 'now.mjs');
    const then = join(dir, 'then.mjs');
    const other = args.against ? resolve(args.against) : null;
    await bundle(HERE, now);
    if (other) await bundle(other, then);
    const { SCENARIOS } = await import(pathToFileURL(now).href);
    console.log(`${cpus()[0]?.model ?? 'unknown processor'}, node ${process.version}; ms a 60 Hz step, best of ${rounds}`);
    const report = [];
    let differs = false;
    for (let i = 0; i < SCENARIOS.length; i++) {
      const s = SCENARIOS[i];
      if (only && !only.some((w) => s.name.includes(w))) continue;
      let a = null;
      let b = null;
      for (let k = 0; k < rounds; k++) {
        if (other) b = better(b, once(then, other, i));
        a = better(a, once(now, HERE, i));
      }
      if (args.profile) {
        mkdirSync(resolve(args.profile), { recursive: true });
        const file = join(resolve(args.profile), s.name.replaceAll(' ', '-'));
        once(now, HERE, i, [`--cpuprofile=${file}.cpuprofile`, `--heapprofile=${file}.heapprofile`]);
      }
      const same = !b || a.fingerprint === b.fingerprint;
      differs ||= !same;
      console.log(`\n${s.name}: ${s.what}`);
      const line = (label, x, y, digits, unit) => console.log(
        `  ${label.padEnd(10)} ${x.toFixed(digits).padStart(8)} ${unit}${y === undefined ? '' : `   was ${y.toFixed(digits).padStart(8)}   ${(100 * (x / y - 1)).toFixed(0).padStart(4)} %`}`,
      );
      for (const k of Object.keys(a.parts)) line(k, a.parts[k], b?.parts[k], 4, 'ms');
      if (Object.keys(a.parts).length > 1) line('all', a.total, b?.total, 4, 'ms');
      const { median, p95, p99, longest } = spread(a.took);
      console.log(`  ${'one step'.padEnd(10)} ${median.toFixed(2)} ms at the median, 95 % within ${p95.toFixed(2)}, 99 % within ${p99.toFixed(2)}, the longest ${longest.toFixed(2)}`);
      if (a.seen) console.log(`  ${'seen'.padEnd(10)} ${a.seen}`);
      line('garbage', a.garbage / 1024, b ? b.garbage / 1024 : undefined, 2, 'KB');
      console.log(`  ${'result'.padEnd(10)} ${a.fingerprint}${b ? (same ? '   the same, bit for bit' : `   DIFFERENT (was ${b.fingerprint})`) : ''}`);
      for (const x of [a, b]) if (x) (x.spread = spread(x.took), delete x.took);
      report.push({ name: s.name, now: a, before: b });
    }
    if (args.json) writeFileSync(resolve(args.json), JSON.stringify({ processor: cpus()[0]?.model, node: process.version, scenarios: report }, null, 2));
    if (differs) process.exitCode = 1;
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

await (args.run === undefined ? main() : runOne());
