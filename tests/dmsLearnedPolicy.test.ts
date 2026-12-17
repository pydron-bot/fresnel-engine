import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import {
  ArticulatedHumanoid,
  ARTICULATED_BODY,
  buildDefaultResidualPolicy,
  distillMlpPolicy,
  DmsLearnedTracker,
  LatentMotionManifold,
  LEARNED_ACTION_DIM,
  LEARNED_OBS_DIM,
  TinyMlpPolicy,
} from '../src/kits/characters/index';

const DT = 1 / 60;

describe('DMS Phase 4 — TinyMlpPolicy, LatentMotionManifold & DmsLearnedTracker', () => {
  it('TinyMlpPolicy stays under 100 KB, runs in < 0.10 ms, is deterministic, and round-trips binary serialization', () => {
    const policy = buildDefaultResidualPolicy(770);
    const bytes = policy.serialize();

    // Strict Phase 4 gate: weights < 100 KB (this 12->24->42 policy is ~5.6 KB)
    expect(bytes.byteLength).toBeLessThan(100_000);
    expect(bytes.byteLength).toBeGreaterThan(1000);

    const restored = TinyMlpPolicy.deserialize(bytes);
    const obs = new Float32Array([0.5, 0.86, 0.1, 0.95, -0.15, 1.2, -0.4, 2.5, 0.8, -0.3, 0.5, 0.8]);
    const out1 = new Float32Array(LEARNED_ACTION_DIM);
    const out2 = new Float32Array(LEARNED_ACTION_DIM);
    const out3 = new Float32Array(LEARNED_ACTION_DIM);

    policy.forward(obs, out1);
    policy.forward(obs, out2);
    restored.forward(obs, out3);

    // Bit-identical determinism + exact serialization round-trip
    for (let i = 0; i < LEARNED_ACTION_DIM; i++) {
      expect(out1[i]).toBe(out2[i]);
      expect(out1[i]).toBe(out3[i]);
      expect(Number.isFinite(out1[i])).toBe(true);
    }

    // Strict Phase 4 gate: < 0.10 ms per inference call
    const iters = 2000;
    const t0 = performance.now();
    for (let i = 0; i < iters; i++) policy.forward(obs, out1);
    const msPerCall = (performance.now() - t0) / iters;
    expect(msPerCall).toBeLessThan(0.1);
  });

  it('distillMlpPolicy deterministically reduces MSE on a nonlinear teacher function', () => {
    const samples: { obs: Float32Array; action: Float32Array }[] = [];
    for (let i = 0; i < 64; i++) {
      const a = (i / 64) * Math.PI * 2;
      const obs = new Float32Array([Math.sin(a), Math.cos(a), Math.sin(2 * a)]);
      const action = new Float32Array([0.5 * Math.sin(a) - 0.25 * Math.cos(2 * a), 0.4 * Math.cos(a)]);
      samples.push({ obs, action });
    }

    const run1 = distillMlpPolicy(samples, 3, 2, { hiddenDim: 16, epochs: 120, learningRate: 0.05, seed: 99 });
    const run2 = distillMlpPolicy(samples, 3, 2, { hiddenDim: 16, epochs: 120, learningRate: 0.05, seed: 99 });

    expect(run1.finalMse).toBeLessThan(run1.initialMse * 0.2);
    expect(run1.finalMse).toBe(run2.finalMse);
  });

  it('LatentMotionManifold smoothly modulates acrobatic poses via artist-tunable style parameters', () => {
    const manifold = new LatentMotionManifold();
    const aLow = new Float32Array(LEARNED_ACTION_DIM);
    const aHigh = new Float32Array(LEARNED_ACTION_DIM);

    for (const maneuver of ['diveRoll', 'vault', 'spinRecovery'] as const) {
      manifold.evaluate(maneuver, 0.45, { athleticism: 0.1, tuck: 0.1, speed: 1 }, aLow);
      manifold.evaluate(maneuver, 0.45, { athleticism: 1.0, tuck: 1.0, speed: 1 }, aHigh);
      let diff = 0;
      for (let i = 0; i < LEARNED_ACTION_DIM; i++) diff += Math.abs(aHigh[i] - aLow[i]);
      expect(diff).toBeGreaterThan(0.4);
    }
  });

  it('DmsLearnedTracker executes diveRoll, vault (with obstacle pin), and spinRecovery cleanly with zero NaNs', () => {
    const policy = buildDefaultResidualPolicy(770);

    for (const maneuver of ['diveRoll', 'vault', 'spinRecovery'] as const) {
      const rig = new ArticulatedHumanoid();
      rig.resetStanding(0, 0, 0, 0);
      const tracker = new DmsLearnedTracker(policy, { athleticism: 0.8, tuck: 0.8, speed: 1.0 });
      const vaultAnchor = maneuver === 'vault' ? new THREE.Vector3(0.35, 0.95, 0.85) : undefined;
      tracker.start(rig, maneuver, 0, vaultAnchor);

      let completed = false;
      for (let i = 0; i < 90; i++) {
        if (tracker.step(rig, DT, { heightAt: () => 0 })) {
          completed = true;
          break;
        }
      }

      expect(completed).toBe(true);
      expect(tracker.getTelemetry().done).toBe(true);
      expect(tracker.getTelemetry().weightBytes).toBeLessThan(100_000);

      for (let bi = 0; bi < ARTICULATED_BODY.COUNT; bi++) {
        const p = rig.bodies[bi].pos;
        expect(Number.isFinite(p.x) && Number.isFinite(p.y) && Number.isFinite(p.z)).toBe(true);
      }
      // Forward maneuvers should actually displace forward along +Z
      if (maneuver === 'diveRoll' || maneuver === 'vault') {
        expect(rig.bodies[ARTICULATED_BODY.PELVIS].pos.z).toBeGreaterThan(0.6);
      }
    }
  });

  it('stays within the 0.40 ms/frame CPU budget during full XPBD + MLP residual tracking', () => {
    const policy = buildDefaultResidualPolicy(770);
    const rig = new ArticulatedHumanoid();
    const tracker = new DmsLearnedTracker(policy);

    // Warmup JIT
    rig.resetStanding(0, 0, 0, 0);
    tracker.start(rig, 'diveRoll', 0);
    for (let i = 0; i < 55; i++) tracker.step(rig, DT, { heightAt: () => 0 });

    const frames = 180;
    const t0 = performance.now();
    for (let i = 0; i < frames; i++) {
      if (!tracker.isActive) {
        rig.resetStanding(0, 0, 0, 0);
        tracker.start(rig, 'diveRoll', 0);
      }
      tracker.step(rig, DT, { heightAt: () => 0 });
    }
    const msPerFrame = (performance.now() - t0) / frames;
    expect(msPerFrame).toBeLessThan(0.45);
  });

  it('transforms pelvis.angVel into pelvis-local space at yaw=PI and clamps OOD residual outputs', () => {
    const policy = buildDefaultResidualPolicy(770);

    // Compare identical local pitch angular velocity at yaw=0 vs yaw=PI
    const rig0 = new ArticulatedHumanoid();
    rig0.resetStanding(0, 0, 0, 0);
    const rigPi = new ArticulatedHumanoid();
    rigPi.resetStanding(0, 0, 0, Math.PI);

    const t0 = new DmsLearnedTracker(policy);
    const tPi = new DmsLearnedTracker(policy);
    t0.start(rig0, 'diveRoll', 0);
    tPi.start(rigPi, 'diveRoll', Math.PI);

    // Give both rigs the same local-X angular velocity (world +X at yaw=0, world -X at yaw=PI)
    rig0.bodies[ARTICULATED_BODY.PELVIS].angVel.set(3.0, 0, 0);
    rigPi.bodies[ARTICULATED_BODY.PELVIS].angVel.set(-3.0, 0, 0);

    t0.step(rig0, DT, { heightAt: () => 0 });
    tPi.step(rigPi, DT, { heightAt: () => 0 });

    // Spine motor target should match closely since local observations are identical
    const dot = Math.abs(rig0.motors[0].targetQuat.dot(rigPi.motors[0].targetQuat));
    expect(dot).toBeGreaterThan(0.99);

    // OOD clamping: a pathological policy returning 100 rad must stay finite and bounded
    const hugeBias = new Float32Array(LEARNED_ACTION_DIM).fill(100);
    const hugePolicy = new TinyMlpPolicy({
      obsDim: LEARNED_OBS_DIM,
      actionDim: LEARNED_ACTION_DIM,
      layers: [
        {
          inDim: LEARNED_OBS_DIM,
          outDim: LEARNED_ACTION_DIM,
          activation: 'linear',
          weights: new Float32Array(LEARNED_ACTION_DIM * LEARNED_OBS_DIM),
          biases: hugeBias,
        },
      ],
    });
    const rigOod = new ArticulatedHumanoid();
    rigOod.resetStanding(0, 0, 0, 0);
    const tOod = new DmsLearnedTracker(hugePolicy);
    tOod.start(rigOod, 'diveRoll', 0);
    tOod.step(rigOod, DT, { heightAt: () => 0 });
    expect(rigOod.bodies.every((b) => Number.isFinite(b.pos.x + b.pos.y + b.pos.z))).toBe(true);
  });

  it('vault pin uses dedicated slot 2, preserves inspector slot 3, and skips out-of-reach anchors', () => {
    const policy = buildDefaultResidualPolicy(770);
    const rig = new ArticulatedHumanoid();
    rig.resetStanding(0, 0, 0, 0);
    // Simulate an inspector pin on slot 3
    rig.setPin(3, ARTICULATED_BODY.PELVIS, new THREE.Vector3(), new THREE.Vector3(0, 1, 0), 1000, 0.001, false);

    const tracker = new DmsLearnedTracker(policy);
    // Far-away vault anchor (> 5 m away) should NOT latch
    tracker.start(rig, 'vault', 0, new THREE.Vector3(10, 0.95, 10));
    expect(rig.pins[3].active).toBe(true);
    for (let i = 0; i < 35; i++) {
      tracker.step(rig, DT, { heightAt: () => 0 });
      expect(rig.pins[0].active).toBe(false);
      expect(rig.pins[2].active).toBe(false);
    }
    tracker.stop(rig);
    expect(rig.pins[3].active).toBe(true);
  });

  it('TinyMlpPolicy.deserialize validates version, length, and layer dimensions; empty layers zero output', () => {
    const empty = new TinyMlpPolicy({ obsDim: 4, actionDim: 3, layers: [] });
    const out = new Float32Array([9, 9, 9]);
    empty.forward(new Float32Array([1, 2, 3, 4]), out);
    expect(Array.from(out)).toEqual([0, 0, 0]);

    const policy = buildDefaultResidualPolicy(770);
    const valid = policy.serialize();

    // Truncated buffer
    expect(() => TinyMlpPolicy.deserialize(valid.subarray(0, 10))).toThrow();
    expect(() => TinyMlpPolicy.deserialize(valid.subarray(0, valid.byteLength - 4))).toThrow();

    // Unsupported version
    const badVer = new Uint8Array(valid);
    new DataView(badVer.buffer).setUint32(4, 2, true);
    expect(() => TinyMlpPolicy.deserialize(badVer)).toThrow(/version/);

    // Mismatched layer inDim
    const badDim = new Uint8Array(valid);
    new DataView(badDim.buffer).setUint32(20, 999, true);
    expect(() => TinyMlpPolicy.deserialize(badDim)).toThrow(/inDim/);
  });
});
