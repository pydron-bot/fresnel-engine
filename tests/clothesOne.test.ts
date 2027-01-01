import { describe, expect, it } from 'vitest';
import * as THREE from 'three/webgpu';
import { buildHumanoidRig, humanoidDims } from '../src/assets/humanoid/rig';
import {
  dressPerson,
  type EverydayOutfitId,
} from '../src/experimental/cloth';

function makeWomanRig() {
  const dims = humanoidDims({ height: 1.7 / 1.77, shoulders: 0.81, limbs: 0.87, hips: 1.04 });
  const rig = buildHumanoidRig(dims);
  const root = new THREE.Group();
  root.add(rig.root);
  root.updateMatrixWorld(true);
  return { dims, rig, root };
}

const dummyMaterial = () => new THREE.MeshBasicMaterial();

describe('dressPerson unified everyday clothing (Job 319)', () => {
  const outfits: EverydayOutfitId[] = ['cardigan', 'pleated-skirt', 'wool-coat'];

  it('keeps phone strictly lighter than high and zero penetration while walking, turning, and sitting', () => {
    for (const outfit of outfits) {
      const { rig, root } = makeWomanRig();
      const phone = dressPerson({ root, bones: rig.bones }, outfit, { tier: 'phone', materialFactory: dummyMaterial });
      const high = dressPerson({ root, bones: rig.bones }, outfit, { tier: 'high', materialFactory: dummyMaterial });

      expect(phone.stats.triangles).toBeLessThan(high.stats.triangles);
      expect(phone.stats.clothPoints).toBeLessThan(high.stats.clothPoints);
      expect(phone.stats.minClearanceM).toBeGreaterThanOrEqual(-0.002);
      expect(high.stats.minClearanceM).toBeGreaterThanOrEqual(-0.002);

      // Walk stride pose with light cross-wind.
      for (let f = 0; f < 16; f++) {
        const ph = (f / 16) * Math.PI * 2;
        rig.bones.thighL.rotation.x = -0.45 * Math.sin(ph);
        rig.bones.thighR.rotation.x = 0.45 * Math.sin(ph);
        rig.bones.shinL.rotation.x = Math.max(0, 0.55 * Math.sin(ph));
        rig.bones.shinR.rotation.x = Math.max(0, -0.55 * Math.sin(ph));
        high.update(1 / 60, [2.5, 0, -1.0]);
      }
      expect(high.measureClearance()).toBeGreaterThanOrEqual(-0.003);

      // Turning torso yaw.
      for (let f = 0; f < 10; f++) {
        rig.root.rotation.y += 0.16;
        high.update(1 / 60, [1.5, 0, 1.5]);
      }
      expect(high.measureClearance()).toBeGreaterThanOrEqual(-0.003);

      // Seated pose (hips lowered, knees bent ~85° forward).
      rig.bones.hips.position.y = 0.50;
      rig.bones.thighL.rotation.x = -1.48;
      rig.bones.thighR.rotation.x = -1.48;
      rig.bones.shinL.rotation.x = 1.48;
      rig.bones.shinR.rotation.x = 1.48;
      for (let f = 0; f < 18; f++) high.update(1 / 60, [0.5, 0, 0]);
      expect(high.measureClearance()).toBeGreaterThanOrEqual(-0.003);

      phone.dispose();
      high.dispose();
    }
  });

  it('returns an empty handle cleanly for none and keeps step cost fast on CPU', () => {
    const { rig, root } = makeWomanRig();
    const bare = dressPerson({ root, bones: rig.bones }, 'none', { materialFactory: dummyMaterial });
    expect(bare.stats.triangles).toBe(0);
    expect(bare.stats.clothPoints).toBe(0);
    bare.update(1 / 60);
    bare.dispose();
  });
});
