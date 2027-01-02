// Up into a tall car (boardVan.json), following scripts/motion/board-from-clip.ts: for a seat as high as the highest van's,
// and with limbs of their own (`low`) for one as low as a pickup's. The step, the floor and the wheel go with the seat.
// Van space from the seat's center: +x out of the left door, +y up, +z ahead. 24 fps, ~1.5 s.
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import * as THREE from 'three';
import { HumanoidPoser, solveTwoBone, setWorldQuat } from '../../src/assets/humanoid/pose';
import { humanoidDims, HUMANOID_BONES, type HumanoidBone } from '../../src/assets/humanoid/rig';

// npx vite-node scripts/motion/board-van.ts examples/curbside-city/people/boardVan.json [joints.json]
const [out, debug] = process.argv.slice(2);
if (!out) throw new Error('usage: board-van.ts <out.json> [debug.json]');

const SIDE = 0.60;
const STEP_X = 0.47;
const SEAT = 0.98;
const LOW = 0.7;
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

const build = (seat: number) => {
  const sinks = seat - 0.04; // the hips in the cushion
  const step = seat - 0.43;
  const floor = seat - 0.27;
  const rail = seat + 1.07;
  /** The roof's edge over the door, and the near side of the wheel's rim. */
  const edge = [0.56, 1.42 + seat * 0.5, 0.05] as const;
  const rim = [0.12, seat + 0.44, 0.43] as const;
  const wheel = [seat + 0.41, 0.42] as const;

  // hips: stand beside van -> up onto the step -> pull into the cab -> settle on the seat
  const hips = track([
    [0, STAND.x, 0.915, STAND.z],
    [5, STAND.x - 0.06, 0.90, -0.12],
    [10, 0.76, 0.895, -0.06],
    [15, 0.56, 0.97 + (seat - 0.85) * 0.45, 0.02],
    [20, 0.36, 0.99 + (seat - 0.85) * 0.85, 0.05],
    [25, 0.14, seat + 0.06, 0.02],
    [30, 0.02, sinks, 0],
    [36, 0, sinks, 0],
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

  // near foot (L): stands briefly, on the step at frame 11, stays PINNED until frame 22 (0 mm slide!), enters cab floor
  const near = track([
    [0, STAND.x + 0.09, A, STAND.z, 0, 4],
    [3, STAND.x + 0.09, A, STAND.z, 0, 4],
    [7, 0.74, step - 0.08, -0.02, 14, 12],
    [11, STEP_X, step + A, 0.12, 0, 26],
    [22, STEP_X, step + A, 0.12, 0, 26],
    [26, 0.34, floor + A + 0.10, 0.28, 12, 14],
    [30, 0.15, floor + A, 0.47, -8, 0],
    [36, 0.15, floor + A, 0.47, -8, 0],
  ]);

  // far foot (R): stays on the street through frame 10 (0 mm slide), heel up,, lifts over step into cab floor at frame 24
  const far = track([
    [0, STAND.x - 0.09, A, STAND.z, 0, 0],
    [10, STAND.x - 0.09, A, STAND.z, 0, 0],
    [12.5, STAND.x - 0.09, A + 0.07, STAND.z + 0.03, 30, 0],
    [16, 0.64, floor - 0.02, 0.10, 18, 18],
    [20, 0.28, floor + A + 0.14, 0.30, 10, 14],
    [24, -0.14, floor + A, 0.47, -8, 0],
    [36, -0.14, floor + A, 0.47, -8, 0],
  ]);

  // near hand (L): up to the roof's edge, holds on while stepping and turning in, then down to the wheel
  const nearHand = track([
    [0, STAND.x + 0.24, 0.85, STAND.z + 0.04],
    // (In an arc ahead of the shoulder: past it the arm would fold up and spin.)
    [5, STAND.x + 0.16, 1.16, STAND.z + 0.42],
    [10, edge[0] + 0.14, edge[1] - 0.2, 0.3],
    [14, edge[0], edge[1], edge[2]],
    [20, edge[0], edge[1], edge[2]],
    [25, 0.4, seat + 0.66, 0.24],
    [31, 0.18, wheel[0], wheel[1]],
    [36, 0.17, wheel[0], wheel[1]],
  ]);

  // far hand (R): to the wheel's near side, pulls, and slides round to its own side
  const farHand = track([
    [0, STAND.x - 0.24, 0.85, STAND.z + 0.02],
    [7, 0.5, seat + 0.24, 0.2],
    [14, rim[0], rim[1], rim[2]],
    [22, rim[0], rim[1], rim[2]],
    [30, -0.16, wheel[0], wheel[1]],
    [36, -0.17, wheel[0], wheel[1]],
  ]);

  const knee = track([
    [0, 2],
    [10, 28],
    [18, 42],
    [26, 26],
    [36, 2],
  ]);

  const frames: Frame[] = [];
  let maxCrownUnderRail = 0;
  let maxSlide = 0;
  let maxLegShort = 0;
  let maxArmShort = 0;
  const lastFoot = new Map<string, THREE.Vector3>();

  /** Which way each elbow points, and how far it swings in a frame toward where it wants to point. */
  const elbows = new Map<'L' | 'R', THREE.Vector3>(), ELBOW = 15 * D, TWIST = 9 * D;
  let fastest = 0;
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

    // An elbow goes back and out, but from where it was: straight to there it would flip over when the hand goes past it.
    const placeHand = (side: 'L' | 'R', k: number[]) => {
      const goal = new THREE.Vector3(k[0], k[1], k[2]);
      const sh = b(`upperArm${side}`).getWorldPosition(new THREE.Vector3());
      const long = goal.distanceTo(sh);
      const most = (dims.upperArm + dims.lowerArm) * 0.995;
      if (long > most) maxArmShort = Math.max(maxArmShort, long - most);
      const wish = new THREE.Vector3(side === 'L' ? 0.35 : -0.35, -0.5, -0.8).applyAxisAngle(new THREE.Vector3(0, 1, 0), chestYaw * 0.8 * D).normalize();
      const along = goal.clone().sub(sh).normalize(), flat = (v: THREE.Vector3): THREE.Vector3 => v.clone().addScaledVector(along, -v.dot(along)).normalize();
      const was = elbows.get(side), bend = flat(was ?? wish), to = flat(wish);
      if (was) {
        const off = Math.atan2(new THREE.Vector3().crossVectors(bend, to).dot(along), bend.dot(to));
        bend.applyAxisAngle(along, THREE.MathUtils.clamp(off, -ELBOW, ELBOW));
      }
      elbows.set(side, bend);
      // Aimed from how it hung, an arm spins when it points straight up: from how it was it does not, and it turns back by and by.
      const upper = b(`upperArm${side}`), lower = b(`lowerArm${side}`), solve = (): void => solveTwoBone(upper, lower, b(`hand${side}`), goal, bend);
      solve();
      const before = frames[frames.length - 1]?.q;
      if (!before) return;
      const hung = [upper, lower].map((o) => o.getWorldQuaternion(new THREE.Quaternion()));
      const back = (o: THREE.Object3D, to: THREE.Quaternion): void => setWorldQuat(o, o.getWorldQuaternion(new THREE.Quaternion()).rotateTowards(to, TWIST));
      upper.quaternion.fromArray(before[`upperArm${side}`]);
      lower.quaternion.fromArray(before[`lowerArm${side}`]);
      solve();
      back(upper, hung[0]);
      solve();
      back(lower, hung[1]);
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
    // Measure standing slide on street (A), step (step+A), and cab floor (floor+A).
    for (const n of ['footL', 'footR'] as const) {
      const p = new THREE.Vector3(...(at[n] as [number, number, number]));
      const prev = lastFoot.get(n);
      if (prev) {
        const onStreet = prev.y < A + 0.002 && p.y < A + 0.002;
        const onStep = Math.abs(prev.y - (step + A)) < 0.002 && Math.abs(p.y - (step + A)) < 0.002;
        const onFloor = Math.abs(prev.y - (floor + A)) < 0.002 && Math.abs(p.y - (floor + A)) < 0.002;
        if (onStreet || onStep || onFloor) {
          maxSlide = Math.max(maxSlide, prev.distanceTo(p));
        }
      }
      lastFoot.set(n, p);
    }
    if (crown[0] > SIDE - 0.35 && crown[0] < SIDE + 0.08) {
      maxCrownUnderRail = Math.max(maxCrownUnderRail, crown[1]);
    }
    const prior = frames[frames.length - 1]?.q;
    for (const n of ['upperArmL', 'lowerArmL', 'upperArmR', 'lowerArmR'] as const) if (prior) fastest = Math.max(fastest, new THREE.Quaternion().fromArray(prior[n]).angleTo(new THREE.Quaternion().fromArray(q[n])) / D);
    frames.push({ root: [hx, hy, hz], q, at });
  }

  console.log(
    `board-van seat=${seat}: ${frames.length} frames (${((frames.length - 1) / 24).toFixed(2)}s); ` +
      `max planted shoe slide=${(maxSlide * 1000).toFixed(2)}mm/frame; ` +
      `crown under rail=${maxCrownUnderRail.toFixed(3)}m (rail=${rail.toFixed(2)}m); ` +
      `legShort=${maxLegShort.toFixed(3)}m armShort=${maxArmShort.toFixed(3)}m; an arm turns at most ${fastest.toFixed(0)} degrees in a frame`,
  );

  return { frames, maxSlide, maxCrownUnderRail, step, floor, rail };
};

const main = build(SEAT);
const low = build(LOW);
const turns = (of: Frame[], names: readonly HumanoidBone[]): Record<string, number[]> =>
  Object.fromEntries(names.map((n) => [n, of.flatMap((f) => f.q[n].map(r))]));

mkdirSync(dirname(out), { recursive: true });
writeFileSync(
  out,
  JSON.stringify({
    kind: 'board-van',
    fps: 24,
    durationS: (main.frames.length - 1) / 24,
    stand: [r(STAND.x), r(STAND.z)],
    seat: SEAT,
    stepHeight: r(main.step),
    floorHeight: r(main.floor),
    roofRail: r(main.rail),
    maxStandingSlideMm: r(main.maxSlide * 1000),
    maxCrownUnderRailM: r(main.maxCrownUnderRail),
    way: main.frames.map((f) => f.root.map(r)),
    turns: turns(
      main.frames,
      HUMANOID_BONES.filter((n) => n !== 'root'),
    ),
    low: {
      seat: LOW,
      stepHeight: r(low.step),
      floorHeight: r(low.floor),
      roofRail: r(low.rail),
      maxStandingSlideMm: r(low.maxSlide * 1000),
      maxCrownUnderRailM: r(low.maxCrownUnderRail),
      hips: low.frames.map((f) => r(f.root[1])),
      turns: turns(
        low.frames,
        HUMANOID_BONES.filter((n) => /Arm|hand|thigh|shin|foot/.test(n)),
      ),
    },
  }),
);
if (debug) {
  mkdirSync(dirname(debug), { recursive: true });
  writeFileSync(debug, JSON.stringify({ fps: 24, side: SIDE, seat: SEAT, frames: main.frames.map((f) => f.at) }));
}
