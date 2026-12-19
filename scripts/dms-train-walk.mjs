/**
 * Multi-core ARS trainer v2 for the zero-assist DeepMimic-style residual neural walk policy
 * (`src/physics/dmsWalkPolicy.ts`, `68 -> hidden -> 24` tanh MLP, strictly `assist = 0.00 J`).
 *
 * Upgrades over v1:
 *  - Random Start Initialization (RSI): fresh random stride phases every generation (no overfitting to 4 fixed phases)
 *  - Online running observation normalization (saved natively inside `TinyMlpPolicy.obsMean` / `obsInvStd`)
 *  - Optional horizon curriculum (`--curriculum`, e.g. 2.5s -> 4.5s -> maxSec)
 *  - Toggleable capture-point balance scaffold (`--scaffold` / `--no-scaffold`)
 *  - Warm-start checkpoint resume (`--resume checkpoint.json`)
 *
 * Usage:
 *   npm run dms:train:walk -- --gens 80 --pairs 36 --elite 10 --max-sec 8 --curriculum --scaffold --write-default
 *   npm run dms:train:walk -- --gens 80 --pairs 36 --elite 10 --max-sec 6 --no-scaffold --out pure-walk.json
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
  DEFAULT_WALK_USE_SCAFFOLD,
  WALK_POLICY_DEFAULT_HIDDEN,
  WALK_POLICY_OBS_DIM,
  countPolicyParams,
  createSeededRng,
  createWalkPolicyTemplate,
  decodePolicyBase64,
  encodePolicyBase64,
  flattenPolicyParams,
  setWalkPolicyObsNorm,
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

const gens = num('gens', 80);
const pairs = num('pairs', 32);
const elite = Math.min(pairs, Math.max(2, num('elite', 10)));
const hiddenDim = num('hidden', WALK_POLICY_DEFAULT_HIDDEN);
const sigmaInit = num('sigma', 0.05);
const lrInit = num('lr', 0.045);
const weightDecay = num('decay', 0.004);
const useObsNorm = args['obs-norm'] === true;
const maxSec = num('max-sec', 8.0);
const phasesPerCand = Math.max(2, num('phases', 4));
const seed = num('seed', 123);
const bvhPath = resolve(rootDir, typeof args.bvh === 'string' ? args.bvh : DEFAULT_WALK_REF.file);
const startSec = num('start-sec', DEFAULT_WALK_REF.startSec);
const endSec = num('end-sec', DEFAULT_WALK_REF.endSec);
const useScaffold = args['no-scaffold'] === true ? false : args.scaffold === true ? true : DEFAULT_WALK_USE_SCAFFOLD;
const useCurriculum = args.curriculum !== false && args['no-curriculum'] !== true;
const numWorkers = Math.max(1, num('workers', typeof availableParallelism === 'function' ? availableParallelism() : cpus().length));
const outPath = typeof args.out === 'string' ? resolve(rootDir, args.out) : null;
const resumePath = typeof args.resume === 'string' ? resolve(rootDir, args.resume) : null;
const writeDefault = args['write-default'] === true;

const template = createWalkPolicyTemplate(hiddenDim);
const paramCount = countPolicyParams(template);
let theta = new Float32Array(paramCount);
const obsMean = new Float32Array(WALK_POLICY_OBS_DIM);
const obsStd = new Float32Array(WALK_POLICY_OBS_DIM).fill(1);
const obsRunSum = new Float64Array(WALK_POLICY_OBS_DIM);
const obsRunSqSum = new Float64Array(WALK_POLICY_OBS_DIM);
let obsRunCount = 0;

const rng = createSeededRng(seed);
const randn = () => {
  let u = 0, v = 0;
  while (u === 0) u = rng();
  while (v === 0) v = rng();
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
};

if (resumePath && existsSync(resumePath)) {
  const ckpt = JSON.parse(readFileSync(resumePath, 'utf8'));
  const loaded = decodePolicyBase64(ckpt.weightsB64);
  if (loaded.obsDim === template.obsDim && loaded.actionDim === template.actionDim) {
    theta = flattenPolicyParams(loaded);
    for (let i = 0; i < WALK_POLICY_OBS_DIM; i++) {
      obsMean[i] = loaded.obsMean[i];
      obsStd[i] = 1 / Math.max(1e-4, loaded.obsInvStd[i]);
    }
    console.log(`Resumed checkpoint from ${resumePath} (${theta.length} params)`);
  } else {
    console.warn(`Resume checkpoint dims mismatch (${loaded.obsDim}->${loaded.actionDim} vs ${template.obsDim}->${template.actionDim}); starting fresh.`);
  }
} else if (hiddenDim > 0) {
  const w0End = hiddenDim * template.obsDim;
  for (let i = 0; i < w0End; i++) theta[i] = randn() * 0.1;
  // Output layer starts near zero so generation 0 closely tracks BVH (+ optional scaffold)
  const outStart = w0End + hiddenDim;
  for (let i = outStart; i < paramCount; i++) theta[i] = randn() * 0.015;
}

const workerPath = resolve(__dirname, 'dms-train-walk-worker.mjs');
const workers = Array.from(
  { length: numWorkers },
  () => new Worker(workerPath, { workerData: { distEntry, bvhPath, startSec, endSec, hiddenDim, useScaffold } }),
);

function evalCandidates(candidates, phases, sec, collectObs = false) {
  return new Promise((resolveAll, rejectAll) => {
    const active = Math.min(workers.length, candidates.length);
    const chunks = Array.from({ length: active }, () => []);
    for (let i = 0; i < candidates.length; i++) chunks[i % active].push(candidates[i]);
    const allResults = [];
    const obsStatsList = [];
    let pending = active;
    for (let w = 0; w < active; w++) {
      const worker = workers[w];
      const onMsg = (msg) => {
        if (msg.type === 'results') {
          worker.off('message', onMsg);
          worker.off('error', onErr);
          for (const r of msg.results) allResults.push(r);
          if (msg.obsStats) obsStatsList.push(msg.obsStats);
          if (--pending === 0) {
            allResults.sort((a, b) => a.id - b.id);
            resolveAll({ results: allResults, obsStatsList });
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
        phases,
        maxSec: sec,
        collectObs,
        obsMean: Array.from(obsMean),
        obsStd: Array.from(obsStd),
      });
    }
  });
}

function updateObsNorm(obsStatsList) {
  for (const st of obsStatsList) {
    if (!st || st.count <= 0) continue;
    obsRunCount += st.count;
    for (let i = 0; i < WALK_POLICY_OBS_DIM; i++) {
      obsRunSum[i] += st.sum[i];
      obsRunSqSum[i] += st.sqSum[i];
    }
  }
  if (obsRunCount < 30) return;
  for (let i = 0; i < WALK_POLICY_OBS_DIM; i++) {
    const mean = obsRunSum[i] / obsRunCount;
    const varr = Math.max(0, obsRunSqSum[i] / obsRunCount - mean * mean);
    obsMean[i] = mean;
    obsStd[i] = Math.max(0.1, Math.sqrt(varr));
  }
}

console.log(
  `Training DeepMimic walk MLP v2 (${WALK_POLICY_OBS_DIM} -> ${hiddenDim} -> ${template.actionDim}, ${paramCount} params, ${template.weightBytes} B) ` +
    `| scaffold=${useScaffold} curriculum=${useCurriculum} rsi=${phasesPerCand} on ${numWorkers} cores | gens=${gens} pairs=${pairs} elite=${elite} maxSec=${maxSec}s`,
);
const t0 = performance.now();
const evalPhases = [0.0, 0.125, 0.25, 0.375, 0.5, 0.625, 0.75, 0.875];
const zeroParams = new Float32Array(paramCount);

// Baseline (zero residual, with/without scaffold)
const { results: [baseRes], obsStatsList: baseObs } = await evalCandidates([{ id: 0, params: zeroParams }], evalPhases, maxSec, useObsNorm);
if (useObsNorm) updateObsNorm(baseObs);
console.log(
  `Baseline (zero residual, scaffold=${useScaffold}, obsNorm=${useObsNorm}): rew=${baseRes.reward.toFixed(3)} | survived=${baseRes.survivedSec.toFixed(2)}s/${maxSec}s | ` +
    `dist=${baseRes.distanceM.toFixed(2)}m | speed=${baseRes.meanSpeedMps.toFixed(2)} m/s | ` +
    `rms=${(baseRes.meanPoseRmsRad * 180 / Math.PI).toFixed(1)}° | maxX=${baseRes.maxAbsX.toFixed(2)}m | sat=${(baseRes.satRate * 100).toFixed(1)}% | assist=${baseRes.assistWork.toFixed(2)} J`,
);

let bestReward = baseRes.reward;
let bestTheta = new Float32Array(theta);
let bestObsMean = new Float32Array(obsMean);
let bestObsStd = new Float32Array(obsStd);

for (let g = 1; g <= gens; g++) {
  const frac = (g - 1) / Math.max(1, gens - 1);
  const sigma = sigmaInit * (1 - 0.5 * frac);
  const lr = lrInit * (1 - 0.45 * frac);
  const curMaxSec = useCurriculum
    ? (frac < 0.3 ? Math.min(maxSec, 3.0) : frac < 0.65 ? Math.min(maxSec, 5.5) : maxSec)
    : maxSec;

  // Randomized Start Initialization (RSI): fresh random phases per generation (stratified across [0..1))
  const trainPhases = [];
  for (let i = 0; i < phasesPerCand; i++) {
    trainPhases.push((i + rng()) / phasesPerCand);
  }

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
  const { results } = await evalCandidates(cands, trainPhases, curMaxSec, false);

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
  const decayMul = 1 - weightDecay;
  for (let i = 0; i < paramCount; i++) theta[i] = theta[i] * decayMul + step * grad[i];

  // Evaluate on full 8-phase stratified suite at full horizon every 5 gens (or fast 4-phase in between)
  const fullCheck = g === 1 || g % 5 === 0 || g === gens;
  const checkPhases = fullCheck ? evalPhases : trainPhases;
  const checkSec = fullCheck ? maxSec : curMaxSec;
  const { results: [cur] } = await evalCandidates([{ id: 0, params: theta }], checkPhases, checkSec, false);
  if (fullCheck && cur.reward > bestReward) {
    bestReward = cur.reward;
    bestTheta = new Float32Array(theta);
    bestObsMean = new Float32Array(obsMean);
    bestObsStd = new Float32Array(obsStd);
  }
  if (fullCheck) {
    console.log(
      `gen ${String(g).padStart(3)}/${gens} | rew=${cur.reward.toFixed(3)} (best ${bestReward.toFixed(3)}) | ` +
        `survived=${cur.survivedSec.toFixed(2)}s/${maxSec}s | dist=${cur.distanceM.toFixed(2)}m | ` +
        `speed=${cur.meanSpeedMps.toFixed(2)} m/s | rms=${(cur.meanPoseRmsRad * 180 / Math.PI).toFixed(1)}° | ` +
        `maxX=${cur.maxAbsX.toFixed(2)}m | sat=${(cur.satRate * 100).toFixed(1)}% | assist=${cur.assistWork.toFixed(2)} J`,
    );
  }
}

// Final unseen evaluation across 8 shifted phases (10 s horizon)
const unseenPhases = [0.06, 0.19, 0.31, 0.44, 0.56, 0.69, 0.81, 0.94];
unflattenPolicyParams(template, bestTheta);
setWalkPolicyObsNorm(template, bestObsMean, bestObsStd);
const prevMean = Float32Array.from(obsMean);
const prevStd = Float32Array.from(obsStd);
obsMean.set(bestObsMean);
obsStd.set(bestObsStd);
const { results: [finalRes] } = await evalCandidates([{ id: 0, params: bestTheta }], unseenPhases, 10.0, false);
obsMean.set(prevMean);
obsStd.set(prevStd);
for (const w of workers) await w.terminate();

const b64 = encodePolicyBase64(template);
const elapsed = ((performance.now() - t0) / 1000).toFixed(1);
console.log(`\n--- Walk Training Complete in ${elapsed}s (${template.weightBytes} B, scaffold=${useScaffold}) ---`);
console.log(
  `Unseen phases (10.0s horizon, 8 phases): survived=${finalRes.survivedSec.toFixed(2)}s/10.0s | ` +
    `dist=${finalRes.distanceM.toFixed(2)}m | speed=${finalRes.meanSpeedMps.toFixed(2)} m/s | ` +
    `poseRMS=${(finalRes.meanPoseRmsRad * 180 / Math.PI).toFixed(1)}° | maxX=${finalRes.maxAbsX.toFixed(2)}m | ` +
    `sat=${(finalRes.satRate * 100).toFixed(1)}% | assist=${finalRes.assistWork.toFixed(2)} J`,
);

if (outPath) {
  writeFileSync(
    outPath,
    JSON.stringify({
      kind: 'fresnel-dms-walk-policy',
      version: 2,
      obsDim: template.obsDim,
      actionDim: template.actionDim,
      hiddenDim,
      useScaffold,
      weightBytes: template.weightBytes,
      weightsB64: b64,
      final: finalRes,
    }, null, 2),
  );
  console.log(`Wrote checkpoint to ${outPath}`);
}
if (writeDefault) {
  const srcPath = resolve(rootDir, 'src/physics/dmsWalkPolicy.ts');
  const src = readFileSync(srcPath, 'utf8');
  let updated = src.replace(
    /export const DEFAULT_WALK_POLICY_B64 =\s*(?:\n\s*)?'[^']*';/,
    `export const DEFAULT_WALK_POLICY_B64 =\n  '${b64}';`,
  );
  updated = updated.replace(
    /export const DEFAULT_WALK_USE_SCAFFOLD = (?:true|false);/,
    `export const DEFAULT_WALK_USE_SCAFFOLD = ${useScaffold};`,
  );
  updated = updated.replace(
    /export const WALK_POLICY_DEFAULT_HIDDEN = \d+;/,
    `export const WALK_POLICY_DEFAULT_HIDDEN = ${hiddenDim};`,
  );
  if (updated === src) {
    console.error('Could not locate DEFAULT_WALK_POLICY_B64 in src/physics/dmsWalkPolicy.ts');
    process.exit(1);
  }
  writeFileSync(srcPath, updated);
  console.log(`Updated DEFAULT_WALK_POLICY_B64 (scaffold=${useScaffold}, hidden=${hiddenDim}) in ${srcPath}`);
}
