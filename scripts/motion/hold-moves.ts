// Job 439 / Job 447 (feat/hold-moves-2) — Six carrying/handoff motions on the standard 18-bone humanoid rig (24 fps).
// Uses src/kits/characters/dress.ts (Wardrobe) + gripR/gripL frames directly for held-item attachment.
// Fixes: relaxed hanging arms (no elbow flare at rest or one-hand carry) and wide-stance squat/crate clearance (no knee/shin clipping).
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import * as THREE from 'three';
import { HumanoidPoser, solveTwoBone, setWorldQuat } from '../../src/assets/humanoid/pose';
import { humanoidDims, HUMANOID_BONES, type HumanoidBone } from '../../src/assets/humanoid/rig';
import { Wardrobe } from '../../src/kits/characters/dress';

const OUT = process.argv[2] || 'docs/proof/j447';
const FPS = 24;
const D = Math.PI / 180;
const dims = humanoidDims();
const A = dims.ankle;
const HIP_STAND = 0.890;
const SHIN_CAPSULE_R = 0.055; // generous adult knee/shin radius for AABB clearance checks

/** Minimum signed distance between a line segment (capsule centerline) and an axis-aligned box; negative = penetration. */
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

type Key = readonly [number, ...number[]];

function track(keys: readonly Key[]): (t: number) => number[] {
  const n = keys[0].length - 1;
  const m = keys.map(() => new Array<number>(n).fill(0));
  const d = (i: number, c: number) => (keys[i + 1][c + 1] - keys[i][c + 1]) / (keys[i + 1][0] - keys[i][0]);
  for (let c = 0; c < n; c++) {
    for (let i = 1; i < keys.length - 1; i++) {
      const a = d(i - 1, c);
      const b = d(i, c);
      m[i][c] = a * b <= 0 ? 0 : (2 * a * b) / (a + b);
    }
  }
  return (t) => {
    let i = 0;
    while (i < keys.length - 2 && t > keys[i + 1][0]) i++;
    const h = keys[i + 1][0] - keys[i][0];
    const u = Math.max(0, Math.min(1, (t - keys[i][0]) / h));
    const w = 1 - u;
    return m[i].map(
      (_, c) =>
        w * w * (1 + 2 * u) * keys[i][c + 1] +
        u * u * (3 - 2 * u) * keys[i + 1][c + 1] +
        h * u * w * (w * m[i][c] - u * m[i + 1][c]),
    );
  };
}

const turn = (yaw: number, ahead: number, outward: number): THREE.Quaternion => {
  const up = new THREE.Vector3(Math.tan(outward * D), 1, Math.tan(ahead * D)).normalize();
  return new THREE.Quaternion()
    .setFromUnitVectors(new THREE.Vector3(0, 1, 0), up)
    .multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), yaw * D));
};
const eul = (x: number, y: number, z = 0): THREE.Quaternion =>
  new THREE.Quaternion().setFromEuler(new THREE.Euler(x * D, y * D, z * D, 'YXZ'));
const r = (v: number): number => Math.round(v * 1e4) / 1e4;

interface Frame {
  root: number[];
  q: Record<string, number[]>;
  at: Record<string, number[]>;
  gripL: number[];
  gripR: number[];
  prop?: { pos: number[]; quat: number[]; size: number[]; kind: 'item' | 'crate' | 'parcel' };
}

interface ClipSpec {
  name: string;
  kind: string;
  frames: number;
  loop?: boolean;
  speedMps?: number;
  meta: Record<string, unknown>;
  sample(
    f: number,
    ctx: {
      poser: HumanoidPoser;
      wardrobe: Wardrobe;
      propObj: THREE.Object3D;
      b: (n: HumanoidBone) => THREE.Object3D;
      placeFoot: (side: 'L' | 'R', pos: [number, number, number], pitch: number, yaw: number, kneeYaw?: number) => void;
      placeHand: (side: 'L' | 'R', target: [number, number, number], pole: [number, number, number], handRot?: THREE.Quaternion) => void;
      hangArm: (side: 'L' | 'R', swingZ?: number, elbowBend?: number) => void;
      setSpine: (aheadHip: number, aheadSpine: number, aheadChest: number, yaw?: number, outward?: number) => void;
      setHead: (pitch: number, yaw: number) => void;
      gripWorldTargetToHand: (side: 'L' | 'R', gripPos: [number, number, number], handQ: THREE.Quaternion) => [number, number, number];
    },
  ): Frame['prop'] | undefined;
}

