/** M3: unified non-allocating support sensing and platform recovery. */
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import {
  ARTICULATED_BODY as B,
  ArticulatedHumanoid,
  createDmsSupportHit,
  dmsSupportAt,
  dmsSupportUnderBody,
  DmsSupervisor,
  type ArticulatedEnvironment,
  type BoxCollider3D,
} from '../src/kits/characters/index';

const DT = 1 / 60;

function runRecoveryCase(boxY: number, pitch: number) {
  const boxes: BoxCollider3D[] = boxY > 0 ? [{ cx: 0, cy: boxY / 2, cz: 0, hx: 3, hy: boxY / 2, hz: 3 }] : [];
  const env: ArticulatedEnvironment = { heightAt: () => 0, boxes };
  const rig = new ArticulatedHumanoid();
  rig.resetStanding(0, boxY, 0, 0);
  rig.bodies[B.PELVIS].pos.set(0, boxY + 0.16, 0);
  rig.bodies[B.PELVIS].quat.setFromAxisAngle(new THREE.Vector3(1, 0, 0), pitch);
  rig.applyImpulseAtBody(B.CHEST, new THREE.Vector3(0, 0, pitch > 0 ? 15 : -15));

  const dms = new DmsSupervisor(rig);
  dms.send('catchFall');
  const seen = new Set<string>();
  let heldAfterHandoff = 0;
  let stoodAt = -1;
  for (let f = 0; f < 900; f++) {
    dms.step(DT, env);
    for (const a of dms.getTelemetry().activeBehaviors) seen.add(a);
    if (dms.isActive('balance') && dms.balance.state === 'standing' && seen.has('getUp')) {
      if (stoodAt < 0) stoodAt = f;
      heldAfterHandoff++;
    } else if (stoodAt >= 0) {
      heldAfterHandoff = 0;
    }
  }
  return {
    sawGetUp: seen.has('getUp'),
    finalState: dms.balance.state,
    relPelvisY: rig.bodies[B.PELVIS].pos.y - boxY,
    heldSec: heldAfterHandoff * DT,
  };
}

