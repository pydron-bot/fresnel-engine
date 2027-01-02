import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { HUMANOID_BONES, buildHumanoidRig, humanoidDims } from '../src/assets/humanoid/rig';
import { Hands, type HandEvent, type HoldFit } from '../src/kits/characters/index';

interface HoldClip {
  name: string;
  fps: number;
  durationS: number;
  loop: boolean;
  speedMps: number;
  maxStandingSlideMm: number;
  maxLegShortM: number;
  maxArmShortM: number;
  maxLumbarBendDeg: number;
  maxLoopQDiff: number;
  maxElbowOutCm: number;
  maxHandHipRestCm: number;
  grabFrame?: number;
  releaseFrame?: number;
  transferFrame?: number;
  partnerDistanceM?: number;
  crateSize?: [number, number, number];
  propSize?: [number, number, number];
  crateTrack?: [number, number, number][];
  crateCapsuleRadiusM?: number;
  minShinCrateClearanceMm?: number;
  meetWorld?: [number, number, number];
  way: number[][];
  turns: Record<string, number[]>;
}

const dims = humanoidDims();
const SHIN_CAPSULE_R = 0.055;
const load = (name: string): HoldClip => JSON.parse(readFileSync(`docs/proof/j447/${name}.json`, 'utf8'));

function poseRig(clip: HoldClip, frame: number) {
  const rig = buildHumanoidRig(dims);
  rig.bones.root.position.set(clip.way[frame][0], 0, clip.way[frame][2]);
  rig.bones.hips.position.y = clip.way[frame][1];
  for (const bone of HUMANOID_BONES) {
    if (bone === 'root') continue;
    rig.bones[bone].quaternion.fromArray(clip.turns[bone], frame * 4);
  }
  rig.root.updateMatrixWorld(true);
  return rig;
}

function segmentBoxSignedDist(a: THREE.Vector3, b: THREE.Vector3, box: THREE.Box3, samples = 32): number {
  let minDist = Infinity;
  const p = new THREE.Vector3();
  const clamped = new THREE.Vector3();
  for (let i = 0; i <= samples; i++) {
    p.lerpVectors(a, b, i / samples);
    if (box.containsPoint(p)) {
      const pen = Math.min(
        p.x - box.min.x, box.max.x - p.x,
        p.y - box.min.y, box.max.y - p.y,
        p.z - box.min.z, box.max.z - p.z,
      );
      if (-pen < minDist) minDist = -pen;
    } else {
      clamped.copy(p).clamp(box.min, box.max);
      const d = p.distanceTo(clamped);
      if (d < minDist) minDist = d;
    }
  }
  return minDist;
}