function buildClip(spec: ClipSpec) {
  const poser = new HumanoidPoser(dims);
  const wardrobe = new Wardrobe(poser.rig.root);
  const propObj = new THREE.Object3D();
  propObj.name = 'heldProp';
  const b = (n: HumanoidBone) => poser.bone(n);

  let maxSlide = 0;
  let maxLegShort = 0;
  let maxArmShort = 0;
  let maxLumbarDiff = 0;
  let minCrateClearanceM = Infinity;
  let minCrateClearanceFrame = -1;
  let maxHandHipSidewaysRestM = 0;
  let maxElbowOutFromShoulderM = 0;
  const lastFoot = new Map<string, THREE.Vector3>();
  const frames: Frame[] = [];

  for (let f = 0; f < spec.frames; f++) {
    poser.apply({});
    b('root').position.set(0, 0, 0);
    b('hips').position.y = HIP_STAND;
    b('root').updateMatrixWorld(true);

    let aheadHipV = 0;
    let aheadSpineV = 0;
    let aheadChestV = 0;

    const placeFoot = (side: 'L' | 'R', pos: [number, number, number], pitch: number, yaw: number, kneeYaw = 0) => {
      const goal = new THREE.Vector3(...pos);
      const hip = b(`thigh${side}`).getWorldPosition(new THREE.Vector3());
      const dist = goal.distanceTo(hip);
      const most = (dims.thigh + dims.shin) * 0.998;
      if (dist > most) maxLegShort = Math.max(maxLegShort, dist - most);
      solveTwoBone(
        b(`thigh${side}`),
        b(`shin${side}`),
        b(`foot${side}`),
        goal,
        new THREE.Vector3(Math.sin(kneeYaw * D), 0.25, Math.cos(kneeYaw * D)),
      );
      setWorldQuat(b(`foot${side}`), eul(pitch, yaw));
    };

    const gripWorldTargetToHand = (side: 'L' | 'R', gripPos: [number, number, number], handQ: THREE.Quaternion): [number, number, number] => {
      const gx = side === 'L' ? -dims.grip.position.x : dims.grip.position.x;
      const off = new THREE.Vector3(gx, dims.grip.position.y, dims.grip.position.z).applyQuaternion(handQ);
      return [gripPos[0] - off.x, gripPos[1] - off.y, gripPos[2] - off.z];
    };

    const placeHand = (side: 'L' | 'R', target: [number, number, number], pole: [number, number, number], handRot?: THREE.Quaternion) => {
      const goal = new THREE.Vector3(...target);
      const sh = b(`upperArm${side}`).getWorldPosition(new THREE.Vector3());
      const dist = goal.distanceTo(sh);
      const most = (dims.upperArm + dims.lowerArm) * 0.995;
      if (dist > most) {
        if (dist - most > maxArmShort) maxArmShort = dist - most;
        if (process.env.DEBUG_REACH) console.log(`  [${spec.name} f${f} ${side}] dist=${dist.toFixed(3)} > ${most.toFixed(3)} short=${(dist-most).toFixed(3)} sh=${sh.toArray().map(r)} tgt=${target.map(r)}`);
      }
      solveTwoBone(b(`upperArm${side}`), b(`lowerArm${side}`), b(`hand${side}`), goal, new THREE.Vector3(...pole));
      if (handRot) setWorldQuat(b(`hand${side}`), handRot);
    };

    // Natural relaxed hanging arm directly under the shoulder (elbow hangs softly behind torso, zero outward chicken-wing).
    const hangArm = (side: 'L' | 'R', swingZ = 0.025, elbowBend = 0.015) => {
      const s = side === 'L' ? 1 : -1;
      const sh = b(`upperArm${side}`).getWorldPosition(new THREE.Vector3());
      const reachY = dims.upperArm + dims.lowerArm - elbowBend;
      placeHand(
        side,
        [sh.x + s * 0.004, sh.y - reachY, sh.z + swingZ],
        [s * 0.06, -0.05, -1.0],
        eul(-6, 0, s * -2),
      );
    };

    const setSpine = (ah: number, as: number, ac: number, yaw = 0, outward = 0) => {
      aheadHipV = ah;
      aheadSpineV = as;
      aheadChestV = ac;
      setWorldQuat(b('hips'), turn(yaw * 0.5, ah, outward * 0.5));
      setWorldQuat(b('spine'), turn(yaw * 0.8, as, outward * 0.8));
      setWorldQuat(b('chest'), turn(yaw, ac, outward));
      setWorldQuat(b('neck'), turn(yaw * 0.7, ac * 0.45, outward * 0.5));
      setWorldQuat(b('head'), eul(ac * 0.2, yaw * 0.3));
    };

    const setHead = (pitch: number, yaw: number) => {
      setWorldQuat(b('head'), eul(pitch, yaw));
    };

    const prop = spec.sample(f, { poser, wardrobe, propObj, b, placeFoot, placeHand, hangArm, setSpine, setHead, gripWorldTargetToHand });
    maxLumbarDiff = Math.max(maxLumbarDiff, Math.abs(aheadSpineV - aheadHipV), Math.abs(aheadChestV - aheadSpineV));

    const at: Record<string, number[]> = {};
    const q: Record<string, number[]> = {};
    for (const n of HUMANOID_BONES) {
      at[n] = b(n).getWorldPosition(new THREE.Vector3()).toArray().map(r);
      q[n] = (b(n).quaternion.toArray() as number[]).map(r);
    }
    const gripL = poser.rig.gripL.getWorldPosition(new THREE.Vector3()).toArray().map(r);
    const gripR = poser.rig.gripR.getWorldPosition(new THREE.Vector3()).toArray().map(r);
    at.crown = b('head').localToWorld(new THREE.Vector3(0, 0.2, 0)).toArray().map(r);
    at.gripL = gripL;
    at.gripR = gripR;

    // Measure elbow lateral flare outside shoulder (all frames) and hand-to-hip-joint sideways distance (first/last rest frames).
    for (const side of ['L', 'R'] as const) {
      const sh = b(`upperArm${side}`).getWorldPosition(new THREE.Vector3());
      const el = b(`lowerArm${side}`).getWorldPosition(new THREE.Vector3());
      const hn = b(`hand${side}`).getWorldPosition(new THREE.Vector3());
      const th = b(`thigh${side}`).getWorldPosition(new THREE.Vector3());
      const out = side === 'L' ? el.x - sh.x : sh.x - el.x;
      maxElbowOutFromShoulderM = Math.max(maxElbowOutFromShoulderM, out);
      if (f === 0 || f === spec.frames - 1) {
        maxHandHipSidewaysRestM = Math.max(maxHandHipSidewaysRestM, Math.abs(hn.x - th.x));
      }
    }

    // Measure knee/shin capsule vs crate AABB clearance across every frame that has a crate/parcel.
    if (prop && prop.kind === 'crate') {
      const box = new THREE.Box3(
        new THREE.Vector3(prop.pos[0] - prop.size[0] / 2, prop.pos[1] - prop.size[1] / 2, prop.pos[2] - prop.size[2] / 2),
        new THREE.Vector3(prop.pos[0] + prop.size[0] / 2, prop.pos[1] + prop.size[1] / 2, prop.pos[2] + prop.size[2] / 2),
      );
      for (const side of ['L', 'R'] as const) {
        const knee = b(`shin${side}`).getWorldPosition(new THREE.Vector3());
        const foot = b(`foot${side}`).getWorldPosition(new THREE.Vector3());
        const d = segmentBoxSignedDist(knee, foot, box) - SHIN_CAPSULE_R;
        if (d < minCrateClearanceM) {
          minCrateClearanceM = d;
          minCrateClearanceFrame = f;
        }
      }
    }

    const rootPos = b('root').position;
    const hipY = b('hips').position.y;
    // Measure planted shoe slide in world space (for walking loops, add integrated forward root advance).
    const zAdv = spec.speedMps ? (spec.speedMps * f) / FPS : 0;
    for (const n of ['footL', 'footR'] as const) {
      const p = b(n).getWorldPosition(new THREE.Vector3());
      p.z += zAdv;
      const prev = lastFoot.get(n);
      if (prev && prev.y < A + 0.002 && p.y < A + 0.002) {
        maxSlide = Math.max(maxSlide, prev.distanceTo(p));
      }
      lastFoot.set(n, p);
    }

    frames.push({ root: [r(rootPos.x), r(hipY), r(rootPos.z)], q, at, gripL, gripR, prop });
  }

  wardrobe.dispose();
  // Check loop closure if looping
  let maxLoopQDiff = 0;
  if (spec.loop && frames.length > 1) {
    const first = frames[0];
    const last = frames[frames.length - 1];
    for (const n of HUMANOID_BONES) {
      if (n === 'root') continue;
      const qa = new THREE.Quaternion().fromArray(first.q[n]);
      const qb = new THREE.Quaternion().fromArray(last.q[n]);
      maxLoopQDiff = Math.max(maxLoopQDiff, 1 - Math.abs(qa.dot(qb)));
    }
  }

  const turns = Object.fromEntries(
    HUMANOID_BONES.filter((n) => n !== 'root').map((n) => [n, frames.flatMap((fr) => fr.q[n])]),
  );
  const clip = {
    kind: spec.kind,
    name: spec.name,
    fps: FPS,
    durationS: r((spec.frames - 1) / FPS),
    loop: !!spec.loop,
    speedMps: spec.speedMps ?? 0,
    gripSystem: 'src/kits/characters/dress.ts (Wardrobe.hold / gripL / gripR)',
    maxStandingSlideMm: r(maxSlide * 1000),
    maxLegShortM: r(maxLegShort),
    maxArmShortM: r(maxArmShort),
    maxLumbarBendDeg: r(maxLumbarDiff),
    maxLoopQDiff: r(maxLoopQDiff),
    maxElbowOutCm: r(maxElbowOutFromShoulderM * 100),
    maxHandHipRestCm: r(maxHandHipSidewaysRestM * 100),
    ...(Number.isFinite(minCrateClearanceM)
      ? {
          minShinCrateClearanceMm: r(minCrateClearanceM * 1000),
          minShinCrateClearanceFrame: minCrateClearanceFrame,
          crateCapsuleRadiusM: SHIN_CAPSULE_R,
          crateTrack: frames.map((fr) => fr.prop!.pos),
        }
      : {}),
    ...spec.meta,
    way: frames.map((fr) => fr.root),
    turns,
  };
  writeFileSync(join(OUT, `${spec.name}.json`), JSON.stringify(clip));
  return { clip, debug: { name: spec.name, fps: FPS, speedMps: spec.speedMps ?? 0, meta: spec.meta, frames } };
}

