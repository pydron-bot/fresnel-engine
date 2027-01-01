/**
 * Job 361: verify opt-in helper joints & `keepHandsOut` on `CharacterBatch` and humanoid rigs
 * preserve identical vertex layouts, keep `lod === 1` far meshes untouched on original bones,
 * and stay strictly off by default.
 */
import { describe, expect, it } from 'vitest';
import * as THREE from 'three/webgpu';
import { CharacterBatch } from '../src/assets/characterBatch';
import { bodySkeleton } from '../examples/curbside-city/people/skeleton';
import {
  attachHumanoidHelpers,
  bindHumanoidHelpers,
  createHandGuard,
  dimsFromRig,
  HUMANOID_BONES,
  humanoidDims,
} from '../src/assets/humanoid/index';

function buildSyntheticHumanoid(withFarLod = true, useBone = true): THREE.Group {
  const root = new THREE.Group();
  root.name = 'root';
  const dims = humanoidDims({ shoulders: 1.15, depth: 1.25 });
  const map = new Map<string, THREE.Object3D>();
  for (const name of HUMANOID_BONES) {
    const b = useBone ? new THREE.Bone() : new THREE.Object3D();
    b.name = name;
    b.position.copy(dims.offsets[name]);
    map.set(name, b);
  }
  root.add(map.get('hips')!);
  map.get('hips')!.add(map.get('spine')!, map.get('thighL')!, map.get('thighR')!);
  map.get('spine')!.add(map.get('chest')!);
  map.get('chest')!.add(map.get('neck')!, map.get('upperArmL')!, map.get('upperArmR')!);
  map.get('neck')!.add(map.get('head')!);
  map.get('upperArmL')!.add(map.get('lowerArmL')!);
  map.get('lowerArmL')!.add(map.get('handL')!);
  map.get('upperArmR')!.add(map.get('lowerArmR')!);
  map.get('lowerArmR')!.add(map.get('handR')!);
  map.get('thighL')!.add(map.get('shinL')!);
  map.get('shinL')!.add(map.get('footL')!);
  map.get('thighR')!.add(map.get('shinR')!);
  map.get('shinR')!.add(map.get('footR')!);

  const addPart = (boneName: string, geo: THREE.BufferGeometry, slot: string, lod: number) => {
    const mat = new THREE.MeshStandardMaterial({ name: `char_${slot}`, color: 0x808080 });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.name = `${boneName}_${slot}_${lod}`;
    mesh.userData.lod = lod;
    map.get(boneName)!.add(mesh);
  };
  for (const lod of withFarLod ? [0, 1] : [0]) {
    addPart('hips', new THREE.BoxGeometry(0.32, 0.22, 0.26), 'pants', lod);
    addPart('spine', new THREE.BoxGeometry(0.34, 0.24, 0.28), 'shirt', lod);
    addPart('chest', new THREE.BoxGeometry(0.38, 0.26, 0.28), 'shirt', lod);
    addPart('head', new THREE.BoxGeometry(0.18, 0.22, 0.18), 'skin', lod);
    addPart('upperArmL', new THREE.CylinderGeometry(0.06, 0.055, dims.upperArm, 6).translate(0, -dims.upperArm * 0.5, 0), 'shirt', lod);
    addPart('lowerArmL', new THREE.CylinderGeometry(0.05, 0.045, dims.lowerArm, 6).translate(0, -dims.lowerArm * 0.5, 0), 'skin', lod);
    addPart('upperArmR', new THREE.CylinderGeometry(0.06, 0.055, dims.upperArm, 6).translate(0, -dims.upperArm * 0.5, 0), 'shirt', lod);
    addPart('lowerArmR', new THREE.CylinderGeometry(0.05, 0.045, dims.lowerArm, 6).translate(0, -dims.lowerArm * 0.5, 0), 'skin', lod);
    addPart('thighL', new THREE.CylinderGeometry(0.08, 0.065, dims.thigh, 6).translate(0, -dims.thigh * 0.5, 0), 'pants', lod);
    addPart('shinL', new THREE.CylinderGeometry(0.06, 0.05, dims.shin, 6).translate(0, -dims.shin * 0.5, 0), 'pants', lod);
    addPart('thighR', new THREE.CylinderGeometry(0.08, 0.065, dims.thigh, 6).translate(0, -dims.thigh * 0.5, 0), 'pants', lod);
    addPart('shinR', new THREE.CylinderGeometry(0.06, 0.05, dims.shin, 6).translate(0, -dims.shin * 0.5, 0), 'pants', lod);
  }
  root.updateMatrixWorld(true);
  return root;
}

function layoutOf(geo: THREE.BufferGeometry): Record<string, number> {
  const out: Record<string, number> = {};
  for (const k of Object.keys(geo.attributes).sort()) {
    out[k] = geo.getAttribute(k).itemSize;
  }
  return out;
}

