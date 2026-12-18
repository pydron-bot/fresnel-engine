/**
 * Worker thread for `scripts/dms-train.mjs` — evaluates candidate parameter vectors on
 * `ArticulatedHumanoid` (XPBD + R2 muscle model, `assist = 0`) using compiled `dist/`.
 */
import { parentPort } from 'node:worker_threads';
import {
  ArticulatedHumanoid,
  DmsLearnedBalanceController,
  createBalancePolicyTemplate,
  runBalanceEpisode,
  unflattenPolicyParams,
} from '../dist/kits/characters/index.js';

const rig = new ArticulatedHumanoid();
let policy = null;
let controller = null;

function ensurePolicy(hiddenDim) {
  const curHidden = policy ? (policy.layers.length > 1 ? policy.layers[0].outDim : 0) : -1;
  if (!policy || curHidden !== hiddenDim) {
    policy = createBalancePolicyTemplate(hiddenDim);
    controller = new DmsLearnedBalanceController(policy);
  }
}

parentPort.on('message', (msg) => {
  if (msg.type === 'eval') {
    const { hiddenDim, candidates, episodes } = msg;
    ensurePolicy(hiddenDim);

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

      for (let e = 0; e < episodes.length; e++) {
        const res = runBalanceEpisode(rig, controller, episodes[e]);
        rewardSum += res.reward;
        if (res.survived) survivedCount++;
        survivedSecSum += res.survivedSeconds;
        assistSum += res.assistWork;
        tiltSum += res.meanTiltRad;
        jitterSum += res.meanJitter;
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
      };
    }

    parentPort.postMessage({ type: 'results', results });
  }
});
