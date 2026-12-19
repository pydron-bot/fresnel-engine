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
  DEFAULT_WALK_USE_SCAFFOLD,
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

describe('dmsWalkPolicy v2', () => {
  it('decodes DEFAULT_WALK_POLICY_B64 to the 68 -> 24 -> 24 residual MLP', () => {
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
    expect(rawBytes).toBeLessThan(12288);
  });

  it('tracks CMU 02_01 strictly with zero external assist and outperforms zero-residual baseline', () => {
    const cycle = loadDefaultCycle();
    expect(cycle.targetSpeed).toBeGreaterThan(1.0);
    expect(cycle.targetSpeed).toBeLessThan(1.4);

    const rig = new ArticulatedHumanoid();
    const baselineCtrl = new DmsWalkPolicyController(cycle, createWalkPolicyTemplate(WALK_POLICY_DEFAULT_HIDDEN), {
      enabled: DEFAULT_WALK_USE_SCAFFOLD,
    });
    const trainedCtrl = new DmsWalkPolicyController(cycle, createDefaultWalkPolicy(), {
      enabled: DEFAULT_WALK_USE_SCAFFOLD,
    });

    const phases = [0.06, 0.19, 0.31, 0.44, 0.56, 0.69, 0.81, 0.94];
    let bDist = 0, bSurv = 0, bRew = 0;
    let tDist = 0, tSurv = 0, tRew = 0, tSat = 0;
    for (const p of phases) {
      const b = runWalkEpisode(rig, baselineCtrl, 10.0, p, FLAT);
      const t = runWalkEpisode(rig, trainedCtrl, 10.0, p, FLAT);
      expect(b.assistWork).toBe(0);
      expect(t.assistWork).toBe(0);
      bDist += b.distanceM; bSurv += b.survivedSec; bRew += b.reward;
      tDist += t.distanceM; tSurv += t.survivedSec; tRew += t.reward; tSat += t.satRate;
    }
    const n = phases.length;
    expect(tDist / n).toBeGreaterThan((bDist / n) * 2);
    expect(tSurv / n).toBeGreaterThan((bSurv / n) * 1.8);
    expect(tRew / n).toBeGreaterThan(bRew / n);
    expect(tDist / n).toBeGreaterThan(2.2);
    expect(tSat / n).toBeLessThan(0.2);
  });
});
