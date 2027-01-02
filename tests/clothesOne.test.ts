import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { dressPerson, measureGarmentClearance } from '../src/experimental/cloth';

function makeCylSkinned(
  name: string,
  radius: number,
  yBot: number,
  yTop: number,
  skeleton: THREE.Skeleton,
  boneName: string,
  armTip = false,
): THREE.SkinnedMesh {
  const geo = new THREE.CylinderGeometry(radius, radius, yTop - yBot, 16, 12, true);
  geo.translate(0, (yBot + yTop) * 0.5, 0);
  const count = geo.attributes.position.count;
  const bi = skeleton.bones.findIndex((b) => b.name === boneName);
  const armBi = skeleton.bones.findIndex((b) => b.name === 'upperArmL');
  const si = new Uint16Array(count * 4);
  const sw = new Float32Array(count * 4);
  for (let i = 0; i < count; i++) {
    const x = geo.attributes.position.getX(i);
    const useArm = armTip && x > radius * 0.8 && geo.attributes.position.getY(i) < yBot + 0.06;
    si[i * 4] = useArm ? armBi : bi;
    sw[i * 4] = 1;
  }
  geo.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(si, 4));
  geo.setAttribute('skinWeight', new THREE.Float32BufferAttribute(sw, 4));
  const mesh = new THREE.SkinnedMesh(geo, new THREE.MeshBasicMaterial());
  mesh.name = name;
  mesh.bind(skeleton, new THREE.Matrix4());
  return mesh;
}

describe('dressPerson (Job 319 redo: finished-garment wrapper)', () => {
  it('adds zero triangles, leaves vertices above hangLineY and sleeve bones untouched, and clears real under-mesh', () => {
    const root = new THREE.Group();
    const hips = new THREE.Bone();
    hips.name = 'hips';
    hips.position.set(0, 1.0, 0);
    const arm = new THREE.Bone();
    arm.name = 'upperArmL';
    arm.position.set(0.2, 0.35, 0);
    hips.add(arm);
    root.add(hips);
    const skeleton = new THREE.Skeleton([hips, arm]);

    // Finished garment jacket cylinder (0.95..1.35 m), slightly tight over a protruding under-mesh leg cylinder.
    const garment = makeCylSkinned('Jacket', 0.145, 0.95, 1.35, skeleton, 'hips', true);
    const under = makeCylSkinned('Trousers', 0.16, 0.85, 1.15, skeleton, 'hips', false);
    root.add(garment, under);
    root.updateMatrixWorld(true);

    const restCopy = new Float32Array(garment.geometry.attributes.position.array);
    const origTris = garment.geometry.index!.count / 3;
    const before = measureGarmentClearance(garment, [under], { hangLineY: 1.1, blendSkip: 0.01 });
    expect(before.penetratingCount).toBeGreaterThan(0);

    const dressed = dressPerson(garment, {
      hangLineY: 1.1,
      blendHeight: 0.08,
      underMeshes: [under],
      clearance: 0.008,
      gravity: 0,
    });
    expect(dressed.stats.addedTriangles).toBe(0);
    expect(dressed.stats.triangleCount).toBe(origTris);
    expect(dressed.stats.activeVertices).toBeGreaterThan(0);

    for (let f = 0; f < 4; f++) dressed.step(1 / 60, { x: 2.0, y: 0, z: 0 });
    const after = dressed.measureClearance({ blendSkip: 0.08 });
    expect(after.penetratingCount).toBe(0);
    expect(after.minClearanceM).toBeGreaterThanOrEqual(0);

    // Verify upper torso (y >= hangLineY) and excluded sleeve vertices did NOT move.
    const pos = garment.geometry.attributes.position;
    const si = garment.geometry.attributes.skinIndex;
    for (let i = 0; i < pos.count; i++) {
      const ry = restCopy[i * 3 + 1];
      const isArm = si.getComponent(i, 0) === 1;
      if (ry >= 1.1 || isArm) {
        expect(pos.getX(i)).toBeCloseTo(restCopy[i * 3], 6);
        expect(pos.getY(i)).toBeCloseTo(restCopy[i * 3 + 1], 6);
        expect(pos.getZ(i)).toBeCloseTo(restCopy[i * 3 + 2], 6);
      }
    }

    dressed.dispose();
    for (let i = 0; i < pos.count; i++) {
      expect(pos.getX(i)).toBeCloseTo(restCopy[i * 3], 6);
    }
  });
});
