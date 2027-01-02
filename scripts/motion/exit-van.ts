// Climbing OUT of a tall van (exitVan.json), paired with scripts/motion/board-van.ts.
// Main version for seat at 0.98 m, plus `low` block (seat, hips, turns for limbs) for seat at 0.70 m.
// Van space from the seat's center: +x out of the left door, +y up, +z ahead. 24 fps, 1.50 s (37 poses).
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import * as THREE from 'three';
import { HumanoidPoser, solveTwoBone, setWorldQuat } from '../../src/assets/humanoid/pose';
import { humanoidDims, HUMANOID_BONES, type HumanoidBone } from '../../src/assets/humanoid/rig';

// npx vite-node scripts/motion/exit-van.ts examples/curbside-city/people/exitVan.json [joints.json]
const [out, debug] = process.argv.slice(2);
if (!out) throw new Error('usage: exit-van.ts <out.json> [debug.json]');

const SIDE = 0.60;
const STEP_X = 0.47;
const SEAT = 0.98;
const LOW = 0.70;
const STAND = { x: 0.90, z: -0.24 };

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
const eul = (x: number, y: number): THREE.Quaternion =>
  new THREE.Quaternion().setFromEuler(new THREE.Euler(x * D, y * D, 0, 'YXZ'));

interface Frame {
  root: number[];
  q: Record<string, number[]>;
  at: Record<string, number[]>;
}
const r = (v: number): number => Math.round(v * 1e4) / 1e4;

