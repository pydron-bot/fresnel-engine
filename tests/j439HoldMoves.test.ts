import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { HUMANOID_BONES, buildHumanoidRig, humanoidDims } from '../src/assets/humanoid/rig';
import { Wardrobe } from '../src/kits/characters/dress';

interface HoldClip {
  name: string;
  fps: number;
  loop: boolean;
  maxStandingSlideMm: number;
  maxLegShortM: number;
  maxArmShortM: number;
  maxLumbarBendDeg: number;
  maxLoopQDiff: number;
  partnerDistanceM?: number;
  transferFrame?: number;
  way: number[][];
  turns: Record<string, number[]>;
}

const load = (name: string): HoldClip => JSON.parse(readFileSync(`docs/proof/j439/${name}.json`, 'utf8'));

describe('Job 439 hold & handoff motions', () => {
  const names = ['pickupOneHand', 'pickupCrate', 'carryCrateWalk', 'putDownCrate', 'handOffGive', 'handOffReceive'];

  it('meets slide, reach, spine, and loop bounds for all six clips', () => {
    for (const name of names) {
      const c = load(name);
      expect(c.fps).toBe(24);
      expect(c.maxStandingSlideMm).toBe(0);
      expect(c.maxLegShortM).toBe(0);
      expect(c.maxArmShortM).toBeLessThanOrEqual(0.002);
      if (name === 'pickupCrate' || name === 'putDownCrate') {
        expect(c.maxLumbarBendDeg).toBe(0);
      }
      if (c.loop) {
        expect(c.maxLoopQDiff).toBeLessThan(0.001);
      }
      for (const bone of HUMANOID_BONES) {
        if (bone === 'root') continue;
        expect(c.turns[bone].length).toBe(c.way.length * 4);
      }
    }
  });

  it('meets cleanly across the parcel during handoff with Wardrobe.hold / gripR', () => {
    const give = load('handOffGive');
    const recv = load('handOffReceive');
    const dist = give.partnerDistanceM!;
    const f = give.transferFrame!;

    const poseGripR = (clip: HoldClip, frame: number): THREE.Vector3 => {
      const rig = buildHumanoidRig(humanoidDims());
      const w = new Wardrobe(rig.root);
      const prop = new THREE.Object3D();
      rig.bones.root.position.set(clip.way[frame][0], 0, clip.way[frame][2]);
      rig.bones.hips.position.y = clip.way[frame][1];
      for (const bone of HUMANOID_BONES) {
        if (bone === 'root') continue;
        const o = frame * 4;
        rig.bones[bone].quaternion.fromArray(clip.turns[bone], o);
      }
      w.hold(prop, 'R', { thick: 0.06, pose: 'hold' });
      rig.root.updateMatrixWorld(true);
      const p = prop.getWorldPosition(new THREE.Vector3());
      w.dispose();
      return p;
    };

    const gPos = poseGripR(give, f);
    const rLocal = poseGripR(recv, f);
    const rWorld = new THREE.Vector3(-rLocal.x, rLocal.y, dist - rLocal.z);
    expect(Math.abs(gPos.distanceTo(rWorld) - 0.11)).toBeLessThan(0.001);
  });
});
