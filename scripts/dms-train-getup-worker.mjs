/**
 * Worker thread for `scripts/dms-train-getup.mjs` — evaluates zero-assist get-up candidates
 * on the 21-body `ArticulatedHumanoid` with handoff to `DmsLearnedBalanceController`.
 */
import { parentPort } from 'node:worker_threads';
import {
  ArticulatedHumanoid,
  DmsLearnedBalanceController,
  DmsLearnedGetUpController,
  createGetUpPolicyTemplate,
  runGetUpEpisode,
  unflattenPolicyParams,
} from '../dist/kits/characters/index.js';

const rig = new ArticulatedHumanoid();
const balanceCtrl = new DmsLearnedBalanceController();
let policy = null;
let getUpCtrl = null;

function ensurePolicy(hiddenDim) {
  const curHidden = policy ? (policy.layers.length > 1 ? policy.layers[0].outDim : 0) : -1;
  if (!policy || curHidden !== hiddenDim) {
    policy = createGetUpPolicyTemplate(hiddenDim);
    getUpCtrl = new DmsLearnedGetUpController(policy);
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
      let stoodCount = 0;
      let heldCount = 0;
      let maxYSum = 0;
      let riseSum = 0;
      let assistSum = 0;

      for (let e = 0; e < episodes.length; e++) {
        const res = runGetUpEpisode(rig, getUpCtrl, balanceCtrl, episodes[e]);
        rewardSum += res.reward;
        if (res.stoodUp) stoodCount++;
        if (res.heldBalance) heldCount++;
        maxYSum += res.maxPelvisY;
        riseSum += res.riseSeconds;
        assistSum += res.assistWork;
      }

      const n = Math.max(1, episodes.length);
      results[c] = {
        id,
        meanReward: rewardSum / n,
        stoodRate: stoodCount / n,
        heldRate: heldCount / n,
        meanMaxY: maxYSum / n,
        meanRiseSec: riseSum / n,
        assistWork: assistSum / n,
      };
    }

    parentPort.postMessage({ type: 'results', results });
  }
});
