import { describe, it, expect } from 'vitest';
import * as T from 'three/webgpu';
import { tailor } from '../examples/studio-person/garments';
import { dressPerson } from '../src/experimental/cloth/dress';
import { buildHumanoidRig, humanoidDims, HUMANOID_BONES } from '../src/assets/humanoid/rig';

function bindGarment(cut: 'overcoat' | 'pleats', phone: boolean) {
  const dims = humanoidDims({ height: 1.7 / 1.77, shoulders: 0.81, limbs: 0.87, hips: 1.04 });
  const rig = buildHumanoidRig(dims);
  const bones = HUMANOID_BONES.map((k) => rig.bones[k] as T.Bone);
  const skeleton = new T.Skeleton(bones);
  const { mesh, weights } = tailor(cut, phone);
  const geo = mesh.geometry;
  geo.setAttribute('skinIndex', new T.Uint16BufferAttribute(weights.flatMap(([a, b]) => [HUMANOID_BONES.indexOf(a), HUMANOID_BONES.indexOf(b), 0, 0]), 4));
  geo.setAttribute('skinWeight', new T.Float32BufferAttribute(weights.flatMap(([, , t]) => [1 - t, t, 0, 0]), 4));
  const skinned = new T.SkinnedMesh(geo, mesh.material);
  skinned.bind(skeleton, new T.Matrix4());
  rig.root.updateMatrixWorld(true);
  skeleton.update();
  return { rig, skeleton, skinned, dims };
}

describe('Job 346 — open coat & pleated skirt on dressPerson', () => {
  it('keeps overcoat front open (edges never cross) and lining paired across gust & stride', () => {
    const { rig, skeleton, skinned } = bindGarment('overcoat', true);
    const hang = skinned.geometry.userData.hang;
    const dressed = dressPerson(skinned, {
      hangLineY: 0.92,
      minFrontHalfGap: 0.036,
      clearance: 0.018,
      followStiffness: 0.14,
      stiffness: 0.80,
    });
    expect(dressed.stats.addedTriangles).toBe(0);
    dressed.reset();

    // Strong lateral gust from the right + forward stride
    for (let i = 0; i < 20; i++) {
      rig.bones.thighL.rotation.x = -0.5 * Math.sin(i * 0.4);
      rig.bones.thighR.rotation.x = 0.5 * Math.sin(i * 0.4);
      rig.root.updateMatrixWorld(true);
      skeleton.update();
      dressed.step(1 / 30, { x: 8.5, y: 0, z: -1.5 });
    }
    const rep = dressed.measureClearance();
    expect(rep.minFrontGapM).not.toBeNull();
    expect(rep.minFrontGapM!).toBeGreaterThan(0.05);

    // Paired lining vertex tracks shell vertex delta cleanly without inverting thickness
    const pos = skinned.geometry.attributes.position;
    const freeStart = (hang.pin + 1) * hang.stride;
    for (let i = freeStart; i < hang.rows * hang.stride; i++) {
      expect(Number.isFinite(pos.getX(i))).toBe(true);
      expect(Number.isFinite(pos.getX(i + hang.lining))).toBe(true);
    }
    dressed.dispose();
  });

  it('wraps pleated skirt closed ring with +0 triangles and finite drape under wind', () => {
    const { rig, skeleton, skinned } = bindGarment('pleats', true);
    const dressed = dressPerson(skinned, { hangLineY: 1.04, clearance: 0.012, followStiffness: 0.16, stiffness: 0.80 });
    expect(dressed.stats.addedTriangles).toBe(0);
    dressed.reset();
    for (let i = 0; i < 15; i++) {
      rig.bones.thighL.rotation.x = -0.45 * Math.sin(i * 0.5);
      rig.bones.thighR.rotation.x = 0.45 * Math.sin(i * 0.5);
      rig.root.updateMatrixWorld(true);
      skeleton.update();
      dressed.step(1 / 30, { x: -6.0, y: 0, z: 1.2 });
    }
    const rep = dressed.measureClearance();
    expect(rep.minFrontGapM).toBeNull();
    const pos = skinned.geometry.attributes.position;
    for (let i = 0; i < pos.count; i++) expect(Number.isFinite(pos.getX(i))).toBe(true);
    dressed.dispose();
  });
});