// ----------------------------------------------------------------------------- (a) Pickup from ground with 1 hand (R)
const itemFloor: [number, number, number] = [-0.15, 0.055, 0.25];
const itemHip: [number, number, number] = [-0.20, 0.84, 0.13];
const pickupOneHand: ClipSpec = (() => {
  const F_GRAB = 16;
  const hips = track([
    [0, 0, HIP_STAND, 0],
    [4, 0, 0.84, -0.02],
    [10, -0.01, 0.50, -0.04],
    [16, -0.02, 0.30, 0.00],
    [20, -0.02, 0.31, 0.00],
    [28, -0.01, 0.74, 0.00],
    [36, 0, HIP_STAND, 0],
  ]);
  const spine = track([
    [0, 2, 2, 3],
    [5, 10, 14, 18],
    [12, 32, 38, 44],
    [16, 46, 52, 56],
    [20, 42, 46, 50],
    [28, 12, 14, 16],
    [36, 2, 2, 3],
  ]);
  const rGrip = track([
    [0, -0.205, 0.79, 0.03],
    [6, -0.19, 0.72, 0.16],
    [12, -0.16, 0.24, 0.24],
    [16, ...itemFloor],
    [19, ...itemFloor],
    [24, -0.19, 0.46, 0.21],
    [30, ...itemHip],
    [36, ...itemHip],
  ]);
  const lHand = track([
    [0, 0.204, 0.87, 0.03],
    [10, 0.18, 0.56, 0.10],
    [16, 0.17, 0.38, 0.15],
    [24, 0.19, 0.62, 0.10],
    [36, 0.204, 0.87, 0.03],
  ]);
  return {
    name: 'pickupOneHand',
    kind: 'pickup-one-hand',
    frames: 37,
    meta: { grabFrame: F_GRAB, hand: 'R', propSize: [0.07, 0.11, 0.07] },
    sample(f, ctx) {
      const [hx, hy, hz] = hips(f);
      const [ah, as, ac] = spine(f);
      ctx.b('root').position.set(hx, 0, hz);
      ctx.b('hips').position.y = hy;
      ctx.b('root').updateMatrixWorld(true);
      ctx.setSpine(ah, as, ac, f >= 8 && f <= 24 ? 6 : 0);
      ctx.setHead(f >= 6 && f <= 24 ? 26 : 2, f >= 6 && f <= 24 ? -8 : 0);
      ctx.placeFoot('L', [0.13, A, 0.05], 0, 10, 18);
      ctx.placeFoot('R', [-0.13, A, -0.05], 0, -8, -14);
      if (f === 0) {
        ctx.hangArm('R', 0.025, 0.015);
      } else {
        // Soft tucked elbow pole keeps the arm close to the torso throughout reach & one-hand carry.
        const handQ = f >= 10 && f <= 22 ? eul(-18, -10, 0) : f < 6 ? eul(-12 * (f / 6), 0, 0) : eul(-52, -4, 0);
        const rg = rGrip(f) as [number, number, number];
        ctx.placeHand('R', ctx.gripWorldTargetToHand('R', rg, handQ), [-0.08, -0.18, -0.98], handQ);
      }
      if (f === 0 || f === 36) {
        ctx.hangArm('L', 0.025, 0.015);
      } else {
        const lh = lHand(f) as [number, number, number];
        ctx.placeHand('L', lh, [0.08, -0.18, -0.98]);
      }
      if (f === F_GRAB) ctx.wardrobe.hold(ctx.propObj, 'R', { thick: 0.05, pose: 'pinch' });
      else if (f < F_GRAB) ctx.wardrobe.takeOff(ctx.propObj);
      ctx.wardrobe.update(1 / FPS);
      if (f < F_GRAB) {
        return { pos: [...itemFloor], quat: [0, 0, 0, 1], size: [0.07, 0.11, 0.07], kind: 'item' };
      }
      ctx.b('root').updateMatrixWorld(true);
      const wp = ctx.propObj.getWorldPosition(new THREE.Vector3());
      const wq = ctx.propObj.getWorldQuaternion(new THREE.Quaternion());
      return { pos: wp.toArray().map(r), quat: wq.toArray().map(r), size: [0.07, 0.11, 0.07], kind: 'item' };
    },
  };
})();

