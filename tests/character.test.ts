import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { CharacterActor } from '../src/physics/character';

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
