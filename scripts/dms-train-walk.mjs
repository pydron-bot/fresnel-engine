/**
 * Multi-core ARS trainer for the zero-assist DeepMimic-style residual neural walk policy
 * (`src/physics/dmsWalkPolicy.ts`, `40 -> 24 -> 18` hidden-layer MLP, `assist = 0`).
 *
 * Usage:
 *   node scripts/dms-train-walk.mjs --gens 60 --pairs 24 --elite 8 --max-sec 5 --write-default
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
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

const {
  DEFAULT_WALK_REF,
  WALK_POLICY_DEFAULT_HIDDEN,
  countPolicyParams,
  createSeededRng,
  createWalkPolicyTemplate,
  encodePolicyBase64,
  flattenPolicyParams,
  unflattenPolicyParams,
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
const num = (k, d) => (args[k] !== undefined ? Number(args[k]) : d);

const gens = num('gens', 60);
const pairs = num('pairs', 24);
const elite = Math.min(pairs, Math.max(2, num('elite', 8)));
const hiddenDim = num('hidden', WALK_POLICY_DEFAULT_HIDDEN);
const sigmaInit = num('sigma', 0.14);
const lrInit = num('lr', 0.1);
const maxSec = num('max-sec', 5.0);
const seed = num('seed', 123);
const bvhPath = resolve(rootDir, typeof args.bvh === 'string' ? args.bvh : DEFAULT_WALK_REF.file);
const startSec = num('start-sec', DEFAULT_WALK_REF.startSec);
const endSec = num('end-sec', DEFAULT_WALK_REF.endSec);
const numWorkers = Math.max(1, num('workers', typeof availableParallelism === 'function' ? availableParallelism() : cpus().length));
const outPath = typeof args.out === 'string' ? resolve(rootDir, args.out) : null;
const writeDefault = args['write-default'] === true;

const template = createWalkPolicyTemplate(hiddenDim);
const paramCount = countPolicyParams(template);
const theta = new Float32Array(paramCount);
const rng = createSeededRng(seed);
const randn = () => {
  let u = 0, v = 0;
  while (u === 0) u = rng();
  while (v === 0) v = rng();
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
};

// Small random initialization for hidden layer (breaks symmetry while keeping initial residual ≈ 0)
const init = flattenPolicyParams(template);
if (hiddenDim > 0) {
  const w0End = hiddenDim * template.obsDim;
  for (let i = 0; i < w0End; i++) theta[i] = randn() * 0.12;
  // Output layer starts near zero so generation 0 closely tracks the BVH clip!
  const outStart = w0End + hiddenDim;
  for (let i = outStart; i < init.length; i++) theta[i] = randn() * 0.02;
}

const workerPath = resolve(__dirname, 'dms-train-walk-worker.mjs');
const workers = Array.from(
  { length: numWorkers },
  () => new Worker(workerPath, { workerData: { distEntry, bvhPath, startSec, endSec, hiddenDim } }),
);

function evalCandidates(candidates, phases, sec) {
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
          if (--pending === 0) {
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
      worker.postMessage({ type: 'eval', candidates: chunks[w], phases, maxSec: sec });
    }
  });
}

console.log(
  `Training DeepMimic residual walk MLP (40 -> ${hiddenDim} -> 18, ${paramCount} params, ${template.weightBytes} B) ` +
    `on ${numWorkers} cores | gens=${gens} pairs=${pairs} elite=${elite} maxSec=${maxSec}s`,
);
const t0 = performance.now();
let bestReward = -Infinity;
let bestTheta = new Float32Array(theta);
const trainPhases = [0.0, 0.25, 0.5, 0.75];

// Baseline (zero residual, pure BVH tracking)
const [baseRes] = await evalCandidates([{ id: 0, params: new Float32Array(paramCount) }], trainPhases, maxSec);
console.log(
  `Baseline (pure BVH, no NN): rew=${baseRes.reward.toFixed(3)} | survived=${baseRes.survivedSec.toFixed(2)}s/${maxSec}s | ` +
    `dist=${baseRes.distanceM.toFixed(2)}m | speed=${baseRes.meanSpeedMps.toFixed(2)} m/s | ` +
    `poseRMS=${(baseRes.meanPoseRmsRad * 180 / Math.PI).toFixed(1)}° | assist=${baseRes.assistWork.toFixed(2)} J`,
);

for (let g = 1; g <= gens; g++) {
  const frac = (g - 1) / Math.max(1, gens - 1);
  const sigma = sigmaInit * (1 - 0.55 * frac);
  const lr = lrInit * (1 - 0.5 * frac);
  const deltas = [];
  const cands = [];
  for (let p = 0; p < pairs; p++) {
    const d = new Float32Array(paramCount);
    const plus = new Float32Array(paramCount);
    const minus = new Float32Array(paramCount);
    for (let i = 0; i < paramCount; i++) {
      const z = randn();
      d[i] = z;
      plus[i] = theta[i] + sigma * z;
      minus[i] = theta[i] - sigma * z;
    }
    deltas.push(d);
    cands.push({ id: p * 2, params: plus }, { id: p * 2 + 1, params: minus });
  }
  const results = await evalCandidates(cands, trainPhases, maxSec);
  const pairScores = [];
  let sumR = 0, sumSq = 0;
  for (let p = 0; p < pairs; p++) {
    const rp = results[p * 2].reward;
    const rm = results[p * 2 + 1].reward;
    sumR += rp + rm;
    sumSq += rp * rp + rm * rm;
    pairScores.push({ p, rp, rm, best: Math.max(rp, rm) });
  }
  const meanR = sumR / (pairs * 2);
  const stdR = Math.max(1e-4, Math.sqrt(Math.max(0, sumSq / (pairs * 2) - meanR * meanR)));
  pairScores.sort((a, b) => b.best - a.best);

  const grad = new Float32Array(paramCount);
  for (let e = 0; e < elite; e++) {
    const { p, rp, rm } = pairScores[e];
    const diff = rp - rm;
    const d = deltas[p];
    for (let i = 0; i < paramCount; i++) grad[i] += diff * d[i];
  }
  const step = lr / (elite * stdR);
  for (let i = 0; i < paramCount; i++) theta[i] = theta[i] * (1 - 1e-4) + step * grad[i];

  const [cur] = await evalCandidates([{ id: 0, params: theta }], trainPhases, maxSec);
  if (cur.reward > bestReward) {
    bestReward = cur.reward;
    bestTheta = new Float32Array(theta);
  }
  if (g === 1 || g % 5 === 0 || g === gens) {
    console.log(
      `gen ${String(g).padStart(3)}/${gens} | rew=${cur.reward.toFixed(3)} (best ${bestReward.toFixed(3)}) | ` +
        `survived=${cur.survivedSec.toFixed(2)}s/${maxSec}s | dist=${cur.distanceM.toFixed(2)}m | ` +
        `speed=${cur.meanSpeedMps.toFixed(2)} m/s | rms=${(cur.meanPoseRmsRad * 180 / Math.PI).toFixed(1)}° | ` +
        `assist=${cur.assistWork.toFixed(2)} J`,
    );
  }
}

// Evaluate on longer horizon & unseen start phases
const evalPhases = [0.1, 0.35, 0.6, 0.85];
const [finalRes] = await evalCandidates([{ id: 0, params: bestTheta }], evalPhases, 8.0);
for (const w of workers) await w.terminate();

unflattenPolicyParams(template, bestTheta);
const b64 = encodePolicyBase64(template);
const elapsed = ((performance.now() - t0) / 1000).toFixed(1);
console.log(`\n--- Walk Training Complete in ${elapsed}s (${template.weightBytes} B) ---`);
console.log(
  `Unseen phases (8.0s horizon): survived=${finalRes.survivedSec.toFixed(2)}s/8.0s | ` +
    `dist=${finalRes.distanceM.toFixed(2)}m | speed=${finalRes.meanSpeedMps.toFixed(2)} m/s | ` +
    `poseRMS=${(finalRes.meanPoseRmsRad * 180 / Math.PI).toFixed(1)}° | assist=${finalRes.assistWork.toFixed(2)} J`,
);

if (outPath) {
  writeFileSync(
    outPath,
    JSON.stringify({ kind: 'fresnel-dms-walk-policy', version: 1, hiddenDim, weightBytes: template.weightBytes, weightsB64: b64, final: finalRes }, null, 2),
  );
  console.log(`Wrote checkpoint to ${outPath}`);
}
if (writeDefault) {
  const srcPath = resolve(rootDir, 'src/physics/dmsWalkPolicy.ts');
  const src = readFileSync(srcPath, 'utf8');
  const updated = src.replace(
    /export const DEFAULT_WALK_POLICY_B64 =\s*(?:\n\s*)?'[^']*';/,
    `export const DEFAULT_WALK_POLICY_B64 =\n  '${b64}';`,
  );
  if (updated === src) {
    console.error('Could not locate DEFAULT_WALK_POLICY_B64 in src/physics/dmsWalkPolicy.ts');
    process.exit(1);
  }
  writeFileSync(srcPath, updated);
  console.log(`Updated DEFAULT_WALK_POLICY_B64 in ${srcPath}`);
}
