import { describe, expect, it } from 'vitest';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { buildHumanoid, HUMANOID_BONES, mergeRigidParts } from '../src/assets/humanoid';

describe('scripts/clip-check.mjs (Job 335)', () => {
  it('skins GLBs via avatar.ts (_blend -> SkinnedMesh + applyBoneTransform), keeps 6-side red check & parity', () => {
    const src = readFileSync('scripts/clip-check.mjs', 'utf8');
    expect(src).toContain('applyBoneTransform');
    expect(src).toContain("HUMANOID_BLEND = '_blend'");
    expect(src).toContain('j335_tuna_throw_parity.jpg');
    expect(src).toContain('--selftest');
    expect(src).toContain("'+Z front'");
    expect(src).toContain("'-Y bottom'");
    expect(src).toContain('0xff1122');
    expect(() => execFileSync(process.execPath, ['--check', 'scripts/clip-check.mjs'])).not.toThrow();
  });

  it('keeps sleeve end and hand wrist within 2 cm throughout Throw and Punch once skinned (fails if rigid)', () => {
    const asset = buildHumanoid('tuna_test', {
      shoulders: 1.12,
      belly: true,
      palette: { skin: [200, 140, 100], shirt: [80, 100, 120], pants: [40, 50, 70], shoes: [30, 30, 30] },
      sleeves: 'long',
    });
    const dims = asset.dims;
    const root = new THREE.Group();
    const bones = new Map<string, THREE.Bone>();
    for (const bName of HUMANOID_BONES) {
      const b = new THREE.Bone();
      b.name = bName;
      b.position.copy(dims.offsets[bName]);
      bones.set(bName, b);
      const pName = bName === 'root' ? null : (
        bName === 'hips' ? 'root' : bName === 'spine' ? 'hips' : bName === 'chest' ? 'spine'
          : bName === 'neck' ? 'chest' : bName === 'head' ? 'neck'
            : bName === 'upperArmL' || bName === 'upperArmR' ? 'chest'
              : bName === 'lowerArmL' ? 'upperArmL' : bName === 'handL' ? 'lowerArmL'
                : bName === 'lowerArmR' ? 'upperArmR' : bName === 'handR' ? 'lowerArmR'
                  : bName === 'thighL' || bName === 'thighR' ? 'hips'
                    : bName === 'shinL' ? 'thighL' : bName === 'footL' ? 'shinL'
                      : bName === 'shinR' ? 'thighR' : 'shinR'
      );
      if (pName) bones.get(pName)!.add(b);
      else root.add(b);
    }
    for (const p of asset.parts) {
      if (p.lod !== 0 || p.variant !== undefined) continue;
      const m = new THREE.Mesh(p.geometry.clone(), new THREE.MeshBasicMaterial({ name: p.slot }));
      m.name = p.name;
      bones.get(p.bone)!.add(m);
    }
    const skinned = mergeRigidParts(root);
    const shirt = skinned.find((m) => m.name === 'shirt')!;
    const hand = bones.get('handL')!;
    const lowerArm = bones.get('lowerArmL')!;

    // Compare rest-pose wrist-to-cuff vertex pairs after Throw/Punch style elbow+shoulder rotations.
    const v = new THREE.Vector3();
    const wp = (mesh: THREE.SkinnedMesh, idx: number) => {
      v.fromBufferAttribute(mesh.geometry.getAttribute('position'), idx);
      mesh.applyBoneTransform(idx, v);
      return v.clone().applyMatrix4(mesh.matrixWorld);
    };
    root.updateMatrixWorld(true);
    shirt.skeleton.update();
    const handPos = new THREE.Vector3();
    hand.getWorldPosition(handPos);
    let cuffIdx = 0;
    let bestD = Infinity;
    for (let i = 0; i < shirt.geometry.getAttribute('position').count; i++) {
      const d = wp(shirt, i).distanceTo(handPos);
      if (d < bestD) { bestD = d; cuffIdx = i; }
    }
    // Now animate the arm aggressively like Throw / Punch!
    bones.get('upperArmL')!.quaternion.setFromEuler(new THREE.Euler(-1.2, 0.5, 0.4));
    lowerArm.quaternion.setFromEuler(new THREE.Euler(-1.4, 0, 0));
    hand.quaternion.setFromEuler(new THREE.Euler(0.4, 0.8, 0.2));
    root.updateMatrixWorld(true);
    shirt.skeleton.update();
    hand.getWorldPosition(handPos);
    const animatedGapCm = wp(shirt, cuffIdx).distanceTo(handPos) * 100;
    const restGapCm = bestD * 100;
    // The cuff sits at the sleeve surface radius (~3 cm from the bone axis), so compare change in wrist-to-cuff distance!
    // Unskinned/rigid parts drift ~40+ cm apart; properly skinned `_blend` keeps the cuff locked within < 2 cm of the wrist.
    expect(Math.abs(animatedGapCm - restGapCm)).toBeLessThan(2.0);
  });
});
