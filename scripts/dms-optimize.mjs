/**
 * Multi-core black-box procedural auto-tuner (`npm run dms:optimize`) for Fresnel DMS
 * `DmsSupervisor.tunables` (Step 5 / R7).
 *
 * Uses Augmented Random Search (ARS) in normalized [0..1] tunable space across all CPU cores
 * to optimize any subset of the 200+ named tunables (`teeter`, `fallOverWall`, `smartFall`,
 * `balance`, `getUp`, `condition`, `anticipation`, or custom `--keys`) against `runDmsBatch` stability and `runDmsRealism`.
 *
 * Usage (build `dist/` first via `npm run build`):
 *   npm run dms:optimize -- --group teeter --scenarios ledge --runs 12 --gens 20 --out tuned-teeter.json
 *   npm run dms:optimize -- --groups balance,getUp --scenarios shove,ledge --realism --runs 8 --gens 25
 *   npm run dms:optimize -- --keys teeter.leanAmount,teeter.edgeMargin --scenarios ledge --runs 12 --gens 15
 *
 * Options:
 *   --group NAME       Tunable prefix group (e.g. teeter, fallOverWallConfig, balance, getUp, shot, sense)
 *   --groups g1,g2,... Comma-separated tunable prefix groups (overrides --group)
 *   --keys k1,k2,...   Explicit comma-separated tunable keys (overrides --group / --groups)
 *   --allow-stale      Skip the warning when src/physics/*.ts is newer than dist/
 *   --scenarios s1,s2  Batch scenarios to optimize against (default: shove,ledge)
 *   --realism          Include `runDmsRealism` score in the objective
 *   --min-assist       Penalize external assist work (J) in the objective
 *   --runs N           Runs per scenario per candidate (default: 8)
 *   --gens N           Number of ARS generations (default: 20)
 *   --pairs N          Antithetic perturbation pairs per generation (default: 12 -> 24 candidates)
 *   --elite N          Top-k pairs kept per update (default: 4)
 *   --sigma F          Normalized search radius in [0..1] space (default: 0.12)
 *   --lr F             ARS step size in [0..1] space (default: 0.08)
 *   --seed S           Master PRNG seed (default: 1)
 *   --workers N        Worker threads (default: os.cpus().length)
 *   --tune FILE        Optional starting tunable JSON file
 *   --out FILE         Write winning tunable overrides to JSON (compatible with `dms:batch --tune`)
 */
import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { availableParallelism, cpus } from 'node:os';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Worker } from 'node:worker_threads';

const __dirname = dirname(fileURLToPath(import.meta.url));
const rootDir = resolve(__dirname, '..');
const distEntry = resolve(rootDir, 'dist/kits/characters/index.js');

if (!existsSync(distEntry)) {
  console.error('Missing dist/kits/characters/index.js — run `npm run build` first.');
  process.exit(1);
}

function checkDistFreshness(allowStale) {
  const distMtime = statSync(distEntry).mtimeMs;
  const srcDir = resolve(rootDir, 'src/physics');
  let newest = 0;
  let newestFile = '';
  for (const f of readdirSync(srcDir)) {
    if (!f.endsWith('.ts')) continue;
    const m = statSync(resolve(srcDir, f)).mtimeMs;
    if (m > newest) {
      newest = m;
      newestFile = f;
    }
  }
  if (newest > distMtime + 1000) {
    const msg = `dist/kits/characters/index.js is older than src/physics/${newestFile} — run \`npm run build\` first (or pass --allow-stale).`;
    if (allowStale) console.warn(`WARN: ${msg}`);
    else {
      console.error(msg);
      process.exit(1);
    }
  }
}

const {
  ArticulatedHumanoid,
  DmsSupervisor,
  createSeededRng,
} = await import(distEntry);

function parseArgs(argv) {
  const out = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (!a.startsWith('--')) continue;
    const eq = a.indexOf('=');
    const [k, inline] = eq > 0 ? [a.slice(2, eq), a.slice(eq + 1)] : [a.slice(2), undefined];
    const next = argv[i + 1];
    out[k] = inline ?? (next !== undefined && !next.startsWith('--') ? (i++, next) : true);
  }
  return out;
}