describe('Job 447 hold-moves-2 regression & clearance checks', () => {
  const allNames = ['pickupOneHand', 'pickupCrate', 'carryCrateWalk', 'putDownCrate', 'handOffGive', 'handOffReceive'];

  it('preserves bone lengths, 0.00 mm planted foot slide, straight back, and loop closure across all six clips', () => {
    for (const name of allNames) {
      const c = load(name);
      expect(c.fps).toBe(24);
      expect(c.maxStandingSlideMm, name).toBe(0);
      expect(c.maxLegShortM, name).toBe(0);
      expect(c.maxArmShortM, name).toBe(0);
      if (name === 'pickupCrate' || name === 'putDownCrate') {
        expect(c.maxLumbarBendDeg, name).toBe(0);
      }
      if (c.loop) {
        expect(c.maxLoopQDiff, name).toBeLessThan(0.001);
      }
      // Spot-check limb bone lengths match rig dims on every frame.
      const rig = buildHumanoidRig(dims);
      for (let f = 0; f < c.way.length; f++) {
        rig.bones.root.position.set(c.way[f][0], 0, c.way[f][2]);
        rig.bones.hips.position.y = c.way[f][1];
        for (const bone of HUMANOID_BONES) {
          if (bone === 'root') continue;
          rig.bones[bone].quaternion.fromArray(c.turns[bone], f * 4);
        }
        rig.root.updateMatrixWorld(true);
        const wp = (n: (typeof HUMANOID_BONES)[number]) => rig.bones[n].getWorldPosition(new THREE.Vector3());
        for (const side of ['L', 'R'] as const) {
          const sh = wp(`upperArm${side}`);
          const el = wp(`lowerArm${side}`);
          const hn = wp(`hand${side}`);
          expect(Math.abs(sh.distanceTo(el) - dims.offsets[`lowerArm${side}`].length()), `${name} f${f} upperArm${side}`).toBeLessThan(5e-4);
          expect(Math.abs(el.distanceTo(hn) - dims.offsets[`hand${side}`].length()), `${name} f${f} lowerArm${side}`).toBeLessThan(5e-4);
          const th = wp(`thigh${side}`);
          const kn = wp(`shin${side}`);
          const ft = wp(`foot${side}`);
          expect(Math.abs(th.distanceTo(kn) - dims.offsets[`shin${side}`].length()), `${name} f${f} thigh${side}`).toBeLessThan(5e-4);
          expect(Math.abs(kn.distanceTo(ft) - dims.offsets[`foot${side}`].length()), `${name} f${f} shin${side}`).toBeLessThan(5e-4);
        }
      }
    }
  });

  it('keeps both hands < 15 cm sideways from hips at rest and eliminates right-elbow flare across all frames', () => {
    const restFrames: Record<string, number[]> = {
      pickupOneHand: [0, 36],
      pickupCrate: [0],
      putDownCrate: [36],
      handOffGive: [36],
      handOffReceive: [0],
    };
    for (const [name, frames] of Object.entries(restFrames)) {
      const c = load(name);
      for (const f of frames) {
        const rig = poseRig(c, f);
        for (const side of ['L', 'R'] as const) {
          const sh = rig.bones[`upperArm${side}`].getWorldPosition(new THREE.Vector3());
          const el = rig.bones[`lowerArm${side}`].getWorldPosition(new THREE.Vector3());
          const hn = rig.bones[`hand${side}`].getWorldPosition(new THREE.Vector3());
          const th = rig.bones[`thigh${side}`].getWorldPosition(new THREE.Vector3());
          const handHipSideways = Math.abs(hn.x - th.x);
          const elbowOutFromShoulder = side === 'L' ? el.x - sh.x : sh.x - el.x;
          expect(handHipSideways, `${name} f${f} ${side} hand-to-hip X`).toBeLessThan(0.15);
          expect(elbowOutFromShoulder, `${name} f${f} ${side} elbow-out X`).toBeLessThan(0.05);
        }
      }
    }
    // Check all frames of every clip stay tucked (no ~10 cm lateral elbow chicken-wing / 30 cm from center).
    for (const name of allNames) {
      const c = load(name);
      expect(c.maxElbowOutCm, `${name} maxElbowOutCm`).toBeLessThan(5.0);
    }
  });

  it('keeps knee/shin capsules (r = 55 mm) clear of the crate/parcel AABB in every frame', () => {
    for (const name of ['pickupCrate', 'carryCrateWalk', 'putDownCrate'] as const) {
      const c = load(name);
      const size = c.crateSize!;
      const track = c.crateTrack!;
      expect(track.length, `${name} crateTrack`).toBe(c.way.length);
      for (let f = 0; f < c.way.length; f++) {
        const rig = poseRig(c, f);
        const cp = track[f];
        const box = new THREE.Box3(
          new THREE.Vector3(cp[0] - size[0] / 2, cp[1] - size[1] / 2, cp[2] - size[2] / 2),
          new THREE.Vector3(cp[0] + size[0] / 2, cp[1] + size[1] / 2, cp[2] + size[2] / 2),
        );
        for (const side of ['L', 'R'] as const) {
          const knee = rig.bones[`shin${side}`].getWorldPosition(new THREE.Vector3());
          const foot = rig.bones[`foot${side}`].getWorldPosition(new THREE.Vector3());
          const clearance = segmentBoxSignedDist(knee, foot, box) - SHIN_CAPSULE_R;
          expect(clearance, `${name} f${f} ${side} shin capsule clearance`).toBeGreaterThan(0);
        }
      }
    }

    // Also verify parcel AABB clearance against knees/shins on handOffGive and handOffReceive.
    for (const name of ['handOffGive', 'handOffReceive'] as const) {
      const c = load(name);
      const size = c.propSize!;
      const meet = c.meetWorld!;
      const boxZ = name === 'handOffReceive' ? c.partnerDistanceM! - meet[2] : meet[2];
      const box = new THREE.Box3(
        new THREE.Vector3(meet[0] - size[0] / 2, meet[1] - size[1] / 2, boxZ - size[2] / 2),
        new THREE.Vector3(meet[0] + size[0] / 2, meet[1] + size[1] / 2, boxZ + size[2] / 2),
      );
      for (let f = 0; f < c.way.length; f++) {
        const rig = poseRig(c, f);
        for (const side of ['L', 'R'] as const) {
          const knee = rig.bones[`shin${side}`].getWorldPosition(new THREE.Vector3());
          const foot = rig.bones[`foot${side}`].getWorldPosition(new THREE.Vector3());
          expect(segmentBoxSignedDist(knee, foot, box) - SHIN_CAPSULE_R, `${name} f${f} ${side} parcel clearance`).toBeGreaterThan(0);
        }
      }
    }
  });

  it('drives crate take/carry/put and cup/crate/flower handoff through Hands with < 1 mm offBy', () => {
    const apply = (rig: ReturnType<typeof buildHumanoidRig>, clip: HoldClip, f: number) => {
      rig.bones.root.position.set(clip.way[f][0], 0, clip.way[f][2]);
      rig.bones.hips.position.y = clip.way[f][1];
      for (const bone of HUMANOID_BONES) {
        if (bone === 'root') continue;
        rig.bones[bone].quaternion.fromArray(clip.turns[bone], f * 4);
      }
      rig.root.updateMatrixWorld(true);
    };

    const crateFit: HoldFit = { both: { L: [0.21, 0.12, 0], R: [-0.21, 0.12, 0] } };

    // Crate pickupCrate -> took @ f16, offBy < 1 mm
    {
      const clip = load('pickupCrate');
      const scene = new THREE.Scene();
      const rig = buildHumanoidRig(dims);
      scene.add(rig.root);
      const crate = new THREE.Object3D();
      crate.position.set(0, 0.16, 0.43);
      crate.userData.fit = crateFit;
      scene.add(crate);
      const evs: HandEvent[] = [];
      const h = new Hands(rig.root, { ground: scene, on: (e) => evs.push(e), motions: () => ({ contact: clip.grabFrame! / clip.fps, seconds: clip.durationS }) });
      apply(rig, clip, 0);
      expect(h.take(crate)).toBe(true);
      let contactOff = Infinity;
      for (let f = 0; f < clip.way.length; f++) {
        apply(rig, clip, f);
        h.update(1 / clip.fps);
        if (evs.some((e) => e.what === 'took') && contactOff === Infinity) contactOff = h.offBy;
      }
      expect(evs.map((e) => e.what)).toEqual(['took']);
      expect(contactOff).toBeLessThan(1);
      h.dispose();
    }

    // Crate putDownCrate -> put @ f20, target err < 1 mm
    {
      const clip = load('putDownCrate');
      const scene = new THREE.Scene();
      const rig = buildHumanoidRig(dims);
      scene.add(rig.root);
      const crate = new THREE.Object3D();
      crate.position.set(0, 0.90, 0.36);
      crate.userData.fit = crateFit;
      scene.add(crate);
      let prime = true;
      const evs: HandEvent[] = [];
      const h = new Hands(rig.root, { ground: scene, on: (e) => { if (!prime) evs.push(e); }, motions: () => (prime ? null : { contact: clip.releaseFrame! / clip.fps, seconds: clip.durationS }) });
      apply(rig, clip, 0);
      expect(h.take(crate)).toBe(true);
      for (let k = 0; k < 72; k++) { apply(rig, clip, 0); h.update(1 / clip.fps); }
      prime = false;
      const target = new THREE.Vector3(0, 0.16, 0.43);
      expect(h.put({ on: scene, at: target })).toBe(true);
      for (let f = 0; f < clip.way.length; f++) { apply(rig, clip, f); h.update(1 / clip.fps); }
      expect(evs.map((e) => e.what)).toEqual(['put']);
      expect(crate.getWorldPosition(new THREE.Vector3()).distanceTo(target) * 1000).toBeLessThan(1);
      h.dispose();
    }

    // Handoff for cup, crate, flower -> gave + received @ f18, offBy < 1 mm
    const give = load('handOffGive');
    const recv = load('handOffReceive');
    for (const [id, fit, startPos] of [
      ['cup', { level: true, thick: 0.02, second: [0, 0, 0.08] } as HoldFit, new THREE.Vector3(-0.15, 0.95, 0.32)],
      ['crate', crateFit, new THREE.Vector3(0, 0.90, 0.36)],
      ['flower', { thick: 0.015, pose: 'pinch', second: [0, -0.085, 0] } as HoldFit, new THREE.Vector3(-0.15, 0.95, 0.32)],
    ] as const) {
      const scene = new THREE.Scene();
      const gRig = buildHumanoidRig(dims);
      const rRig = buildHumanoidRig(dims);
      const gWrap = new THREE.Group();
      const rWrap = new THREE.Group();
      gWrap.add(gRig.root);
      rWrap.add(rRig.root);
      rWrap.position.set(0, 0, give.partnerDistanceM!);
      rWrap.rotation.y = Math.PI;
      scene.add(gWrap, rWrap);
      const prop = new THREE.Object3D();
      prop.position.copy(startPos);
      prop.userData.fit = fit;
      scene.add(prop);
      let prime = true;
      const gEv: string[] = [];
      const rEv: string[] = [];
      const gH = new Hands(gWrap, { ground: scene, on: (e) => { if (!prime) gEv.push(e.what); }, motions: () => (prime ? null : { contact: give.transferFrame! / give.fps, seconds: give.durationS }) });
      const rH = new Hands(rWrap, { ground: scene, on: (e) => { if (!prime) rEv.push(e.what); }, motions: () => (prime ? null : { contact: recv.transferFrame! / recv.fps, seconds: recv.durationS }) });
      apply(gRig, give, 0);
      apply(rRig, recv, 0);
      expect(gH.take(prop), id).toBe(true);
      for (let k = 0; k < 72; k++) { apply(gRig, give, 0); apply(rRig, recv, 0); gH.update(1 / give.fps); rH.update(1 / recv.fps); }
      prime = false;
      expect(gH.give(rH), id).toBe(true);
      let contactOff = Infinity;
      for (let f = 0; f < give.way.length; f++) {
        apply(gRig, give, f);
        apply(rRig, recv, f);
        gH.update(1 / give.fps);
        rH.update(1 / recv.fps);
        if (gEv.includes('gave') && contactOff === Infinity) contactOff = Math.max(gH.offBy, rH.offBy);
      }
      expect(gEv, id).toEqual(['gave']);
      expect(rEv, id).toEqual(['received']);
      expect(contactOff, id).toBeLessThan(1);
      gH.dispose();
      rH.dispose();
    }
  });
});
