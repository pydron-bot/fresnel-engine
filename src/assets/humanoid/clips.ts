/**
 * The standard humanoid clips (`src/assets/humanoid/clips.ts`), authored on the rig with IK, per body (they follow
 * its proportions). 26 clips at 24 fps, every one keying every bone (any clip plays or crossfades alone):
 *
 * | clip | s | | clip | s |
 * |---|---|---|---|---|
 * | Idle | 6 (loop) | | Fall | 0.5 |
 * | Walk | 1 (loop, `walkSpeed` m/s) | | Down | 1 (loop, on the back) |
 * | IdleHip / IdleFold | 8 (loops: hand on hip, arms folded) | | | |
 * | Run | 0.625 (loop, `runSpeed` m/s) | | GetUp / GetUpFast | 0.917 / 0.5 |
 * | Aim / AimBoth / AimRocket | 0.292 (hold) | | EnterCar | 0.5 |
 * | Shoot / ShootBoth | 0.125 | | Arrested | 1 (loop, kneeling, hands on head) |
 * | ShootRocket | 0.208 | | Cower / Cheer / Hail | 1 (loops) |
 * | Punch / Punch2 | 0.333 | | Stagger | 0.292 |
 * | Uppercut / Throw | 0.417 | | Ride | 1 (loop, hips at `rideHip`) |
 *
 * Walk and Run are solved per frame: the planted foot moves back at exactly the ground speed (heel strike, flat,
 * toe-off), the hips ride as high as the legs allow, knees and elbows bend, arms swing against the legs. Aims put the
 * hand's grip on the line of sight with the barrel level.
 */
import * as THREE from 'three';
import { clipFromPoses, HumanoidPoser, type BodyPoint, type Deg3, type LimbTarget, type PoseKey } from './pose';
import type { HumanoidBone, HumanoidDims } from './rig';
import { humanoidHead, humanoidRestPositions } from './body';

export const HUMANOID_FPS = 24;

export interface HumanoidClipOptions {
  /** Walk cycle ground speed (m/s; the cycle is 1 s). Default 1.6. */
  walkSpeed?: number;
  /** Run cycle ground speed (m/s; the cycle is 0.625 s). Default 5.5. */
  runSpeed?: number;
  /** Hips height in Ride (m above the root): a vehicle's seat. Default 0.75. */
  rideHip?: number;
}

/** Name → duration (s) of every standard clip. */
export const HUMANOID_CLIP_DURATIONS: Readonly<Record<string, number>> = {
  Idle: 6,
  IdleHip: 8,
  IdleFold: 8,
  Walk: 24 / 24,
  Run: 15 / 24,
  Aim: 7 / 24,
  AimBoth: 7 / 24,
  AimRocket: 7 / 24,
  Shoot: 3 / 24,
  ShootBoth: 3 / 24,
  ShootRocket: 5 / 24,
  Punch: 8 / 24,
  Punch2: 8 / 24,
  Uppercut: 10 / 24,
  Throw: 10 / 24,
  Fall: 12 / 24,
  Down: 24 / 24,
  GetUp: 22 / 24,
  GetUpFast: 12 / 24,
  EnterCar: 12 / 24,
  Arrested: 24 / 24,
  Cower: 24 / 24,
  Cheer: 24 / 24,
  Hail: 24 / 24,
  Stagger: 7 / 24,
  Ride: 24 / 24,
};

type Rot = Partial<Record<HumanoidBone, Deg3>>;

/** Relaxed standing: arms a little out, elbows soft. */
const STAND: Rot = {
  upperArmL: [2, 0, 5],
  upperArmR: [2, 0, -5],
  lowerArmL: [-12, 0, 0],
  lowerArmR: [-12, 0, 0],
  handL: [0, 8, 0],
  handR: [0, -8, 0],
};

function merge(...rs: Rot[]): Rot {
  return Object.assign({}, ...rs);
}

