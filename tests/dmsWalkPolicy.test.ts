import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { ArticulatedHumanoid } from '../src/physics/articulatedBody';
import { parseBvhClip } from '../src/physics/bvhRetarget';
import {
  bakeWalkReferenceCycle,
  createDefaultWalkPolicy,
  createWalkPolicyTemplate,
  DEFAULT_WALK_POLICY_B64,
  DEFAULT_WALK_REF,
  DmsWalkPolicyController,
  runWalkEpisode,
  WALK_POLICY_ACT_DIM,
  WALK_POLICY_DEFAULT_HIDDEN,
  WALK_POLICY_OBS_DIM,
} from '../src/physics/dmsWalkPolicy';

const rootDir = resolve(__dirname, '..');
const FLAT = { heightAt: () => 0 };

function loadDefaultCycle() {
  const text = readFileSync(resolve(rootDir, DEFAULT_WALK_REF.file), 'utf8');
  const clip = parseBvhClip(text, { facingYaw: 0, restHipsY: new ArticulatedHumanoid().dims.hipY });
  return bakeWalkReferenceCycle(clip, DEFAULT_WALK_REF.startSec, DEFAULT_WALK_REF.endSec);
}

describe('dmsWalkPolicy', () => {
  it('decodes DEFAULT_WALK_POLICY_B64 to the 40 -> 24 -> 18 residual MLP', () => {
    expect(DEFAULT_WALK_POLICY_B64.length).toBeGreaterThan(0);
    const policy = createDefaultWalkPolicy();
    expect(policy.obsDim).toBe(WALK_POLICY_OBS_DIM);
    expect(policy.actionDim).toBe(WALK_POLICY_ACT_DIM);
    expect(policy.layers.length).toBe(2);
    expect(policy.layers[0].outDim).toBe(WALK_POLICY_DEFAULT_HIDDEN);
    expect(policy.layers[1].inDim).toBe(WALK_POLICY_DEFAULT_HIDDEN);
    expect(policy.layers[0].activation).toBe('tanh');
    expect(policy.layers[1].activation).toBe('tanh');
    const rawBytes = Buffer.from(DEFAULT_WALK_POLICY_B64, 'base64').byteLength;
    expect(rawBytes).toBeLessThan(8192);
  });

  it('tracks CMU 02_01 strictly with zero external assist and outperforms pure BVH playback', () => {
    const cycle = loadDefaultCycle();
    expect(cycle.targetSpeed).toBeGreaterThan(1.0);
    expect(cycle.targetSpeed).toBeLessThan(1.4);

    const rig = new ArticulatedHumanoid();
    const baselineCtrl = new DmsWalkPolicyController(cycle, createWalkPolicyTemplate(WALK_POLICY_DEFAULT_HIDDEN));
    const baseline = runWalkEpisode(rig, baselineCtrl, 6.0, 0, FLAT);

    const trainedCtrl = new DmsWalkPolicyController(cycle, createDefaultWalkPolicy());
    const trained = runWalkEpisode(rig, trainedCtrl, 6.0, 0, FLAT);

    expect(baseline.assistWork).toBe(0);
    expect(trained.assistWork).toBe(0);
    expect(trained.distanceM).toBeGreaterThan(baseline.distanceM * 2);
    expect(trained.survivedSec).toBeGreaterThan(baseline.survivedSec * 2);
    expect(trained.reward).toBeGreaterThan(baseline.reward);
    expect(trained.distanceM).toBeGreaterThan(2.0);
    expect(trained.meanSpeedMps).toBeGreaterThan(0.9);
  });

  it('walks forward with zero assist from unseen starting stride phases', () => {
    const cycle = loadDefaultCycle();
    const rig = new ArticulatedHumanoid();
    const ctrl = new DmsWalkPolicyController(cycle, createDefaultWalkPolicy());
    const phases = [0.1, 0.35, 0.6, 0.85];
    let distSum = 0;
    let survSum = 0;
    for (const p of phases) {
      const res = runWalkEpisode(rig, ctrl, 6.0, p, FLAT);
      expect(res.assistWork).toBe(0);
      distSum += res.distanceM;
      survSum += res.survivedSec;
    }
    expect(distSum / phases.length).toBeGreaterThan(0.8);
    expect(survSum / phases.length).toBeGreaterThan(0.9);
  });
});
