// Boarding a tall van with seat at 0.85 m (boardVan.json), following scripts/motion/board-from-clip.ts.
// Van space from the seat's center: +x out of the left door, +y up, +z ahead. 24 fps, ~1.5 s.
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import * as THREE from 'three';
import { HumanoidPoser, solveTwoBone, setWorldQuat } from '../../src/assets/humanoid/pose';
import { humanoidDims, HUMANOID_BONES, type HumanoidBone } from '../../src/assets/humanoid/rig';

// npx vite-node scripts/motion/board-van.ts docs/proof/j347/boardVan.json [joints.json]
const [out, debug] = process.argv.slice(2);
if (!out) throw new Error('usage: board-van.ts <out.json> [debug.json]');

const SIDE = 0.60;
const STEP_Y = 0.42;
const STEP_X = 0.56;
const FLOOR_Y = 0.58;
const SEAT = 0.85;
const SINKS = SEAT - 0.04; // 0.81 m seated hips in cushion
const ROOF_RAIL = 1.92;
const GRAB_FRAME = [0.54, 1.32, 0.28] as const;
const WHEEL = [1.26, 0.42] as const;
const STAND = { x: 0.90, z: -0.18 };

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

// hips: stand beside van -> step up onto 0.42m running step -> pull into cab -> settle on 0.85m seat
const hips = track([
  [0, STAND.x, 0.915, STAND.z],
  [5, STAND.x - 0.06, 0.90, -0.12],
  [10, 0.76, 0.895, -0.06],
  [15, 0.56, 0.97, 0.02],
  [20, 0.36, 0.99, 0.05],
  [25, 0.14, 0.91, 0.02],
  [30, 0.02, SINKS, 0],
  [36, 0, SINKS, 0],
]);

// trunk: ahead deg, outward deg, hipYaw (+out), chestYaw (+out)
const trunk = track([
  [0, 2, 0, -6, -8],
  [5, 10, -4, -14, -16],
  [11, 16, -2, -6, -8],
  [17, 19, 8, 16, 18],
  [23, 14, 10, 26, 28],
  [29, 2, 3, 10, 8],
  [36, -6, 0, 0, 0],
]);

const face = track([
  [0, 0, -8],
  [6, -12, -16], // glances up at grab handle / door frame
  [14, 16, 6],
  [22, 22, 12],
  [30, 6, 4],
  [36, 0, 0],
]);

// near foot (L): stands briefly, steps up onto 0.42m step at frame 11, stays PINNED until frame 22 (0 mm slide!), enters cab floor
const near = track([
  [0, STAND.x + 0.09, A, STAND.z, 0, 4],
  [3, STAND.x + 0.09, A, STAND.z, 0, 4],
  [7, 0.74, 0.34, -0.02, 14, 12],
  [11, STEP_X, STEP_Y + A, 0.12, 0, 26],
  [22, STEP_X, STEP_Y + A, 0.12, 0, 26],
  [26, 0.34, FLOOR_Y + A + 0.10, 0.28, 12, 14],
  [30, 0.15, FLOOR_Y + A, 0.47, -8, 0],
  [36, 0.15, FLOOR_Y + A, 0.47, -8, 0],
]);

// far foot (R): stays PINNED on street through frame 12 (0 mm slide!), lifts over step into cab floor at frame 24
const far = track([
  [0, STAND.x - 0.09, A, STAND.z, 0, 0],
  [12, STAND.x - 0.09, A, STAND.z, 0, 0],
  [16, 0.64, 0.56, 0.10, 18, 18],
  [20, 0.28, FLOOR_Y + A + 0.14, 0.30, 10, 14],
  [24, -0.14, FLOOR_Y + A, 0.47, -8, 0],
  [36, -0.14, FLOOR_Y + A, 0.47, -8, 0],
]);

// near hand (L): reaches UP to grab the door frame handle, holds it securely while stepping & pivoting in, then drops to wheel
const nearHand = track([
  [0, STAND.x + 0.24, 0.85, STAND.z + 0.04],
  [6, GRAB_FRAME[0], GRAB_FRAME[1], GRAB_FRAME[2]],
  [21, GRAB_FRAME[0], GRAB_FRAME[1], GRAB_FRAME[2]],
  [27, 0.36, 1.24, 0.32],
  [32, 0.18, WHEEL[0], WHEEL[1]],
  [36, 0.17, WHEEL[0], WHEEL[1]],
]);

// far hand (R): steadies on seat cushion/wheel while hoisting up onto the 0.85 m seat
const farHand = track([
  [0, STAND.x - 0.24, 0.85, STAND.z + 0.02],
  [7, 0.62, 1.02, 0.16],
  [15, 0.34, 1.12, 0.28],
  [23, 0.06, 1.18, 0.36],
  [30, -0.16, WHEEL[0], WHEEL[1]],
  [36, -0.17, WHEEL[0], WHEEL[1]],
]);

