// The way into the seat of a car (boardFromVideo.json), set moment by moment where the clip has the hips, shoulders, feet and hands.
// Car space from the seat's place: +x out of the left door, +y up, +z ahead. Times are frames of the clip (24 a second).
import { writeFileSync } from 'node:fs';
import * as THREE from 'three';
import { HumanoidPoser, solveTwoBone, setWorldQuat } from '../../src/assets/humanoid/pose';
import { humanoidDims, HUMANOID_BONES, type HumanoidBone } from '../../src/assets/humanoid/rig';

// npx vite-node scripts/motion/board-from-clip.ts examples/curbside-city/people/boardFromVideo.json [joints.json]
const [out, debug] = process.argv.slice(2);
// The sedan it is set for: how far out its side is from the seat, how high the hips sit, where somebody stands at the door.
// A sports car's seat (LOW) is so much lower that legs and arms need angles of their own; what lies between is blended.
const SIDE = 0.91 * 0.58, SEAT = 0.54, LOW = 0.36, STAND = { x: 0.91 * 0.58 + 0.38, z: -0.34 };
const dims = humanoidDims(), poser = new HumanoidPoser(dims), A = dims.ankle;
type Key = readonly [number, ...number[]];
// Smooth between marks without going past them.
function track(keys: readonly Key[]): (t: number) => number[] {
  const n = keys[0].length - 1, m = keys.map(() => new Array<number>(n).fill(0));
  const d = (i: number, c: number) => (keys[i + 1][c + 1] - keys[i][c + 1]) / (keys[i + 1][0] - keys[i][0]);
  for (let c = 0; c < n; c++) for (let i = 1; i < keys.length - 1; i++) {
    const a = d(i - 1, c), b = d(i, c);
    m[i][c] = a * b <= 0 ? 0 : (2 * a * b) / (a + b);
  }
  return (t) => {
    let i = 0;
    while (i < keys.length - 2 && t > keys[i + 1][0]) i++;
    const h = keys[i + 1][0] - keys[i][0], u = Math.max(0, Math.min(1, (t - keys[i][0]) / h)), w = 1 - u;
    return m[i].map((_, c) => w * w * (1 + 2 * u) * keys[i][c + 1] + u * u * (3 - 2 * u) * keys[i + 1][c + 1] + h * u * w * (w * m[i][c] - u * m[i + 1][c]));
  };
}
const F0 = 62, F1 = 131;
/** How much lower everything in the car is by then, for a seat this high: from where the game lowers the body (`filmUp`). */
const ease = (v: number): number => { const u = Math.max(0, Math.min(1, v)); return u * u * (3 - 2 * u); };
const drop = (seat: number, f: number, from = F0 + 0.3 * (F1 - F0), to = F0 + 0.5 * (F1 - F0)): number => (seat - SEAT) * ease((f - from) / (to - from));
const FOOT = SIDE + 0.16; // the foot that stays on the street
// hips: x, y, z. From 77 on z and y are the clip's (its seat is 0.60 high, this one SEAT).
const SINKS = SEAT - 0.045; // into the cushion, so the head stays under the roof
const low = (y: number): number => SINKS + ((y - 0.6) * (0.9 - SINKS)) / 0.3;
const hips = track([
  [62, STAND.x, 0.915, STAND.z], [66, STAND.x - 0.05, 0.9, STAND.z + 0.16], [70, FOOT - 0.04, 0.9, 0.02], [73, FOOT - 0.08, 0.895, 0.08], [77, FOOT - 0.16, 0.875, 0.09], [81, FOOT - 0.27, low(0.84), 0.06],
  [85, FOOT - 0.39, low(0.765), 0.03], [89, 0.2, low(0.68), 0.01], [93, 0.15, low(0.615), 0], [97, 0.13, SINKS, 0],
  [101, 0.11, SINKS, 0], [105, 0.09, SINKS + 0.01, -0.01], [109, 0.06, SINKS + 0.01, -0.01], [113, 0.03, SINKS, 0], [119, 0, SINKS, 0], [131, 0, SINKS, 0],
]);
// (The car of the clip is a small one and its man folds up to fit: here he sits first, more upright, and only ducks the roof.)
// shoulders from the hips: how far the trunk tips ahead and out, degrees; and which way hips and shoulders face (out of the car is +).
const trunk = track([
  [62, 2, 0, 0, 0], [66, 5, 2, 8, 8], [70, 7, 5, 20, 22], [73, 9, 9, 28, 32], [77, 12, 15, 36, 42], [81, 14, 21, 40, 46], [85, 15, 26, 38, 44], [89, 15, 27, 33, 39], [93, 14, 23, 28, 34],
  [97, 11, 15, 23, 28], [101, 6, 8, 19, 23], [105, 0, 4, 15, 19], [109, -5, 2, 11, 16], [113, -9, 1, 7, 14], [117, -11, 0, 3, 10], [121, -12, 0, 1, 5], [126, -11, 0, 0, 0], [131, -11, 0, 0, 0],
]);
// the face: down (+), and where to (+ is out)
const face = track([
  [62, 3, 0], [66, 8, 8], [73, 18, 26], [77, 22, 30], [81, 26, 30], [85, 34, 28], [89, 40, 24], [93, 38, 20], [97, 34, 18], [101, 25, 16], [105, 15, 14], [109, 8, 16], [113, 5, 20], [118, 4, 24], [123, 3, 8], [128, 1, 0], [131, 0, 0],
]);
// ankles: x, y, z, toes down (+), toes out (+)
const near = track([
  [62, STAND.x + 0.09, A, STAND.z, 0, 4], [63, STAND.x + 0.09, A + 0.01, STAND.z + 0.02, 12, 6], [66, STAND.x, A + 0.07, STAND.z + 0.24, 6, 20], [69.5, FOOT, A, 0.08, 0, 42], [71, FOOT, A, 0.08, 0, 42],
  [103, FOOT, A, 0.08, 0, 42], [106, FOOT - 0.01, A + 0.05, 0.11, 22, 36], [109, FOOT - 0.06, A + 0.2, 0.22, 24, 26], [113, SIDE - 0.06, 0.48, 0.33, 8, 14], [117, 0.3, 0.5, 0.4, 4, 6], [121, 0.2, 0.44, 0.47, -6, 2], [124, 0.15, 0.37, 0.5, -12, 0], [131, 0.14, 0.36, 0.51, -12, 0],
]);
const far = track([
  [62, STAND.x - 0.09, A, STAND.z, 0, 0], [68, STAND.x - 0.09, A, STAND.z, 0, 0], [70, STAND.x - 0.1, A + 0.06, STAND.z + 0.08, 34, 6], [73, SIDE + 0.06, 0.38, 0.1, 24, 16], [77, SIDE - 0.12, 0.53, 0.3, 14, 18],
  [81, 0.14, 0.48, 0.41, 2, 14], [85, 0, 0.38, 0.44, -6, 10], [87, -0.03, 0.36, 0.44, -6, 8], [110, -0.05, 0.36, 0.44, -6, 4], [131, -0.12, 0.36, 0.49, -12, 0],
]);
// wrists: x, y, z. The far hand finds the wheel, then the seat's edge beside the knee, and the wheel again; the near one the
// seat and the sill, then the door, then the wheel.
const WHEEL = [0.9, 0.37] as const;
const farHand = track([
  [62, STAND.x - 0.24, 0.84, STAND.z + 0.04], [67, STAND.x - 0.2, 0.86, 0.02], [73, FOOT - 0.16, 0.9, 0.3], [77, 0.4, 0.95, 0.36], [81, 0.24, 0.94, 0.38], [85, 0.1, WHEEL[0] + 0.02, WHEEL[1]], [90, 0.04, WHEEL[0], WHEEL[1]], [96, -0.02, WHEEL[0], WHEEL[1]],
  [104, -0.14, WHEEL[0] - 0.02, WHEEL[1] - 0.01], [113, -0.17, WHEEL[0], WHEEL[1]], [119, -0.17, WHEEL[0], WHEEL[1]], [131, -0.17, WHEEL[0], WHEEL[1]],
]);
const nearHand = track([
  [62, STAND.x + 0.24, 0.84, STAND.z + 0.03], [67, STAND.x + 0.16, 0.84, -0.18], [73, FOOT + 0.14, 0.84, -0.06], [77, FOOT + 0.12, 0.8, -0.08], [81, FOOT + 0.06, 0.73, -0.1], [85, FOOT - 0.05, 0.64, -0.13], [89, 0.49, 0.56, -0.14], [93, 0.43, 0.53, -0.13], [101, 0.38, 0.54, -0.09],
  [106, 0.34, 0.68, 0.02], [110, 0.36, 0.8, 0.12], [114, 0.47, 0.84, 0.24], [117, 0.5, 0.84, 0.28], [120, 0.4, 0.86, 0.28], [125, 0.18, WHEEL[0], WHEEL[1]], [131, 0.17, WHEEL[0], WHEEL[1]],
]);

