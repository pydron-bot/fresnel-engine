import { describe, expect, it, vi } from 'vitest';
import * as T from 'three/webgpu';
import { addCharacterDetail } from '../examples/bay/characterDetail';
import { buildHumanoidRig, humanoidDims } from '../src/assets/humanoid/rig';

describe('Bay close-up actor', () => {
  it.each([true, false])(
    'batches by joint, aligns the soles and releases textures and geometry (phone %s)',
    (phone) => {
      const rig = buildHumanoidRig(humanoidDims());
      const dispose = addCharacterDetail(rig, phone);
      const meshes: T.Mesh[] = [];
      rig.root.traverse((obj) => {
        if ((obj as T.Mesh).isMesh) meshes.push(obj as T.Mesh);
      });
      expect(meshes).toHaveLength(17);
      expect(new Set(meshes.map((mesh) => mesh.parent)).size).toBe(17);
      const materials = new Set(meshes.map((mesh) => mesh.material as T.MeshStandardMaterial));
      expect(materials.size).toBe(2);
      const released = vi.fn();
      for (const mat of materials) mat.addEventListener('dispose', released);
      const fabric = Array.from(materials).find((m) => m.normalMap)!;
      const skin = Array.from(materials).find((m) => !m.normalMap)!;
      expect(fabric.roughnessMap).toBe(fabric.map);
      expect(skin.roughness).toBeLessThan(fabric.roughness);
      expect(rig.root.getObjectByName('BayAthlete_head')).toHaveProperty('material', skin);
      expect(rig.root.getObjectByName('BayAthlete_chest')).toHaveProperty('material', fabric);
      for (const map of [fabric.map!, fabric.normalMap!]) {
        if (!(map instanceof T.DataTexture)) throw new Error('Expected a generated fabric texture');
        expect(map.image.width).toBe(phone ? 64 : 128);
        expect(map.wrapS).toBe(T.RepeatWrapping);
        expect(map.wrapT).toBe(T.RepeatWrapping);
        expect(map.generateMipmaps).toBe(true);
        const data = map.image.data as Uint8Array;
        const redChannel = data.filter((_, i) => i % 4 === 0);
        expect(new Set(redChannel).size).toBeGreaterThan(3);
        map.addEventListener('dispose', released);
      }
      let triangles = 0;
      for (const mesh of meshes) {
        expect(mesh.castShadow).toBe(!phone);
        const geometry = mesh.geometry;
        const position = geometry.getAttribute('position');
        expect(geometry.getAttribute('color').count).toEqual(position.count);
        expect(position.array.every(Number.isFinite)).toBe(true);
        if (mesh.material === fabric) {
          const uv = geometry.getAttribute('uv');
          expect(uv.count).toBe(position.count);
          expect(uv.array.every(Number.isFinite)).toBe(true);
        }
        expect(geometry.getAttribute('normal').array.every(Number.isFinite)).toBe(true);
        geometry.addEventListener('dispose', released);
        triangles += geometry.index!.count / 3;
      }
      // Includes the sculpted hair and eyelids, finger bends, garment folds and footwear.
      expect(triangles).toBeLessThan(phone ? 7000 : 12000);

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
      expect(released).toHaveBeenCalledTimes(meshes.length + materials.size + 2);
      expect(meshes.every((mesh) => !mesh.parent)).toBe(true);
      expect(rig.gripR.parent).toBe(rig.bones.handR);
      expect(rig.gripL.parent).toBe(rig.bones.handL);
    },
  );
});