const knee = track([
  [0, 2],
  [10, 28],
  [18, 42],
  [26, 26],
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

const frames: Frame[] = [];
let maxCrownUnderRail = 0;
let maxSlide = 0;
let maxLegShort = 0;
let maxArmShort = 0;
const lastFoot = new Map<string, THREE.Vector3>();

for (let f = F0; f <= F1; f++) {
  const [hx, hy, hz] = hips(f);
  const [ahead, outward, hipYaw, chestYaw] = trunk(f);
  const [down, to] = face(f);
  poser.apply({});
  b('root').position.set(hx, 0, hz);
  b('hips').position.y = hy;
  b('root').updateMatrixWorld(true);
  setWorldQuat(b('hips'), turn(hipYaw, ahead * 0.55, outward * 0.55));
  setWorldQuat(b('spine'), turn(hipYaw + (chestYaw - hipYaw) * 0.45, ahead * 1.0, outward * 1.0));
  setWorldQuat(b('chest'), turn(chestYaw, ahead * 1.05, outward * 1.05));
  setWorldQuat(b('neck'), turn(chestYaw * 0.55 + to * 0.45, ahead * 0.9 + down * 0.3, outward * 0.8));
  setWorldQuat(b('head'), eul(down, to));

  const placeFoot = (side: 'L' | 'R', k: number[]) => {
    const goal = new THREE.Vector3(k[0], k[1], k[2]);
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

  placeFoot('L', near(f));
  placeFoot('R', far(f));

  const placeHand = (side: 'L' | 'R', k: number[]) => {
    const s = side === 'L' ? 1 : -1;
    const goal = new THREE.Vector3(k[0], k[1], k[2]);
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

  placeHand('L', nearHand(f));
  placeHand('R', farHand(f));

  const at: Record<string, number[]> = {};
  const q: Record<string, number[]> = {};
  for (const n of HUMANOID_BONES) {
    at[n] = b(n).getWorldPosition(new THREE.Vector3()).toArray();
    q[n] = b(n).quaternion.toArray() as number[];
  }
  const crown = b('head').localToWorld(new THREE.Vector3(0, 0.2, 0)).toArray();
  at.crown = crown;
  // Measure standing slide on street (A), step (STEP_Y+A), and cab floor (FLOOR_Y+A).
  for (const n of ['footL', 'footR'] as const) {
    const p = new THREE.Vector3(...(at[n] as [number, number, number]));
    const prev = lastFoot.get(n);
    if (prev) {
      const onStreet = prev.y < A + 0.002 && p.y < A + 0.002;
      const onStep = Math.abs(prev.y - (STEP_Y + A)) < 0.002 && Math.abs(p.y - (STEP_Y + A)) < 0.002;
      const onFloor = Math.abs(prev.y - (FLOOR_Y + A)) < 0.002 && Math.abs(p.y - (FLOOR_Y + A)) < 0.002;
      if (onStreet || onStep || onFloor) {
        maxSlide = Math.max(maxSlide, prev.distanceTo(p));
      }
    }
    lastFoot.set(n, p);
  }
  if (crown[0] > SIDE - 0.35 && crown[0] < SIDE + 0.08) {
    maxCrownUnderRail = Math.max(maxCrownUnderRail, crown[1]);
  }
  frames.push({ root: [hx, hy, hz], q, at });
}

console.log(
  `board-van seat=${SEAT}: ${frames.length} frames (${((frames.length - 1) / 24).toFixed(2)}s); ` +
    `max planted shoe slide=${(maxSlide * 1000).toFixed(2)}mm/frame; ` +
    `crown under rail=${maxCrownUnderRail.toFixed(3)}m (rail=${ROOF_RAIL.toFixed(2)}m); ` +
    `legShort=${maxLegShort.toFixed(3)}m armShort=${maxArmShort.toFixed(3)}m`,
);

const turns = Object.fromEntries(
  HUMANOID_BONES.filter((n) => n !== 'root').map((n) => [n, frames.flatMap((f) => f.q[n].map(r))]),
);

mkdirSync(dirname(out), { recursive: true });
writeFileSync(
  out,
  JSON.stringify({
    kind: 'board-van',
    source: 'procedural-keyframe-reference (no generative video / mediapipe tool on host)',
    fps: 24,
    durationS: (frames.length - 1) / 24,
    stand: [r(STAND.x), r(STAND.z)],
    seat: SEAT,
    stepHeight: STEP_Y,
    floorHeight: FLOOR_Y,
    grabFrame: [...GRAB_FRAME],
    roofRail: ROOF_RAIL,
    maxStandingSlideMm: r(maxSlide * 1000),
    maxCrownUnderRailM: r(maxCrownUnderRail),
    way: frames.map((f) => f.root.map(r)),
    turns,
  }),
);
if (debug) {
  mkdirSync(dirname(debug), { recursive: true });
  writeFileSync(
    debug,
    JSON.stringify({
      fps: 24,
      side: SIDE,
      stepY: STEP_Y,
      floorY: FLOOR_Y,
      seat: SEAT,
      grabFrame: [...GRAB_FRAME],
      roofRail: ROOF_RAIL,
      frames: frames.map((f) => f.at),
    }),
  );
}