// ----------------------------------------------------------------------------- (b) Pick crate up (2 hands, straight back, wide squat + crate clear of knees!)
const CRATE_SIZE: [number, number, number] = [0.42, 0.32, 0.30];
const CRATE_FLOOR_Y = 0.16;
const CRATE_Z = 0.43; // back face at z = 0.28 m, clearly ahead of knees/shins in side view
const CRATE_GRIP_Y_FLOOR = 0.28; // handles near top of 0.32m crate
const CRATE_CARRY_Y = 0.90;
const CRATE_CARRY_Z = 0.36;
const CRATE_FOOT_X = 0.26; // wide stance outside 0.21 m crate half-width in front view
const CRATE_FOOT_Z = -0.02;
const pickupCrate: ClipSpec = (() => {
  const F_GRAB = 16;
  const hips = track([
    [0, 0, HIP_STAND, 0.00],
    [4, 0, 0.80, -0.06],
    [10, 0, 0.50, -0.13],
    [16, 0, 0.40, -0.12],
    [20, 0, 0.43, -0.11],
    [28, 0, 0.78, -0.04],
    [36, 0, HIP_STAND, 0.00],
  ]);
  // Straight-back squat: hips, spine, and chest keep the EXACT same angle (0 deg lumbar bend!)
  const straightBack = track([
    [0, 2],
    [4, 14],
    [10, 34],
    [16, 42],
    [20, 38],
    [28, 12],
    [36, 2],
  ]);
  const kneeSpread = track([
    [0, 18],
    [4, 28],
    [10, 42],
    [16, 44],
    [20, 42],
    [28, 26],
    [36, 18],
  ]);
  const cratePos = track([
    [0, 0, CRATE_FLOOR_Y, CRATE_Z],
    [16, 0, CRATE_FLOOR_Y, CRATE_Z],
    [19, 0, CRATE_FLOOR_Y + 0.03, CRATE_Z],
    [25, 0, 0.62, 0.41],
    [31, 0, CRATE_CARRY_Y, CRATE_CARRY_Z],
    [36, 0, CRATE_CARRY_Y, CRATE_CARRY_Z],
  ]);
  const approach = track([
    [0, 0],
    [4, 0.25],
    [12, 0.72],
    [16, 1],
    [36, 1],
  ]);
  return {
    name: 'pickupCrate',
    kind: 'pickup-crate-two-hands',
    frames: 37,
    meta: { grabFrame: F_GRAB, crateSize: CRATE_SIZE, backStraight: true, footSpreadX: CRATE_FOOT_X, crateFloorZ: CRATE_Z },
    sample(f, ctx) {
      const [hx, hy, hz] = hips(f);
      const bk = straightBack(f)[0];
      const ks = kneeSpread(f)[0];
      const [cx, cy, cz] = cratePos(f);
      const ap = approach(f)[0];
      ctx.b('root').position.set(hx, 0, hz);
      ctx.b('hips').position.y = hy;
      ctx.b('root').updateMatrixWorld(true);
      ctx.setSpine(bk, bk, bk, 0, 0);
      ctx.setHead(bk * 0.55 + 6, 0);
      ctx.placeFoot('L', [CRATE_FOOT_X, A, CRATE_FOOT_Z], 0, 20, ks);
      ctx.placeFoot('R', [-CRATE_FOOT_X, A, CRATE_FOOT_Z], 0, -20, -ks);

      if (f === 0) {
        ctx.hangArm('L', 0.025, 0.015);
        ctx.hangArm('R', 0.025, 0.015);
      } else {
        const handleY = cy + (CRATE_GRIP_Y_FLOOR - CRATE_FLOOR_Y);
        const shL = ctx.b('upperArmL').getWorldPosition(new THREE.Vector3());
        const shR = ctx.b('upperArmR').getWorldPosition(new THREE.Vector3());
        const hangL: [number, number, number] = [shL.x + 0.004, shL.y - (dims.upperArm + dims.lowerArm - 0.015), shL.z + 0.025];
        const hangR: [number, number, number] = [shR.x - 0.004, shR.y - (dims.upperArm + dims.lowerArm - 0.015), shR.z + 0.025];
        const handQL = eul(-78 * ap, 0, -8 * ap);
        const handQR = eul(-78 * ap, 0, 8 * ap);
        const tgtL = ctx.gripWorldTargetToHand('L', [cx + 0.21, handleY, cz], handQL);
        const tgtR = ctx.gripWorldTargetToHand('R', [cx - 0.21, handleY, cz], handQR);
        const wL = new THREE.Vector3(
          hangL[0] + (tgtL[0] - hangL[0]) * ap,
          hangL[1] + (tgtL[1] - hangL[1]) * ap,
          hangL[2] + (tgtL[2] - hangL[2]) * ap,
        );
        const wR = new THREE.Vector3(
          hangR[0] + (tgtR[0] - hangR[0]) * ap,
          hangR[1] + (tgtR[1] - hangR[1]) * ap,
          hangR[2] + (tgtR[2] - hangR[2]) * ap,
        );
        // Clamp free approach hands smoothly inside shoulder reach so arms hang naturally during descent (no over-extension).
        const maxReach = (dims.upperArm + dims.lowerArm) * 0.98;
        for (const [sh, w] of [[shL, wL], [shR, wR]] as const) {
          const d = w.distanceTo(sh);
          if (f < F_GRAB && d > maxReach) w.sub(sh).multiplyScalar(maxReach / d).add(sh);
        }
        // Tucked elbows beside the ribs (no outward flare!).
        ctx.placeHand('L', wL.toArray() as [number, number, number], [0.08, -0.25, -0.96], handQL);
        ctx.placeHand('R', wR.toArray() as [number, number, number], [-0.08, -0.25, -0.96], handQR);
      }
      if (f === F_GRAB) ctx.wardrobe.hold(ctx.propObj, 'R', { thick: 0.06, pose: 'hold' });
      else if (f < F_GRAB) ctx.wardrobe.takeOff(ctx.propObj);
      ctx.wardrobe.update(1 / FPS);
      return { pos: [r(cx), r(cy), r(cz)], quat: [0, 0, 0, 1], size: CRATE_SIZE, kind: 'crate' };
    },
  };
})();

