import * as T from 'three/webgpu';
import { describe, it, expect } from 'vitest';
import { createReachLayer } from '../src/kits/characters/reach';
import { buildHumanoidRig, humanoidDims } from '../src/assets/humanoid/rig';
import { createInteraction } from '../examples/bay/interaction';

describe('masked upper body interaction', () => {
  it.each(['L', 'R'] as const)(
    'reaches in a turned parent, preserves the gait and restores exact clip rotations (%s)',
    (side) => {
      const rig = buildHumanoidRig(humanoidDims());
      const actor = new T.Group();
      actor.add(rig.root);
      actor.position.set(39, 0.4, 6);
      actor.rotation.y = -1.31;
      const b = rig.bones;
      b.spine.rotateY(0.18);
      b.thighL.rotateX(0.3);
      b.upperArmR.rotateX(-0.54);
      const pose = Object.values(b).map((bone) => bone.quaternion.clone());
      const foot = b.footL.getWorldPosition(new T.Vector3());
      const hand = b[`hand${side}`];
      const idle = hand.getWorldPosition(new T.Vector3());
      const tip = new T.Vector3(0, -0.14, 0);
      const layer = createReachLayer(rig, side, tip);
      const target = actor.localToWorld(new T.Vector3(side === 'L' ? 0.25 : -0.25, 1.26, 0.54));
      const orientation = actor.quaternion
        .clone()
        .multiply(new T.Quaternion().setFromAxisAngle(new T.Vector3(1, 0, 0), -Math.PI * 0.5));
      layer.apply(target, orientation, 0, 1);
      expect(idle.distanceTo(hand.getWorldPosition(new T.Vector3()))).toBeLessThan(1e-7);
      expect(b.head.quaternion.equals(new T.Quaternion())).toBe(false);
      layer.restore();
      const half = layer.apply(target, orientation, 0.5);
      expect(half).toBeGreaterThan(0.05);
      expect(layer.apply(target, orientation, 1)).toBeLessThan(1e-6);
      expect(hand.localToWorld(tip.clone()).distanceTo(target)).toBeLessThan(1e-6);
      expect(b.footL.getWorldPosition(new T.Vector3()).distanceTo(foot)).toBeLessThan(1e-8);
      layer.restore();
      expect(Object.values(b).every((bone, i) => bone.quaternion.equals(pose[i]))).toBe(true);
    },
  );
  it('reports out-of-reach goals without stretching the arm', () => {
    const rig = buildHumanoidRig(humanoidDims());
    const layer = createReachLayer(rig, 'R', new T.Vector3());
    const target = new T.Vector3(0, 1, 15);
    const q = new T.Quaternion();
    expect(layer.apply(target, q, 1)).toBeGreaterThan(14);
    expect(rig.bones.handR.position.length()).toBeLessThan(0.251);
    expect(() => layer.apply(target, q, NaN)).toThrow(RangeError);
    expect(() => layer.apply(target, new T.Quaternion(0, 0, 0, 0), 1)).toThrow(RangeError);
  });
});

describe('Bay call station', () => {
  it('turns, blends before coming to rest, and presses three heights without disturbing the feet', () => {
    const scene = new T.Scene();
    const interaction = createInteraction(scene, true);
    const actor = scene.getObjectByName('Quay operator')!;
    const hand = actor.getObjectByName('handR')!;
    const foot = actor.getObjectByName('footL')!;
    const sampled = new Set<number>();
    const pos = new T.Vector3(),
      prior = hand.getWorldPosition(new T.Vector3()),
      base = new T.Vector3();
    let turn = 0,
      overlap = false,
      drift = 0,
      jump = 0;
    for (let i = 0; i < 800; i++) {
      interaction.update(1 / 60);
      const r = interaction.report();
      turn = Math.max(turn, Math.abs(actor.rotation.y - Math.PI / 2));
      overlap ||= r.speed > 0.2 && r.weight > 0.08;
      if (r.pressed) {
        sampled.add(r.target);
        expect(r.error).toBeLessThan(0.006);
        expect(scene.getObjectByName('Call ' + r.target)!.position.z).toBeGreaterThan(0.009);
      }
      if (i === 300) foot.getWorldPosition(base);
      if (i > 300) drift = Math.max(drift, base.distanceTo(foot.getWorldPosition(pos)));
      hand.getWorldPosition(pos);
      jump = Math.max(jump, pos.distanceTo(prior));
      prior.copy(pos);
    }
    expect(sampled.size).toBe(3);
    expect(overlap).toBe(true);
    expect(turn).toBeGreaterThan(0.4);
    expect(drift).toBeLessThan(1e-6);
    expect(jump).toBeLessThan(0.08);
    interaction.dispose();
    interaction.dispose();
    expect(scene.children).toHaveLength(0);
  });

  it('queues a change during contact and pins the selection until replay', () => {
    const scene = new T.Scene();
    const interaction = createInteraction(scene, false);
    interaction.update(4);
    expect(interaction.report()).toMatchObject({ pressed: true, target: 1 });
    interaction.setTarget(0);
    interaction.update(0.016);
    expect(interaction.report()).toMatchObject({ pressed: true, target: 1 });
    interaction.update(2.95);
    expect(interaction.report()).toMatchObject({ pressed: true, target: 0 });
    interaction.update(2.95);
    expect(interaction.report()).toMatchObject({ pressed: true, target: 0 });
    interaction.dispose();
    expect(scene.children).toHaveLength(0);
  });
});