const args = parseArgs(process.argv.slice(2));
const KNOWN_FLAGS = new Set([
  'group', 'groups', 'keys', 'scenarios', 'realism', 'min-assist', 'runs', 'gens', 'pairs', 'elite',
  'sigma', 'lr', 'seed', 'workers', 'tune', 'out', 'allow-stale',
]);
for (const k of Object.keys(args)) {
  if (!KNOWN_FLAGS.has(k)) {
    console.error(`Unknown flag --${k}. Valid flags: ${[...KNOWN_FLAGS].map((f) => `--${f}`).join(', ')}`);
    process.exit(1);
  }
}
checkDistFreshness(args['allow-stale'] === true);
const num = (k, d) => (args[k] !== undefined ? Number(args[k]) : d);
const str = (k) => (typeof args[k] === 'string' ? args[k] : undefined);

const gens = num('gens', 20);
const pairs = num('pairs', 12);
const elite = Math.min(pairs, Math.max(2, num('elite', 4)));
const runs = num('runs', 8);
const sigmaInit = num('sigma', 0.12);
const lrInit = num('lr', 0.08);
const seed = num('seed', 1);
const useRealism = args.realism === true;
const minAssist = args['min-assist'] === true;
const numWorkers = Math.max(
  1,
  num('workers', typeof availableParallelism === 'function' ? availableParallelism() : cpus().length),
);
const scenarios = (str('scenarios') ?? 'shove,ledge').split(',').filter(Boolean);
const outPath = str('out') ? resolve(rootDir, str('out')) : null;

// Inspect all registered tunables from a fresh supervisor
const probeDms = new DmsSupervisor(new ArticulatedHumanoid());
const allKeys = probeDms.tunables.keys();

const baseTune = {};
if (str('tune')) {
  const raw = JSON.parse(readFileSync(resolve(rootDir, str('tune')), 'utf8'));
  const map = raw.tunables && typeof raw.tunables === 'object' ? raw.tunables : raw;
  for (const [k, v] of Object.entries(map)) if (typeof v === 'number') baseTune[k] = v;
}

let targetKeys;
if (str('keys')) {
  targetKeys = str('keys').split(',').map((s) => s.trim()).filter(Boolean);
} else if (str('groups')) {
  const prefixes = str('groups').split(',').map((s) => s.trim()).filter(Boolean);
  targetKeys = allKeys.filter((k) => prefixes.some((g) => k === g || k.startsWith(`${g}.`)));
} else {
  const group = str('group') ?? 'teeter';
  targetKeys = allKeys.filter((k) => k === group || k.startsWith(`${group}.`));
}

// Filter to valid keys with non-degenerate [min, max] ranges
const dims = [];
for (const key of targetKeys) {
  if (!allKeys.includes(key)) {
    console.warn(`Ignoring unknown tunable key: ${key}`);
    continue;
  }
  const sp = probeDms.tunables.spec(key);
  if (!Number.isFinite(sp.min) || !Number.isFinite(sp.max) || sp.max <= sp.min) continue;
  const initVal = baseTune[key] ?? probeDms.tunables.get(key);
  dims.push({ key, min: sp.min, max: sp.max, def: probeDms.tunables.get(key), initVal });
}

if (dims.length === 0) {
  console.error(
    `No valid tunable keys matched. Available prefixes: ` +
      [...new Set(allKeys.map((k) => k.split('.')[0]))].join(', '),
  );
  process.exit(1);
}

const clamp01 = (x) => (x < 0 ? 0 : x > 1 ? 1 : x);
const theta = new Float64Array(dims.length);
for (let i = 0; i < dims.length; i++) {
  theta[i] = clamp01((dims[i].initVal - dims[i].min) / (dims[i].max - dims[i].min));
}

