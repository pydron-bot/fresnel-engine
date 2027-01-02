// Job 439 (feat/hold-moves) — Six carrying/handoff motions on the standard 18-bone humanoid rig (24 fps).
// Uses src/kits/characters/dress.ts (Wardrobe) + gripR/gripL frames directly for held-item attachment.
// Writes JSON clips + debug joint traces for side & 3/4 film strips (zero Curbside files modified).
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import * as THREE from 'three';
import { HumanoidPoser, solveTwoBone, setWorldQuat } from '../../src/assets/humanoid/pose';
import { humanoidDims, HUMANOID_BONES, type HumanoidBone } from '../../src/assets/humanoid/rig';
import { Wardrobe } from '../../src/kits/characters/dress';

const OUT = process.argv[2] || 'docs/proof/j439';
const FPS = 24;
const D = Math.PI / 180;
const dims = humanoidDims();
const A = dims.ankle;
const HIP_STAND = 0.890;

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
        new THREE.Vector3(Math.sin(kneeYaw * D), 0.35, Math.cos(kneeYaw * D)),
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
      if (dist > most) maxArmShort = Math.max(maxArmShort, dist - most);
      solveTwoBone(b(`upperArm${side}`), b(`lowerArm${side}`), b(`hand${side}`), goal, new THREE.Vector3(...pole));
      if (handRot) setWorldQuat(b(`hand${side}`), handRot);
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

    const prop = spec.sample(f, { poser, wardrobe, propObj, b, placeFoot, placeHand, setSpine, setHead, gripWorldTargetToHand });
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
    ...spec.meta,
    way: frames.map((fr) => fr.root),
    turns,
  };
  writeFileSync(join(OUT, `${spec.name}.json`), JSON.stringify(clip));
  return { clip, debug: { name: spec.name, fps: FPS, speedMps: spec.speedMps ?? 0, meta: spec.meta, frames } };
}

