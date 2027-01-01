// Exiting a low car (exitLowCar.json), following scripts/motion/board-from-clip.ts.
// Car space from the seat's center: +x out of the left door, +y up, +z ahead. 24 fps, ~1.5 s.
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import * as THREE from 'three';
import { HumanoidPoser, solveTwoBone, setWorldQuat } from '../../src/assets/humanoid/pose';
import { humanoidDims, HUMANOID_BONES, type HumanoidBone } from '../../src/assets/humanoid/rig';

// npx vite-node scripts/motion/exit-low-car.ts docs/proof/j347/exitLowCar.json [joints.json]
const [out, debug] = process.argv.slice(2);
if (!out) throw new Error('usage: exit-low-car.ts <out.json> [debug.json]');

const SIDE = 0.91 * 0.58;
const SEAT = 0.54;
const LOW = 0.36;
const STAND = { x: SIDE + 0.38, z: -0.24 };
const FOOT_L_OUT = { x: SIDE + 0.22, z: 0.04 };
const ROOF_RAIL_SEAT = 1.42;
const ROOF_RAIL_LOW = 1.24;

const dims = humanoidDims();
const poser = new HumanoidPoser(dims);
const A = dims.ankle;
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

const F0 = 0;
const F1 = 36; // 37 poses, 36/24 = 1.50 s
const ease = (v: number): number => {
  const u = Math.max(0, Math.min(1, v));
  return u * u * (3 - 2 * u);
};
const drop = (seat: number, f: number, from = 16, to = 27): number => (seat - SEAT) * (1 - ease((f - from) / (to - from)));
const SINKS = SEAT - 0.045;

// hips: seated -> pivot out -> weight transfer over planted near foot -> stand clear outside roof rail
const hips = track([
  [0, 0, SINKS, 0],
  [5, 0.05, SINKS + 0.01, -0.01],
  [10, 0.14, SINKS + 0.02, 0.01],
  [15, 0.28, SINKS + 0.05, 0.03],
  [20, 0.48, 0.65, 0.06],
  [25, 0.68, 0.81, 0.02],
  [30, STAND.x - 0.08, 0.895, -0.14],
  [36, STAND.x, 0.915, STAND.z],
]);

// trunk: ahead deg, outward deg, hipYaw deg (+out), chestYaw deg (+out)
// Heavy forward & outward duck while exiting past the roof rail (frames 12..25)
const trunk = track([
  [0, -11, 0, 0, 0],
  [5, -3, 4, 14, 18],
  [10, 9, 10, 34, 42],
  [15, 22, 16, 52, 58],
  [20, 26, 15, 58, 60],
  [25, 17, 9, 44, 44],
  [30, 8, 3, 18, 16],
  [36, 2, 0, 0, 0],
]);

// face: down deg (+), yaw out deg (+)
const face = track([
  [0, 0, 0],
  [6, 14, 24],
  [12, 34, 44],
  [18, 42, 48],
  [24, 30, 34],
  [30, 12, 12],
  [36, 2, 0],
]);

// near foot (L): stays planted on street once it lands at frame 12 through frame 27 (0 mm slide!)
const near = track([
  [0, 0.14, 0.36, 0.51, -12, 0],
  [4, 0.24, 0.44, 0.46, -4, 10],
  [8, 0.42, 0.42, 0.30, 10, 26],
  [11, FOOT_L_OUT.x - 0.04, A + 0.09, 0.10, 16, 36],
  [12.5, FOOT_L_OUT.x, A, FOOT_L_OUT.z, 0, 40],
  [26, FOOT_L_OUT.x, A, FOOT_L_OUT.z, 0, 40],
  [29, FOOT_L_OUT.x + 0.10, A + 0.08, -0.06, 10, 20],
  [32, STAND.x + 0.09, A, STAND.z, 0, 4],
  [36, STAND.x + 0.09, A, STAND.z, 0, 4],
]);

// far foot (R): lifts over sill while near foot holds weight, plants at STAND by frame 25 (0 mm slide after!)
const far = track([
  [0, -0.12, 0.36, 0.49, -12, 0],
  [6, -0.02, 0.38, 0.45, -4, 12],
  [12, 0.16, 0.42, 0.38, 6, 26],
  [17, SIDE - 0.06, 0.44, 0.26, 16, 30],
  [21, SIDE + 0.14, 0.26, 0.08, 18, 22],
  [24, STAND.x - 0.09, A, STAND.z, 0, 0],
  [36, STAND.x - 0.09, A, STAND.z, 0, 0],
]);