function vecToTune(vec) {
  const out = {};
  for (let i = 0; i < dims.length; i++) {
    const d = dims[i];
    const v = d.min + clamp01(vec[i]) * (d.max - d.min);
    out[d.key] = Number(v.toFixed(5));
  }
  return out;
}

const rng = createSeededRng(seed);
function randn() {
  let u = 0;
  let v = 0;
  while (u === 0) u = rng();
  while (v === 0) v = rng();
  return Math.sqrt(-2.0 * Math.log(u)) * Math.cos(2.0 * Math.PI * v);
}

const workerPath = resolve(__dirname, 'dms-optimize-worker.mjs');
const workers = Array.from({ length: numWorkers }, () => new Worker(workerPath));

function evalCandidates(candidates, evalSeed, evalRuns = runs) {
  return new Promise((resolveAll, rejectAll) => {
    const active = Math.min(workers.length, candidates.length);
    const chunks = Array.from({ length: active }, () => []);
    for (let i = 0; i < candidates.length; i++) chunks[i % active].push(candidates[i]);

    const allResults = [];
    let pending = active;
    for (let w = 0; w < active; w++) {
      const worker = workers[w];
      const onMsg = (msg) => {
        if (msg.type === 'results') {
          worker.off('message', onMsg);
          worker.off('error', onErr);
          for (const r of msg.results) allResults.push(r);
          pending--;
          if (pending === 0) {
            allResults.sort((a, b) => a.id - b.id);
            resolveAll(allResults);
          }
        }
      };
      const onErr = (err) => {
        worker.off('message', onMsg);
        worker.off('error', onErr);
        rejectAll(err);
      };
      worker.on('message', onMsg);
      worker.on('error', onErr);
      worker.postMessage({
        type: 'eval',
        candidates: chunks[w],
        scenarios,
        runs: evalRuns,
        seed: evalSeed,
        useRealism,
        minAssist,
        baseTune,
      });
    }
  });
}

console.log(
  `DMS Auto-Tuner: ${dims.length} tunables (${dims.map((d) => d.key).join(', ')}), ` +
    `${gens} gens, ${pairs} pairs (top ${elite}), scenarios=[${scenarios.join(',')}], ` +
    `runs=${runs}, realism=${useRealism}, minAssist=${minAssist} on ${numWorkers} workers`,
);

const t0 = performance.now();
const [baselineRes] = await evalCandidates([{ id: 0, tune: vecToTune(theta) }], seed, runs);
let bestScore = baselineRes.score;
const bestTheta = new Float64Array(theta);

console.log(
  `baseline: score=${baselineRes.score.toFixed(2)} pass=${(baselineRes.meanSuccess * 100).toFixed(1)}% ` +
    `jitter=${baselineRes.meanJitter.toFixed(2)} assist=${baselineRes.meanAssist.toFixed(0)}J` +
    (baselineRes.realismScore !== undefined ? ` realism=${(baselineRes.realismScore * 100).toFixed(0)}%` : ''),
);

const noisePool = Array.from({ length: pairs }, () => new Float64Array(dims.length));