// ----------------------------------------------------------------------------- (c) Walk with crate (loop, 24 fps, 25 frames)
const WALK_FRAMES = 25; // f0..f24, f24 === f0
const WALK_CYCLE_S = (WALK_FRAMES - 1) / FPS; // 1.00 s
const WALK_SPEED = 0.92; // m/s loaded carry walk
const WALK_STRIDE = WALK_SPEED * WALK_CYCLE_S; // 0.92 m total cycle
const carryCrateWalk: ClipSpec = {
  name: 'carryCrateWalk',
  kind: 'carry-crate-walk',
  frames: WALK_FRAMES,
  loop: true,
  speedMps: WALK_SPEED,
  meta: { crateSize: CRATE_SIZE, strideM: WALK_STRIDE },
  sample(f, ctx) {
    const phase = (f % (WALK_FRAMES - 1)) / (WALK_FRAMES - 1); // [0, 1)
    const bob = -0.018 * (1 - Math.cos(phase * Math.PI * 4)) * 0.5;
    const swayX = 0.020 * Math.sin(phase * Math.PI * 2);
    const hipY = 0.845 + bob;
    const yaw = -5 * Math.sin(phase * Math.PI * 2);
    ctx.b('root').position.set(swayX, 0, 0);
    ctx.b('hips').position.y = hipY;
    ctx.b('root').updateMatrixWorld(true);
    ctx.setSpine(-3, -3, -2, yaw, -1.5 * Math.sin(phase * Math.PI * 2));
    ctx.setHead(2, -yaw * 0.6);

    // Analytic loaded foot cycle: stance 0..0.55 moves linearly backward at EXACT ground speed (0.00 mm/f slide!)
    const footAt = (p: number, side: 'L' | 'R'): { pos: [number, number, number]; pitch: number } => {
      const s = side === 'L' ? 0.115 : -0.115;
      const stance = 0.55;
      const half = WALK_STRIDE * stance * 0.5;
      if (p < stance) {
        const u = p / stance;
        return { pos: [s, A, half - WALK_STRIDE * stance * u], pitch: 0 };
      }
      const u = (p - stance) / (1 - stance);
      const z = -half + WALK_STRIDE * stance * (u * u * (3 - 2 * u));
      const y = A + 0.075 * Math.sin(u * Math.PI);
      const pitch = -12 * Math.sin(u * Math.PI * 2) * 0.5;
      return { pos: [s, y, z], pitch };
    };
    const fL = footAt(phase, 'L');
    const fR = footAt((phase + 0.5) % 1, 'R');
    ctx.placeFoot('L', fL.pos, fL.pitch, 4, 4);
    ctx.placeFoot('R', fR.pos, fR.pitch, -4, -4);

    // Crate held steady in front with gentle chest bob; elbows tucked close beside ribs
    const cx = swayX * 0.6;
    const cy = CRATE_CARRY_Y + bob * 0.85;
    const cz = CRATE_CARRY_Z;
    const handleY = cy + (CRATE_GRIP_Y_FLOOR - CRATE_FLOOR_Y);
    const handQL = eul(-78, 0, -8);
    const handQR = eul(-78, 0, 8);
    ctx.placeHand('L', ctx.gripWorldTargetToHand('L', [cx + 0.21, handleY, cz], handQL), [0.10, -0.25, -0.96], handQL);
    ctx.placeHand('R', ctx.gripWorldTargetToHand('R', [cx - 0.21, handleY, cz], handQR), [-0.10, -0.25, -0.96], handQR);
    if (f === 0) ctx.wardrobe.hold(ctx.propObj, 'R', { thick: 0.06, pose: 'hold' });
    ctx.wardrobe.update(1 / FPS);
    return { pos: [r(cx), r(cy), r(cz)], quat: [0, 0, 0, 1], size: CRATE_SIZE, kind: 'crate' };
  },
};

