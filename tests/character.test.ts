import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { CharacterActor } from '../src/physics/character';
import { buildHumanoidRig, humanoidDims } from '../src/assets/humanoid/rig';

describe('CharacterActor skinned jump & ragdoll integrity', () => {
  it('stays upright on jump (never triggers knockdown Fall clip) and keeps GLB visible during ragdoll', () => {
    const scene = new THREE.Scene();
    const actor = new CharacterActor(scene, () => 0, new THREE.Vector3(0, 0, 0));

    // Build a mock skinned character root with Idle, Walk, Run, Fall, and GetUpFast clips
    const glbRoot = new THREE.Group();
    const armR = new THREE.Object3D();
    armR.name = 'armR';
    glbRoot.add(armR);

    const mkClip = (name: string) =>
      new THREE.AnimationClip(name, 0.5, [
        new THREE.QuaternionKeyframeTrack('armR.quaternion', [0, 0.5], [0, 0, 0, 1, 0, 0, 0, 1]),
      ]);

    actor.attachSkinnedModel(glbRoot, [
      mkClip('Idle'),
      mkClip('Walk'),
      mkClip('Run'),
      mkClip('Fall'),
      mkClip('GetUpFast'),
      mkClip('Aim'),
      mkClip('Shoot'),
    ]);

    // 1. Trigger Jump -> launches upward, stays upright, never activates 'fall' clip
    actor.update(1 / 60, 0.1, { moveX: 0, moveY: 0, cameraYaw: 0, sprint: false, jump: true });
    for (let i = 0; i < 6; i++) {
      actor.update(1 / 60, 0.1 + i * (1 / 60), { moveX: 0, moveY: 0, cameraYaw: 0, sprint: false, jump: false });
    }
    expect(actor.position.y).toBeGreaterThan(0.2);
    expect(actor.isGrounded).toBe(false);
    expect(glbRoot.visible).toBe(true);
    // Internal activeClip must NOT be 'fall'
    expect((actor as unknown as { activeClip: string }).activeClip).not.toBe('fall');

    // 2. Trigger Ragdoll -> GLB stays visible and procedural mannequin children stay hidden!
    actor.triggerRagdoll(new THREE.Vector3(0, 0.3, 1), 10);
    for (let i = 0; i < 10; i++) {
      actor.update(1 / 60, 0.5 + i * (1 / 60), null);
    }
    expect(actor.ragdoll).toBe(true);
    expect(glbRoot.visible).toBe(true);
    // All procedural fallback children (everything in actor.group except glbRoot) must remain hidden
    for (const child of actor.group.children) {
      if (child !== glbRoot) {
        expect(child.visible).toBe(false);
      }
    }

    // 3. Stand Up -> smoothly recovers back upright
    actor.standUp();
    expect(actor.ragdoll).toBe(false);
    for (let i = 0; i < 70; i++) {
      actor.update(1 / 60, 1.0 + i * (1 / 60), null);
    }
    expect(glbRoot.visible).toBe(true);
    expect(Math.abs(glbRoot.position.y)).toBeLessThan(0.05);
  });
});

describe('CharacterActor.poseAs', () => {
  const still = new THREE.AnimationClip('Idle', 1, [new THREE.QuaternionKeyframeTrack('chest.quaternion', [0, 1], [0, 0, 0, 1, 0, 0, 0, 1])]);
  const setUp = () => {
    const scene = new THREE.Scene(), actor = new CharacterActor(scene, () => 0, new THREE.Vector3(3, 0, 4)), body = buildHumanoidRig(humanoidDims()).root, rig = buildHumanoidRig(humanoidDims()).root;
    actor.attachSkinnedModel(body, [still]);
    actor.update(1 / 60, 0, null);
    rig.position.set(8, 1.5, -2);
    rig.quaternion.setFromAxisAngle(new THREE.Vector3(0, 1, 0), 1);
    rig.getObjectByName('chest')!.quaternion.setFromAxisAngle(new THREE.Vector3(1, 0, 0), 0.7);
    rig.updateMatrixWorld(true);
    return { scene, actor, body, rig };
  };
  const same = (a: THREE.Object3D, b: THREE.Object3D): void => {
    for (const n of ['hips', 'chest', 'handL', 'footR']) {
      const p = a.getObjectByName(n)!.getWorldPosition(new THREE.Vector3()), q = b.getObjectByName(n)!.getWorldPosition(new THREE.Vector3());
      expect(p.distanceTo(q)).toBeLessThan(1e-5);
    }
  };

  it('stands as the rig does in the world, on foot and on a vehicle that leans', () => {
    const { scene, actor, body, rig } = setUp();
    actor.group.position.y = -1.2;
    expect(actor.poseAs(rig)).toBe(true);
    scene.updateMatrixWorld(true);
    same(body, rig);
    const boat = new THREE.Group();
    boat.position.set(20, 1, 7);
    boat.rotation.set(0.2, 2, -0.3);
    scene.add(boat);
    actor.mount(boat, 0, 0.5, 0);
    actor.poseAs(rig);
    scene.updateMatrixWorld(true);
    same(body, rig);
  });

  it('gives every bone back to the clips, also after several frames without a step', () => {
    const { scene, actor, body, rig } = setUp(), bones = ['hips', 'chest', 'handL', 'footR'].map((n) => body.getObjectByName(n)!);
    const was = bones.map((b) => ({ p: b.position.clone(), q: b.quaternion.clone() }));
    for (let i = 0; i < 3; i++) actor.poseAs(rig);
    actor.update(1 / 60, 0.02, null);
    bones.forEach((b, i) => {
      expect(b.position.distanceTo(was[i].p)).toBeLessThan(1e-9);
      expect(b.quaternion.angleTo(was[i].q)).toBeLessThan(1e-6);
    });
    scene.updateMatrixWorld(true);
    expect(body.getWorldPosition(new THREE.Vector3()).distanceTo(new THREE.Vector3(3, 0, 4))).toBeLessThan(1e-6);
  });

  it('changes nothing while the body tumbles', () => {
    const { actor, rig } = setUp();
    actor.triggerRagdoll(new THREE.Vector3(1, 0.4, 0), 8);
    expect(actor.poseAs(rig)).toBe(false);
  });
});