for (let gen = 1; gen <= gens; gen++) {
  const g0 = performance.now();
  const progress = (gen - 1) / Math.max(1, gens - 1);
  const sigma = sigmaInit * (1 - 0.65 * progress);
  const lr = lrInit * (1 - 0.65 * progress);
  const genSeed = seed + gen * 101;

  const candidates = new Array(pairs * 2);
  for (let p = 0; p < pairs; p++) {
    const eps = noisePool[p];
    for (let i = 0; i < dims.length; i++) eps[i] = randn();

    const plus = new Float64Array(dims.length);
    const minus = new Float64Array(dims.length);
    for (let i = 0; i < dims.length; i++) {
      plus[i] = clamp01(theta[i] + sigma * eps[i]);
      minus[i] = clamp01(theta[i] - sigma * eps[i]);
    }
    candidates[p * 2] = { id: p * 2, tune: vecToTune(plus) };
    candidates[p * 2 + 1] = { id: p * 2 + 1, tune: vecToTune(minus) };
  }

  const results = await evalCandidates(candidates, genSeed, runs);

  const pairStats = new Array(pairs);
  let meanScore = 0;
  let maxScore = -Infinity;
  for (let p = 0; p < pairs; p++) {
    const rPlus = results[p * 2].score;
    const rMinus = results[p * 2 + 1].score;
    meanScore += rPlus + rMinus;
    if (rPlus > maxScore) maxScore = rPlus;
    if (rMinus > maxScore) maxScore = rMinus;
    pairStats[p] = { p, rPlus, rMinus, best: Math.max(rPlus, rMinus) };
  }
  meanScore /= pairs * 2;

  pairStats.sort((a, b) => b.best - a.best);
  const topPairs = pairStats.slice(0, elite);

  let topMean = 0;
  for (const tp of topPairs) topMean += tp.rPlus + tp.rMinus;
  topMean /= elite * 2;
  let topVar = 0;
  for (const tp of topPairs) {
    const d1 = tp.rPlus - topMean;
    const d2 = tp.rMinus - topMean;
    topVar += d1 * d1 + d2 * d2;
  }
  const stdR = Math.sqrt(topVar / (elite * 2));

  if (stdR > 1e-6) {
    const stepScale = lr / (elite * stdR);
    for (let i = 0; i < dims.length; i++) {
      let acc = 0;
      for (let k = 0; k < elite; k++) {
        const tp = topPairs[k];
        acc += (tp.rPlus - tp.rMinus) * noisePool[tp.p][i];
      }
      theta[i] = clamp01(theta[i] + stepScale * acc);
    }
  }

  // Evaluate updated theta on the fixed validation seed
  const [curRes] = await evalCandidates([{ id: 0, tune: vecToTune(theta) }], seed, runs);
  const isBest = curRes.score > bestScore;
  if (isBest) {
    bestScore = curRes.score;
    bestTheta.set(theta);
  }

  const dtSec = ((performance.now() - g0) / 1000).toFixed(2);
  console.log(
    `gen ${String(gen).padStart(2)}/${gens} (${dtSec}s) mean=${meanScore.toFixed(1)} max=${maxScore.toFixed(1)} | ` +
      `eval: score=${curRes.score.toFixed(2)} pass=${(curRes.meanSuccess * 100).toFixed(1)}% ` +
      `jitter=${curRes.meanJitter.toFixed(2)} assist=${curRes.meanAssist.toFixed(0)}J` +
      (curRes.realismScore !== undefined ? ` realism=${(curRes.realismScore * 100).toFixed(0)}%` : '') +
      (isBest ? ' *BEST*' : ''),
  );
}

// Validate winner vs baseline on unseen seed 1001
const bestTune = vecToTune(bestTheta);
const [valBase, valBest] = await evalCandidates(
  [
    { id: 0, tune: vecToTune(new Float64Array(dims.map((d) => clamp01((d.initVal - d.min) / (d.max - d.min))))) },
    { id: 1, tune: bestTune },
  ],
  1001,
  Math.max(runs, 12),
);

for (const w of workers) await w.terminate();

const totalSec = ((performance.now() - t0) / 1000).toFixed(1);
console.log(`\nDone in ${totalSec}s.`);
console.log(
  `Unseen seed 1001 (${Math.max(runs, 12)} runs): ` +
    `baseline pass=${(valBase.meanSuccess * 100).toFixed(1)}% score=${valBase.score.toFixed(2)} -> ` +
    `best pass=${(valBest.meanSuccess * 100).toFixed(1)}% score=${valBest.score.toFixed(2)}`,
);
console.log('\nBest tunables:');
console.log(JSON.stringify(bestTune, null, 2));

if (outPath) {
  writeFileSync(
    outPath,
    `${JSON.stringify({ kind: 'fresnel-dms-tune', version: 1, tunables: { ...baseTune, ...bestTune } }, null, 2)}\n`,
  );
  console.log(`\nWrote tuned overrides to ${outPath}`);
}
