import { describe, expect, it } from 'vitest';
import * as THREE from 'three/webgpu';
import { PropInstancer } from '../src/world/propInstancer';

/**
 * Direct unit checks for Job 239 `PropInstancer` near-camera detailed street furniture
 * (without needing a network loader — exercises the real mask/merged/knock/dynamic/night logic).
 */
describe('PropInstancer near street furniture (Job 239)', () => {
  it('routes near placed instances, dynamic knocked copies, glow boxes, and night emissive cleanly', () => {
    const scene = new THREE.Scene();
    const inst = new PropInstancer(scene, [
      { kind: 'vending_machine', x: 5, z: 0, heading: 0 },
      { kind: 'vending_machine', x: 90, z: 0, heading: 0 },
      { kind: 'trash_bin', x: 6, z: 2, heading: 0 },
    ]);
    try {
      // Seed coarse GLB batches matching the 3 placed props.
      const anyInst = inst as unknown as {
        glbBatches: Array<Record<string, unknown>>;
        batchByKind: Map<string, Record<string, unknown>>;
        propBatch: Array<Record<string, unknown> | null>;
        propLocal: Int32Array;
        nearBatches: Array<Record<string, unknown>>;
        nearByKind: Map<string, Record<string, unknown>>;
        nearMat: THREE.MeshStandardNodeMaterial | null;
        nearRadius: number;
        nearEnterR2: number;
        glowPropMesh: THREE.InstancedMesh | null;
        syncGlowBoxes: () => void;
        recull: () => void;
      };
      const makeCoarse = (kind: string, coords: Array<[number, number]>) => {
        const mesh = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshStandardNodeMaterial(), coords.length + 48);
        const data = new Float32Array(coords.length * 5);
        coords.forEach(([x, z], i) => { data[i * 5] = x; data[i * 5 + 2] = z; data[i * 5 + 4] = 1; });
        const b = {
          kind, mesh, data, total: coords.length, defaultCastShadow: false,
          hidden: new Uint8Array(coords.length), vis: coords.length, dyn: 0, lastDyn: 0, fullDirty: true,
          slots: new Int32Array(coords.length).fill(-1),
        };
        anyInst.glbBatches.push(b);
        anyInst.batchByKind.set(kind, b);
        return b;
      };
      const bv = makeCoarse('vending_machine', [[5, 0], [90, 0]]);
      const bt = makeCoarse('trash_bin', [[6, 2]]);
      anyInst.propBatch = [bv, bv, bt];
      anyInst.propLocal = new Int32Array([0, 1, 0]);

      const nearMat = new THREE.MeshStandardNodeMaterial({ emissive: 0xffffff, emissiveIntensity: 0.1 });
      const nearVending = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), nearMat, 50);
      const nbV = { kind: 'vending_machine', mesh: nearVending, parent: bv, capacity: 2, vis: 0, dyn: 0, lastDyn: 0, fullDirty: true, mask: new Uint8Array(2) };
      anyInst.nearBatches.push(nbV);
      anyInst.nearByKind.set('vending_machine', nbV);
      anyInst.nearMat = nearMat;
      anyInst.nearRadius = 30;
      anyInst.nearEnterR2 = 900;
      anyInst.syncGlowBoxes();

      // 1. Floating vending glow box hidden once near vending_machine attaches
      const gm = anyInst.glowPropMesh!;
      expect(gm).toBeTruthy();
      const mat0 = new THREE.Matrix4();
      gm.getMatrixAt(0, mat0);
      expect(new THREE.Vector3().setFromMatrixScale(mat0).length()).toBe(0);

      // 2. Near/far swap partitions cleanly: x=5 in near (1), x=90 in coarse (1)
      inst.updateCulling(0, 0, 200);
      expect(nbV.vis).toBe(1);
      expect(bv.vis).toBe(1);
      expect(inst.nearKindCount).toBe(1);
      expect(inst.nearInstanceCount).toBe(1);

      // 3. Knocking the near vending machine hides it in near batch; restoring brings it back
      inst.knock(0);
      expect(nbV.vis).toBe(0);
      inst.restore(0);
      expect(nbV.vis).toBe(1);

      // 4. Flying knocked copy near camera routes into the fine nearBatch!
      inst.beginDynamic();
      const flyNear = new THREE.Matrix4().makeTranslation(8, 2, 0);
      const flyFar = new THREE.Matrix4().makeTranslation(140, 2, 0);
      inst.addMatrix('vending_machine', flyNear);
      inst.addMatrix('vending_machine', flyFar);
      inst.endDynamic();
      expect(nbV.dyn).toBe(1);
      expect(bv.dyn).toBe(1);
      expect(inst.dynamicCount).toBe(2);

      // 5. Night glow smoothly ramps vending emissive intensity
      inst.update(0);
      const dayE = nearMat.emissiveIntensity;
      inst.update(1);
      const nightE = nearMat.emissiveIntensity;
      expect(nightE).toBeGreaterThan(dayE + 1.0);
    } finally {
      inst.dispose();
    }
  });
});