describe('Job 361 — Curbside bodies (helper joints + keepHandsOut)', () => {
  it('keeps identical vertex attribute layout on CharacterBatch and leaves far LOD on original bones', () => {
    const plain = new CharacterBatch('', 'test-plain', 4, 16, true);
    plain.useModel(buildSyntheticHumanoid(true), []);

    const enhanced = new CharacterBatch('', 'test-helpers', 4, 16, true);
    enhanced.helpers = true;
    enhanced.bodyCapsules = true;
    enhanced.useModel(buildSyntheticHumanoid(true), []);

    // Identical vertex attribute layout -> zero new WebGPU pipelines.
    expect(layoutOf(enhanced.mesh.geometry)).toEqual(layoutOf(plain.mesh.geometry));
    expect(layoutOf(enhanced.farMesh.geometry)).toEqual(layoutOf(plain.farMesh.geometry));

    // Near mesh uses helper bones (>= 18), while far LOD strictly keeps original bones (< 18).
    const nearBones = enhanced.mesh.geometry.getAttribute('aBone') as THREE.BufferAttribute;
    let helperRefsNear = 0;
    for (let i = 0; i < nearBones.count; i++) {
      if (nearBones.getY(i) >= HUMANOID_BONES.length && nearBones.getZ(i) > 0) helperRefsNear++;
    }
    expect(helperRefsNear).toBeGreaterThan(0);

    const farBones = enhanced.farMesh.geometry.getAttribute('aBone') as THREE.BufferAttribute;
    let helperRefsFar = 0;
    for (let i = 0; i < farBones.count; i++) {
      if (farBones.getX(i) >= HUMANOID_BONES.length || (farBones.getY(i) >= HUMANOID_BONES.length && farBones.getZ(i) > 0)) {
        helperRefsFar++;
      }
    }
    expect(helperRefsFar).toBe(0);

    // Capsules were fitted once before rigid parts were stripped.
    const model = enhanced.create();
    expect(model.capsules).not.toBeNull();
    expect(model.capsules!.length).toBeGreaterThanOrEqual(3);

    plain.dispose();
    enhanced.dispose();
  });

  it('dimsFromRig and bindHumanoidHelpers work cleanly on cloned rigs', () => {
    const rig = buildSyntheticHumanoid(false);
    const dims = dimsFromRig(rig);
    expect(dims.hipY).toBeCloseTo(0.92, 2);
    const attached = attachHumanoidHelpers(rig, dims, THREE.Bone);
    expect(attached.list.length).toBe(26);

    const cloned = rig.clone(true);
    const updater = bindHumanoidHelpers(cloned, dims);
    expect(updater).not.toBeNull();
    const shinL = cloned.getObjectByName('shinL')!;
    shinL.rotation.x = 1.6;
    updater!();
    const kneeBulge = cloned.getObjectByName('kneeBulgeL')!;
    expect(kneeBulge.scale.x).toBeGreaterThan(1.05);
  });

  it('createHandGuard pushes inward hands out of the torso cleanly', () => {
    const rig = buildSyntheticHumanoid(false);
    const guard = createHandGuard(rig);
    const upperR = rig.getObjectByName('upperArmR')!;
    const lowerR = rig.getObjectByName('lowerArmR')!;
    const handR = rig.getObjectByName('handR')!;
    // Drive right arm straight across the belly.
    upperR.rotation.set(-0.35, 0, -0.55);
    lowerR.rotation.set(-1.35, 0, -0.25);
    rig.updateMatrixWorld(true);
    const before = new THREE.Vector3();
    handR.getWorldPosition(before);
    guard.apply(0);
    rig.updateMatrixWorld(true);
    const after = new THREE.Vector3();
    handR.getWorldPosition(after);
    expect(Math.hypot(after.x, after.z)).toBeGreaterThanOrEqual(Math.hypot(before.x, before.z) - 1e-4);
    expect(Number.isFinite(after.x) && Number.isFinite(after.y) && Number.isFinite(after.z)).toBe(true);
  });

  it('preserves bodySkeleton bone names on Object3D GLB rigs with helpers enabled', () => {
    const plain = new CharacterBatch('', 'test-obj-plain', 4, 16, true);
    plain.useModel(buildSyntheticHumanoid(true, false), []);

    const enhanced = new CharacterBatch('', 'test-obj-helpers', 4, 16, true);
    enhanced.helpers = true;
    enhanced.bodyCapsules = true;
    enhanced.useModel(buildSyntheticHumanoid(true, false), []);

    const skPlain = bodySkeleton(plain.create().cloneRig()!);
    const skEnhanced = bodySkeleton(enhanced.create().cloneRig()!);
    expect(skEnhanced.names).toEqual(skPlain.names);
    expect(skEnhanced.bone('shinL')).toBeGreaterThanOrEqual(0);
    expect(skEnhanced.bone('footR')).toBeGreaterThanOrEqual(0);

    plain.dispose();
    enhanced.dispose();
  });
});