describe('DMS support sensing (M3)', () => {
  it('handles stacked boxes, rotated footprints, overhead roofs, and reuses the output object', () => {
    const out = createDmsSupportHit();
    const env: ArticulatedEnvironment = {
      heightAt: () => 0,
      boxes: [
        { cx: 0, cy: 0.5, cz: 0, hx: 2, hy: 0.5, hz: 2 }, // top = 1.0
        { cx: 0, cy: 1.5, cz: 0, hx: 1, hy: 0.5, hz: 1 }, // stacked top = 2.0
        { cx: 0, cy: 4.0, cz: 0, hx: 4, hy: 0.2, hz: 4 }, // overhead roof top = 4.2
        { cx: 6, cy: 0.5, cz: 0, hx: 1.5, hy: 0.5, hz: 0.4, yaw: Math.PI / 4 }, // rotated box
      ],
    };

    // Stacked box wins below roof, ignoring roof at 4.2
    const ret = dmsSupportAt(env, 0, 0, 2.3, out);
    expect(ret).toBe(out);
    expect(out.valid).toBe(true);
    expect(out.sourceKind).toBe('box');
    expect(out.sourceIndex).toBe(1);
    expect(out.height).toBeCloseTo(2.0);
    expect(out.velocityX).toBe(0);

    // Below stacked top, picks lower box
    dmsSupportAt(env, 0, 0, 1.3, out);
    expect(out.sourceIndex).toBe(0);
    expect(out.height).toBeCloseTo(1.0);

    // Rotated box: along +45 deg diagonal is inside; along +X at dist 1.2 is outside rotated narrow Z=0.4 box
    dmsSupportAt(env, 6 + 0.9, -0.9, 2.0, out);
    expect(out.sourceKind).toBe('box');
    expect(out.sourceIndex).toBe(3);
    dmsSupportAt(env, 6 + 1.2, 0, 2.0, out);
    expect(out.sourceKind).toBe('terrain');
    expect(out.height).toBe(0);
  });

  it('prefers the platform supporting the feet even when the pelvis hangs over empty space', () => {
    const plat: BoxCollider3D = { cx: 0, cy: 0.5, cz: -1, hx: 2, hy: 0.5, hz: 1.2 }; // edge at z = +0.2
    const env: ArticulatedEnvironment = { heightAt: () => 0, boxes: [plat] };
    const rig = new ArticulatedHumanoid();
    rig.resetStanding(0, 1.0, 0.1, 0);
    rig.bodies[B.FOOT_L].pos.set(-0.1, 1.04, 0.1);
    rig.bodies[B.FOOT_R].pos.set(0.1, 1.04, 0.1);
    rig.bodies[B.FOOT_L].inContact = true;
    rig.bodies[B.FOOT_R].inContact = true;
    // Pelvis overhangs past the edge z = 0.2
    rig.bodies[B.PELVIS].pos.set(0, 1.95, 0.45);

    const hit = dmsSupportUnderBody(rig, env);
    expect(hit.valid).toBe(true);
    expect(hit.sourceKind).toBe('box');
    expect(hit.sourceIndex).toBe(0);
    expect(hit.height).toBeCloseTo(1.0);
  });

  it('auto-recovers on both terrain and a 1.0 m raised box for supine and prone falls, holding standing >= 2 s', () => {
    for (const pitch of [-Math.PI / 2, Math.PI / 2]) {
      const flat = runRecoveryCase(0, pitch);
      const raised = runRecoveryCase(1.0, pitch);
      expect(flat.sawGetUp).toBe(true);
      expect(raised.sawGetUp).toBe(true);
      expect(raised.finalState).toBe('standing');
      expect(raised.heldSec).toBeGreaterThanOrEqual(2.0);
      expect(raised.relPelvisY).toBeGreaterThan(0.8);
    }
  });

  it('does not initiate getUp while airborne during a drop', () => {
    const env: ArticulatedEnvironment = { heightAt: () => 0 };
    const rig = new ArticulatedHumanoid();
    rig.resetStanding(0, 2.5, 0, 0);
    const dms = new DmsSupervisor(rig);
    dms.send('catchFall');
    let roseAirborne = false;
    for (let f = 0; f < 30; f++) {
      dms.step(DT, env);
      if (dms.isActive('getUp') && rig.bodies[B.PELVIS].pos.y > 0.8) roseAirborne = true;
    }
    expect(roseAirborne).toBe(false);
  });

  it('Sec 5: honors maxY on terrain, handles absent terrain, and uses contacted toe position at an edge', () => {
    const out = createDmsSupportHit();
    // Terrain above maxY is excluded; box below maxY still wins
    dmsSupportAt({ heightAt: () => 2.0 }, 0, 0, 1.0, out);
    expect(out.valid).toBe(false);
    expect(out.sourceKind).toBe('none');
    dmsSupportAt({ heightAt: () => 2.0, boxes: [{ cx: 0, cy: 0.25, cz: 0, hx: 1, hy: 0.25, hz: 1 }] }, 0, 0, 1.0, out);
    expect(out.valid).toBe(true);
    expect(out.sourceKind).toBe('box');
    expect(out.height).toBeCloseTo(0.5);
    // Absent terrain still defaults to walkable y = 0
    dmsSupportAt({ boxes: [] }, 0, 0, 1.0, out);
    expect(out.valid).toBe(true);
    expect(out.sourceKind).toBe('terrain');
    expect(out.height).toBe(0);

    // Toe-only support at platform edge: foot center is over empty space, toe is on the platform
    const plat: BoxCollider3D = { cx: 0, cy: 0.5, cz: -1, hx: 2, hy: 0.5, hz: 1.0 }; // edge at z = 0
    const env: ArticulatedEnvironment = { heightAt: () => 0, boxes: [plat] };
    const rig = new ArticulatedHumanoid();
    rig.resetStanding(0, 1.0, 0.2, 0);
    rig.bodies[B.FOOT_L].inContact = false;
    rig.bodies[B.FOOT_R].inContact = false;
    rig.bodies[B.FOOT_L].pos.set(-0.1, 1.05, 0.15); // past edge z=0
    rig.bodies[B.TOE_L].inContact = true;
    rig.bodies[B.TOE_L].pos.set(-0.1, 1.02, -0.05); // on platform
    rig.bodies[B.PELVIS].pos.set(0, 1.95, 0.35); // overhanging empty space
    dmsSupportUnderBody(rig, env, out);
    expect(out.valid).toBe(true);
    expect(out.sourceKind).toBe('box');
    expect(out.height).toBeCloseTo(1.0);
  });
});