/** Build every standard clip for one body. `ground` points rest lying / kneeling poses on the floor. */
export function buildHumanoidClips(dims: HumanoidDims, ground: readonly BodyPoint[], opts: HumanoidClipOptions = {}): THREE.AnimationClip[] {
  const walkSpeed = opts.walkSpeed ?? 1.6;
  const runSpeed = opts.runSpeed ?? 5.5;
  const rideHip = opts.rideHip ?? 0.75;
  const poser = new HumanoidPoser(dims, ground);
  const rest = humanoidRestPositions(dims);
  const head = humanoidHead(dims);
  const h = dims.h;
  const sh = rest.upperArmR; // right shoulder
  const ankle = dims.ankle;
  const fps = HUMANOID_FPS;
  const clips: THREE.AnimationClip[] = [];

  const keyed = (name: string, keys: ReadonlyArray<readonly [number, PoseKey]>) => {
    clips.push(clipFromPoses(name, fps, keys.map((k) => k[0]), keys.map((k) => poser.pose(k[1]))));
  };
  const v = (x: number, y: number, z: number): [number, number, number] => [x, y, z];

  // Arm IK helpers (model space). Elbows bend down-back and a little out.
  const armR = (x: number, y: number, z: number, end?: Deg3, pole: [number, number, number] = [-0.5, -0.6, -0.6]): LimbTarget => ({ target: v(x, y, z), pole, end });
  const armL = (x: number, y: number, z: number, end?: Deg3, pole: [number, number, number] = [0.5, -0.6, -0.6]): LimbTarget => ({ target: v(x, y, z), pole, end });
  /** Hand pointing forward, thumb up (a held gun level, barrel ahead). */
  const AIM_HAND: Deg3 = [-90, 0, 0];
  const eye = head.c.y + 0.01;

  // ------------------------------------------------------------------ locomotion
  clips.push(
    gaitClip(poser, dims, 'Walk', 24, 1, walkSpeed, {
      stance: 0.6,
      front: 0.4,
      lift: 0.085,
      strike: -14,
      toeOff: 34,
      maxHip: -0.012,
      armSwing: 22,
      elbow: 14,
      elbowSwing: 16,
      chestTwist: 6,
      hipTwist: 5,
      lean: 2,
      roll: 2.5,
    }),
  );
  clips.push(
    gaitClip(poser, dims, 'Run', 15, 0.625, runSpeed, {
      stance: 0.3,
      front: 0.38,
      lift: 0.2,
      strike: -6,
      toeOff: 45,
      maxHip: -0.035,
      flight: 0.05,
      armSwing: 42,
      elbow: 82,
      elbowSwing: 18,
      chestTwist: 10,
      hipTwist: 7,
      lean: 9,
      roll: 2,
      kneeTuck: 0.16,
    }),
  );

  // ------------------------------------------------------------------ idle
  /** A slow looping clip from a function of the loop's phase (0..1), keyed four times a second. */
  const flowing = (name: string, seconds: number, pose: (u: number) => PoseKey) => {
    const n = Math.round(seconds * 4);
    const frames = Array.from({ length: n + 1 }, (_, i) => (i * fps) / 4);
    clips.push(clipFromPoses(name, fps, frames, frames.map((_, i) => poser.pose(pose((i % n) / n)))));
  };
  const wave = (u: number, cycles = 1, at = 0) => Math.sin(2 * Math.PI * (cycles * u - at));
  /** Looks one way, holds, and comes back: 0..1 while `u` is between `from` and `to`. */
  const glance = (u: number, from: number, to: number) => {
    const t = Math.min(1, Math.max(0, Math.min(u - from, to - u) / 0.09));
    return t * t * (3 - 2 * t);
  };
  /** Weight on one leg (`side` -1: the right), the hip out, the other knee loose and its foot turned out. */
  const lean = (side: 1 | -1, u: number, breaths: number): PoseKey & { rot: Rot } => {
    const sway = 0.005 * wave(u);
    const breath = wave(u, breaths);
    const foot = (s: 1 | -1): LimbTarget => {
      const free = s !== side;
      return {
        target: v(s * (rest.footL.x + (free ? 0.025 : -0.012)), ankle, rest.footL.z + (free ? 0.04 : -0.012) * h),
        pole: v(s * (free ? 0.3 : 0.1), 0, 1),
        end: [0, s * (free ? 20 : 8), 0],
      };
    };
    return {
      root: [side * 0.02 + sway, -0.004 * h, 0],
      rot: {
        hips: [0, side * -4, side * 3],
        spine: [1, side * 2, side * -3.5],
        chest: [-1.2 * breath, side * 2, side * -1.5],
        neck: [3, 0, side * 1],
        head: [-3 + 0.6 * breath, 0, side * 1.5],
        upperArmL: [side < 0 ? 5 : -3, 0, 6 + 0.7 * breath],
        upperArmR: [side < 0 ? -3 : 5, 0, -6 - 0.7 * breath],
        lowerArmL: [side < 0 ? -20 : -12, 0, 0],
        lowerArmR: [side < 0 ? -12 : -20, 0, 0],
        handL: [0, 14, 0],
        handR: [0, -14, 0],
      },
      ik: { legL: foot(1), legR: foot(-1) },
    };
  };
  const look = (k: PoseKey & { rot: Rot }, yaw: number, pitch = 0): PoseKey => {
    const neck = k.rot.neck ?? [0, 0, 0];
    const hd = k.rot.head ?? [0, 0, 0];
    return { ...k, rot: { ...k.rot, neck: [neck[0], neck[1] + yaw * 0.4, neck[2]], head: [hd[0] + pitch, hd[1] + yaw * 0.6, hd[2]] } };
  };
  flowing('Idle', 6, (u) => look(lean(-1, u, 2), 14 * glance(u, 0.3, 0.62) - 10 * glance(u, 0.72, 0.98), 2 * glance(u, 0.72, 0.98)));
  flowing('IdleHip', 8, (u) => {
    const k = lean(1, u, 2);
    return look({ ...k, ik: { ...k.ik, armR: armR(-0.17 * dims.sw - 0.055, 1.02 * h, -0.02, [-64, 32, -3], [-1, 0.05, -0.55]) } }, 26 * glance(u, 0.12, 0.45) - 24 * glance(u, 0.55, 0.9));
  });
  flowing('IdleFold', 8, (u) => {
    const k = lean(-1, u, 2);
    const lift = 0.004 * wave(u, 2);
    const out = 0.115 * dims.dp + (dims.sw > 1.15 ? 0.05 : 0.03);
    return look(
      {
        ...k,
        ik: {
          ...k.ik,
          armR: armR(0.07 * dims.sw, 1.205 * h + lift, out + 0.015, [93, 58, -169], [-0.6, -0.7, -0.1]),
          armL: armL(-0.08 * dims.sw, 1.235 * h + lift, out + 0.075, [63, -66, -171], [0.6, -0.7, -0.1]),
        },
      },
      -20 * glance(u, 0.2, 0.5) + 22 * glance(u, 0.62, 0.92),
    );
  });

  // ------------------------------------------------------------------ aiming & shooting
  const aimBase: Rot = { spine: [0, 6, 0], chest: [0, 12, 0], neck: [0, -8, 0], head: [0, -10, 0], upperArmL: [8, 0, 6], lowerArmL: [-22, 0, 0], handL: [0, 8, 0] };
  const aimHandR = v(-0.11, sh.y - 0.03 * h, sh.z + 0.48);
  const aim = (dy = 0, dz = 0, pitch = 0, chest = 0): PoseKey => ({
    rot: merge(aimBase, { chest: [chest, 12, 0] }),
    ik: { armR: armR(aimHandR[0], aimHandR[1] + dy, aimHandR[2] + dz, [-90 - pitch, 0, 0]) },
  });
  keyed('Aim', [
    [0, aim()],
    [3.5, aim(-0.008)],
    [7, aim()],
  ]);
  keyed('Shoot', [
    [0, aim()],
    [1, { ...aim(0.035, -0.05, 14, -5), root: [0, 0, -0.03] }],
    [3, aim()],
  ]);
  const bothBase: Rot = { spine: [2, 8, 0], chest: [2, 10, 0], neck: [0, -8, 0], head: [0, -10, 0] };
  const bothR = v(-0.09, sh.y - 0.07 * h, sh.z + 0.36);
  const bothL = v(0.02, sh.y - 0.11 * h, sh.z + 0.6);
  const aimBoth = (dy = 0, dz = 0, pitch = 0, chest = 0): PoseKey => ({
    rot: merge(bothBase, { chest: [2 + chest, 10, 0] }),
    ik: {
      armR: armR(bothR[0], bothR[1] + dy, bothR[2] + dz, [-90 - pitch, 0, 0]),
      armL: armL(bothL[0], bothL[1] + dy * 1.3, bothL[2] + dz, [-90 - pitch, 0, -70], [0.7, -0.6, -0.2]),
    },
  });
  keyed('AimBoth', [
    [0, aimBoth()],
    [3.5, aimBoth(-0.008)],
    [7, aimBoth()],
  ]);
  keyed('ShootBoth', [
    [0, aimBoth()],
    [1, { ...aimBoth(0.03, -0.05, 12, -5), root: [0, 0, -0.03] }],
    [3, aimBoth()],
  ]);
  // Rocket on the right shoulder: the grip ~0.14 m under it, the tube over the grip; left hand forward on the tube.
  const rocketBase: Rot = { spine: [0, 8, 0], chest: [0, 12, 0], neck: [4, -8, 0], head: [4, -12, 8] };
  const rocket = (lean = 0, dz = 0): PoseKey => ({
    rot: merge(rocketBase, { chest: [lean, 12, 0] }),
    root: [0, 0, dz],
    ik: {
      armR: armR(-0.17, sh.y - 0.15 * h, sh.z + 0.2, AIM_HAND, [-0.6, -0.6, -0.3]),
      armL: armL(-0.06, sh.y - 0.06 * h, sh.z + 0.48, [-90, 0, -60], [0.7, -0.6, -0.2]),
    },
  });
  keyed('AimRocket', [
    [0, rocket()],
    [3.5, rocket(1)],
    [7, rocket()],
  ]);
  keyed('ShootRocket', [
    [0, rocket()],
    [1, { ...rocket(-14, -0.12), rot: merge(rocketBase, { chest: [-14, 12, 0], thighL: [10, 0, 0], shinL: [8, 0, 0] }) }],
    [5, rocket()],
  ]);

  // ------------------------------------------------------------------ melee & throws
  const guardL = armL(0.1, sh.y - 0.06 * h, sh.z + 0.3, [-60, 0, -30], [0.6, -0.7, -0.2]);
  const guardR = armR(-0.1, sh.y - 0.08 * h, sh.z + 0.28, [-60, 0, 30], [-0.6, -0.7, -0.2]);
  const stance: Rot = { thighL: [-8, 0, 3], shinL: [12, 0, 0], footL: [-4, 0, 0], thighR: [6, 0, -3], shinR: [10, 0, 0], footR: [-16, 0, 0] };
  const standKey: PoseKey = { rot: STAND };
  keyed('Punch', [
    [0, standKey],
    [2, { rot: merge(stance, { chest: [0, -14, 0], head: [0, 10, 0] }), ik: { armL: guardL, armR: armR(-0.15, sh.y - 0.12 * h, sh.z + 0.05, [-70, 0, 60]) } }],
    [4, { root: [0, -0.02, 0.06], rot: merge(stance, { hips: [0, 6, 0], spine: [4, 10, 0], chest: [4, 16, 0], head: [0, -18, 0] }), ik: { armL: guardL, armR: armR(-0.06, sh.y - 0.02 * h, sh.z + 0.6, [-90, 0, 90]) } }],
    [5, { root: [0, -0.02, 0.06], rot: merge(stance, { hips: [0, 6, 0], spine: [4, 10, 0], chest: [4, 14, 0], head: [0, -16, 0] }), ik: { armL: guardL, armR: armR(-0.06, sh.y - 0.03 * h, sh.z + 0.57, [-90, 0, 90]) } }],
    [8, standKey],
  ]);
  keyed('Punch2', [
    [0, standKey],
    [2, { rot: merge(stance, { chest: [0, 18, 0], head: [0, -12, 0] }), ik: { armR: guardR, armL: armL(0.3, sh.y - 0.1 * h, sh.z - 0.05, [-60, 0, -80], [0.3, -0.5, -0.8]) } }],
    [4, { root: [0, -0.02, 0.05], rot: merge(stance, { hips: [0, -6, 0], spine: [4, -10, 0], chest: [4, -16, 0], head: [0, 16, 0] }), ik: { armR: guardR, armL: armL(-0.02, sh.y - 0.02 * h, sh.z + 0.45, [-90, 0, -90], [0.9, 0.3, -0.3]) } }],
    [5, { root: [0, -0.02, 0.05], rot: merge(stance, { hips: [0, -6, 0], spine: [4, -9, 0], chest: [4, -15, 0], head: [0, 15, 0] }), ik: { armR: guardR, armL: armL(-0.01, sh.y - 0.03 * h, sh.z + 0.43, [-90, 0, -90], [0.9, 0.3, -0.3]) } }],
    [8, standKey],
  ]);
  keyed('Uppercut', [
    [0, standKey],
    [3, { root: [0, -0.08, 0], rot: merge(stance, { spine: [8, -6, 0], chest: [6, -8, 0], head: [-8, 8, 0], shinL: [24, 0, 0], shinR: [22, 0, 0], thighL: [-16, 0, 3], thighR: [-4, 0, -3] }), ik: { armL: guardL, armR: armR(-0.16, 0.98 * h, 0.16, [-30, 0, 90]) } }],
    [5, { root: [0, 0.03, 0.06], rot: merge(stance, { spine: [-6, 10, 0], chest: [-6, 12, 0], head: [-6, -14, 0] }), ik: { armL: guardL, armR: armR(-0.07, eye - 0.02, sh.z + 0.36, [-160, 0, 90], [-0.7, -0.7, 0]) } }],
    [6, { root: [0, 0.03, 0.06], rot: merge(stance, { spine: [-6, 10, 0], chest: [-6, 12, 0], head: [-6, -14, 0] }), ik: { armL: guardL, armR: armR(-0.07, eye - 0.01, sh.z + 0.35, [-160, 0, 90], [-0.7, -0.7, 0]) } }],
    [10, standKey],
  ]);
  keyed('Throw', [
    [0, standKey],
    [1.5, { root: [0, 0, -0.05], rot: merge(stance, { spine: [-4, -12, 0], chest: [-6, -14, 0], head: [0, 20, 0] }), ik: { armL: armL(0.14, sh.y - 0.04 * h, sh.z + 0.4, [-80, 0, 0]), armR: armR(-0.26, eye + 0.12, sh.z - 0.25, [-150, 0, 0], [-0.4, -0.6, 0.6]) } }],
    [2.5, { root: [0, 0, 0.05], rot: merge(stance, { spine: [6, 12, 0], chest: [8, 14, 0], head: [0, -18, 0] }), ik: { armL: armL(0.18, sh.y - 0.22 * h, sh.z + 0.12), armR: armR(-0.12, eye + 0.04, sh.z + 0.46, [-120, 0, 0]) } }],
    [6, { root: [0, 0, 0.05], rot: merge(stance, { spine: [8, 10, 0], chest: [8, 10, 0], head: [0, -12, 0] }), ik: { armL: armL(0.2, sh.y - 0.3 * h, sh.z + 0.05), armR: armR(-0.04, 1.08 * h, sh.z + 0.42, [-40, 0, 0]) } }],
    [10, standKey],
  ]);

  // ------------------------------------------------------------------ falls
  const DOWN: PoseKey = {
    root: [0, 0, 0],
    rot: {
      root: [-90, 0, 0],
      spine: [-2, 0, 0],
      neck: [6, 0, 0],
      head: [6, 0, 0],
      upperArmL: [-14, 0, 32],
      lowerArmL: [-38, 0, 0],
      handL: [0, 20, 0],
      upperArmR: [-6, 0, -26],
      lowerArmR: [-30, 0, 0],
      handR: [0, -20, 0],
      thighL: [-34, 0, 8],
      shinL: [58, 0, 0],
      footL: [-20, 0, 0],
      thighR: [-12, 0, -6],
      shinR: [22, 0, 0],
      footR: [-14, 0, 0],
    },
    ground: true,
  };
  const downBreathe: PoseKey = { ...DOWN, rot: merge(DOWN.rot!, { chest: [-3, 0, 0], neck: [8, 0, 0], head: [9, 0, 0] }) };
  keyed('Fall', [
    [0, standKey],
    [3, { root: [0, 0, -0.04], rot: { root: [-12, 0, 0], spine: [-10, 0, 0], chest: [-12, 0, 0], head: [20, 0, 0], upperArmL: [-70, 0, 40], lowerArmL: [-30, 0, 0], upperArmR: [-70, 0, -40], lowerArmR: [-30, 0, 0], thighL: [-15, 0, 0], shinL: [18, 0, 0], shinR: [10, 0, 0] } }],
    [7, { rot: { root: [-55, 0, 0], spine: [-6, 0, 0], chest: [-9, 0, 0], head: [25, 0, 0], upperArmL: [-120, 0, 45], lowerArmL: [-40, 0, 0], upperArmR: [-120, 0, -45], lowerArmR: [-40, 0, 0], thighL: [-35, 0, 4], shinL: [45, 0, 0], thighR: [-10, 0, -4], shinR: [25, 0, 0] }, ground: 0.02 }],
    [10, { ...DOWN, rot: merge(DOWN.rot!, { root: [-94, 0, 0], head: [12, 0, 0], thighL: [-26, 0, 8], shinL: [46, 0, 0] }) }],
    [12, DOWN],
  ]);
  keyed('Down', [
    [0, DOWN],
    [12, downBreathe],
    [24, DOWN],
  ]);
  // Get up: sit up, tuck the feet in and squat over them, stand. The feet stay at the root throughout.
  const sitUp: PoseKey = {
    rot: {
      root: [-90, 0, 0],
      hips: [30, 0, 0],
      spine: [30, 0, 0],
      chest: [18, 0, 0],
      head: [4, 0, 0],
      upperArmL: [-40, 0, 25],
      lowerArmL: [-40, 0, 0],
      upperArmR: [-40, 0, -25],
      lowerArmR: [-40, 0, 0],
      thighL: [-40, 0, 6],
      shinL: [80, 0, 0],
      thighR: [-30, 0, -6],
      shinR: [60, 0, 0],
    },
    ground: true,
  };
  const squat: PoseKey = {
    root: [0, -0.5 * h, -0.22],
    rot: { spine: [28, 0, 0], chest: [20, 0, 0], head: [-14, 0, 0], upperArmL: [-60, 0, 14], lowerArmL: [-30, 0, 0], upperArmR: [-60, 0, -14], lowerArmR: [-30, 0, 0] },
    ik: {
      legL: { target: v(rest.footL.x + 0.02, ankle, 0.02), pole: [0.2, 0, 1], end: [0, 0, 0] },
      legR: { target: v(rest.footR.x - 0.02, ankle, -0.04), pole: [-0.2, 0, 1], end: [0, 0, 0] },
    },
  };
  const rising: PoseKey = {
    root: [0, -0.14 * h, -0.06],
    rot: { spine: [14, 0, 0], chest: [10, 0, 0], head: [-6, 0, 0], upperArmL: [-25, 0, 8], lowerArmL: [-20, 0, 0], upperArmR: [-25, 0, -8], lowerArmR: [-20, 0, 0] },
    ik: {
      legL: { target: v(rest.footL.x, ankle, 0.0), pole: [0, 0, 1], end: [0, 0, 0] },
      legR: { target: v(rest.footR.x, ankle, -0.02), pole: [0, 0, 1], end: [0, 0, 0] },
    },
  };
  keyed('GetUp', [
    [0, DOWN],
    [6, sitUp],
    [12, squat],
    [17, rising],
    [22, standKey],
  ]);
  keyed('GetUpFast', [
    [0, DOWN],
    [3, sitUp],
    [6.5, squat],
    [9.5, rising],
    [12, standKey],
  ]);
  keyed('Stagger', [
    [0, standKey],
    [2, { root: [0, 0, -0.15], rot: { root: [-6, 0, 0], spine: [-10, 0, 2], chest: [-12, 0, 2], head: [-15, 0, 0], upperArmL: [-30, 0, 35], lowerArmL: [-30, 0, 0], upperArmR: [-30, 0, -35], lowerArmR: [-30, 0, 0], thighR: [15, 0, 0], shinR: [25, 0, 0], footR: [10, 0, 0], thighL: [-6, 0, 0], shinL: [8, 0, 0] } }],
    [7, standKey],
  ]);

  // ------------------------------------------------------------------ getting in, riding
  keyed('EnterCar', [
    [0, standKey],
    [5, { root: [0, 0, 0.1], rot: { spine: [8, 6, 0], chest: [8, 6, 0], upperArmL: [-15, 0, 6], lowerArmL: [-20, 0, 0] }, ik: { armR: armR(-0.26, 1.12 * h, 0.58, [-80, 0, 70]) } }],
    [12, { root: [0, -0.15, 0.3], rot: { hips: [25, 0, 0], spine: [14, 6, 0], chest: [16, 6, 0], head: [15, 0, 0], upperArmL: [-40, 0, 6], lowerArmL: [-40, 0, 0], thighL: [-30, 0, 0], shinL: [40, 0, 0], thighR: [-55, 0, 0], shinR: [60, 0, 0] }, ik: { armR: armR(-0.2, 0.95 * h, 0.62, [-60, 0, 70]) } }],
  ]);
  const rideDrop = rideHip - dims.hipY;
  const ride = (sway = 0): PoseKey => ({
    root: [0, rideDrop, 0],
    rot: { hips: [-4, 0, 0], spine: [6, sway, 0], chest: [8, sway, 0], head: [-10, -sway, 0] },
    ik: {
      legL: { target: v(0.14, 0.27, 0.48), pole: [0.3, 0.2, 1], end: [-8, 0, 0] },
      legR: { target: v(-0.14, 0.27, 0.48), pole: [-0.3, 0.2, 1], end: [-8, 0, 0] },
      armL: armL(0.25, rideHip + 0.29, 0.55, [-70, 0, -15], [0.6, -0.5, -0.5]),
      armR: armR(-0.25, rideHip + 0.29, 0.55, [-70, 0, 15], [-0.6, -0.5, -0.5]),
    },
  });
  keyed('Ride', [
    [0, ride()],
    [12, ride(2)],
    [24, ride()],
  ]);

  // ------------------------------------------------------------------ kneeling, cheering, hailing
  // Hands on the head: targets in the head's frame (they follow it down to the kneel and its nod).
  const k = 0.55 + 0.45 * dims.h;
  const crown = 0.1 * k + head.ay;
  const onHead = (x: number, y: number, z: number, end: Deg3, pole: [number, number, number]): LimbTarget => ({ target: v(x, y, z), pole, end, frame: 'head' });
  const kneelLegs: Rot = { hips: [-4, 0, 0], thighL: [-4, 0, 4], shinL: [92, 0, 0], footL: [70, 0, 0], thighR: [-4, 0, -4], shinR: [92, 0, 0], footR: [70, 0, 0] };
  const kneel = (sag = 0): PoseKey => ({
    rot: merge(kneelLegs, { spine: [2 + sag, 0, 0], chest: [4 + sag, 0, 0], neck: [4, 0, 0], head: [8 + sag * 2, 0, 0] }),
    ik: {
      armL: onHead(0.06, crown - 0.025, -0.005, [0, 0, -90], [1, 0.3, -0.25]),
      armR: onHead(-0.06, crown - 0.025, -0.005, [0, 0, 90], [-1, 0.3, -0.25]),
    },
    ground: true,
  });
  keyed('Arrested', [
    [0, kneel()],
    [12, kneel(3)],
    [24, kneel()],
  ]);
  const cower = (t: number): PoseKey => ({
    rot: merge(kneelLegs, { hips: [-10, 0, 0], thighL: [-30, 0, 6], shinL: [128, 0, 0], thighR: [-30, 0, -6], shinR: [128, 0, 0], spine: [24 + t, t, 0], chest: [26 + t, t, 0], neck: [10, 0, 0], head: [12, 0, 0] }),
    ik: {
      armL: onHead(-0.02, crown + 0.05, 0.1 + t * 0.003, [-150, 0, -60], [0.8, -0.3, 0.5]),
      armR: onHead(0.02, crown + 0.04, 0.1 - t * 0.003, [-150, 0, 60], [-0.8, -0.3, 0.5]),
    },
    ground: true,
  });
  const shiver = [0, 1, -1, 1, -1, 1, -1, 1, 0];
  keyed('Cower', shiver.map((t, i) => [i * 3, cower(t * 2)] as const));
  const up = (lift: number, pump: number): PoseKey => ({
    root: [0, lift, 0],
    rot: { head: [-10 - pump * 4, 0, 0], chest: [-pump * 4, 0, 0], upperArmL: [-160 - pump * 14, 0, 30 - pump * 12], lowerArmL: [-12 - pump * 24, 0, 0], upperArmR: [-160 - pump * 14, 0, -30 + pump * 12], lowerArmR: [-12 - pump * 24, 0, 0], shinL: [pump * 10, 0, 0], shinR: [pump * 10, 0, 0] },
  });
  keyed('Cheer', [
    [0, up(0, 0)],
    [6, up(0.06, 1)],
    [12, up(0, 0)],
    [18, up(0.06, 1)],
    [24, up(0, 0)],
  ]);
  const hail = (wave: number): PoseKey => ({
    rot: { chest: [0, 0, -4], head: [-10, 0, 0], upperArmL: [2, 0, 4], lowerArmL: [-12, 0, 0], upperArmR: [-150, 0, -wave], lowerArmR: [-30, 0, 0], handR: [0, 0, wave - 25] },
  });
  keyed('Hail', [15, 40, 15, 40, 15].map((w, i) => [i * 6, hail(w)] as const));

  const order = Object.keys(HUMANOID_CLIP_DURATIONS);
  clips.sort((a, b) => order.indexOf(a.name) - order.indexOf(b.name));
  return clips;
}