// ----------------------------------------------------------------------------- (d) Put crate down (2 hands, straight back, wide squat + crate clear of knees!)
const putDownCrate: ClipSpec = (() => {
  const F_REL = 20;
  const hips = track([
    [0, 0, HIP_STAND, 0.00],
    [6, 0, 0.80, -0.04],
    [13, 0, 0.48, -0.12],
    [20, 0, 0.40, -0.12],
    [25, 0, 0.49, -0.12],
    [31, 0, 0.80, -0.05],
    [36, 0, HIP_STAND, 0.00],
  ]);
  const straightBack = track([
    [0, 2],
    [6, 12],
    [13, 34],
    [20, 42],
    [25, 34],
    [31, 12],
    [36, 2],
  ]);
  const kneeSpread = track([
    [0, 18],
    [6, 26],
    [13, 42],
    [20, 44],
    [25, 42],
    [31, 26],
    [36, 18],
  ]);
  const cratePos = track([
    [0, 0, CRATE_CARRY_Y, CRATE_CARRY_Z],
    [6, 0, 0.80, 0.41],
    [14, 0, 0.34, 0.42],
    [20, 0, CRATE_FLOOR_Y, CRATE_Z],
    [36, 0, CRATE_FLOOR_Y, CRATE_Z],
  ]);
  const release = track([
    [0, 1],
    [20, 1],
    [25, 0.55],
    [31, 0.08],
    [36, 0],
  ]);
  return {
    name: 'putDownCrate',
    kind: 'put-down-crate-two-hands',
    frames: 37,
    meta: { releaseFrame: F_REL, crateSize: CRATE_SIZE, backStraight: true, footSpreadX: CRATE_FOOT_X, crateFloorZ: CRATE_Z },
    sample(f, ctx) {
      const [hx, hy, hz] = hips(f);
      const bk = straightBack(f)[0];
      const ks = kneeSpread(f)[0];
      const [cx, cy, cz] = cratePos(f);
      const rl = release(f)[0];
      ctx.b('root').position.set(hx, 0, hz);
      ctx.b('hips').position.y = hy;
      ctx.b('root').updateMatrixWorld(true);
      ctx.setSpine(bk, bk, bk, 0, 0);
      ctx.setHead(bk * 0.55 + 6, 0);
      ctx.placeFoot('L', [CRATE_FOOT_X, A, CRATE_FOOT_Z], 0, 20, ks);
      ctx.placeFoot('R', [-CRATE_FOOT_X, A, CRATE_FOOT_Z], 0, -20, -ks);

      if (f === 36) {
        ctx.hangArm('L', 0.025, 0.015);
        ctx.hangArm('R', 0.025, 0.015);
      } else {
        const handleY = cy + (CRATE_GRIP_Y_FLOOR - CRATE_FLOOR_Y);
        const shL = ctx.b('upperArmL').getWorldPosition(new THREE.Vector3());
        const shR = ctx.b('upperArmR').getWorldPosition(new THREE.Vector3());
        const hangL: [number, number, number] = [shL.x + 0.004, shL.y - (dims.upperArm + dims.lowerArm - 0.015), shL.z + 0.025];
        const hangR: [number, number, number] = [shR.x - 0.004, shR.y - (dims.upperArm + dims.lowerArm - 0.015), shR.z + 0.025];
        const handQL = eul(-78 * rl, 0, -8 * rl);
        const handQR = eul(-78 * rl, 0, 8 * rl);
        const tgtL = ctx.gripWorldTargetToHand('L', [cx + 0.21, handleY, cz], handQL);
        const tgtR = ctx.gripWorldTargetToHand('R', [cx - 0.21, handleY, cz], handQR);
        const wL = new THREE.Vector3(
          hangL[0] + (tgtL[0] - hangL[0]) * rl,
          hangL[1] + (tgtL[1] - hangL[1]) * rl,
          hangL[2] + (tgtL[2] - hangL[2]) * rl,
        );
        const wR = new THREE.Vector3(
          hangR[0] + (tgtR[0] - hangR[0]) * rl,
          hangR[1] + (tgtR[1] - hangR[1]) * rl,
          hangR[2] + (tgtR[2] - hangR[2]) * rl,
        );
        const maxReach = (dims.upperArm + dims.lowerArm) * 0.98;
        for (const [sh, w] of [[shL, wL], [shR, wR]] as const) {
          const d = w.distanceTo(sh);
          if (f > F_REL && d > maxReach) w.sub(sh).multiplyScalar(maxReach / d).add(sh);
        }
        ctx.placeHand('L', wL.toArray() as [number, number, number], [0.08, -0.25, -0.96], handQL);
        ctx.placeHand('R', wR.toArray() as [number, number, number], [-0.08, -0.25, -0.96], handQR);
      }
      if (f === 0) ctx.wardrobe.hold(ctx.propObj, 'R', { thick: 0.06, pose: 'hold' });
      else if (f === F_REL) ctx.wardrobe.takeOff(ctx.propObj);
      ctx.wardrobe.update(1 / FPS);
      return { pos: [r(cx), r(cy), r(cz)], quat: [0, 0, 0, 1], size: CRATE_SIZE, kind: 'crate' };
    },
  };
})();