const WHEEL = [0.9, 0.37] as const;
const farHand = track([
  [0, -0.17, WHEEL[0], WHEEL[1]],
  [6, -0.08, WHEEL[0] - 0.02, WHEEL[1] - 0.02],
  [12, 0.14, 0.80, 0.24],
  [18, 0.30, 0.74, 0.14],
  [24, 0.48, 0.79, 0.00],
  [30, STAND.x - 0.20, 0.84, STAND.z + 0.02],
  [36, STAND.x - 0.24, 0.84, STAND.z + 0.02],
]);

const nearHand = track([
  [0, 0.17, WHEEL[0], WHEEL[1]],
  [5, 0.36, 0.64, 0.04],
  [10, 0.42, 0.58, -0.06],
  [16, 0.50, 0.62, -0.04],
  [21, 0.60, 0.74, 0.00],
  [27, STAND.x + 0.18, 0.82, -0.10],
  [36, STAND.x + 0.24, 0.84, STAND.z + 0.03],
]);

const knee = track([
  [0, 2],
  [6, 30],
  [12, 62],
  [20, 62],
  [28, 26],
  [36, 2],
]);

const D = Math.PI / 180;
const b = (n: HumanoidBone): THREE.Object3D => poser.bone(n);
const turn = (yaw: number, ahead: number, outward: number): THREE.Quaternion => {
  const up = new THREE.Vector3(Math.tan(outward * D), 1, Math.tan(ahead * D)).normalize();
  return new THREE.Quaternion()
    .setFromUnitVectors(new THREE.Vector3(0, 1, 0), up)
    .multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), yaw * D));
};
const eul = (x: number, y: number): THREE.Quaternion => new THREE.Quaternion().setFromEuler(new THREE.Euler(x * D, y * D, 0, 'YXZ'));

interface Frame {
  root: number[];
  q: Record<string, number[]>;
  at: Record<string, number[]>;
}
const r = (v: number): number => Math.round(v * 1e4) / 1e4;

