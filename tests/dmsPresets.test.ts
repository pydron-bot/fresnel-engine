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

describe('DMS Behavior Preset Library', () => {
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

  it('stops prior DMS behaviors on non-dms presets, uses ground height for vault/fallOverWall, and routes bodyRelax through DMS', () => {
    const rig = new ArticulatedHumanoid();
    const dms = new DmsSupervisor(rig);
    const learned = new DmsLearnedTracker();
    const env = { heightAt: () => 0 };

    // Activate a DMS preset first, then switch to a non-dms preset (rollDownStairs)
    applyDmsPreset('onFire', { rig, dms, env, learned });
    expect(dms.getTelemetry().activeBehaviors.length).toBeGreaterThan(0);
    applyDmsPreset('rollDownStairs', { rig, dms, env, learned });
    expect(dms.getTelemetry().activeBehaviors.length).toBe(0);

    // vault and fallOverWall spawn at ground height at vaultAnchor even if hero origin is on a 2.6 m platform
    applyDmsPreset('vault', {
      rig,
      dms,
      env,
      learned,
      origin: new THREE.Vector3(-4, 2.6, -4),
      vaultAnchor: new THREE.Vector3(1.8, 0.92, 1.4),
    });
    expect(rig.bodies[ARTICULATED_BODY.PELVIS].pos.y).toBeLessThan(1.5);

    applyDmsPreset('fallOverWall', {
      rig,
      dms,
      env,
      learned,
      origin: new THREE.Vector3(-4, 2.6, -4),
      vaultAnchor: new THREE.Vector3(1.8, 0.92, 1.4),
    });
    expect(rig.bodies[ARTICULATED_BODY.PELVIS].pos.y).toBeLessThan(1.5);

    // bodyRelax runs through DmsSupervisor
    const relaxRes = applyDmsPreset('bodyRelax', { rig, dms, env, learned });
    expect(relaxRes.engine).toBe('dms');
    expect(dms.getTelemetry().activeBehaviors).toContain('bodyRelax');
  });
});
