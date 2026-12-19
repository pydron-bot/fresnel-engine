import { readFileSync, readdirSync } from 'node:fs';
import { resolve } from 'node:path';
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { ARTICULATED_JOINT, ArticulatedHumanoid } from '../src/physics/articulatedBody';
import { BvhClip, jointAngleErrors, normalizeBvhBoneName, parseBvhClip, quatAngle } from '../src/physics/bvhRetarget';
import { DMS_JOINT_NAMES } from '../src/physics/dmsRecipe';

/**
 * A tiny CMU-style skeleton in a T-pose (arms along ±X, legs straight down), 3 frames at 0.5 s.
 * Frame 0: rest. Frame 1: left forearm bent 90° about Z (and the hips raised). Frame 2: back to rest.
 * Channels are Zrotation Xrotation Yrotation, the CMU order.
 */
function fixture(): string {
  const joint = (name: string, off: [number, number, number], body: string) =>
    `JOINT ${name}\n{\nOFFSET ${off.join(' ')}\nCHANNELS 3 Zrotation Xrotation Yrotation\n${body}}\n`;
  const end = (off: [number, number, number]) => `End Site\n{\nOFFSET ${off.join(' ')}\n}\n`;
  const leg = (s: 'Left' | 'Right', x: number) =>
    joint(`${s}UpLeg`, [x, 0, 0], joint(`${s}Leg`, [0, -0.4, 0], joint(`${s}Foot`, [0, -0.4, 0], end([0, 0, 0.1]))));
  const arm = (s: 'Left' | 'Right', d: number) =>
    joint(`${s}Arm`, [d * 0.15, 0, 0],
      joint(`${s}ForeArm`, [d * 0.3, 0, 0], joint(`${s}Hand`, [d * 0.25, 0, 0], end([d * 0.1, 0, 0]))));
  const body =
    leg('Left', 0.1) + leg('Right', -0.1) +
    joint('Spine', [0, 0.1, 0],
      joint('Spine1', [0, 0.15, 0],
        joint('Neck', [0, 0.2, 0], joint('Head', [0, 0.1, 0], end([0, 0.1, 0]))) +
        joint('LeftShoulder', [0.05, 0.1, 0], arm('Left', 1)) +
        joint('RightShoulder', [-0.05, 0.1, 0], arm('Right', -1))));
  const names = [
    'Hips', 'LeftUpLeg', 'LeftLeg', 'LeftFoot', 'RightUpLeg', 'RightLeg', 'RightFoot',
    'Spine', 'Spine1', 'Neck', 'Head', 'LeftShoulder', 'LeftArm', 'LeftForeArm', 'LeftHand',
    'RightShoulder', 'RightArm', 'RightForeArm', 'RightHand',
  ];
  const zero = '0 0 0';
  const frame = (hipsY: number, leftForeArmZ: number) =>
    [`0 ${hipsY} 0`, zero, ...names.slice(1).map((n) => (n === 'LeftForeArm' ? `${leftForeArmZ} 0 0` : zero))].join(' ');
  return [
    'HIERARCHY',
    'ROOT Hips\n{\nOFFSET 0 0 0\nCHANNELS 6 Xposition Yposition Zposition Zrotation Xrotation Yrotation',
    body,
    '}',
    'MOTION',
    'Frames: 3',
    'Frame Time: 0.5',
    frame(1, 0),
    frame(1.1, 90),
    frame(1, 0),
  ].join('\n');
}

const J = (n: keyof typeof ARTICULATED_JOINT) => ARTICULATED_JOINT[n];

