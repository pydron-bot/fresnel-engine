import { describe, expect, it, vi } from 'vitest';
import * as T from 'three/webgpu';
import { addCharacterDetail } from '../examples/bay/characterDetail';
import { buildHumanoidRig, humanoidDims } from '../src/assets/humanoid/rig';

describe('Bay close-up actor', () => {
  it.each([true, false])('shares one material, fits the rig and releases its own geometry (phone %s)', (phone) => {
    const rig = buildHumanoidRig(humanoidDims());
    const dispose = addCharacterDetail(rig, phone);
    const meshes: T.Mesh[] = [];
    rig.root.traverse((obj) => {
      if ((obj as T.Mesh).isMesh) meshes.push(obj as T.Mesh);
    });
    expect(meshes).toHaveLength(17);
    expect(new Set(meshes.map((mesh) => mesh.parent)).size).toBe(17);
    expect(new Set(meshes.map((mesh) => mesh.material)).size).toBe(1);
    const released = vi.fn();
    const material = meshes[0].material as T.MeshStandardMaterial;
    material.addEventListener('dispose', released);
    let triangles = 0;
    for (const mesh of meshes) {
      expect(mesh.castShadow).toBe(!phone);
      const geometry = mesh.geometry;
      const position = geometry.getAttribute('position');
      expect(geometry.getAttribute('color').count).toEqual(position.count);
      expect(position.array.every(Number.isFinite)).toBe(true);
      expect(geometry.getAttribute('normal').array.every(Number.isFinite)).toBe(true);
      geometry.addEventListener('dispose', released);
      triangles += geometry.index!.count / 3;
    }
    expect(triangles).toBeLessThan(phone ? 5500 : 10000);

    // The feet should still be on the ground with the standard rig at rest.
    for (const foot of [rig.bones.footL, rig.bones.footR]) {
      expect(new T.Box3().setFromObject(foot).min.y).toBeCloseTo(0, 5);
    }
    const bounds = (bone: string) => new T.Box3().setFromObject(rig.root.getObjectByName('BayAthlete_' + bone)!);
    for (const side of ['L', 'R'] as const) {
      rig.bones[`upperArm${side}`].rotation.x = -0.7;
      rig.bones[`lowerArm${side}`].rotation.x = -0.85;
      rig.bones[`hand${side}`].rotation.z = 0.3;
      rig.root.updateMatrixWorld(true);
      expect(bounds('chest').intersectsBox(bounds('upperArm' + side))).toBe(true);
      expect(bounds('upperArm' + side).intersectsBox(bounds('lowerArm' + side))).toBe(true);
      expect(bounds('lowerArm' + side).intersectsBox(bounds('hand' + side))).toBe(true);
    }
    dispose();
    dispose();
    expect(released).toHaveBeenCalledTimes(meshes.length + 1);
    expect(meshes.every((mesh) => !mesh.parent)).toBe(true);
    expect(rig.gripR.parent).toBe(rig.bones.handR);
    expect(rig.gripL.parent).toBe(rig.bones.handL);
  });
});