const build = (seat: number, roofRail: number) => {
  const frames: Frame[] = [];
  let maxCrownUnderRail = 0;
  let maxSlide = 0;
  let maxLegShort = 0;
  let maxArmShort = 0;
  const lastFoot = new Map<string, THREE.Vector3>();

  for (let f = F0; f <= F1; f++) {
    const [hx, y, hz] = hips(f);
    const down0 = drop(seat, f);
    const hy = y + down0;
    const [ahead, outward, hipYaw, chestYaw] = trunk(f);
    const [down, to] = face(f);
    poser.apply({});
    b('root').position.set(hx, 0, hz);
    b('hips').position.y = hy;
    b('root').updateMatrixWorld(true);
    setWorldQuat(b('hips'), turn(hipYaw, ahead * 0.55, outward * 0.55));
    setWorldQuat(b('spine'), turn(hipYaw + (chestYaw - hipYaw) * 0.45, ahead * 1.05, outward * 1.05));
    setWorldQuat(b('chest'), turn(chestYaw, ahead * 1.15, outward * 1.15));
    setWorldQuat(b('neck'), turn(chestYaw * 0.55 + to * 0.45, ahead * 0.95 + down * 0.35, outward * 0.85));
    setWorldQuat(b('head'), eul(down, to));

    const placeFoot = (side: 'L' | 'R', k: number[], yOff: number) => {
      const goal = new THREE.Vector3(k[0], k[1] + yOff, k[2]);
      const hip = b(`thigh${side}`).getWorldPosition(new THREE.Vector3());
      const long = goal.distanceTo(hip);
      const most = (dims.thigh + dims.shin) * 0.998;
      if (long > most) maxLegShort = Math.max(maxLegShort, long - most);
      const yaw = side === 'L' ? knee(f)[0] : hipYaw * 0.5 - 2;
      solveTwoBone(
        b(`thigh${side}`),
        b(`shin${side}`),
        b(`foot${side}`),
        goal,
        new THREE.Vector3(Math.sin(yaw * D), 0.35, Math.cos(yaw * D)),
      );
      setWorldQuat(b(`foot${side}`), eul(k[3], k[4]));
    };

    placeFoot('L', near(f), drop(seat, f, 4, 12));
    placeFoot('R', far(f), drop(seat, f, 14, 23));

    const placeHand = (side: 'L' | 'R', k: number[], yOff: number) => {
      const s = side === 'L' ? 1 : -1;
      const goal = new THREE.Vector3(k[0], k[1] + yOff, k[2]);
      const sh = b(`upperArm${side}`).getWorldPosition(new THREE.Vector3());
      const long = goal.distanceTo(sh);
      const most = (dims.upperArm + dims.lowerArm) * 0.995;
      if (long > most) maxArmShort = Math.max(maxArmShort, long - most);
      solveTwoBone(
        b(`upperArm${side}`),
        b(`lowerArm${side}`),
        b(`hand${side}`),
        goal,
        new THREE.Vector3(s * 0.35, -0.5, -0.8).applyAxisAngle(new THREE.Vector3(0, 1, 0), chestYaw * 0.8 * D),
      );
    };

    placeHand('L', nearHand(f), drop(seat, f, 12, 24));
    placeHand('R', farHand(f), down0);

    const at: Record<string, number[]> = {};
    const q: Record<string, number[]> = {};
    for (const n of HUMANOID_BONES) {
      at[n] = b(n).getWorldPosition(new THREE.Vector3()).toArray();
      q[n] = b(n).quaternion.toArray() as number[];
    }
    const crown = b('head').localToWorld(new THREE.Vector3(0, 0.2, 0)).toArray();
    at.crown = crown;
    for (const n of ['footL', 'footR'] as const) {
      const p = new THREE.Vector3(...(at[n] as [number, number, number]));
      const prev = lastFoot.get(n);
      if (prev && prev.y < A + 0.002 && p.y < A + 0.002) {
        maxSlide = Math.max(maxSlide, prev.distanceTo(p));
      }
      lastFoot.set(n, p);
    }
    if (crown[0] > SIDE - 0.35 && crown[0] < SIDE + 0.06) {
      maxCrownUnderRail = Math.max(maxCrownUnderRail, crown[1]);
    }
    frames.push({ root: [hx, hy, hz], q, at });
  }

  console.log(
    `exit-low-car seat=${seat}: ${frames.length} frames (${((frames.length - 1) / 24).toFixed(2)}s); ` +
      `max standing shoe slide=${(maxSlide * 1000).toFixed(2)}mm/frame; ` +
      `crown under rail=${maxCrownUnderRail.toFixed(3)}m (rail=${roofRail.toFixed(2)}m); ` +
      `legShort=${maxLegShort.toFixed(3)}m armShort=${maxArmShort.toFixed(3)}m`,
  );
  return { frames, maxSlide, maxCrownUnderRail, roofRail };
};

const primary = build(SEAT, ROOF_RAIL_SEAT);
const lower = build(LOW, ROOF_RAIL_LOW);
const turns = (of: Frame[], names: readonly HumanoidBone[]): Record<string, number[]> =>
  Object.fromEntries(names.map((n) => [n, of.flatMap((f) => f.q[n].map(r))]));

mkdirSync(dirname(out), { recursive: true });
writeFileSync(
  out,
  JSON.stringify({
    kind: 'exit-low-car',
    source: 'procedural-keyframe-reference (no generative video / mediapipe tool on host)',
    fps: 24,
    durationS: (primary.frames.length - 1) / 24,
    stand: [r(STAND.x), r(STAND.z)],
    seat: SEAT,
    roofRail: ROOF_RAIL_SEAT,
    maxStandingSlideMm: r(primary.maxSlide * 1000),
    maxCrownUnderRailM: r(primary.maxCrownUnderRail),
    way: primary.frames.map((f) => f.root.map(r)),
    turns: turns(
      primary.frames,
      HUMANOID_BONES.filter((n) => n !== 'root'),
    ),
    low: {
      seat: LOW,
      roofRail: ROOF_RAIL_LOW,
      maxStandingSlideMm: r(lower.maxSlide * 1000),
      maxCrownUnderRailM: r(lower.maxCrownUnderRail),
      hips: lower.frames.map((f) => r(f.root[1])),
      turns: turns(
        lower.frames,
        HUMANOID_BONES.filter((n) => /Arm|hand|thigh|shin|foot/.test(n)),
      ),
    },
  }),
);
if (debug) {
  mkdirSync(dirname(debug), { recursive: true });
  writeFileSync(
    debug,
    JSON.stringify({
      fps: 24,
      side: SIDE,
      seat: LOW,
      roofRail: ROOF_RAIL_LOW,
      frames: lower.frames.map((f) => f.at),
    }),
  );
}