interface GaitSpec {
  /** Fraction of the cycle each foot is down. */
  stance: number;
  /** Where the foot lands, as a fraction of the stance travel ahead of the hip. */
  front: number;
  /** Swing foot lift (m). */
  lift: number;
  /** Foot pitch at heel strike (deg, toes up negative) and at toe-off. */
  strike: number;
  toeOff: number;
  /** Highest hips (m, below rest). */
  maxHip: number;
  /** Hips lift in flight (run). */
  flight?: number;
  armSwing: number;
  elbow: number;
  elbowSwing: number;
  chestTwist: number;
  hipTwist: number;
  lean: number;
  roll: number;
  /** Swing heel pulled up toward the seat (m). */
  kneeTuck?: number;
}

/** Ball of the foot ahead of the ankle (m). */
const BALL = 0.13;

/**
 * Walk / run cycle solved per frame: each foot's ankle path (planted feet move back at exactly `speed`), the hips
 * as high as the planted legs reach, two-bone leg IK, then arms and trunk swinging against the legs.
 */
function gaitClip(poser: HumanoidPoser, dims: HumanoidDims, name: string, frames: number, T: number, speed: number, g: GaitSpec): THREE.AnimationClip {
  const rest = humanoidRestPositions(dims);
  const legLen = dims.thigh + dims.shin;
  const travel = speed * T * g.stance;
  const zStrike = travel * g.front;
  const zOff = zStrike - travel;
  const hipRestY = rest.thighL.y;
  const smooth = (x: number) => x * x * (3 - 2 * x);

  interface Foot { y: number; z: number; pitch: number; down: boolean }
  const foot = (phase: number): Foot => {
    const p = ((phase % 1) + 1) % 1;
    if (p < g.stance) {
      const u = p / g.stance;
      const z = zStrike - travel * u;
      if (u < 0.15) {
        const k = 1 - u / 0.15;
        return { y: dims.ankle + Math.sin((-g.strike * k * Math.PI) / 180) * 0.06, z, pitch: g.strike * k, down: true };
      }
      if (u > 0.6) {
        // Heel rises, pivoting on the ball (which keeps moving back with the ground).
        const k = (u - 0.6) / 0.4;
        const pitch = g.toeOff * k * k;
        const a = (pitch * Math.PI) / 180;
        const ball = z + BALL;
        return { y: dims.ankle + BALL * Math.sin(a), z: ball - BALL * Math.cos(a), pitch, down: true };
      }
      return { y: dims.ankle, z, pitch: 0, down: true };
    }
    const w = (p - g.stance) / (1 - g.stance);
    const a0 = (g.toeOff * Math.PI) / 180;
    const y0 = dims.ankle + BALL * Math.sin(a0);
    const z0 = zOff + BALL - BALL * Math.cos(a0);
    const z = z0 + (zStrike - z0) * smooth(w);
    const lift = g.lift * Math.sin(Math.PI * Math.min(1, w * 1.15)) ** 1.2;
    const tuck = (g.kneeTuck ?? 0) * Math.sin(Math.PI * Math.min(1, w * 1.6)) * (w < 0.62 ? 1 : 0);
    return { y: y0 + (dims.ankle - y0) * w + Math.max(0, lift) + tuck, z: z - tuck * 0.6, pitch: g.toeOff + (g.strike - g.toeOff) * smooth(w), down: false };
  };

  const poses = [];
  const keys: number[] = [];
  const hipY: number[] = [];
  for (let f = 0; f < frames; f++) {
    const t = f / frames;
    const fl = foot(t);
    const fr = foot(t + 0.5);
    let y = hipRestY + g.maxHip;
    let planted = false;
    for (const ft of [fl, fr]) {
      if (!ft.down) continue;
      planted = true;
      const reach = 0.985 * legLen;
      const dz = ft.z;
      y = Math.min(y, ft.y + Math.sqrt(Math.max(0, reach * reach - dz * dz)));
    }
    if (!planted && g.flight) y += g.flight;
    hipY.push(y);
  }
  // Ease the hips' path (a planted leg's reach still bounds it).
  const eased = hipY.map((y, i) => {
    const a = hipY[(i + frames - 1) % frames];
    const b = hipY[(i + 1) % frames];
    return Math.min(y + 0.004, (a + 2 * y + b) / 4);
  });
  for (let f = 0; f <= frames; f++) {
    const t = (f % frames) / frames;
    const fl = foot(t);
    const fr = foot(t + 0.5);
    const c = Math.cos(2 * Math.PI * t);
    const s = Math.sin(2 * Math.PI * t);
    const armL = g.armSwing * c; // left arm back while the left foot is forward
    const armR = -g.armSwing * c;
    const elbowL = -(g.elbow + g.elbowSwing * Math.max(0, -c));
    const elbowR = -(g.elbow + g.elbowSwing * Math.max(0, c));
    const key: PoseKey = {
      root: [0, eased[f % frames] - hipRestY, 0],
      rot: {
        hips: [g.lean * 0.5, -g.hipTwist * c, g.roll * s],
        spine: [g.lean * 0.3, g.chestTwist * 0.4 * c, -g.roll * 0.5 * s],
        chest: [g.lean * 0.3, g.chestTwist * 0.6 * c, -g.roll * 0.5 * s],
        neck: [-g.lean * 0.4, -g.chestTwist * 0.4 * c, 0],
        head: [-g.lean * 0.4, -g.chestTwist * 0.4 * c + g.hipTwist * 0.5 * c, 0],
        upperArmL: [armL, 0, 5],
        lowerArmL: [elbowL, 0, 0],
        handL: [0, 10, 0],
        upperArmR: [armR, 0, -5],
        lowerArmR: [elbowR, 0, 0],
        handR: [0, -10, 0],
      },
      ik: {
        legL: { target: [rest.footL.x, fl.y, fl.z], pole: [0.1, 0, 1], end: [fl.pitch, 0, 0] },
        legR: { target: [rest.footR.x, fr.y, fr.z], pole: [-0.1, 0, 1], end: [fr.pitch, 0, 0] },
      },
    };
    keys.push(f);
    poses.push(poser.pose(key));
  }
  return clipFromPoses(name, frames / T, keys, poses);
}