// which way the near knee points (+ is out)
const knee = track([[62, 2], [69, 26], [77, 46], [85, 62], [101, 66], [106, 50], [110, 34], [115, 18], [121, 4], [131, 2]]);

const D = Math.PI / 180, b = (n: HumanoidBone): THREE.Object3D => poser.bone(n);
const turn = (yaw: number, ahead: number, outward: number): THREE.Quaternion => {
  const up = new THREE.Vector3(Math.tan(outward * D), 1, Math.tan(ahead * D)).normalize();
  return new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), up).multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), yaw * D));
};
const eul = (x: number, y: number): THREE.Quaternion => new THREE.Quaternion().setFromEuler(new THREE.Euler(x * D, y * D, 0, 'YXZ'));
interface Frame { root: number[]; q: Record<string, number[]>; at: Record<string, number[]> }
const r = (v: number): number => Math.round(v * 1e4) / 1e4;
const way = (seat: number): Frame[] => {
const frames: Frame[] = [];
let over = 0, slid = 0, missed = 0;
const last = new Map<string, THREE.Vector3>();
for (let f = F0; f <= F1; f++) {
  const [hx, y, hz] = hips(f), down0 = drop(seat, f), hy = y + down0, [ahead, outward, hipYaw, chestYaw] = trunk(f), [down, to] = face(f);
  poser.apply({});
  b('root').position.set(hx, 0, hz);
  b('hips').position.y = hy;
  b('root').updateMatrixWorld(true);
  setWorldQuat(b('hips'), turn(hipYaw, ahead * 0.55, outward * 0.55));
  setWorldQuat(b('spine'), turn(hipYaw + (chestYaw - hipYaw) * 0.45, ahead * 1.05, outward * 1.05));
  setWorldQuat(b('chest'), turn(chestYaw, ahead * 1.1, outward * 1.1));
  setWorldQuat(b('neck'), turn(chestYaw * 0.55 + to * 0.45, ahead * 0.9 + down * 0.3, outward * 0.8));
  setWorldQuat(b('head'), eul(down, to));
  const foot = (side: 'L' | 'R', k: number[]): void => {
    const goal = new THREE.Vector3(k[0], k[1], k[2]), hip = b(`thigh${side}`).getWorldPosition(new THREE.Vector3()), way = goal.clone().sub(hip);
    const yaw = side === 'L' ? knee(f)[0] : hipYaw * 0.5 - 2;
    const long = way.length(), most = (dims.thigh + dims.shin) * 0.998;
    if (long > most) { missed = Math.max(missed, long - most); if (long - most > 0.004) console.log('leg short', side, f, (long - most).toFixed(3)); }
    solveTwoBone(b(`thigh${side}`), b(`shin${side}`), b(`foot${side}`), goal, new THREE.Vector3(Math.sin(yaw * D), 0.35, Math.cos(yaw * D)));
    setWorldQuat(b(`foot${side}`), eul(k[3], k[4]));
  };
  const to0 = (k: number[], by: number): number[] => k.map((v, i) => (i === 1 ? v + by : v));
  foot('L', to0(near(f), drop(seat, f, 106, 115))); foot('R', to0(far(f), down0));
  const hand = (side: 'L' | 'R', k: number[]): void => {
    const s = side === 'L' ? 1 : -1, goal = new THREE.Vector3(k[0], k[1], k[2]);
    const sh = b(`upperArm${side}`).getWorldPosition(new THREE.Vector3()), long = goal.distanceTo(sh), most = (dims.upperArm + dims.lowerArm) * 0.995;
    if (long - most > 0.02) console.log('arm short', side, f, (long - most).toFixed(3));
    solveTwoBone(b(`upperArm${side}`), b(`lowerArm${side}`), b(`hand${side}`), goal, new THREE.Vector3(s * 0.35, -0.5, -0.8).applyAxisAngle(new THREE.Vector3(0, 1, 0), chestYaw * 0.8 * D));
  };
  hand('L', to0(nearHand(f), down0)); hand('R', to0(farHand(f), down0));
  const at: Record<string, number[]> = {}, q: Record<string, number[]> = {};
  for (const n of HUMANOID_BONES) {
    const p = b(n).getWorldPosition(new THREE.Vector3());
    at[n] = p.toArray();
    q[n] = b(n).quaternion.toArray() as number[];
  }
  at.crown = b('head').localToWorld(new THREE.Vector3(0, 0.2, 0)).toArray();
  for (const n of ['footL', 'footR'] as const) {
    const p = new THREE.Vector3(...(at[n] as [number, number, number])), w = last.get(n);
    if (w && w.y < A + 0.002 && p.y < A + 0.002) slid = Math.max(slid, w.distanceTo(p));
    last.set(n, p);
  }
  if (at.crown[0] > SIDE - 0.25 && at.crown[0] < SIDE + 0.1) over = Math.max(over, at.crown[1]);
  frames.push({ root: [hx, hy, hz], q, at });
}
console.log(`seat ${seat}: ${frames.length} poses; standing feet slid at most ${(slid * 1000).toFixed(1)} mm a frame; crown under the roof's edge at ${over.toFixed(2)} m; legs short by at most ${missed.toFixed(3)} m`);
return frames;
};
const frames = way(SEAT), lower = way(LOW), turns = (of: Frame[], names: readonly HumanoidBone[]): Record<string, number[]> => Object.fromEntries(names.map((n) => [n, of.flatMap((f) => f.q[n].map(r))]));
writeFileSync(out, JSON.stringify({
  stand: [r(STAND.x), r(STAND.z)], seat: SEAT,
  way: frames.map((f) => f.root.map(r)),
  turns: turns(frames, HUMANOID_BONES.filter((n) => n !== 'root')),
  // The trunk and the head go the same way.
  low: { seat: LOW, hips: lower.map((f) => r(f.root[1])), turns: turns(lower, HUMANOID_BONES.filter((n) => /Arm|hand|thigh|shin|foot/.test(n))) },
}));
if (debug) writeFileSync(debug, JSON.stringify({ F0, side: SIDE, frames: frames.map((f) => f.at) }));
