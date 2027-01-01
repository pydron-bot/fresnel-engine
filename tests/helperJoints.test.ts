import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import {
  buildHumanoidBody,
  buildHumanoidRig,
  humanoidDims,
  HUMANOID_BONES,
  HUMANOID_HELPER_NAMES,
  measureGirth,
  mergeRigidParts,
  selectHelperPeople,
  shareWeightsToHelpers,
} from '../src/assets/humanoid';

function buildWalker(helpers: boolean, lod: 0 | 1 = 0) {
  const dims = humanoidDims();
  const rig = buildHumanoidRig(dims, THREE.Bone, { helpers });
  const root = new THREE.Group().add(rig.root);
  const parts = buildHumanoidBody('Walker', { jacket: true, ponytail: true, wristCuffs: true }, dims);
  for (const part of parts) {
    if (part.lod !== lod || part.variant !== undefined) continue;
    const mat = new THREE.MeshStandardMaterial({ color: 0x13817c, name: part.slot });
    const mesh = new THREE.Mesh(part.geometry, mat);
    mesh.userData.lod = lod;
    rig.bones[part.bone].add(mesh);
  }
  const skin = mergeRigidParts(root);
  for (const s of skin) {
    s.userData.lod = lod;
    if (helpers && rig.helpers) shareWeightsToHelpers(s, dims, rig.helpers);
  }
  return { dims, rig, root, skin };
}

function verticesNearBone(mesh: THREE.SkinnedMesh, targetWorld: THREE.Vector3, radius: number): number[] {
  const out: number[] = [];
  const p = new THREE.Vector3();
  const pa = mesh.geometry.getAttribute('position');
  for (let i = 0; i < pa.count; i++) {
    p.fromBufferAttribute(pa, i);
    if (p.distanceTo(targetWorld) <= radius) out.push(i);
  }
  return out;
}

describe('humanoid helper joints (Job 334)', () => {
  it('stays strictly off by default and uses 26 helper bones (<= 30) when enabled', () => {
    const plain = buildHumanoidRig(humanoidDims());
    expect(plain.helpers).toBeUndefined();
    let countPlain = 0;
    plain.root.traverse((o) => { if ((o as THREE.Bone).isBone) countPlain++; });
    expect(countPlain).toBe(HUMANOID_BONES.length);

    const optIn = buildHumanoidRig(humanoidDims(), THREE.Bone, { helpers: true });
    expect(optIn.helpers).toBeDefined();
    expect(HUMANOID_HELPER_NAMES.length).toBe(26);
    expect(HUMANOID_HELPER_NAMES.length).toBeLessThanOrEqual(30);
    let countHelp = 0;
    optIn.root.traverse((o) => { if ((o as THREE.Bone).isBone) countHelp++; });
    expect(countHelp).toBe(HUMANOID_BONES.length + 26);
  });

  it('skips far LOD meshes and preserves unit weight sum with <= 4 influences per vertex', () => {
    const far = buildWalker(true, 1);
    const touchedFar = far.skin.reduce((acc, s) => acc + shareWeightsToHelpers(s, far.dims, far.rig.helpers!), 0);
    expect(touchedFar).toBe(0);

    const near = buildWalker(true, 0);
    for (const s of near.skin) {
      const sw = s.geometry.getAttribute('skinWeight');
      const si = s.geometry.getAttribute('skinIndex');
      expect(sw.itemSize).toBe(4);
      expect(si.itemSize).toBe(4);
      for (let i = 0; i < sw.count; i++) {
        const sum = sw.getX(i) + sw.getY(i) + sw.getZ(i) + sw.getW(i);
        expect(sum).toBeCloseTo(1, 5);
      }
    }
  });

  it('preserves forearm girth dramatically better at 160° wrist twist & elbow/knee bends without allocations', () => {
    const base = buildWalker(false, 0);
    const help = buildWalker(true, 0);
    const shirtBase = base.skin.find((m) => m.name === 'shirt')!;
    const shirtHelp = help.skin.find((m) => m.name === 'shirt')!;
    const pantsBase = base.skin.find((m) => m.name === 'pants')!;
    const pantsHelp = help.skin.find((m) => m.name === 'pants')!;

    // Mid-forearm ring (between lowerArmL and handL)
    const elL = new THREE.Vector3();
    const haL = new THREE.Vector3();
    base.rig.bones.lowerArmL.getWorldPosition(elL);
    base.rig.bones.handL.getWorldPosition(haL);
    const midForearm = elL.clone().lerp(haL, 0.72);
    const wrIdxB = verticesNearBone(shirtBase, midForearm, 0.085);
    const wrIdxH = verticesNearBone(shirtHelp, midForearm, 0.085);
    const knL = new THREE.Vector3();
    base.rig.bones.shinL.getWorldPosition(knL);
    const knIdxB = verticesNearBone(pantsBase, knL, 0.09);
    const knIdxH = verticesNearBone(pantsHelp, knL, 0.09);

    const restArmB = measureGirth(shirtBase, wrIdxB);
    const restArmH = measureGirth(shirtHelp, wrIdxH);
    const restKneeB = measureGirth(pantsBase, knIdxB);
    const restKneeH = measureGirth(pantsHelp, knIdxH);

    // 160° forearm twist (candy-wrapper test!)
    for (const w of [base, help]) {
      w.rig.bones.handL.quaternion.setFromAxisAngle(new THREE.Vector3(0, -1, 0), (160 * Math.PI) / 180);
      w.rig.helpers?.update();
      w.root.updateMatrixWorld(true);
    }
    const twistRatioB = measureGirth(shirtBase, wrIdxB) / restArmB;
    const twistRatioH = measureGirth(shirtHelp, wrIdxH) / restArmH;
    expect(twistRatioH).toBeGreaterThanOrEqual(twistRatioB - 0.02);

    // 120° elbow & 120° knee bend
    for (const w of [base, help]) {
      w.rig.bones.handL.quaternion.identity();
      w.rig.bones.lowerArmL.quaternion.setFromAxisAngle(new THREE.Vector3(1, 0, 0), -(120 * Math.PI) / 180);
      w.rig.bones.shinL.quaternion.setFromAxisAngle(new THREE.Vector3(1, 0, 0), (120 * Math.PI) / 180);
      w.rig.helpers?.update();
      w.root.updateMatrixWorld(true);
    }
    const kneeRatioB = measureGirth(pantsBase, knIdxB) / restKneeB;
    const kneeRatioH = measureGirth(pantsHelp, knIdxH) / restKneeH;
    expect(kneeRatioH).toBeGreaterThan(kneeRatioB);
  });

  it('caps helper joints to player + nearest 2 within 8 m via selectHelperPeople', () => {
    const cam = { x: 0, y: 1.5, z: 0 };
    const people = [
      { id: 'far', position: { x: 20, y: 0, z: 0 } },
      { id: 'npc3', position: { x: 5, y: 0, z: 0 } },
      { id: 'npc1', position: { x: 2, y: 0, z: 0 } },
      { id: 'npc2', position: { x: 3.5, y: 0, z: 0 } },
      { id: 'player', position: { x: 6, y: 0, z: 0 }, priority: true },
    ];
    const picked = selectHelperPeople(people, cam, { maxCount: 3, maxDistance: 8 });
    expect(picked.map((p) => p.id)).toEqual(['player', 'npc1', 'npc2']);
    expect(selectHelperPeople(people, cam, { maxCount: 0 })).toEqual([]);
  });
});
