/**
 * Job 359 (`feat/clothes-three`): verify seat plane collider, low bending stiffness wool drape
 * under gravity, and honest open-coat clearance measurement (skipping only the open front wedge
 * while still catching real leg-through-side/back-panel penetration).
 */
import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { dressPerson, measureGarmentClearance, type HangSpec } from '../src/experimental/cloth/dress';
import { buildHumanoidRig, humanoidDims, HUMANOID_BONES } from '../src/assets/humanoid/rig';

function makeSkirtMesh(skeleton: THREE.Skeleton, closed: boolean): THREE.SkinnedMesh {
  const rows = 8, pin = 1, stride = closed ? 24 : 21;
  const positions: number[] = [];
  const indices: number[] = [];
  const si: number[] = [];
  const sw: number[] = [];
  const hipsIdx = HUMANOID_BONES.indexOf('hips');
  for (let r = 0; r < rows; r++) {
    const y = 0.96 - (r / (rows - 1)) * 0.50;
    const rad = 0.16 + (r / (rows - 1)) * 0.06;
    for (let c = 0; c < stride; c++) {
      const a = closed ? (c / stride) * Math.PI * 2 : 0.35 + (c / (stride - 1)) * (Math.PI * 2 - 0.70);
      positions.push(Math.sin(a) * rad, y, Math.cos(a) * rad);
      si.push(hipsIdx, 0, 0, 0);
      sw.push(1, 0, 0, 0);
    }
  }
  for (let r = 0; r < rows - 1; r++) {
    const cols = closed ? stride : stride - 1;
    for (let c = 0; c < cols; c++) {
      const c1 = (c + 1) % stride;
      const a = r * stride + c, b = r * stride + c1, d = (r + 1) * stride + c, e = (r + 1) * stride + c1;
      indices.push(a, d, b, b, d, e);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(si, 4));
  geo.setAttribute('skinWeight', new THREE.Float32BufferAttribute(sw, 4));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  geo.userData.hang = { pin, rows, stride, closed, lining: 0 } satisfies HangSpec;
  const mesh = new THREE.SkinnedMesh(geo, new THREE.MeshBasicMaterial());
  mesh.bind(skeleton, new THREE.Matrix4());
  return mesh;
}

describe('Job 359 — sitting clothes (seat plane, wool drape, honest open-coat clearance)', () => {
  it('rests cloth cleanly on the seat plane collider instead of piercing below seat.y', () => {
    const dims = humanoidDims();
    const rig = buildHumanoidRig(dims);
    const bones = HUMANOID_BONES.map((n) => rig.bones[n] as THREE.Bone);
    const skeleton = new THREE.Skeleton(bones);
    const skirt = makeSkirtMesh(skeleton, true);
    const group = new THREE.Group();
    group.add(rig.root, skirt);

    const seatY = 0.47;
    const handle = dressPerson(skirt, {
      hangLineY: 0.90,
      seat: { y: seatY, minX: -0.25, maxX: 0.25, minZ: -0.25, maxZ: 0.25, thickness: 0.01 },
      bendStiffness: 0.04,
      gravity: 9.81,
      gravityScale: 1.0,
      followStiffness: 0.05,
    });
    // Sit down smoothly over 1 s, then settle for 2 s at 60 Hz.
    for (let f = 0; f <= 180; f++) {
      const t = f / 60;
      const u = Math.min(1, t / 1.0);
      const s = u * u * (3 - 2 * u);
      rig.bones.hips.position.set(0, dims.offsets.hips.y - 0.36 * s, -0.04 * s);
      rig.bones.thighL.rotation.set(-1.46 * s, 0, 0.08 * s);
      rig.bones.thighR.rotation.set(-1.46 * s, 0, -0.08 * s);
      rig.bones.shinL.rotation.set(1.48 * s, 0, 0);
      rig.bones.shinR.rotation.set(1.48 * s, 0, 0);
      group.updateMatrixWorld(true);
      skeleton.update();
      handle.step(1 / 60);
    }

    // Every back/seat cloth vertex sitting over the seat must stay at or above seat top (`seatY + 0.01`).
    const pos = skirt.geometry.attributes.position;
    let lowestSeatY = Infinity;
    let backCount = 0;
    const hipY = rig.bones.hips.position.y;
    for (let i = 48; i < pos.count; i++) {
      const x = pos.getX(i), y = pos.getY(i) + (hipY - dims.offsets.hips.y), z = pos.getZ(i) - 0.04;
      if (z < -0.05 && Math.abs(x) <= 0.22 && z >= -0.22) {
        backCount++;
        if (y < lowestSeatY) lowestSeatY = y;
      }
    }
    expect(backCount).toBeGreaterThan(10);
    expect(lowestSeatY).toBeGreaterThanOrEqual(seatY + 0.008);
  });

  it('excludes only open coat front wedge while still detecting real back-panel penetration', () => {
    const dims = humanoidDims();
    const rig = buildHumanoidRig(dims);
    const bones = HUMANOID_BONES.map((n) => rig.bones[n] as THREE.Bone);
    const skeleton = new THREE.Skeleton(bones);
    const coat = makeSkirtMesh(skeleton, false);

    // Put one under-mesh vertex poking through the open front (+Z, inside gap) and one through the back (-Z, illegal!).
    const makeProbe = (x: number, y: number, z: number) => {
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute([x, y, z], 3));
      g.setAttribute('skinIndex', new THREE.Uint16BufferAttribute([HUMANOID_BONES.indexOf('hips'), 0, 0, 0], 4));
      g.setAttribute('skinWeight', new THREE.Float32BufferAttribute([1, 0, 0, 0], 4));
      const m = new THREE.SkinnedMesh(g, new THREE.MeshBasicMaterial());
      m.bind(skeleton, new THREE.Matrix4());
      return m;
    };
    const frontOpenLeg = makeProbe(0.0, 0.72, 0.35);
    const backPokeLeg = makeProbe(0.0, 0.72, -0.35);
    const group = new THREE.Group();
    group.add(rig.root, coat, frontOpenLeg, backPokeLeg);
    group.updateMatrixWorld(true);
    skeleton.update();

    const frontOnly = measureGarmentClearance(coat, [frontOpenLeg], { hangLineY: 0.90 });
    expect(frontOnly.penetratingCount).toBe(0);
    expect(frontOnly.unfilteredPenetratingCount).toBeGreaterThan(0);

    const backOnly = measureGarmentClearance(coat, [backPokeLeg], { hangLineY: 0.90 });
    expect(backOnly.penetratingCount).toBe(1);
  });
});