describe('bvhRetarget', () => {
  it('normalizes exporter bone names', () => {
    expect(normalizeBvhBoneName('mixamorig:LeftUpLeg')).toBe('leftupleg');
    expect(normalizeBvhBoneName('Bip01 L Thigh')).toBe('lthigh');
    expect(normalizeBvhBoneName('humerus_r')).toBe('humerusr');
  });

  it('parses the clip and maps every body', () => {
    const clip = parseBvhClip(fixture());
    expect(clip).toBeInstanceOf(BvhClip);
    expect(clip.frames).toBe(3);
    expect(clip.frameTime).toBeCloseTo(0.5);
    expect(clip.duration).toBeCloseTo(1);
    expect(clip.boneNames).toContain('LeftForeArm');
    // The minimal T-pose fixture omits optional toes, which default to rest pose.
    expect(clip.missing).toEqual(['toeL', 'toeR']);
  });

  it('retargets a T-pose clip: arms out at ±90° shoulder roll, every other joint at rest', () => {
    const clip = parseBvhClip(fixture());
    const q = clip.sampleJointQuats(0, []);
    expect(q).toHaveLength(ARTICULATED_JOINT.COUNT);
    const rest = new THREE.Quaternion();
    for (const n of DMS_JOINT_NAMES) {
      const angle = quatAngle(q[J(n)], rest);
      if (n === 'SHOULDER_L' || n === 'SHOULDER_R') expect(angle).toBeCloseTo(Math.PI / 2, 3);
      else expect(angle).toBeLessThan(1e-4);
    }
    // left arm lifts toward +X (the person's left), right toward -X
    const v = new THREE.Vector3(0, -1, 0).applyQuaternion(q[J('SHOULDER_L')]);
    expect(v.x).toBeCloseTo(1, 3);
    expect(new THREE.Vector3(0, -1, 0).applyQuaternion(q[J('SHOULDER_R')]).x).toBeCloseTo(-1, 3);
  });

  it('samples a bent elbow at the keyframe and interpolates between frames', () => {
    const clip = parseBvhClip(fixture());
    const at = (t: number) => clip.sampleJointQuats(t, [])[J('ELBOW_L')];
    const rest = new THREE.Quaternion();
    expect(quatAngle(at(0.5), rest)).toBeCloseTo(Math.PI / 2, 3);
    expect(quatAngle(at(0.25), rest)).toBeCloseTo(Math.PI / 4, 3);
    // other joints stay at rest while only the left forearm moves
    const q = clip.sampleJointQuats(0.5, []);
    expect(quatAngle(q[J('ELBOW_R')], rest)).toBeLessThan(1e-4);
    expect(quatAngle(q[J('KNEE_L')], rest)).toBeLessThan(1e-4);
  });

  it('loops time and clamps when not looping', () => {
    const clip = parseBvhClip(fixture());
    const a = clip.sampleJointQuats(0.5, [])[J('ELBOW_L')];
    const b = clip.sampleJointQuats(1.5, [])[J('ELBOW_L')]; // wraps to 0.5
    expect(quatAngle(a, b)).toBeLessThan(1e-5);
    const end = clip.sampleJointQuats(9, [], false)[J('ELBOW_L')]; // clamps to last frame (rest)
    expect(quatAngle(end, new THREE.Quaternion())).toBeLessThan(1e-4);
  });

  it('returns a DmsPose with all 14 joints and scales the root translation', () => {
    const clip = parseBvhClip(fixture());
    const pose = clip.samplePose(0.5, 'bent');
    expect(pose.name).toBe('bent');
    expect(Object.keys(pose.joints)).toHaveLength(ARTICULATED_JOINT.COUNT);
    for (const jn of DMS_JOINT_NAMES) expect(pose.joints[jn]).toHaveLength(3);
    const q = new THREE.Quaternion();
    const p = new THREE.Vector3();
    clip.samplePelvis(0.5, q, p);
    expect(p.y).toBeCloseTo(0.95 * 1.1, 4); // hips 1.1 BVH units, scaled so rest hips (1.0) = 0.95 m
  });

  it('reports zero error against itself and nonzero error against another frame', () => {
    const clip = parseBvhClip(fixture());
    const a = clip.sampleJointQuats(0, []);
    const b = clip.sampleJointQuats(0.5, []);
    const same = jointAngleErrors(a, a);
    expect(same.rms).toBeLessThan(1e-9);
    const diff = jointAngleErrors(a, b);
    expect(diff.perJoint[J('ELBOW_L')]).toBeCloseTo(Math.PI / 2, 3);
    expect(diff.worstJoint).toBe(J('ELBOW_L'));
    expect(diff.rms).toBeCloseTo(Math.sqrt((Math.PI / 2) ** 2 / ARTICULATED_JOINT.COUNT), 3);
  });

  it('compares a live rig against reference frames', () => {
    const clip = parseBvhClip(fixture());
    const rig = new ArticulatedHumanoid();
    rig.resetStanding();
    const identity = Array.from({ length: ARTICULATED_JOINT.COUNT }, () => new THREE.Quaternion());
    const live = clip.compare(rig, identity);
    expect(live.rms).toBeLessThan(0.02); // a freshly reset rig is at its rest pose
    const bentRef = identity.map((q) => q.clone());
    bentRef[J('ELBOW_L')].setFromAxisAngle(new THREE.Vector3(1, 0, 0), -Math.PI / 2);
    const bent = clip.compare(rig, bentRef);
    expect(bent.worstJoint).toBe(J('ELBOW_L'));
    expect(bent.perJoint[J('ELBOW_L')]).toBeCloseTo(Math.PI / 2, 1);
    expect(bent.rms).toBeGreaterThan(0.3);
    // against the T-pose frame the shoulders are the worst joints
    const tpose = clip.compare(rig, clip.sampleJointQuats(0, []));
    expect([J('SHOULDER_L'), J('SHOULDER_R')]).toContain(tpose.worstJoint);
  });

  it('reports bones the clip lacks and still samples', () => {
    const text = 'HIERARCHY\nROOT Hips\n{\nOFFSET 0 0 0\nCHANNELS 6 Xposition Yposition Zposition Zrotation Xrotation Yrotation\n' +
      'JOINT Spine\n{\nOFFSET 0 0.2 0\nCHANNELS 3 Zrotation Xrotation Yrotation\nEnd Site\n{\nOFFSET 0 0.1 0\n}\n}\n}\n' +
      'MOTION\nFrames: 1\nFrame Time: 0.1\n0 1 0 0 0 0 0 0 0\n';
    const clip = parseBvhClip(text);
    expect(clip.missing.length).toBeGreaterThan(5);
    expect(clip.sampleJointQuats(0, [])).toHaveLength(ARTICULATED_JOINT.COUNT);
  });

  it('parses and retargets all real CMU reference clips in docs/dms/references/cmu with zero missing bodies', () => {
    const dir = resolve(process.cwd(), 'docs/dms/references/cmu');
    const files = readdirSync(dir).filter((f) => f.endsWith('.bvh')).sort();
    expect(files.length).toBeGreaterThanOrEqual(5);

    const rig = new ArticulatedHumanoid();
    rig.resetStanding();
    const quats: THREE.Quaternion[] = [];
    for (const f of files) {
      const clip = parseBvhClip(readFileSync(resolve(dir, f), 'utf8'));
      expect(clip.duration).toBeGreaterThan(0.5);
      expect(clip.missing, `${f} should map all 21 bodies`).toEqual([]);
      clip.sampleJointQuats(clip.duration * 0.5, quats);
      expect(quats).toHaveLength(ARTICULATED_JOINT.COUNT);
      for (const q of quats) {
        expect(Number.isFinite(q.x) && Number.isFinite(q.y) && Number.isFinite(q.z) && Number.isFinite(q.w)).toBe(true);
        expect(Math.abs(q.length() - 1)).toBeLessThan(1e-4);
      }
      const err = clip.compare(rig, quats);
      expect(Number.isFinite(err.rms)).toBe(true);
    }
  });
});