const build = (seat: number) => {
  const sinks = seat - 0.04; // seated hips in cushion
  const step = seat - 0.43;
  const floor = seat - 0.27;
  const rail = seat + 1.07;
  // Measured van/pickup contact points: wheel near rim (right/inner hand) & roof edge over door (left/outer hand).
  const rim = [0.12, seat + 0.44, 0.43] as const;
  const edge = [0.56, seat + 1.00, 0.05] as const;
  const wheel = [seat + 0.41, 0.42] as const;

  // hips: seated (matches boardVan.json last frame) -> pivot out past door -> step down onto street -> stand at (0.90, 0.915, -0.24)
  // At seat=0.98, hold hips right under the roof edge [0.56, 1.98, 0.05] until far foot plants beneath the door, then settle to STAND.
  const midY = Math.max(0.84, seat + 0.05);
  const footDownY = seat > 0.85 ? 0.89 : 0.84;
  const hips = track([
    [0, 0, sinks, 0],
    [5, 0.08, sinks + 0.01, 0.01],
    [12, 0.36, seat + 0.03, 0.04],
    [17, 0.48, midY, 0.03],
    [22, 0.56, footDownY, 0.00],
    [28, 0.78, 0.905, -0.15],
    [36, STAND.x, 0.915, STAND.z],
  ]);

  // trunk: ahead deg, outward deg, hipYaw (+out), chestYaw (+out)
  // Stay upright while holding the roof edge (frames 12..22), leaning slightly inward (-6 deg) to lift the left shoulder.
  const trunk = track([
    [0, -6, 0, 0, 0],
    [5, 2, 0, 16, 20],
    [12, 3, -3, 46, 50],
    [17, 2, -6, 52, 52],
    [22, 2, -6, 36, 32],
    [28, 6, 0, 14, 12],
    [36, 0, 0, 0, 0],
  ]);

  const face = track([
    [0, 0, 0],
    [5, -10, 16], // glances up to roof edge over door
    [12, 10, 36],
    [20, 22, 24],
    [29, 8, 8],
    [36, 0, 0],
  ]);

  // near foot (L): matches boardVan last pose -> step (x=0.47, y=seat-0.43) at frame 10 -> PINNED 10..26 -> street at 31
  const near = track([
    [0, 0.15, floor + A, 0.47, -8, 0],
    [4, 0.15, floor + A, 0.47, -8, 0],
    [7, 0.34, Math.max(floor, step) + A + 0.12, 0.30, 14, 16],
    [10, STEP_X, step + A, 0.12, 0, 28],
    [26, STEP_X, step + A, 0.12, 0, 28],
    [28.5, 0.74, step * 0.55 + A + 0.08, -0.06, 14, 16],
    [31, STAND.x + 0.09, A, STAND.z, 0, 0],
    [36, STAND.x + 0.09, A, STAND.z, 0, 0],
  ]);

  // far foot (R): matches boardVan last pose -> pinned 0..9 -> plants beneath door at frame 22 (pinned 22..29) -> settles to STAND.x-0.09 at 33
  const far = track([
    [0, -0.14, floor + A, 0.47, -8, 0],
    [9, -0.14, floor + A, 0.47, -8, 0],
    [13, 0.20, floor + A + 0.12, 0.32, 12, 20],
    [17.5, 0.56, Math.max(0.28, step * 0.85) + A + 0.10, 0.10, 18, 20],
    [20, 0.66, A + 0.12, 0.00, 12, 8],
    [22, 0.69, A, -0.02, 0, 4],
    [29, 0.69, A, -0.02, 0, 4],
    [31, 0.75, A + 0.06, -0.14, 8, 2],
    [33, STAND.x - 0.09, A, STAND.z, 0, 0],
    [36, STAND.x - 0.09, A, STAND.z, 0, 0],
  ]);

  // Left (outer) hand: wheel -> smooth forward arc -> roof edge [0.56, seat+1.00, 0.05] from turn outwards (12) until first shoe lands (22) -> side
  const nearHand = track([
    [0, 0.17, wheel[0], wheel[1]],
    [6, 0.40, seat + 0.66, 0.34],
    [12, edge[0], edge[1], edge[2]],
    [22, edge[0], edge[1], edge[2]],
    [27, 0.76, seat + 0.42, 0.18],
    [32, STAND.x + 0.24, 1.00, STAND.z + 0.08],
    [36, STAND.x + 0.24, 0.85, STAND.z + 0.04],
  ]);

  // Right (inner) hand: wheel -> near wheel rim [0.12, seat+0.44, 0.43] until hips are out of the door (frame 19) -> side
  const farHand = track([
    [0, -0.17, wheel[0], wheel[1]],
    [4, rim[0], rim[1], rim[2]],
    [19, rim[0], rim[1], rim[2]],
    [24, 0.42, seat + 0.12, 0.14],
    [30, STAND.x - 0.24, 0.90, STAND.z + 0.04],
    [36, STAND.x - 0.24, 0.85, STAND.z + 0.02],
  ]);

  const knee = track([
    [0, 2],
    [8, 32],
    [16, 44],
    [24, 28],
    [36, 2],
  ]);

  const frames: Frame[] = [];
  let maxCrownUnderRail = 0;
  let maxSlide = 0;
  let maxLegShort = 0;
  let maxArmShort = 0;
  let lands = -1;
  const lastFoot = new Map<string, THREE.Vector3>();
  const elbows = new Map<'L' | 'R', THREE.Vector3>();
  const ELBOW = 15 * D;
  const TWIST = 9 * D;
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

    const placeHand = (side: 'L' | 'R', k: number[]) => {
      const goal = new THREE.Vector3(k[0], k[1], k[2]);
      const sh = b(`upperArm${side}`).getWorldPosition(new THREE.Vector3());
      const long = goal.distanceTo(sh);
      const most = (dims.upperArm + dims.lowerArm) * 0.995;
      if (long > most) maxArmShort = Math.max(maxArmShort, long - most);
      const wish = (
        side === 'L' && k[1] > seat + 0.55
          ? new THREE.Vector3(0.6, -0.25, 0.55)
          : new THREE.Vector3(side === 'L' ? 0.35 : -0.35, -0.5, -0.8)
      )
        .applyAxisAngle(new THREE.Vector3(0, 1, 0), chestYaw * 0.8 * D)
        .normalize();
      const along = goal.clone().sub(sh).normalize();
      const flat = (v: THREE.Vector3): THREE.Vector3 => v.clone().addScaledVector(along, -v.dot(along)).normalize();
      const was = elbows.get(side);
      const bend = flat(was ?? wish);
      const toV = flat(wish);
      if (was) {
        const off = Math.atan2(new THREE.Vector3().crossVectors(bend, toV).dot(along), bend.dot(toV));
        bend.applyAxisAngle(along, THREE.MathUtils.clamp(off, -ELBOW, ELBOW));
      }
      elbows.set(side, bend);
      const upper = b(`upperArm${side}`);
      const lower = b(`lowerArm${side}`);
      const solve = (): void => solveTwoBone(upper, lower, b(`hand${side}`), goal, bend);
      solve();
      const before = frames[frames.length - 1]?.q;
      if (!before) return;
      const hung = [upper, lower].map((o) => o.getWorldQuaternion(new THREE.Quaternion()));
      const back = (o: THREE.Object3D, qTo: THREE.Quaternion): void =>
        setWorldQuat(o, o.getWorldQuaternion(new THREE.Quaternion()).rotateTowards(qTo, TWIST));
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
    for (const n of ['footL', 'footR'] as const) {
      const p = new THREE.Vector3(...(at[n] as [number, number, number]));
      if (lands < 0 && p.y <= A + 0.002) lands = f;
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
    for (const n of ['upperArmL', 'lowerArmL', 'upperArmR', 'lowerArmR'] as const) {
      if (prior) {
        fastest = Math.max(fastest, new THREE.Quaternion().fromArray(prior[n]).angleTo(new THREE.Quaternion().fromArray(q[n])) / D);
      }
    }
    frames.push({ root: [hx, hy, hz], q, at });
  }

  console.log(
    `exit-van seat=${seat}: ${frames.length} frames (${((frames.length - 1) / 24).toFixed(2)}s), lands=${lands}; ` +
      `max planted shoe slide=${(maxSlide * 1000).toFixed(2)}mm/frame; ` +
      `crown under rail=${maxCrownUnderRail.toFixed(3)}m (rail=${rail.toFixed(2)}m); ` +
      `legShort=${maxLegShort.toFixed(3)}m armShort=${maxArmShort.toFixed(3)}m; armMax=${fastest.toFixed(0)} deg/f`,
  );

  return { frames, maxSlide, maxCrownUnderRail, step, floor, rail, lands, maxLegShort, maxArmShort, rim, edge };
};

const main = build(SEAT);
const low = build(LOW);
const turns = (of: Frame[], names: readonly HumanoidBone[]): Record<string, number[]> =>
  Object.fromEntries(names.map((n) => [n, of.flatMap((f) => f.q[n].map(r))]));

mkdirSync(dirname(out), { recursive: true });
writeFileSync(
  out,
  JSON.stringify({
    kind: 'exit-van',
    fps: 24,
    durationS: (main.frames.length - 1) / 24,
    stand: [r(STAND.x), r(STAND.z)],
    seat: SEAT,
    stepX: STEP_X,
    stepHeight: r(main.step),
    floorHeight: r(main.floor),
    roofRail: r(main.rail),
    lands: main.lands,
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
      lands: low.lands,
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
  writeFileSync(
    debug,
    JSON.stringify({
      fps: 24,
      side: SIDE,
      stepX: STEP_X,
      main: { seat: SEAT, stepY: main.step, floorY: main.floor, roofRail: main.rail, rim: [...main.rim], edge: [...main.edge], lands: main.lands, frames: main.frames.map((f) => f.at) },
      low: { seat: LOW, stepY: low.step, floorY: low.floor, roofRail: low.rail, rim: [...low.rim], edge: [...low.edge], lands: low.lands, frames: low.frames.map((f) => f.at) },
    }),
  );
}
