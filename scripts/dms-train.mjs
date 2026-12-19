/**
 * Multi-core Augmented Random Search (ARS, Mania et al. 2018) trainer for Fresnel DMS
 * `TinyMlpPolicy` skills at `assist = 0`.
 *
 * Usage (build `dist/` first via `npm run build`):
 *   npm run dms:train -- --gens 60 --pairs 48 --elite 16 --episodes 8 --max-impulse 40 --write-default
 *
 * Options:
 *   --gens N           Number of ARS generations (default: 80)
 *   --pairs N          Antithetic perturbation pairs per generation (default: 48 -> 96 candidates)
 *   --elite N          Top-k pairs kept per ARS update (default: 10)
 *   --episodes N       Episodes per candidate per generation (default: 6)
 *   --hidden N         Hidden layer width (0 = direct 36->18 tanh policy, default: 0)
 *   --sigma F          Perturbation std dev (default: 0.22)
 *   --lr F             ARS step size (default: 0.14)
 *   --max-impulse F    Target max push impulse in N·s (default: 40)
 *   --workers N        Worker threads (default: os.cpus().length)
 *   --seed S           Master PRNG seed (default: 42)
 *   --out FILE         Write JSON checkpoint with base64 policy weights
 *   --write-default    Update DEFAULT_BALANCE_POLICY_B64 in src/physics/dmsBalancePolicy.ts
 *   --bvh FILE         Optional BVH mocap reference clip for DeepMimic-style pose imitation reward
 *   --style-weight F   Imitation reward weight per second (default: 0.6 when --bvh is set)
 *   --bvh-facing-yaw F Facing yaw rotation (rad) applied to the BVH clip (default: 0)
 *   --allow-stale      Skip exiting when src/physics/*.ts is newer than dist/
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
if (!process.argv.includes('--allow-stale')) {
  const distMtime = statSync(distEntry).mtimeMs;
  const srcDir = resolve(rootDir, 'src/physics');
  for (const f of readdirSync(srcDir)) {
    if (f.endsWith('.ts') && statSync(resolve(srcDir, f)).mtimeMs > distMtime + 1000) {
      console.error(`dist/kits/characters/index.js is older than src/physics/${f} — run \`npm run build\` first (or pass --allow-stale).`);
      process.exit(1);
    }
  }
}

const {
  BALANCE_POLICY_DEFAULT_HIDDEN,
  DEFAULT_BALANCE_POLICY_B64,
  buildBalanceTrainingSuite,
  countPolicyParams,
  createBalancePolicyTemplate,
  createSeededRng,
  decodePolicyBase64,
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

const gens = num('gens', 80);
const pairs = num('pairs', 48);
const elite = Math.min(pairs, Math.max(2, num('elite', 10)));
const episodesPerCand = num('episodes', 6);
const hiddenDim = num('hidden', BALANCE_POLICY_DEFAULT_HIDDEN);
const sigmaInit = num('sigma', 0.22);
const lrInit = num('lr', 0.14);
const targetMaxImpulse = num('max-impulse', 40);
const seed = num('seed', 42);
const numWorkers = Math.max(
  1,
  num('workers', typeof availableParallelism === 'function' ? availableParallelism() : cpus().length),
);
const outPath = typeof args.out === 'string' ? resolve(rootDir, args.out) : null;
const writeDefault = args['write-default'] === true;
const resume = args.resume === true;
const startImpulse = num('start-impulse', 0);
const bvhPath = typeof args.bvh === 'string' ? resolve(rootDir, args.bvh) : null;
const styleWeight = num('style-weight', 0.6);
const bvhFacingYaw = num('bvh-facing-yaw', 0);
const imitation = bvhPath
  ? { bvhText: readFileSync(bvhPath, 'utf8'), weight: styleWeight, facingYaw: bvhFacingYaw }
  : undefined;

const template = createBalancePolicyTemplate(hiddenDim);
const paramCount = countPolicyParams(template);

const rng = createSeededRng(seed);
function randn() {
  let u = 0;
  let v = 0;
  while (u === 0) u = rng();
  while (v === 0) v = rng();
  return Math.sqrt(-2.0 * Math.log(u)) * Math.cos(2.0 * Math.PI * v);
}

// Start from zero or warm-start from DEFAULT_BALANCE_POLICY_B64 when --resume is set
const theta = new Float32Array(paramCount);
if (resume && DEFAULT_BALANCE_POLICY_B64.length > 0) {
  const loaded = decodePolicyBase64(DEFAULT_BALANCE_POLICY_B64);
  const flat = flattenPolicyParams(loaded);
  if (flat.length === paramCount) {
    theta.set(flat);
    console.log(`Resumed ${paramCount} params from DEFAULT_BALANCE_POLICY_B64`);
  }
}
const weightDecay = 1e-4;

const workerPath = resolve(__dirname, 'dms-train-worker.mjs');
const workers = Array.from({ length: numWorkers }, () => new Worker(workerPath));

function evalCandidates(candidates, episodes) {
  return new Promise((resolveAll, rejectAll) => {
    const active = Math.min(workers.length, candidates.length);
    const chunks = Array.from({ length: active }, () => []);
    for (let i = 0; i < candidates.length; i++) {
      chunks[i % active].push(candidates[i]);
    }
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
      worker.postMessage({ type: 'eval', hiddenDim, candidates: chunks[w], episodes, imitation });
    }
  });
}

const valSuite = buildBalanceTrainingSuite(1001, 16, targetMaxImpulse);
const archStr = hiddenDim > 0 ? `36 -> ${hiddenDim} -> 18` : '36 -> 18';

console.log(
  `DMS ARS Trainer: ${paramCount} params (${archStr}), ${gens} gens, ` +
    `${pairs} pairs (top ${elite}) × ${episodesPerCand} eps on ${numWorkers} workers, ` +
    `target maxImpulse=${targetMaxImpulse} N·s, assist=0` +
    (bvhPath ? `, bvh=${bvhPath} (w=${styleWeight})` : ''),
);

// Start curriculum at startImpulse (default 0 N·s), then ramp up as survival >= 75%
let curMaxImpulse = Math.min(targetMaxImpulse, startImpulse);
let bestValScore = -Infinity;
const bestTheta = new Float32Array(theta);
const t0 = performance.now();

const noisePool = Array.from({ length: pairs }, () => new Float32Array(paramCount));

for (let gen = 1; gen <= gens; gen++) {
  const g0 = performance.now();
  const progress = (gen - 1) / Math.max(1, gens - 1);
  const sigma = sigmaInit * (1 - 0.65 * progress);
  const lr = lrInit * (1 - 0.65 * progress);
  const trainEpisodes = buildBalanceTrainingSuite(seed + gen * 1009, episodesPerCand, curMaxImpulse);

  const candidates = new Array(pairs * 2);
  for (let p = 0; p < pairs; p++) {
    const eps = noisePool[p];
    for (let i = 0; i < paramCount; i++) eps[i] = randn();

    const plus = new Float32Array(paramCount);
    const minus = new Float32Array(paramCount);
    for (let i = 0; i < paramCount; i++) {
      plus[i] = theta[i] + sigma * eps[i];
      minus[i] = theta[i] - sigma * eps[i];
    }
    candidates[p * 2] = { id: p * 2, params: plus };
    candidates[p * 2 + 1] = { id: p * 2 + 1, params: minus };
  }

  const results = await evalCandidates(candidates, trainEpisodes);

  // ARS V2-t: sort pairs by max(r+, r-) descending and keep top `elite`
  const pairStats = new Array(pairs);
  let meanRew = 0;
  let meanSurv = 0;
  let maxRew = -Infinity;
  for (let p = 0; p < pairs; p++) {
    const rPlus = results[p * 2].meanReward;
    const rMinus = results[p * 2 + 1].meanReward;
    meanRew += rPlus + rMinus;
    meanSurv += results[p * 2].survivalRate + results[p * 2 + 1].survivalRate;
    if (rPlus > maxRew) maxRew = rPlus;
    if (rMinus > maxRew) maxRew = rMinus;
    pairStats[p] = { p, rPlus, rMinus, best: Math.max(rPlus, rMinus) };
  }
  meanRew /= pairs * 2;
  meanSurv /= pairs * 2;

  pairStats.sort((a, b) => b.best - a.best);
  const topPairs = pairStats.slice(0, elite);

  // Compute std of the 2*elite rewards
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
    for (let i = 0; i < paramCount; i++) {
      let acc = 0;
      for (let k = 0; k < elite; k++) {
        const tp = topPairs[k];
        acc += (tp.rPlus - tp.rMinus) * noisePool[tp.p][i];
      }
      theta[i] = theta[i] * (1 - weightDecay) + stepScale * acc;
    }
  }

  // Curriculum ramp
  if (meanSurv >= 0.75 && curMaxImpulse < targetMaxImpulse) {
    curMaxImpulse = Math.min(targetMaxImpulse, curMaxImpulse === 0 ? 12 : curMaxImpulse + 6);
  }

  let valStr = '';
  if (gen === 1 || gen % 5 === 0 || gen === gens) {
    const [valRes] = await evalCandidates([{ id: 0, params: theta }], valSuite);
    const valScore = valRes.meanReward + valRes.survivalRate * 5;
    const isBest = valScore > bestValScore;
    if (isBest) {
      bestValScore = valScore;
      bestTheta.set(theta);
    }
    valStr =
      ` | val(1001, ${targetMaxImpulse}N·s): surv=${(valRes.survivalRate * 100).toFixed(0)}% ` +
      `rew=${valRes.meanReward.toFixed(2)} tilt=${((valRes.meanTiltRad * 180) / Math.PI).toFixed(1)}° ` +
      (valRes.meanStyleRms !== undefined ? `styleRms=${valRes.meanStyleRms.toFixed(2)}rad ` : '') +
      `assist=${valRes.assistWork.toFixed(1)}J${isBest ? ' *BEST*' : ''}`;
  }

  const dtSec = ((performance.now() - g0) / 1000).toFixed(2);
  console.log(
    `gen ${String(gen).padStart(3)}/${gens} (${dtSec}s) imp≤${curMaxImpulse.toFixed(0).padStart(2)} ` +
      `meanRew=${meanRew.toFixed(2).padStart(6)} maxRew=${maxRew.toFixed(2).padStart(6)} ` +
      `surv=${(meanSurv * 100).toFixed(0).padStart(3)}%${valStr}`,
  );
}

const valSuite2001 = buildBalanceTrainingSuite(2001, 16, targetMaxImpulse);
const [final1001] = await evalCandidates([{ id: 0, params: bestTheta }], valSuite);
const [final2001] = await evalCandidates([{ id: 0, params: bestTheta }], valSuite2001);

for (const w of workers) await w.terminate();

unflattenPolicyParams(template, bestTheta);
const b64 = encodePolicyBase64(template);
const elapsedSec = ((performance.now() - t0) / 1000).toFixed(1);

console.log('\n--- Training Complete ---');
console.log(`Elapsed: ${elapsedSec}s | Weight bytes: ${template.weightBytes} B (${b64.length} b64 chars)`);
console.log(
  `Best on unseen seed 1001 (16 eps, ≤${targetMaxImpulse} N·s): ` +
    `surv=${(final1001.survivalRate * 100).toFixed(1)}%, rew=${final1001.meanReward.toFixed(2)}, ` +
    `tilt=${((final1001.meanTiltRad * 180) / Math.PI).toFixed(1)}°, assist=${final1001.assistWork.toFixed(2)} J`,
);
console.log(
  `Best on unseen seed 2001 (16 eps, ≤${targetMaxImpulse} N·s): ` +
    `surv=${(final2001.survivalRate * 100).toFixed(1)}%, rew=${final2001.meanReward.toFixed(2)}, ` +
    `tilt=${((final2001.meanTiltRad * 180) / Math.PI).toFixed(1)}°, assist=${final2001.assistWork.toFixed(2)} J`,
);

if (outPath) {
  const payload = {
    createdAt: new Date().toISOString(),
    params: paramCount,
    weightBytes: template.weightBytes,
    hiddenDim,
    targetMaxImpulse,
    val1001: final1001,
    val2001: final2001,
    policyBase64: b64,
  };
  writeFileSync(outPath, JSON.stringify(payload, null, 2) + '\n');
  console.log(`Wrote checkpoint to ${outPath}`);
}

if (writeDefault) {
  const srcPath = resolve(rootDir, 'src/physics/dmsBalancePolicy.ts');
  const src = readFileSync(srcPath, 'utf8');
  const updated = src.replace(
    /export const DEFAULT_BALANCE_POLICY_B64 =\s*(?:\n\s*)?'[^']*';/,
    `export const DEFAULT_BALANCE_POLICY_B64 =\n  '${b64}';`,
  );
  if (updated === src) {
    console.error('Could not locate DEFAULT_BALANCE_POLICY_B64 in src/physics/dmsBalancePolicy.ts');
    process.exit(1);
  }
  writeFileSync(srcPath, updated);
  console.log(`Updated DEFAULT_BALANCE_POLICY_B64 in ${srcPath}`);
}
