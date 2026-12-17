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

  describe('review fixes (Phase 4.1)', () => {
    /** 8 stacked 22 cm steps rising along +Z from z = 1.0 (the lab staircase shape). */
    function staircase(): BoxCollider3D[] {
      const boxes: BoxCollider3D[] = [];
      for (let i = 0; i < 8; i++) {
        const h = (i + 1) * 0.22;
        boxes.push({ cx: 0, cy: h * 0.5, cz: 1.0 + i * 0.34, hx: 1.4, hy: h * 0.5, hz: 0.17 });
      }
      return boxes;
    }

    it('never auto-hops mid-staircase (the next-but-one riser is not a hurdle)', () => {
      const env = { heightAt: () => 0, boxes: staircase() };
      let ref: CharacterActor | null = null;
      const { actor } = makeHeroActor((x, z) => sampleWalkableHeight(x, z, ref ? ref.position.y : 0, env), new THREE.Vector3(0, 0, 0.2));
      ref = actor;
      const reactions = new EnvironmentReactionController();
      const ctrl: CharacterControlInput = { moveX: 0, moveY: 1, sprint: true, jump: false, cameraYaw: Math.PI };
      let jumps = 0;
      let braced = false;
      let peakY = 0;
      for (let i = 0; i < 90; i++) {
        ctrl.jump = false;
        ctrl.sprint = true;
        reactions.preUpdate(actor, ctrl, env, DT);
        if (ctrl.jump) jumps++;
        if (reactions.getTelemetry().state === 'wallBrace') braced = true;
        actor.update(DT, i * DT, ctrl);
        peakY = Math.max(peakY, actor.position.y);
      }
      expect(jumps).toBe(0);
      expect(braced).toBe(false);
      // Still climbed to the top
      expect(peakY).toBeGreaterThan(1.7);
    });

    it('still hops a lone hurdle after the stair fix', () => {
      const env = { heightAt: () => 0, boxes: [{ cx: 0, cy: 0.42, cz: 2.0, hx: 1.2, hy: 0.42, hz: 0.16 }] };
      const { actor } = makeHeroActor(() => 0, new THREE.Vector3(0, 0, 0));
      const reactions = new EnvironmentReactionController();
      const ctrl: CharacterControlInput = { moveX: 0, moveY: 1, sprint: false, jump: false, cameraYaw: Math.PI };
      let jumped = false;
      for (let i = 0; i < 60; i++) {
        ctrl.jump = false;
        reactions.preUpdate(actor, ctrl, env, DT);
        if (ctrl.jump) jumped = true;
        actor.update(DT, i * DT, ctrl);
      }
      expect(jumped).toBe(true);
    });

    it('does not treat the edge of a flat 2.6 m platform as stairs', () => {
      // Hero walks along the roof of a tall platform, away from its -Z edge: hBack is the ground 2.6 m below.
      const platform: BoxCollider3D = { cx: 0, cy: 1.3, cz: 2, hx: 2, hy: 1.3, hz: 2 };
      const env = { heightAt: () => 0, boxes: [platform] };
      let ref: CharacterActor | null = null;
      const roofOrGround = (x: number, z: number) => sampleWalkableHeight(x, z, ref ? ref.position.y : 2.6, env);
      const { actor } = makeHeroActor(roofOrGround, new THREE.Vector3(0, 2.6, 0.05));
      ref = actor;
      const reactions = new EnvironmentReactionController();
      const ctrl: CharacterControlInput = { moveX: 0, moveY: 1, sprint: false, jump: false, cameraYaw: Math.PI };
      let maxStairW = 0;
      for (let i = 0; i < 30; i++) {
        reactions.preUpdate(actor, ctrl, env, DT);
        actor.update(DT, i * DT, ctrl);
        const tel = reactions.getTelemetry();
        expect(tel.state).not.toBe('stairsUp');
        maxStairW = Math.max(maxStairW, tel.stairWeight);
      }
      expect(actor.position.y).toBeCloseTo(2.6, 3);
      expect(maxStairW).toBeLessThan(0.05);
    });

    it('does not brake input when backing away from a wall it still faces', () => {
      const wall: BoxCollider3D = { cx: 0, cy: 1.1, cz: 0.6, hx: 2, hy: 1.1, hz: 0.15 };
      const env = { heightAt: () => 0, boxes: [wall] };
      const { actor } = makeHeroActor(() => 0, new THREE.Vector3(0, 0, 0));
      actor.yaw = 0; // facing +Z, the wall 0.19 m from the body
      const reactions = new EnvironmentReactionController();
      // cameraYaw = PI: moveY = -1 walks toward -Z, straight away from the wall.
      const back: CharacterControlInput = { moveX: 0, moveY: -1, sprint: true, jump: false, cameraYaw: Math.PI };
      reactions.preUpdate(actor, back, env, DT);
      expect(reactions.getTelemetry().wallDistance).toBeLessThan(0.45);
      expect(back.moveY).toBe(-1);
      expect(back.sprint).toBe(true);
      // Pushing into it is still cushioned.
      const into: CharacterControlInput = { moveX: 0, moveY: 1, sprint: true, jump: false, cameraYaw: Math.PI };
      reactions.preUpdate(actor, into, env, DT);
      expect(into.moveY).toBeLessThan(1);
      expect(into.sprint).toBe(false);
    });

    it('standUp() places the hero on the ground it fell to, not on a step reachable from the ragdolled pelvis', () => {
      const hurdle: BoxCollider3D = { cx: 0, cy: 0.28, cz: 0, hx: 0.85, hy: 0.28, hz: 0.16 };
      const env = { heightAt: () => 0, boxes: [hurdle] };
      const reactions = new EnvironmentReactionController();
      let ref: CharacterActor | null = null;
      const { actor } = makeHeroActor((x, z) => (ref ? reactions.walkableHeightAt(x, z, ref, env) : 0), new THREE.Vector3(0, 0, -0.6));
      ref = actor;
      reactions.preUpdate(actor, null, env, DT);
      actor.update(DT, 0, null);
      actor.triggerRagdoll(new THREE.Vector3(0, 0, 1), 1);
      for (let i = 0; i < 3; i++) {
        reactions.preUpdate(actor, null, env, DT);
        actor.update(DT, (i + 1) * DT, null);
      }
      // Stand up with the pelvis still high over the 0.56 m hurdle: an upright query from the pelvis
      // (~0.9 m + 0.38 reach) would put the feet on top of it.
      const pelvis = new THREE.Vector3();
      actor.getJointPosition(0, pelvis);
      expect(pelvis.y).toBeGreaterThan(0.5);
      (actor as unknown as { joints: THREE.Vector3[] }).joints[0].set(0, pelvis.y, 0);
      actor.standUp();
      expect(actor.position.y).toBe(0);
    });
  });
});
