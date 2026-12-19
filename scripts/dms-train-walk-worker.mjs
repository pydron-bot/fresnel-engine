import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { parentPort, workerData } from 'node:worker_threads';

const { distEntry, bvhPath, startSec, endSec, hiddenDim, useScaffold } = workerData;
const {
  ArticulatedHumanoid,
  DmsWalkPolicyController,
  bakeWalkReferenceCycle,
  createWalkPolicyTemplate,
  parseBvhClip,
  runWalkEpisode,
  setWalkPolicyObsNorm,
  unflattenPolicyParams,
} = await import(distEntry);

const rig = new ArticulatedHumanoid();
const clip = parseBvhClip(readFileSync(resolve(bvhPath), 'utf8'), { facingYaw: 0, restHipsY: rig.dims.hipY });
const cycle = bakeWalkReferenceCycle(clip, startSec, endSec, 33);
const policy = createWalkPolicyTemplate(hiddenDim);
const ctrl = new DmsWalkPolicyController(cycle, policy, { enabled: !!useScaffold });

const obsDim = policy.obsDim;
const obsSum = new Float64Array(obsDim);
const obsSqSum = new Float64Array(obsDim);
let obsCount = 0;

parentPort.on('message', (msg) => {
  if (msg.type === 'eval') {
    if (msg.obsMean && msg.obsStd) {
      setWalkPolicyObsNorm(policy, Float32Array.from(msg.obsMean), Float32Array.from(msg.obsStd));
    }
    const collectObs = !!msg.collectObs;
    if (collectObs) {
      obsSum.fill(0);
      obsSqSum.fill(0);
      obsCount = 0;
    }
    const onObs = collectObs
      ? (obs) => {
          for (let k = 0; k < obsDim; k++) {
            const v = obs[k];
            obsSum[k] += v;
            obsSqSum[k] += v * v;
          }
          obsCount++;
        }
      : undefined;

    const results = [];
    for (const c of msg.candidates) {
      unflattenPolicyParams(policy, c.params);
      let rew = 0, sec = 0, dist = 0, spd = 0, rms = 0, lat = 0, sat = 0, assist = 0;
      const phases = msg.phases;
      for (let i = 0; i < phases.length; i++) {
        const r = runWalkEpisode(rig, ctrl, msg.maxSec, phases[i], { heightAt: () => 0 }, onObs);
        rew += r.reward;
        sec += r.survivedSec;
        dist += r.distanceM;
        spd += r.meanSpeedMps;
        rms += r.meanPoseRmsRad;
        lat += r.maxAbsX;
        sat += r.satRate;
        assist += r.assistWork;
      }
      const n = phases.length;
      results.push({
        id: c.id,
        reward: rew / n,
        survivedSec: sec / n,
        distanceM: dist / n,
        meanSpeedMps: spd / n,
        meanPoseRmsRad: rms / n,
        maxAbsX: lat / n,
        satRate: sat / n,
        assistWork: assist / n,
      });
    }
    parentPort.postMessage({
      type: 'results',
      results,
      obsStats: collectObs ? { sum: Array.from(obsSum), sqSum: Array.from(obsSqSum), count: obsCount } : null,
    });
  }
});