// ----------------------------------------------------------------------------- (e) Handoff (two motions that meet!)
// Two actors stand facing each other 0.86 m apart along Z (giver at z=0 facing +Z, receiver at z=0.86 facing -Z).
// Shared world parcel center meets at [0.00, 1.06, 0.43]. Giver grips left side (-0.055 X), receiver grips right side (+0.055 X).
const HANDOFF_DIST = 0.86;
const MEET_WORLD: [number, number, number] = [0.0, 1.06, 0.43];
const F_TRANSFER = 18;
const PARCEL_SIZE: [number, number, number] = [0.16, 0.14, 0.16];

const handOffGive: ClipSpec = (() => {
  const rGrip = track([
    [0, -0.18, 0.90, 0.20],
    [6, -0.12, 0.98, 0.32],
    [13, -0.055, 1.05, 0.41],
    [16, -0.055, MEET_WORLD[1], MEET_WORLD[2]],
    [21, -0.055, MEET_WORLD[1], MEET_WORLD[2]],
    [28, -0.17, 0.89, 0.16],
    [36, -0.204, 0.785, 0.03],
  ]);
  const spine = track([
    [0, 2, 2, 2],
    [14, 8, 10, 12],
    [20, 8, 10, 12],
    [30, 2, 2, 2],
    [36, 2, 2, 2],
  ]);
  return {
    name: 'handOffGive',
    kind: 'handoff-give',
    frames: 37,
    meta: { partnerDistanceM: HANDOFF_DIST, transferFrame: F_TRANSFER, meetWorld: MEET_WORLD, gripOffsetX: -0.055, propSize: PARCEL_SIZE },
    sample(f, ctx) {
      const [ah, as, ac] = spine(f);
      ctx.b('root').position.set(0, 0, 0);
      ctx.b('hips').position.y = HIP_STAND;
      ctx.b('root').updateMatrixWorld(true);
      ctx.setSpine(ah, as, ac, f >= 8 && f <= 26 ? -8 : 0);
      ctx.setHead(f >= 8 && f <= 26 ? 6 : 2, 0);
      ctx.placeFoot('L', [0.10, A, -0.06], 0, 6, 6);
      ctx.placeFoot('R', [-0.10, A, 0.08], 0, -4, -4);
      const rg = rGrip(f) as [number, number, number];
      if (f === 36) {
        ctx.hangArm('R', 0.025, 0.015);
      } else {
        const handQ = f <= 23 ? eul(-82, 0, 6) : eul(-82 * (1 - (f - 23) / 13) - 6 * ((f - 23) / 13), 0, 0);
        ctx.placeHand('R', ctx.gripWorldTargetToHand('R', rg, handQ), [-0.08, -0.25, -0.96], handQ);
      }
      ctx.hangArm('L', 0.025, 0.015);
      if (f === 0) ctx.wardrobe.hold(ctx.propObj, 'R', { thick: 0.06, pose: 'hold' });
      else if (f === F_TRANSFER) ctx.wardrobe.takeOff(ctx.propObj);
      ctx.wardrobe.update(1 / FPS);
      const pPos: [number, number, number] = f <= F_TRANSFER ? [rg[0] + 0.055, rg[1], rg[2]] : [...MEET_WORLD];
      return { pos: pPos.map(r), quat: [0, 0, 0, 1], size: PARCEL_SIZE, kind: 'parcel' };
    },
  };
})();

