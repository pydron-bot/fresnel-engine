import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import {
  applyDmsPreset,
  ARTICULATED_BODY,
  ArticulatedHumanoid,
  DMS_PRESETS,
  DmsLearnedTracker,
  DmsSupervisor,
} from '../src/kits/characters/index';

const DT = 1 / 60;

/** Mean per-frame change of each body's frame-averaged angular velocity (rad/s): ~0 at rest, 3–6 when thrashing. */
function makeJitterMeter(rig: ArticulatedHumanoid) {
  const prev = rig.bodies.map((b) => b.frameAngVel.clone());
  let sum = 0;
  let frames = 0;
  return {
    sample(record: boolean): void {
      for (let b = 0; b < ARTICULATED_BODY.COUNT; b++) {
        if (record) sum += rig.bodies[b].frameAngVel.distanceTo(prev[b]);
        prev[b].copy(rig.bodies[b].frameAngVel);
      }
      if (record) frames++;
    },
    get mean(): number {
      return frames ? sum / frames / ARTICULATED_BODY.COUNT : 0;
    },
  };
}

describe('DMS long-run stability (no frame-rate feedback buzz, no thrash loops)', () => {
  for (const substeps of [4, 8]) {
    it(`a character standing still stays put and quiet (${substeps} substeps)`, () => {
      const rig = new ArticulatedHumanoid(undefined, { substeps });
      rig.resetStanding(0, 0, 0, 0);
      const dms = new DmsSupervisor(rig);
      const env = { heightAt: () => 0 };
      const jitter = makeJitterMeter(rig);
      const start = new THREE.Vector3();
      const fwd = new THREE.Vector3();
      const yaw = () => {
        fwd.set(0, 0, 1).applyQuaternion(rig.bodies[ARTICULATED_BODY.PELVIS].quat);
        return Math.atan2(fwd.x, fwd.z);
      };
      // Unwrapped heading change, so a full turn in place can't hide as ~0.
      let turned = 0;
      let lastYaw = yaw();
      for (let f = 1; f <= 20 * 60; f++) {
        dms.step(DT, env);
        if (f === 5 * 60) start.copy(rig.bodies[ARTICULATED_BODY.PELVIS].pos);
        jitter.sample(f > 5 * 60);
        const y = yaw();
        if (f > 5 * 60) turned += Math.atan2(Math.sin(y - lastYaw), Math.cos(y - lastYaw));
        lastYaw = y;
      }
      const p = rig.bodies[ARTICULATED_BODY.PELVIS].pos;
      // 7.9.1 slid ~1.6 m over these 15 s; 7.9.2 instead turned in place at ~0.7 rad/s (≈ 10 rad here).
      expect(Math.hypot(p.x - start.x, p.z - start.z)).toBeLessThan(0.05);
      expect(Math.abs(turned)).toBeLessThan(0.05);
      expect(jitter.mean).toBeLessThan(0.05);
      expect(dms.balance.state).toBe('standing');
    });
  }

  it('every DMS and learned preset reaches its expected end state within 25 s instead of thrashing', () => {
    const env = { heightAt: () => 0 };
    const failures: string[] = [];
    for (const def of DMS_PRESETS) {
      if (def.engine !== 'dms' && def.engine !== 'learned') continue;
      const rig = new ArticulatedHumanoid();
      const dms = new DmsSupervisor(rig);
      const learned = new DmsLearnedTracker();
      const res = applyDmsPreset(def.id, {
        rig,
        dms,
        env,
        learned,
        origin: new THREE.Vector3(0, 0, 0),
        grabEdge: new THREE.Vector3(1.5, 2.0, 0),
        vaultAnchor: new THREE.Vector3(0, 0.92, 0.8),
      });
      let engine = res.engine;
      let push = res.pushFrames;
      const jitter = makeJitterMeter(rig);
      for (let f = 1; f <= 25 * 60; f++) {
        if (push > 0) {
          rig.applyImpulseAtBody(ARTICULATED_BODY.CHEST, res.pushImpulse);
          push--;
        }
        if (engine === 'learned') {
          if (learned.step(rig, DT, env)) {
            engine = 'dms';
            dms.reset(0);
          }
        } else {
          dms.step(DT, env);
        }
        jitter.sample(f > 20 * 60);
      }
      const tel = dms.getTelemetry();
      const standing = tel.activeBehaviors.includes('balance') && tel.balanceState === 'standing';
      const restingDown = tel.gaveUpGettingUp;
      const outcome = def.outcome ?? 'standing';
      const finite = rig.bodies.every((b) => Number.isFinite(b.pos.x + b.pos.y + b.pos.z));
      // Thrashing measured 3–6 on this scale before the fix; settled characters are well under 0.5.
      const ok =
        outcome === 'standing' ? (standing || restingDown) && jitter.mean <= 1.0
          : outcome === 'down' ? !standing && jitter.mean <= 1.0
            : finite;
      if (!ok) {
        failures.push(`${def.id} (${tel.activeBehaviors.join('+')}, ${tel.balanceState}, jitter ${jitter.mean.toFixed(2)})`);
      }
    }
    expect(failures).toEqual([]);
  }, 60_000);
});