// ----------------------------------------------------------------------------- (a) Pickup from ground with 1 hand (R)
const itemFloor: [number, number, number] = [-0.14, 0.055, 0.25];
const itemHip: [number, number, number] = [-0.22, 0.90, 0.14];
const pickupOneHand: ClipSpec = (() => {
  const F_GRAB = 16;
  const hips = track([
    [0, 0, HIP_STAND, 0],
    [4, 0, 0.84, -0.01],
    [10, -0.01, 0.50, -0.03],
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
    [20, 38, 42, 46],
    [28, 12, 14, 16],
    [36, 2, 2, 3],
  ]);
  const rGrip = track([
    [0, -0.22, 0.85, 0.06],
    [6, -0.20, 0.78, 0.16],
    [12, -0.16, 0.24, 0.22],
    [16, ...itemFloor],
    [19, ...itemFloor],
    [24, -0.19, 0.46, 0.20],
    [30, ...itemHip],
    [36, ...itemHip],
  ]);
  const lHand = track([
    [0, 0.22, 0.86, 0.06],
    [10, 0.18, 0.56, 0.10],
    [16, 0.16, 0.36, 0.16],
    [24, 0.19, 0.62, 0.10],
    [36, 0.22, 0.86, 0.06],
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
      ctx.placeFoot('L', [0.12, A, 0.06], 0, 10, 18);
      ctx.placeFoot('R', [-0.12, A, -0.06], 0, -8, -14);
      const handQ = f >= 10 && f <= 22 ? eul(-18, -10, 0) : eul(-72, -6, 0);
      const rg = rGrip(f) as [number, number, number];
      ctx.placeHand('R', ctx.gripWorldTargetToHand('R', rg, handQ), [-0.4, -0.25, -0.85], handQ);
      const lh = lHand(f) as [number, number, number];
      ctx.placeHand('L', lh, [0.4, -0.25, -0.85]);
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

// ----------------------------------------------------------------------------- (b) Pick crate up (2 hands, straight back!)
const CRATE_SIZE: [number, number, number] = [0.42, 0.32, 0.30];
const CRATE_FLOOR_Y = 0.16;
const CRATE_Z = 0.30;
const CRATE_GRIP_Y_FLOOR = 0.28; // handles near top of 0.32m crate
const CRATE_CARRY_Y = 0.92;
const CRATE_CARRY_Z = 0.28;
const pickupCrate: ClipSpec = (() => {
  const F_GRAB = 16;
  const hips = track([
    [0, 0, HIP_STAND, 0],
    [4, 0, 0.84, 0.00],
    [10, 0, 0.48, 0.00],
    [16, 0, 0.32, 0.01],
    [20, 0, 0.36, 0.01],
    [28, 0, 0.76, 0.00],
    [36, 0, HIP_STAND, 0],
  ]);
  // Straight-back squat: hips, spine, and chest keep the EXACT same angle (0 deg lumbar bend!)
  const straightBack = track([
    [0, 2],
    [4, 8],
    [10, 24],
    [16, 28],
    [20, 26],
    [28, 8],
    [36, 2],
  ]);
  const cratePos = track([
    [0, 0, CRATE_FLOOR_Y, CRATE_Z],
    [16, 0, CRATE_FLOOR_Y, CRATE_Z],
    [19, 0, CRATE_FLOOR_Y + 0.02, CRATE_Z],
    [25, 0, 0.62, 0.35],
    [31, 0, CRATE_CARRY_Y, CRATE_CARRY_Z],
    [36, 0, CRATE_CARRY_Y, CRATE_CARRY_Z],
  ]);
  const approach = track([
    [0, 0],
    [5, 0.3],
    [12, 0.88],
    [16, 1],
    [36, 1],
  ]);
  return {
    name: 'pickupCrate',
    kind: 'pickup-crate-two-hands',
    frames: 37,
    meta: { grabFrame: F_GRAB, crateSize: CRATE_SIZE, backStraight: true },
    sample(f, ctx) {
      const [hx, hy, hz] = hips(f);
      const bk = straightBack(f)[0];
      const [cx, cy, cz] = cratePos(f);
      const ap = approach(f)[0];
      ctx.b('root').position.set(hx, 0, hz);
      ctx.b('hips').position.y = hy;
      ctx.b('root').updateMatrixWorld(true);
      ctx.setSpine(bk, bk, bk, 0, 0);
      ctx.setHead(bk * 0.55 + 6, 0);
      ctx.placeFoot('L', [0.16, A, 0.06], 0, 14, 24);
      ctx.placeFoot('R', [-0.16, A, 0.06], 0, -14, -24);

      const handleY = cy + (CRATE_GRIP_Y_FLOOR - CRATE_FLOOR_Y);
      const standL: [number, number, number] = [0.23, 0.86, 0.05];
      const standR: [number, number, number] = [-0.23, 0.86, 0.05];
      const gL: [number, number, number] = [
        standL[0] + (cx + 0.21 - standL[0]) * ap,
        standL[1] + (handleY - standL[1]) * ap,
        standL[2] + (cz - standL[2]) * ap,
      ];
      const gR: [number, number, number] = [
        standR[0] + (cx - 0.21 - standR[0]) * ap,
        standR[1] + (handleY - standR[1]) * ap,
        standR[2] + (cz - standR[2]) * ap,
      ];
      const handQL = eul(-78 * ap, 0, -10);
      const handQR = eul(-78 * ap, 0, 10);
      ctx.placeHand('L', ctx.gripWorldTargetToHand('L', gL, handQL), [0.38, -0.25, -0.85], handQL);
      ctx.placeHand('R', ctx.gripWorldTargetToHand('R', gR, handQR), [-0.38, -0.25, -0.85], handQR);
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
      const half = WALK_STRIDE * stance * 0.5; // +0.308 ahead -> -0.308 behind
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

    // Crate held steady in front with gentle chest bob
    const cx = swayX * 0.6;
    const cy = CRATE_CARRY_Y + bob * 0.85;
    const cz = CRATE_CARRY_Z;
    const handleY = cy + (CRATE_GRIP_Y_FLOOR - CRATE_FLOOR_Y);
    const handQL = eul(-78, 0, -10);
    const handQR = eul(-78, 0, 10);
    ctx.placeHand('L', ctx.gripWorldTargetToHand('L', [cx + 0.21, handleY, cz], handQL), [0.38, -0.25, -0.85], handQL);
    ctx.placeHand('R', ctx.gripWorldTargetToHand('R', [cx - 0.21, handleY, cz], handQR), [-0.38, -0.25, -0.85], handQR);
    if (f === 0) ctx.wardrobe.hold(ctx.propObj, 'R', { thick: 0.06, pose: 'hold' });
    ctx.wardrobe.update(1 / FPS);
    return { pos: [r(cx), r(cy), r(cz)], quat: [0, 0, 0, 1], size: CRATE_SIZE, kind: 'crate' };
  },
};

// ----------------------------------------------------------------------------- (d) Put crate down (2 hands, straight back!)
const putDownCrate: ClipSpec = (() => {
  const F_REL = 20;
  const hips = track([
    [0, 0, HIP_STAND, 0],
    [6, 0, 0.80, 0.00],
    [13, 0, 0.44, 0.01],
    [20, 0, 0.32, 0.01],
    [25, 0, 0.42, 0.01],
    [31, 0, 0.80, 0.00],
    [36, 0, HIP_STAND, 0],
  ]);
  const straightBack = track([
    [0, 2],
    [6, 8],
    [13, 25],
    [20, 28],
    [25, 22],
    [31, 7],
    [36, 2],
  ]);
  const cratePos = track([
    [0, 0, CRATE_CARRY_Y, CRATE_CARRY_Z],
    [6, 0, 0.80, 0.35],
    [14, 0, 0.34, 0.35],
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
    meta: { releaseFrame: F_REL, crateSize: CRATE_SIZE, backStraight: true },
    sample(f, ctx) {
      const [hx, hy, hz] = hips(f);
      const bk = straightBack(f)[0];
      const [cx, cy, cz] = cratePos(f);
      const rl = release(f)[0];
      ctx.b('root').position.set(hx, 0, hz);
      ctx.b('hips').position.y = hy;
      ctx.b('root').updateMatrixWorld(true);
      ctx.setSpine(bk, bk, bk, 0, 0);
      ctx.setHead(bk * 0.55 + 6, 0);
      ctx.placeFoot('L', [0.16, A, 0.06], 0, 14, 24);
      ctx.placeFoot('R', [-0.16, A, 0.06], 0, -14, -24);

      const handleY = cy + (CRATE_GRIP_Y_FLOOR - CRATE_FLOOR_Y);
      const standL: [number, number, number] = [0.23, 0.86, 0.05];
      const standR: [number, number, number] = [-0.23, 0.86, 0.05];
      const gL: [number, number, number] = [
        standL[0] + (cx + 0.21 - standL[0]) * rl,
        standL[1] + (handleY - standL[1]) * rl,
        standL[2] + (cz - standL[2]) * rl,
      ];
      const gR: [number, number, number] = [
        standR[0] + (cx - 0.21 - standR[0]) * rl,
        standR[1] + (handleY - standR[1]) * rl,
        standR[2] + (cz - standR[2]) * rl,
      ];
      const handQL = eul(-78 * rl, 0, -10);
      const handQR = eul(-78 * rl, 0, 10);
      ctx.placeHand('L', ctx.gripWorldTargetToHand('L', gL, handQL), [0.38, -0.25, -0.85], handQL);
      ctx.placeHand('R', ctx.gripWorldTargetToHand('R', gR, handQR), [-0.38, -0.25, -0.85], handQR);
      if (f === 0) ctx.wardrobe.hold(ctx.propObj, 'R', { thick: 0.06, pose: 'hold' });
      else if (f === F_REL) ctx.wardrobe.takeOff(ctx.propObj);
      ctx.wardrobe.update(1 / FPS);
      return { pos: [r(cx), r(cy), r(cz)], quat: [0, 0, 0, 1], size: CRATE_SIZE, kind: 'crate' };
    },
  };
})();

// ----------------------------------------------------------------------------- (e) Handoff (two motions that meet!)
// Two actors stand facing each other 1.04 m apart along Z (giver at z=0 facing +Z, receiver at z=1.04 facing -Z).
// Shared world parcel center meets at [0.00, 1.08, 0.52]. Giver grips left side (-0.055 X), receiver grips right side (+0.055 X).
const HANDOFF_DIST = 0.86;
const MEET_WORLD: [number, number, number] = [0.0, 1.06, 0.43];
const F_TRANSFER = 18;
const PARCEL_SIZE: [number, number, number] = [0.16, 0.14, 0.16];

const handOffGive: ClipSpec = (() => {
  const rGrip = track([
    [0, -0.18, 0.92, 0.22],
    [6, -0.12, 0.98, 0.32],
    [13, -0.055, 1.05, 0.41],
    [16, -0.055, MEET_WORLD[1], MEET_WORLD[2]],
    [21, -0.055, MEET_WORLD[1], MEET_WORLD[2]],
    [28, -0.16, 0.90, 0.20],
    [36, -0.22, 0.85, 0.05],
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
      const handQ = f <= 23 ? eul(-82, 0, 8) : eul(-20, 0, 0);
      ctx.placeHand('R', ctx.gripWorldTargetToHand('R', rg, handQ), [-0.5, -0.5, -0.6], handQ);
      ctx.placeHand('L', [0.22, 0.85, 0.05], [0.35, -0.25, -0.85]);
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
    [0, -0.22, 0.85, 0.05],
    [6, -0.18, 0.88, 0.18],
    [13, -0.055, 1.05, 0.41],
    [16, -0.055, MEET_WORLD[1], HANDOFF_DIST - MEET_WORLD[2]],
    [21, -0.055, MEET_WORLD[1], HANDOFF_DIST - MEET_WORLD[2]],
    [29, -0.18, 0.92, 0.22],
    [36, -0.18, 0.92, 0.22],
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
      const handQ = f >= 6 ? eul(-82, 0, 8) : eul(-20, 0, 0);
      ctx.placeHand('R', ctx.gripWorldTargetToHand('R', rg, handQ), [-0.5, -0.5, -0.6], handQ);
      ctx.placeHand('L', [0.22, 0.85, 0.05], [0.35, -0.25, -0.85]);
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
  console.log(
    `${clip.name.padEnd(16)} frames=${clip.frames ?? clip.way.length} dur=${clip.durationS.toFixed(2)}s ` +
      `slide=${clip.maxStandingSlideMm.toFixed(2)}mm legShort=${clip.maxLegShortM.toFixed(3)}m ` +
      `armShort=${clip.maxArmShortM.toFixed(3)}m lumbar=${clip.maxLumbarBendDeg.toFixed(1)}deg loopQ=${clip.maxLoopQDiff.toFixed(4)}`,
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
