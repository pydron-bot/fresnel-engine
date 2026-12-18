/**
 * Worker thread for `scripts/dms-train.mjs` — evaluates candidate parameter vectors on
 * `ArticulatedHumanoid` (XPBD + R2 muscle model, `assist = 0`) using compiled `dist/`.
 */
import { parentPort } from 'node:worker_threads';
import {
  ArticulatedHumanoid,
  DmsLearnedBalanceController,
  createBalancePolicyTemplate,
  parseBvhClip,
  runBalanceEpisode,
  unflattenPolicyParams,
} from '../dist/kits/characters/index.js';

const rig = new ArticulatedHumanoid();
let policy = null;
let controller = null;
let cachedBvhText = null;
let cachedBvhYaw = 0;
let cachedBvhClip = null;

function ensurePolicy(hiddenDim) {
  const curHidden = policy ? (policy.layers.length > 1 ? policy.layers[0].outDim : 0) : -1;
  if (!policy || curHidden !== hiddenDim) {
    policy = createBalancePolicyTemplate(hiddenDim);
    controller = new DmsLearnedBalanceController(policy);
  }
}

function ensureImitation(imitationMsg) {
  if (!imitationMsg || !imitationMsg.bvhText) return undefined;
  const yaw = imitationMsg.facingYaw ?? 0;
  if (cachedBvhText !== imitationMsg.bvhText || cachedBvhYaw !== yaw) {
    cachedBvhText = imitationMsg.bvhText;
    cachedBvhYaw = yaw;
    cachedBvhClip = parseBvhClip(imitationMsg.bvhText, { facingYaw: yaw });
  }
  return {
    clip: cachedBvhClip,
    weight: imitationMsg.weight ?? 0.6,
    sharpness: imitationMsg.sharpness ?? 2.0,
    loop: true,
  };
}

parentPort.on('message', (msg) => {
  if (msg.type === 'eval') {
    const { hiddenDim, candidates, episodes, imitation } = msg;
    ensurePolicy(hiddenDim);
    const imitCfg = ensureImitation(imitation);

    const results = new Array(candidates.length);
    for (let c = 0; c < candidates.length; c++) {
      const { id, params } = candidates[c];
      unflattenPolicyParams(policy, params);

      let rewardSum = 0;
      let survivedCount = 0;
      let survivedSecSum = 0;
      let assistSum = 0;
      let tiltSum = 0;
      let jitterSum = 0;
      let styleRmsSum = 0;

      for (let e = 0; e < episodes.length; e++) {
        const res = runBalanceEpisode(rig, controller, episodes[e], imitCfg);
        rewardSum += res.reward;
        if (res.survived) survivedCount++;
        survivedSecSum += res.survivedSeconds;
        assistSum += res.assistWork;
        tiltSum += res.meanTiltRad;
        jitterSum += res.meanJitter;
        if (res.meanStyleRms !== undefined) styleRmsSum += res.meanStyleRms;
      }

      const n = Math.max(1, episodes.length);
      results[c] = {
        id,
        meanReward: rewardSum / n,
        survivalRate: survivedCount / n,
        meanSurvivedSec: survivedSecSum / n,
        assistWork: assistSum / n,
        meanTiltRad: tiltSum / n,
        meanJitter: jitterSum / n,
        meanStyleRms: imitCfg ? styleRmsSum / n : undefined,
      };
    }

    parentPort.postMessage({ type: 'results', results });
  }
});
