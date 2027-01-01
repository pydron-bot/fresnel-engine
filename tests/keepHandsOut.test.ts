import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import {
  buildHumanoidBody,
  buildHumanoidRig,
  createHandGuard,
  fitBodyCapsules,
  humanoidDims,
  mergeRigidParts,
} from '../src/assets/humanoid';

function makeStocky() {
  const dims = humanoidDims({ shoulders: 1.15, depth: 1.45, hips: 1.25 });
  const rig = buildHumanoidRig(dims);
  const root = new THREE.Group().add(rig.root);
  const parts = buildHumanoidBody('Stocky', { jacket: true, wristCuffs: true }, dims);
  for (const p of parts) {
    if (p.lod !== 0 || p.variant !== undefined) continue;
    const mat = new THREE.MeshStandardMaterial({ name: p.slot });
    const m = new THREE.Mesh(p.geometry, mat);
    m.name = p.name;
    rig.bones[p.bone].add(m);
  }
  mergeRigidParts(root);
  return { dims, rig, root };
}

describe('keepHandsOut arm guard (Job 339)', () => {
  it('fits wider capsules from a stocky mesh and pushes a penetrating hand smoothly outside the belly', () => {
    const { rig, root } = makeStocky();
    const caps = fitBodyCapsules(root);
    const spineCap = caps.find((c) => c.boneName === 'spine')!;
    expect(spineCap).toBeDefined();
    expect(spineCap.rz).toBeGreaterThan(0.11);

    const guard = createHandGuard(root, { capsules: caps });
    // Aim upperArmL straight through the spine capsule center so handL genuinely starts deep inside the belly.
    const shPos = new THREE.Vector3();
    const spinePos = new THREE.Vector3();
    rig.bones.upperArmL.getWorldPosition(shPos);
    rig.bones.spine.getWorldPosition(spinePos);
    const dirToBelly = spinePos.clone().add(new THREE.Vector3(0, 0.04, 0.02)).sub(shPos).normalize();
    rig.bones.upperArmL.quaternion.setFromUnitVectors(new THREE.Vector3(0, -1, 0), dirToBelly);
    rig.bones.lowerArmL.quaternion.identity();
    root.updateMatrixWorld(true);
    const before = new THREE.Vector3();
    rig.bones.handL.getWorldPosition(before);
    const upperLenBefore = rig.bones.lowerArmL.position.length();

    guard.apply(0);
    const after = new THREE.Vector3();
    rig.bones.handL.getWorldPosition(after);
    const distBefore = Math.hypot((before.x - spinePos.x) / spineCap.rx, (before.z - spinePos.z) / spineCap.rz);
    const distAfter = Math.hypot((after.x - spinePos.x) / spineCap.rx, (after.z - spinePos.z) / spineCap.rz);
    expect(distBefore).toBeLessThan(1.0);
    expect(distAfter).toBeGreaterThan(distBefore);
    expect(distAfter).toBeGreaterThanOrEqual(1.0);
    // Bone lengths remain exact.
    expect(rig.bones.lowerArmL.position.length()).toBeCloseTo(upperLenBefore, 5);
  });

  it('keeps clean poses untouched and prevents single-frame popping when smoothed', () => {
    const { rig, root } = makeStocky();
    const guard = createHandGuard(root);
    const restQ = rig.bones.upperArmR.quaternion.clone();
    guard.apply(0);
    expect(rig.bones.upperArmR.quaternion.angleTo(restQ)).toBeLessThan(1e-3);

    // Fast penetration into the belly pushes out immediately (zero lag-through), then releases smoothly when clear.
    const shPos = new THREE.Vector3();
    const spinePos = new THREE.Vector3();
    rig.bones.upperArmL.getWorldPosition(shPos);
    rig.bones.spine.getWorldPosition(spinePos);
    const dirToBelly = spinePos.clone().add(new THREE.Vector3(0, 0.04, 0.02)).sub(shPos).normalize();
    rig.bones.upperArmL.quaternion.setFromUnitVectors(new THREE.Vector3(0, -1, 0), dirToBelly);
    rig.bones.lowerArmL.quaternion.identity();
    const qAnim = rig.bones.upperArmL.quaternion.clone();
    guard.apply(1 / 60);
    const pushOut = rig.bones.upperArmL.quaternion.angleTo(qAnim);
    expect(pushOut).toBeGreaterThan(0.05);
    // Clear pose: single 60 Hz frame decays smoothly rather than snapping all the way back to zero.
    rig.bones.upperArmL.quaternion.copy(restQ);
    guard.apply(1 / 60);
    const releaseStep = rig.bones.upperArmL.quaternion.angleTo(restQ);
    expect(releaseStep).toBeGreaterThan(0.01);
    expect(releaseStep).toBeLessThan(pushOut);
  });
});
