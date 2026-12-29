import { expect, it } from 'vitest';
import * as T from 'three/webgpu';
import { createMoGirl } from '../examples/mo-person/model';
import { isHumanoidRig } from '../src/assets/humanoid/rig';

it.each([false, true])('fits both outfits to the same rig, kitchen detail %s', (close) => {
  const model = createMoGirl(close);
  expect(isHumanoidRig(model.group)).toBe(true);
  const poses = [];
  for (const dream of [false, true, false]) {
    const stats = model.dress(dream);
    const meshes = model.group.children.filter((m): m is T.SkinnedMesh => m.visible && m instanceof T.SkinnedMesh);
    expect(meshes.length).toBe(dream ? 2 : 1);
    expect(stats.draws).toBe(meshes.length);
    expect(new Set(meshes.map((m) => m.skeleton)).size).toBe(1);
    const bounds = new T.Box3();
    for (const mesh of meshes) {
      const { position, normal, skinWeight } = mesh.geometry.attributes;
      expect(normal.array.every(Number.isFinite)).toBe(true);
      const p = new T.Vector3();
      for (let i = 0; i < position.count; i++) {
        if (Math.abs(skinWeight.getX(i) + skinWeight.getY(i) - 1) > 1e-6) throw Error('Unbound vertex ' + i);
        bounds.expandByPoint(mesh.applyBoneTransform(i, p.fromBufferAttribute(position, i)));
      }
    }
    console.log({ close, dream, ...stats });
    expect(bounds.min.y).toBeGreaterThan(-0.01);
    expect(bounds.min.y).toBeLessThan(0.01);
    expect(bounds.max.y).toBeGreaterThan(1.53);
    expect(bounds.max.y).toBeLessThan(1.65);
    if (!close) expect(stats.triangles).toBeLessThanOrEqual(9000);
    poses.push(bounds);
  }
  expect(poses[2]).toEqual(poses[0]);
  model.dispose();
});
