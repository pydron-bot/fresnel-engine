import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import {
  applyDmsPreset,
  ARTICULATED_BODY,
  ArticulatedHumanoid,
  buildHumanoidRig,
  DMS_PRESETS,
  DmsHybridTracker,
  DmsLearnedTracker,
  DmsSupervisor,
  humanoidDims,
} from '../src/kits/characters/index';

describe('DMS Behavior Preset Library (23 GTA-style presets)', () => {
  it('executes every preset in DMS_PRESETS cleanly over 30 frames with zero NaNs', () => {
    const rig = new ArticulatedHumanoid();
    const dms = new DmsSupervisor(rig);
    const hybrid = new DmsHybridTracker();
    const learned = new DmsLearnedTracker();
    const animRig = buildHumanoidRig(humanoidDims());
    const env = { heightAt: () => 0 };

    expect(DMS_PRESETS.length).toBeGreaterThanOrEqual(20);

    for (const def of DMS_PRESETS) {
      const res = applyDmsPreset(def.id, {
        rig,
        dms,
        env,
        hybrid,
        learned,
        origin: new THREE.Vector3(0, 0, 0),
        grabEdge: new THREE.Vector3(1.5, 2.0, 0),
        vaultAnchor: new THREE.Vector3(0, 0.92, 0.8),
      });
      expect(res.preset.id).toBe(def.id);
      let pushFrames = res.pushFrames;

      for (let f = 0; f < 30; f++) {
        if (pushFrames > 0) {
          rig.applyImpulseAtBody(ARTICULATED_BODY.CHEST, res.pushImpulse);
          pushFrames--;
        }
        if (res.engine === 'dms') dms.step(1 / 60, env);
        else if (res.engine === 'hybrid') hybrid.step(rig, 1 / 60, (f % 60) / 60, animRig.bones, env);
        else if (res.engine === 'learned') learned.step(rig, 1 / 60, env);
        else rig.step(1 / 60, env);
      }

      for (let b = 0; b < ARTICULATED_BODY.COUNT; b++) {
        const p = rig.bodies[b].pos;
        expect(Number.isFinite(p.x) && Number.isFinite(p.y) && Number.isFinite(p.z)).toBe(true);
      }
    }
  });
});
