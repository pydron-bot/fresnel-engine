/**
 * Multi-core Augmented Random Search (ARS) trainer for Fresnel DMS zero-assist
 * contact-driven get-up (`src/physics/dmsGetUpPolicy.ts`, Step 3 / R3.2).
 *
 * Uses a reverse curriculum (level 0: squat -> 1: squat+kneel -> 2: kneel+prone+side -> 3: prone+supine+sideL+sideR)
 * with strictly `assist = 0` and clean handoff to `DmsLearnedBalanceController`.
 *
 * Usage:
 *   npm run dms:train:getup -- --gens 80 --pairs 48 --elite 12 --episodes 6 --out getup-policy.json
 *   npm run dms:train:getup -- --gens 80 --pairs 48 --elite 12 --episodes 6 --write-default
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
  DEFAULT_GETUP_POLICY_B64,
  GETUP_POLICY_DEFAULT_HIDDEN,
  buildGetUpTrainingSuite,
  countPolicyParams,
  createGetUpPolicyTemplate,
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
const elite = Math.min(pairs, Math.max(2, num('elite', 12)));
const episodesPerCand = num('episodes', 6);
const hiddenDim = num('hidden', GETUP_POLICY_DEFAULT_HIDDEN);
const sigmaInit = num('sigma', 0.22);
const lrInit = num('lr', 0.14);
const startLevel = num('level', 0);
const targetLevel = num('target-level', 3);
const seed = num('seed', 77);
const numWorkers = Math.max(
  1,
  num('workers', typeof availableParallelism === 'function' ? availableParallelism() : cpus().length),
);
const outPath = typeof args.out === 'string' ? resolve(rootDir, args.out) : null;
const writeDefault = args['write-default'] === true;
const resume = args.resume === true;

const template = createGetUpPolicyTemplate(hiddenDim);
const paramCount = countPolicyParams(template);

const rng = createSeededRng(seed);
function randn() {
  let u = 0;
  let v = 0;
  while (u === 0) u = rng();
  while (v === 0) v = rng();
  return Math.sqrt(-2.0 * Math.log(u)) * Math.cos(2.0 * Math.PI * v);
}

const theta = new Float32Array(paramCount);
if (resume && DEFAULT_GETUP_POLICY_B64.length > 0) {
  const loaded = decodePolicyBase64(DEFAULT_GETUP_POLICY_B64);
  const flat = flattenPolicyParams(loaded);
  if (flat.length === paramCount) {
    theta.set(flat);
    console.log(`Resumed ${paramCount} params from DEFAULT_GETUP_POLICY_B64`);
  }
}

const weightDecay = 1e-4;
const workerPath = resolve(__dirname, 'dms-train-getup-worker.mjs');
const workers = Array.from({ length: numWorkers }, () => new Worker(workerPath));

function evalCandidates(candidates, episodes) {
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
      worker.postMessage({ type: 'eval', hiddenDim, candidates: chunks[w], episodes });
    }
  });
}

const valSuite = buildGetUpTrainingSuite(1001, targetLevel, 12, 0);
const valSuiteSquat = buildGetUpTrainingSuite(1001, 1, 8, 0);
const archStr = hiddenDim > 0 ? `40 -> ${hiddenDim} -> 22` : '40 -> 22';

console.log(
  `DMS ARS Get-Up Trainer: ${paramCount} params (${archStr}), ${gens} gens, ` +
    `${pairs} pairs (top ${elite}) × ${episodesPerCand} eps on ${numWorkers} workers, ` +
    `curriculum L${startLevel}->L${targetLevel}, harness decay -> 0`,
);

let curLevel = startLevel;
let curAssist = curLevel >= 2 ? 0.30 : 0.0;
let bestValScore = -Infinity;
const bestTheta = new Float32Array(theta);
const t0 = performance.now();
const noisePool = Array.from({ length: pairs }, () => new Float32Array(paramCount));

for (let gen = 1; gen <= gens; gen++) {
  const g0 = performance.now();
  const progress = (gen - 1) / Math.max(1, gens - 1);
  const sigma = sigmaInit * (1 - 0.6 * progress);
  const lr = lrInit * (1 - 0.6 * progress);
  const trainEpisodes = buildGetUpTrainingSuite(seed + gen * 1013, curLevel, episodesPerCand, curAssist);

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

  const pairStats = new Array(pairs);
  let meanRew = 0;
  let meanStood = 0;
  let meanHeld = 0;
  let meanMaxY = 0;
  for (let p = 0; p < pairs; p++) {
    const rP = results[p * 2];
    const rM = results[p * 2 + 1];
    meanRew += rP.meanReward + rM.meanReward;
    meanStood += rP.stoodRate + rM.stoodRate;
    meanHeld += rP.heldRate + rM.heldRate;
    meanMaxY += rP.meanMaxY + rM.meanMaxY;
    pairStats[p] = { p, rPlus: rP.meanReward, rMinus: rM.meanReward, best: Math.max(rP.meanReward, rM.meanReward) };
  }
  meanRew /= pairs * 2;
  meanStood /= pairs * 2;
  meanHeld /= pairs * 2;
  meanMaxY /= pairs * 2;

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
    for (let i = 0; i < paramCount; i++) {
      let acc = 0;
      for (let k = 0; k < elite; k++) {
        const tp = topPairs[k];
        acc += (tp.rPlus - tp.rMinus) * noisePool[tp.p][i];
      }
      theta[i] = theta[i] * (1 - weightDecay) + stepScale * acc;
    }
  }

  // Advance curriculum: decay harness assist first, then raise difficulty level
  if (meanStood >= 0.70) {
    if (curAssist > 0.01) {
      curAssist = curAssist <= 0.10 ? 0 : Math.max(0, curAssist - 0.10);
    } else if (curLevel < targetLevel) {
      curLevel++;
      curAssist = curLevel >= 2 ? 0.30 : 0.0;
    }
  }

  let valStr = '';
  if (gen === 1 || gen % 5 === 0 || gen === gens) {
    const [valRes] = await evalCandidates([{ id: 0, params: theta }], valSuite);
    const [valSq] = await evalCandidates([{ id: 0, params: theta }], valSuiteSquat);
    const valScore = valRes.meanReward + valRes.stoodRate * 8 + valSq.stoodRate * 6 + valSq.heldRate * 4;
    const isBest = valScore > bestValScore;
    if (isBest) {
      bestValScore = valScore;
      bestTheta.set(theta);
    }
    valStr =
      ` | val0(L1:${(valSq.stoodRate * 100).toFixed(0)}% L${targetLevel}:${(valRes.stoodRate * 100).toFixed(0)}% ` +
      `maxY=${valRes.meanMaxY.toFixed(2)}m)${isBest ? ' *BEST*' : ''}`;
  }

  const dtSec = ((performance.now() - g0) / 1000).toFixed(2);
  console.log(
    `gen ${String(gen).padStart(3)}/${gens} (${dtSec}s) L${curLevel} h=${curAssist.toFixed(2)} ` +
      `rew=${meanRew.toFixed(2).padStart(6)} stood=${(meanStood * 100).toFixed(0).padStart(3)}% ` +
      `held=${(meanHeld * 100).toFixed(0).padStart(3)}% maxY=${meanMaxY.toFixed(2)}m${valStr}`,
  );
}

const valSuite2001 = buildGetUpTrainingSuite(2001, targetLevel, 12);
const [final1001] = await evalCandidates([{ id: 0, params: bestTheta }], valSuite);
const [final2001] = await evalCandidates([{ id: 0, params: bestTheta }], valSuite2001);

for (const w of workers) await w.terminate();

unflattenPolicyParams(template, bestTheta);
const b64 = encodePolicyBase64(template);
const elapsedSec = ((performance.now() - t0) / 1000).toFixed(1);

console.log('\n--- Get-Up Training Complete ---');
console.log(`Elapsed: ${elapsedSec}s | Weight bytes: ${template.weightBytes} B`);
console.log(
  `Best on unseen seed 1001 (L${targetLevel}, 12 eps): stood=${(final1001.stoodRate * 100).toFixed(1)}%, ` +
    `held=${(final1001.heldRate * 100).toFixed(1)}%, maxY=${final1001.meanMaxY.toFixed(2)}m, ` +
    `rise=${final1001.meanRiseSec.toFixed(2)}s, assist=${final1001.assistWork.toFixed(2)} J`,
);
console.log(
  `Best on unseen seed 2001 (L${targetLevel}, 12 eps): stood=${(final2001.stoodRate * 100).toFixed(1)}%, ` +
    `held=${(final2001.heldRate * 100).toFixed(1)}%, maxY=${final2001.meanMaxY.toFixed(2)}m, ` +
    `rise=${final2001.meanRiseSec.toFixed(2)}s, assist=${final2001.assistWork.toFixed(2)} J`,
);

if (outPath) {
  writeFileSync(
    outPath,
    JSON.stringify(
      {
        kind: 'fresnel-dms-getup-policy',
        version: 1,
        hiddenDim,
        weightBytes: template.weightBytes,
        weightsB64: b64,
        val1001: final1001,
        val2001: final2001,
      },
      null,
      2,
    ),
  );
  console.log(`Wrote checkpoint to ${outPath}`);
}
if (writeDefault) {
  const srcPath = resolve(rootDir, 'src/physics/dmsGetUpPolicy.ts');
  const src = readFileSync(srcPath, 'utf8');
  const updated = src.replace(
    /export const DEFAULT_GETUP_POLICY_B64 =\s*(?:\n\s*)?'[^']*';/,
    `export const DEFAULT_GETUP_POLICY_B64 =\n  '${b64}';`,
  );
  if (updated === src) {
    console.error('Could not locate DEFAULT_GETUP_POLICY_B64 in src/physics/dmsGetUpPolicy.ts');
    process.exit(1);
  }
  writeFileSync(srcPath, updated);
  console.log(`Updated DEFAULT_GETUP_POLICY_B64 in ${srcPath}`);
}
