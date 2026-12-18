/**
 * Worker thread for `scripts/dms-optimize.mjs` — evaluates candidate tunable vectors
 * against `runDmsBatch` (and optionally `runDmsRealism`) using compiled `dist/`.
 */
import { parentPort } from 'node:worker_threads';
import {
  runDmsBatch,
  runDmsRealism,
} from '../dist/kits/characters/index.js';

parentPort.on('message', (msg) => {
  if (msg.type === 'eval') {
    const { candidates, scenarios, runs, seed, useRealism, minAssist, baseTune } = msg;
    const results = new Array(candidates.length);

    for (let c = 0; c < candidates.length; c++) {
      const { id, tune } = candidates[c];
      const mergedTune = { ...baseTune, ...tune };

      let successSum = 0;
      let timeoutSum = 0;
      let jitterSum = 0;
      let assistSum = 0;
      let timeoutCount = 0;

      for (let s = 0; s < scenarios.length; s++) {
        const res = runDmsBatch({
          scenario: scenarios[s],
          runs,
          seed,
          tune: mergedTune,
        });
        const sum = res.summary;
        successSum += sum.successRate;
        jitterSum += sum.endJitterMean;
        assistSum += sum.assistWorkMean;
        if (sum.getUpTimeoutRate !== null) {
          timeoutSum += sum.getUpTimeoutRate;
          timeoutCount++;
        }
      }

      const nScen = Math.max(1, scenarios.length);
      const meanSuccess = successSum / nScen;
      const meanTimeout = timeoutCount > 0 ? timeoutSum / timeoutCount : 0;
      const meanJitter = jitterSum / nScen;
      const meanAssist = assistSum / nScen;

      let realismScore = 0;
      if (useRealism) {
        const rep = runDmsRealism({ runs, seed, tune: mergedTune });
        realismScore = rep.score;
      }

      // Composite objective: maximize pass rate (and realism score when enabled),
      // while penalizing get-up timeouts, end jitter, and optionally external assist work.
      const score =
        meanSuccess * 100 -
        meanTimeout * 30 -
        meanJitter * 4 +
        (useRealism ? realismScore * 50 : 0) -
        (minAssist ? meanAssist * 0.05 : 0);

      results[c] = {
        id,
        score,
        meanSuccess,
        meanTimeout,
        meanJitter,
        meanAssist,
        realismScore: useRealism ? realismScore : undefined,
      };
    }

    parentPort.postMessage({ type: 'results', results });
  }
});