// Receiver is in local space (at z=0 facing +Z); placed at (0, 0, HANDOFF_DIST) rotated 180 deg around Y in world space!
// World meet [-x, y, z] -> receiver local [+x, y, HANDOFF_DIST - z]. Receiver's own RIGHT hand (-X local) maps to +X world!
const handOffReceive: ClipSpec = (() => {
  const rGrip = track([
    [0, -0.204, 0.785, 0.03],
    [6, -0.18, 0.88, 0.18],
    [13, -0.055, 1.05, 0.41],
    [16, -0.055, MEET_WORLD[1], HANDOFF_DIST - MEET_WORLD[2]],
    [21, -0.055, MEET_WORLD[1], HANDOFF_DIST - MEET_WORLD[2]],
    [29, -0.18, 0.90, 0.20],
    [36, -0.18, 0.90, 0.20],
  ]);
  const spine = track([
    [0, 2, 2, 2],
    [14, 8, 10, 12],
    [20, 8, 10, 12],
    [30, 2, 2, 2],
    [36, 2, 2, 2],
  ]);
  return {
    name: 'handOffReceive',
    kind: 'handoff-receive',
    frames: 37,
    meta: { partnerDistanceM: HANDOFF_DIST, transferFrame: F_TRANSFER, meetWorld: MEET_WORLD, gripOffsetX: 0.055, propSize: PARCEL_SIZE },
    sample(f, ctx) {
      const [ah, as, ac] = spine(f);
      ctx.b('root').position.set(0, 0, 0);
      ctx.b('hips').position.y = HIP_STAND;
      ctx.b('root').updateMatrixWorld(true);
      ctx.setSpine(ah, as, ac, f >= 8 && f <= 26 ? -8 : 0);
      ctx.setHead(f >= 8 && f <= 26 ? 6 : 2, 0);
      ctx.placeFoot('L', [0.10, A, -0.06], 0, 6, 6);
      ctx.placeFoot('R', [-0.10, A, 0.08], 0, -4, -4);
      const rg = rGrip(f) as [number, number, number];
      if (f === 0) {
        ctx.hangArm('R', 0.025, 0.015);
      } else {
        const handQ = f >= 6 ? eul(-82, 0, 6) : eul(-6 * (1 - f / 6) - 82 * (f / 6), 0, 0);
        ctx.placeHand('R', ctx.gripWorldTargetToHand('R', rg, handQ), [-0.08, -0.25, -0.96], handQ);
      }
      ctx.hangArm('L', 0.025, 0.015);
      if (f === F_TRANSFER) ctx.wardrobe.hold(ctx.propObj, 'R', { thick: 0.06, pose: 'hold' });
      else if (f < F_TRANSFER) ctx.wardrobe.hand('R', f >= 10 ? 'open' : 'relaxed');
      ctx.wardrobe.update(1 / FPS);
      const pPos: [number, number, number] = f >= F_TRANSFER ? [rg[0] + 0.055, rg[1], rg[2]] : [0, MEET_WORLD[1], HANDOFF_DIST - MEET_WORLD[2]];
      return { pos: pPos.map(r), quat: [0, 0, 0, 1], size: PARCEL_SIZE, kind: 'parcel' };
    },
  };
})();

mkdirSync(OUT, { recursive: true });
const specs = [pickupOneHand, pickupCrate, carryCrateWalk, putDownCrate, handOffGive, handOffReceive];
const built = specs.map(buildClip);

// Measure handoff world-space meet gap between giver.gripR and receiver.gripR (mirrored into world space).
const gF = built[4].debug.frames;
const rF = built[5].debug.frames;
let maxMeetErr = 0;
let meetGapAtTransfer = 0;
for (let f = 16; f <= 21; f++) {
  const gp = new THREE.Vector3(...gF[f].gripR);
  const rp = new THREE.Vector3(-rF[f].gripR[0], rF[f].gripR[1], HANDOFF_DIST - rF[f].gripR[2]);
  const centerDist = Math.abs(gp.distanceTo(rp) - 0.11); // target 2 * 0.055 = 0.11 m across parcel
  maxMeetErr = Math.max(maxMeetErr, centerDist);
  if (f === F_TRANSFER) meetGapAtTransfer = gp.distanceTo(rp);
}

for (const { clip } of built) {
  const clr =
    'minShinCrateClearanceMm' in clip && typeof clip.minShinCrateClearanceMm === 'number'
      ? ` crateClr=${clip.minShinCrateClearanceMm.toFixed(1)}mm@f${(clip as { minShinCrateClearanceFrame: number }).minShinCrateClearanceFrame}`
      : '';
  console.log(
    `${clip.name.padEnd(16)} frames=${clip.way.length} dur=${clip.durationS.toFixed(2)}s ` +
      `slide=${clip.maxStandingSlideMm.toFixed(2)}mm legShort=${clip.maxLegShortM.toFixed(3)}m ` +
      `armShort=${clip.maxArmShortM.toFixed(3)}m lumbar=${clip.maxLumbarBendDeg.toFixed(1)}deg loopQ=${clip.maxLoopQDiff.toFixed(4)} ` +
      `handHipRest=${clip.maxHandHipRestCm.toFixed(1)}cm elbOut=${clip.maxElbowOutCm.toFixed(1)}cm${clr}`,
  );
}
console.log(
  `handoff meet (f16..f21): transferGap=${(meetGapAtTransfer * 1000).toFixed(1)}mm (parcel width 110.0mm across grips), maxErr=${(maxMeetErr * 1000).toFixed(2)}mm`,
);

writeFileSync(
  join(OUT, 'debug.json'),
  JSON.stringify({
    fps: FPS,
    handoffDistanceM: HANDOFF_DIST,
    transferFrame: F_TRANSFER,
    meetGapAtTransferMm: r(meetGapAtTransfer * 1000),
    maxMeetErrMm: r(maxMeetErr * 1000),
    clips: built.map((x) => x.debug),
  }),
);
