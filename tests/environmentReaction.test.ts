import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import {
  buildHumanoid,
  buildHumanoidRig,
  CharacterActor,
  EnvironmentReactionController,
  sampleWalkableHeight,
  type BoxCollider3D,
  type CharacterControlInput,
  type CylinderCollider3D,
} from '../src/kits/characters/index';

const DT = 1 / 60;

function makeHeroActor(heightAt: (x: number, z: number) => number, start = new THREE.Vector3(0, 0, 0)) {
  const scene = new THREE.Scene();
  const asset = buildHumanoid('env_test', { palette: { skin: [220, 180, 150] } });
  const rig = buildHumanoidRig(asset.dims);
  const wrapper = new THREE.Group();
  wrapper.add(rig.root);
  const actor = new CharacterActor(scene, heightAt, start);
  actor.attachSkinnedModel(wrapper, asset.clips);
  return { actor, rig };
}

describe('EnvironmentReactionController (stairs, wall brace, low-obstacle hop)', () => {
  it('climbs an 8-step 22 cm staircase smoothly and activates stair gait overlay', () => {
    const boxes: BoxCollider3D[] = [];
    for (let i = 0; i < 8; i++) {
      const h = (i + 1) * 0.22;
      boxes.push({ cx: 0, cy: h * 0.5, cz: 1.0 + i * 0.34, hx: 1.4, hy: h * 0.5, hz: 0.17 });
    }
    const env = { heightAt: () => 0, boxes };
    let actorRef: CharacterActor | null = null;
    const walkableHeight = (x: number, z: number) =>
      sampleWalkableHeight(x, z, actorRef ? actorRef.position.y : 0, env);

    const { actor, rig } = makeHeroActor(walkableHeight, new THREE.Vector3(0, 0, 0.2));
    actorRef = actor;
    const reactions = new EnvironmentReactionController();
    // cameraYaw = Math.PI -> fwd = (0, +1) along +Z up the stairs
    const ctrl: CharacterControlInput = { moveX: 0, moveY: 1, sprint: false, jump: false, cameraYaw: Math.PI };

    let sawStairsUp = false;
    let maxStairWeight = 0;
    let peakY = 0;
    for (let i = 0; i < 60; i++) {
      ctrl.jump = false;
      reactions.preUpdate(actor, ctrl, env, DT);
      actor.update(DT, i * DT, ctrl);
      reactions.applyBoneOverlays(rig.bones, actor);
      const tel = reactions.getTelemetry();
      if (tel.state === 'stairsUp') sawStairsUp = true;
      if (tel.stairWeight > maxStairWeight) maxStairWeight = tel.stairWeight;
      if (actor.position.y > peakY) peakY = actor.position.y;
    }

    expect(sawStairsUp).toBe(true);
    expect(maxStairWeight).toBeGreaterThan(0.5);
    expect(peakY).toBeGreaterThan(1.7);
  });

  it('puts hands out to brace when approaching a tall wall or pillar and relaxes when turning away', () => {
    const boxes: BoxCollider3D[] = [{ cx: 0, cy: 1.3, cz: 2.0, hx: 2.0, hy: 1.3, hz: 0.5 }];
    const cylinders: CylinderCollider3D[] = [{ x: 3.0, z: 2.0, radius: 0.55, minY: 0, maxY: 2.6 }];
    const env = { heightAt: () => 0, boxes, cylinders };
    const { actor, rig } = makeHeroActor(() => 0, new THREE.Vector3(0, 0, 0.2));
    const reactions = new EnvironmentReactionController();
    const ctrl: CharacterControlInput = { moveX: 0, moveY: 1, sprint: false, jump: false, cameraYaw: Math.PI };

    let peakBrace = 0;
    let armAngleAtPeak = 0;
    const restQuat = new THREE.Quaternion();

    for (let i = 0; i < 45; i++) {
      ctrl.jump = false;
      reactions.preUpdate(actor, ctrl, env, DT);
      actor.update(DT, i * DT, ctrl);
      reactions.applyBoneOverlays(rig.bones, actor);
      const tel = reactions.getTelemetry();
      if (tel.wallBraceWeight > peakBrace) {
        peakBrace = tel.wallBraceWeight;
        armAngleAtPeak = rig.bones.upperArmL.quaternion.angleTo(restQuat);
      }
    }

    expect(peakBrace).toBeGreaterThan(0.55);
    expect(armAngleAtPeak).toBeGreaterThan(0.6);

    // Turn away from wall (-Z) and walk back: brace weight should decay cleanly
    ctrl.cameraYaw = 0;
    for (let i = 0; i < 60; i++) {
      reactions.preUpdate(actor, ctrl, env, DT);
      actor.update(DT, (45 + i) * DT, ctrl);
      reactions.applyBoneOverlays(rig.bones, actor);
    }
    expect(reactions.getTelemetry().wallBraceWeight).toBeLessThan(0.05);
  });

  it('automatically hops over a low barrier when walking toward it', () => {
    const boxes: BoxCollider3D[] = [{ cx: 0, cy: 0.42, cz: 2.0, hx: 1.2, hy: 0.42, hz: 0.16 }];
    const env = { heightAt: () => 0, boxes };
    const { actor, rig } = makeHeroActor(() => 0, new THREE.Vector3(0, 0, 0));
    const reactions = new EnvironmentReactionController();
    const ctrl: CharacterControlInput = { moveX: 0, moveY: 1, sprint: false, jump: false, cameraYaw: Math.PI };

    let sawHop = false;
    let peakY = 0;
    for (let i = 0; i < 90; i++) {
      ctrl.jump = false;
      reactions.preUpdate(actor, ctrl, env, DT);
      actor.update(DT, i * DT, ctrl);
      reactions.applyBoneOverlays(rig.bones, actor);
      const tel = reactions.getTelemetry();
      if (tel.state === 'lowHop') sawHop = true;
      if (actor.position.y > peakY) peakY = actor.position.y;
    }

    expect(sawHop).toBe(true);
    expect(peakY).toBeGreaterThan(0.9);
    // Cleared past the barrier (z = 2.0) onto the far side
    expect(actor.position.z).toBeGreaterThan(2.5);
  });
});
