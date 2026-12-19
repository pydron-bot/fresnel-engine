import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { parentPort, workerData } from 'node:worker_threads';

const { distEntry, bvhPath, startSec, endSec, hiddenDim } = workerData;
const {
  ArticulatedHumanoid,
  DmsWalkPolicyController,
  bakeWalkReferenceCycle,
  createWalkPolicyTemplate,
  parseBvhClip,
  runWalkEpisode,
  unflattenPolicyParams,
} = await import(distEntry);

const clip = parseBvhClip(readFileSync(resolve(bvhPath), 'utf8'));
const cycle = bakeWalkReferenceCycle(clip, startSec, endSec, 33);
const rig = new ArticulatedHumanoid();
const policy = createWalkPolicyTemplate(hiddenDim);
const ctrl = new DmsWalkPolicyController(cycle, policy);

parentPort.on('message', (msg) => {
  if (msg.type === 'eval') {
    const results = [];
    for (const c of msg.candidates) {
      unflattenPolicyParams(policy, c.params);
      let rew = 0, sec = 0, dist = 0, spd = 0, rms = 0, assist = 0;
      const phases = msg.phases;
      for (let i = 0; i < phases.length; i++) {
        const r = runWalkEpisode(rig, ctrl, msg.maxSec, phases[i], { heightAt: () => 0 });
        rew += r.reward;
        sec += r.survivedSec;
        dist += r.distanceM;
        spd += r.meanSpeedMps;
        rms += r.meanPoseRmsRad;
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
        assistWork: assist / n,
      });
    }
    parentPort.postMessage({ type: 'results', results });
  }
});
