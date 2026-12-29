import * as T from 'three/webgpu';
import type { HumanoidRig } from '../../src/assets/humanoid/rig';
import type { Followers } from './follow';

// Review clock only, sampled by normalized phase in the game. Rules at
// feat/mo 54cfd121 apply damage and spawn projectiles on the input tick.
export const seconds = {
  ready: 2.2,
  run: 0.44,
  dash: 0.22,
  left: 0.23,
  right: 0.23,
  spin: 0.23 * 1.25,
  charge: 0.46,
  sweep: 0.22,
  fore: 0.22,
  throw: 0.4,
  catch: 0.34,
  hit: 0.48,
  beaten: 2.34,
  offer: 2.5,
  chapel: 1.85,
  pocket: 2.1,
  walk: 0.94,
  table: 1.45,
  laugh: 1.6,
  wake: 2.2,
};
export type Move = keyof typeof seconds;
export const daylight = (m: Move) =>
  m === 'pocket' || m === 'walk' || m === 'table' || m === 'laugh' || m === 'wake';
const { sin, cos, PI } = Math,
  tau = 2 * PI;
const ease = T.MathUtils.smoothstep;
const lerp = T.MathUtils.lerp;
const radians = PI / 180;

// Angles in degrees. Look along +Z. Right arm values are upper-arm
// pitch, elbow bend, spread, inward turn. The left arm mirrors these.
type Arm = [number, number, number, number];
type Leg = [thigh: number, knee: number, spread: number, toe: number];
const base = {
  x: 0,
  y: 0,
  z: 0,
  turn: 0,
  roll: 0,
  lean: 0,
  twist: 0,
  tilt: 0,
  nod: 0,
  look: 0,
  r: [0, -90, 12, 0] as Arm,
  l: [0, -12, 13, 0] as Arm,
  a: [-7, 12, 4, 0] as Leg,
  b: [-7, 12, 4, 0] as Leg,
  tail: 0,
  sway: 0,
  front: 0,
  back: 0,
  open: 0,
  hat: 1,
  stick: 1,
  pitch: -73,
  yaw: 0,
  brim: 0,
};
type Pose = typeof base;
type Frame = Partial<Pose>;
function blend(a: Pose, b: Pose, v: number): Pose {
  const p = { ...a };
  for (const key of Object.keys(p) as (keyof Pose)[]) {
    if (key === 'a' || key === 'b' || key === 'r' || key === 'l') {
      const x = a[key],
        y = b[key];
      p[key] = [lerp(x[0], y[0], v), lerp(x[1], y[1], v), lerp(x[2], y[2], v), lerp(x[3], y[3], v)];
    } else p[key] = lerp(a[key], b[key], v);
  }
  return p;
}
function track(t: number, initial: Pose, ...frames: [number, Frame][]) {
  let from = initial,
    start = 0;
  for (const [end, patch] of frames) {
    const to = { ...from, ...patch };
    if (t <= end) return blend(from, to, ease(t, start, end));
    from = to;
    start = end;
  }
  return from;
}
function rest(t: number): Pose {
  const v = sin(t * tau),
    u = cos(t * tau);
  return {
    ...base,
    x: -0.042 + 0.005 * v,
    roll: 3,
    twist: -11 + 2 * v,
    tilt: -5,
    lean: 1.5 * u,
    nod: -4 + 3 * v,
    look: 8 - 4 * u,
    a: [-3, 5, 2, 0],
    b: [-21, 26, 9, 4],
    r: [12, -119, 9, 0],
    l: [5, -21 + 3 * v, 14, 0],
    pitch: -64 + 3 * u,
    yaw: 8,
    tail: 6 + 5 * u,
    sway: 7 * v,
    front: -3 - 2 * u,
    back: 5 + 4 * v,
  };
}
function stride(t: number, run: boolean): Pose {
  const s = sin(t * tau),
    u = cos(t * tau);
  // Swing knee leads the heel. The other leg is half a cycle later.
  function leg(f: number): Leg {
    const drive = sin(f * tau);
    const lift = Math.max(0, cos(f * tau));
    const bend = run ? 23 + 91 * lift : 8 + 44 * lift;
    return [-(run ? 44 : 25) * drive - bend * 0.47, bend, 3, (run ? 37 : 18) * lift];
  }
  return {
    ...base,
    x: (run ? 0.012 : 0.028) * u,
    y: run ? 0.145 * Math.max(0, (s * s - 0.22) / 0.78) : 0,
    lean: run ? 19 : 5,
    twist: -s * (run ? 17 : 11),
    nod: run ? -15 : -4,
    look: s * 9,
    a: leg(t),
    b: leg(t + 0.5),
    r: run ? [28 + 14 * s, -42, 19, 0] : [8 + 23 * s, -17, 6, 0],
    l: run ? [8 - 42 * s, -63, 27, 5] : [8 - 23 * s, -17, 6, 0],
    tail: (run ? 46 : 12) + 9 * sin(2 * t * tau - 0.8),
    sway: 11 * u,
    front: run ? -48 - 9 * s * s : 0,
    back: run ? 63 + 12 * u * u : 0,
    pitch: -102 + 6 * s,
    yaw: 9,
    brim: run ? 64 : 0,
  };
}

// Shared contact keys. The early cooldown (0.92 of a swing) already
// reaches the next key when the buffered attack can start.
const first: Pose = {
  ...base,
  turn: -9,
  twist: -14,
  lean: 14,
  nod: -8,
  look: 19,
  r: [-63, -30, 13, 9],
  l: [23, -27, 26, 6],
  a: [-5, 32, 13, 16],
  b: [-36, 42, 11, 0],
  pitch: 91,
  yaw: -17,
  tail: 20,
  sway: -11,
  back: 22,
  front: -28,
};
const second: Pose = {
  ...first,
  turn: 9,
  twist: 24,
  lean: 12,
  look: -23,
  r: [-56, -44, 10, 9],
  l: [5, -21, 31, 0],
  a: [-35, 47, 9, 0],
  b: [-8, 32, 14, 18],
  pitch: 80,
  yaw: 23,
  sway: 14,
  front: -32,
};
const wind: Pose = {
  ...base,
  lean: 29,
  nod: -17,
  turn: -18,
  twist: -49,
  look: 47,
  tilt: 6,
  r: [-10, -96, 25, 22],
  l: [-29, -43, 24, 0],
  a: [-45, 69, 11, 0],
  b: [-30, 63, 16, 19],
  pitch: 40,
  yaw: -69,
  tail: 16,
  sway: 12,
  front: -36,
  back: 27,
};
const drive: Pose = {
  ...first,
  turn: 5,
  twist: 6,
  r: [-25, -52, 8, 24],
  l: [-14, -66, 12, 10],
  lean: 27,
  nod: -9,
  pitch: 113,
  yaw: 2,
  tail: 42,
  back: 38,
};
const chair: Pose = {
  ...base,
  r: [9, -79, 3, 23],
  l: [9, -79, 3, 23],
  a: [-91, 91, 3, 0],
  b: [-91, 94, 4, 0],
  lean: 7,
  nod: 3,
  z: -0.3,
  tail: 4,
  front: -82,
  back: 77,
  hat: 0,
  stick: 0,
};
const tucked: Pose = {
  ...base,
  r: [23, -91, 9, 63],
  l: [23, -91, 9, 63],
  lean: 6,
  nod: -4,
  roll: -3,
  twist: 5,
  tilt: 3,
};
function action(m: Move, t: number): Pose {
  const v = sin(t * tau);
  switch (m) {
    case 'left':
      return track(
        t,
        first,
        [0.5, { turn: 14, twist: 39, yaw: 68, pitch: 75, sway: -26, back: 36 }],
        [0.92, second],
      );
    case 'right':
      return track(
        t,
        second,
        [0.51, { turn: -17, twist: -32, yaw: -65, pitch: 88, sway: 27, back: 31 }],
        [0.92, first],
      );
    case 'spin':
      return track(
        t,
        first,
        [0.3, { turn: 65, twist: 35, yaw: 30, pitch: 88, sway: -34, front: -50, back: 54, b: [-15, 24, 5, 8] }],
        [
          0.68,
          {
            turn: 264,
            twist: 20,
            yaw: 24,
            pitch: 94,
            sway: -45,
            tail: 53,
            a: [-46, 87, 13, 54],
            b: [-7, 16, 3, 6],
          },
        ],
        [1, { ...first, turn: 351 }],
      );
    case 'charge':
      return track(t, rest(0), [0.77, wind], [1, { lean: 32, nod: -19, pitch: 34, tail: 12 }]);
    case 'sweep':
      return track(
        t,
        { ...drive, pitch: 88 },
        [
          0.52,
          {
            turn: 62,
            twist: 32,
            yaw: 68,
            lean: 14,
            nod: -4,
            pitch: 74,
            r: [-53, -19, 28, 0],
            sway: -38,
            back: 62,
            tail: 44,
          },
        ],
        [1, { ...second, yaw: 67 }],
      );
    case 'fore':
      return track(
        t,
        drive,
        [
          0.38,
          {
            turn: 34,
            twist: 44,
            lean: 11,
            pitch: 61,
            yaw: 59,
            r: [-50, -47, 9, 25],
            l: [-25, -65, 10, 34],
            a: [-6, 36, 8, 32],
            b: [-10, 15, 5, 0],
            sway: -28,
          },
        ],
        [
          0.68,
          {
            turn: 42,
            twist: 32,
            lean: -6,
            nod: -10,
            look: -34,
            r: [-69, -104, 25, 47],
            l: [-35, -73, 13, 22],
            pitch: -49,
            yaw: 66,
            front: -7,
            back: 16,
          },
        ],
        [1, { tail: 12, sway: -9, nod: -13 }],
      );
    case 'throw':
      return track(
        t,
        {
          ...base,
          lean: 14,
          twist: -29,
          nod: -9,
          look: 28,
          r: [27, -26, 18, 5],
          l: [-23, -36, 31, 11],
          pitch: -91,
          brim: 86,
          front: -23,
          open: 1,
        },
        [0.33, { l: [-54, -6, 49, 35], twist: -48, look: 40, sway: 25, tail: 25, back: 26 }],
        [1, { ...rest(0), l: [5, -28, 26, 0] }],
      );
    case 'catch':
      return track(
        t,
        { ...rest(0), twist: -12, l: [-19, -21, 50, 9], brim: 85, tail: 12, look: 11 },
        [0.25, { twist: 7, l: [17, -19, 42, 0], tilt: 7, brim: 59, look: -13, sway: -14 }],
        [1, rest(0)],
      );
    case 'hit':
      return track(
        t,
        { ...rest(0), lean: -15, nod: 8, tilt: 9, tail: 31 },
        [
          0.31,
          { z: -0.14, a: [7, 40, 9, 21], b: [-24, 32, 7, 0], lean: -21, nod: -8, tilt: 4, pitch: -32, tail: 9 },
        ],
        [
          0.69,
          {
            z: -0.23,
            a: [7, 20, 6, 9],
            b: [-27, 35, 9, 0],
            lean: 23,
            nod: -2,
            tilt: -4,
            twist: -28,
            front: -23,
            tail: 32,
          },
        ],
        [1, { lean: 14, nod: 4, pitch: -11, r: [-7, -103, 21, 0], look: 28, tail: 13 }],
      );
    case 'offer':
      return track(
        t,
        rest(0),
        [0.29, { r: [10, -38, 16, 8], pitch: -88, twist: -6, look: 5, hat: 0, lean: 6, nod: 9 }],
        [0.5, { lean: -2, nod: 1, tail: 9, l: [3, -31, 11, 6] }],
        [0.86, { lean: 12, nod: -11, l: [-58, -38, 9, 13], twist: -18, look: 16, open: 1, front: -12, tail: 7 }],
        [1, { nod: -7, l: [-61, -36, 8, 12], tail: 3 }],
      );
    case 'beaten':
      return track(
        t,
        { ...rest(0), lean: 4, nod: 13 },
        [
          0.22,
          {
            lean: 21,
            nod: 18,
            stick: 0,
            hat: 0,
            pitch: -89,
            r: [12, -29, 12, 0],
            a: [-50, 105, 10, 34],
            b: [-40, 119, 8, 44],
            front: -56,
            back: 48,
            tail: 33,
          },
        ],
        [
          0.43,
          {
            lean: 19,
            nod: 27,
            a: [-25, 156, 7, 85],
            b: [-21, 154, 6, 80],
            r: [-16, -64, 11, 4],
            l: [-13, -65, 10, 9],
            front: -24,
            back: 84,
            tail: 7,
          },
        ],
        [
          0.62,
          {
            lean: 31,
            roll: 28,
            tilt: 12,
            x: -0.2,
            a: [-71, 143, 4, 47],
            b: [-82, 146, 4, 43],
            front: -75,
            back: 63,
            r: [-30, -95, 6, 17],
            l: [-25, -115, 8, 28],
          },
        ],
        [
          0.86,
          {
            roll: 88,
            turn: -28,
            twist: 14,
            look: -26,
            back: 7,
            front: -68,
            x: -0.43,
            tilt: 2,
            lean: 27,
            nod: 33,
            a: [-73, 138, 2, 32],
            b: [-85, 135, 2, 37],
            r: [-58, -115, 4, 0],
            l: [-48, -119, 7, 33],
            tail: 27,
          },
        ],
        [1, { roll: 89, lean: 29, nod: 25, tilt: 3, tail: 14 }],
      );
    case 'chapel':
    case 'table':
      return track(
        t,
        m === 'table' ? tucked : { ...rest(0), hat: 0, stick: 0 },
        [
          0.22,
          {
            lean: 20,
            nod: 6,
            twist: 0,
            roll: 0,
            tilt: 0,
            x: 0,
            r: [2, -45, 5, 9],
            l: [2, -45, 5, 9],
            a: [-27, 44, 4, 0],
            b: [-27, 44, 4, 0],
            front: -26,
            tail: 14,
          },
        ],
        [0.61, { ...chair, lean: 29, nod: 3, tail: 22 }],
        [
          1,
          m === 'chapel'
            ? { ...chair, nod: 14 }
            : { ...chair, r: [-24, -67, 7, 16], l: [-24, -67, 7, 16], nod: -7 },
        ],
      );
    case 'pocket':
      return {
        ...tucked,
        x: 0.02 + 0.006 * v,
        lean: 5 + 1.3 * v,
        nod: -5 + 3 * v,
        look: 8 + 7 * cos(t * tau),
        tail: 4 + 3 * v,
        sway: 6 * v,
      };
    case 'laugh': {
      const beat = sin(t * PI),
        chuckle = beat * (0.64 + 0.36 * sin(7 * PI * t));
      return {
        ...chair,
        lean: 7 + 17 * chuckle,
        nod: 3 - 34 * chuckle,
        tilt: -10 * beat,
        twist: 8 * beat,
        tail: 6 + 15 * chuckle,
        l: [8 - 23 * beat, -79 - 64 * beat, 5 + 9 * beat, 20],
        r: [8, -79 - 27 * beat, 5, 33],
        sway: 8 * v,
      };
    }
    case 'wake':
      return track(
        t,
        { ...chair, lean: 61, nod: 22, tilt: 9, r: [-6, -106, 14, 39], l: [-6, -108, 14, 43], tail: 25 },
        [0.24, { lean: 55, nod: 12, tail: 17 }],
        [0.43, { lean: -12, nod: -9, tilt: 0, r: [-34, -65, 18, 0], l: [-30, -76, 15, 0], tail: 41 }],
        [0.7, { lean: 11, nod: 5, look: 31, r: [-43, -118, 17, 9], tail: 8 }],
        [1, { ...chair, look: -25, nod: -8 }],
      );
    case 'ready':
      return rest(t);
    case 'run':
    case 'walk':
      return stride(t, m === 'run');
    case 'dash':
      return track(
        t,
        {
          ...base,
          lean: 29,
          nod: -21,
          a: [-45, 72, 7, 0],
          b: [12, 30, 10, 28],
          r: [30, -18, 21, 0],
          l: [12, -26, 20, 0],
          pitch: -99,
          yaw: 9,
          brim: 75,
          front: -51,
          back: 44,
          tail: 48,
        },
        [
          0.24,
          {
            lean: 55,
            twist: -16,
            nod: -40,
            a: [-96, 93, 10, -3],
            b: [-36, 116, 13, 78],
            r: [44, -17, 19, 0],
            l: [38, -13, 26, 0],
            tail: 86,
            front: -85,
            back: 88,
            pitch: -93,
          },
        ],
        [0.82, { tilt: -5, lean: 49, tail: 80, back: 81, sway: 8 }],
        [
          1,
          {
            lean: 23,
            nod: -17,
            a: [-54, 64, 9, 0],
            b: [-6, 58, 9, 44],
            r: [26, -42, 19, 0],
            tail: 55,
            back: 62,
            front: -52,
          },
        ],
      );
  }
}

export function motion(rig: HumanoidRig, f: Followers, wear: (night: boolean) => void) {
  const b = rig.bones;
  const q = new T.Quaternion(),
    e = new T.Euler();
  const browY = f.brows.position.y;
  const hatOrigin = f.leaf.position.clone();
  const staffOrigin = f.bamboo.position.clone();
  const axis = new T.Vector3();
  function angle(j: T.Object3D, x: number, y = 0, z = 0) {
    j.rotation.set(x * radians, y * radians, z * radians, 'YXZ');
  }
  // The shaft and brim turn in character space around the actual grips.
  // Walk the short arm chain only, independent of any parent world transform.
  function aim(j: T.Bone, pitch: number, yaw: number, roll: number) {
    q.identity();
    for (let node = j.parent; node && node !== rig.root.parent; node = node.parent) q.premultiply(node.quaternion);
    j.quaternion
      .copy(q.invert())
      .multiply(q.setFromEuler(e.set(pitch * radians, yaw * radians, roll * radians, 'YXZ')));
  }
  function move(m: Move, progress: number, hatOut = m === 'throw') {
    const t = T.MathUtils.clamp(progress, 0, 1);
    const p = action(m, t);
    wear(!daylight(m));
    angle(b.root, 0, p.turn);
    angle(b.hips, 0, 0, p.roll);
    angle(b.spine, p.lean * 0.46, p.twist * 0.42, p.tilt * 0.5);
    angle(b.chest, p.lean * 0.54, p.twist * 0.58, p.tilt * 0.5);
    angle(b.neck, p.nod * 0.45, p.look * 0.4);
    angle(b.head, p.nod * 0.55, p.look * 0.6, -p.tilt * 0.42);
    function arm(left: boolean, [pitch, bend, spread, across]: Arm) {
      const sign = left ? 1 : -1;
      angle(left ? b.upperArmL : b.upperArmR, pitch, -sign * across, sign * spread);
      angle(left ? b.lowerArmL : b.lowerArmR, bend);
      angle(left ? b.handL : b.handR, left ? p.open * 12 : 0, 0, left ? p.open * 80 : 0);
    }
    arm(false, p.r);
    arm(true, p.l);
    function leg(left: boolean, [pitch, bend, spread, toe]: Leg) {
      const sign = left ? 1 : -1;
      angle(left ? b.thighL : b.thighR, pitch, 0, sign * spread);
      angle(left ? b.shinL : b.shinR, bend);
      angle(left ? b.footL : b.footR, toe - pitch - bend, sign * 7, -sign * spread);
      const ankle = 0.0656;
      return (
        (0.02625 + 0.3544 * cos(pitch * radians) + 0.35875 * cos((pitch + bend) * radians)) *
          cos(spread * radians) +
        ankle * cos(toe * radians) +
        (toe > 0 ? 0.17 : -0.056) * sin(toe * radians) -
        sign * 0.092 * sin(p.roll * radians)
      );
    }
    const support = Math.max(leg(false, p.a), leg(true, p.b));
    // As the knees touch, the weight transfers from soles to shins,
    // then onto the outside shoulder. The ankle is no longer the support.
    const seat =
      m === 'beaten'
        ? lerp(Math.max(support, 0.39), 0.316, ease(t, 0.48, 0.84)) +
          0.034 * ease(t, 0.56, 0.67) * (1 - ease(t, 0.67, 0.78)) -
          0.115 * ease(t, 0.74, 0.87)
        : support + p.y;
    b.root.position.set(p.x, seat - 0.805, p.z);
    const sleepy = m === 'beaten' ? ease(t, 0.36, 0.7) : m === 'wake' ? 1 - ease(t, 0.25, 0.36) : 0;
    const laughing = m === 'laugh' ? sin(PI * t) * (0.7 + 0.3 * sin(7 * PI * t)) : 0;
    const blink = m === 'pocket' || m === 'ready' ? 1 - ease(Math.abs(t - 0.58), 0, 0.032) : 0;
    f.eyes.scale.y = 1 - 0.92 * Math.max(sleepy, laughing, blink);
    f.smile.scale.y = 1 + 2.4 * laughing - 0.6 * sleepy;
    f.brows.position.y =
      browY + 0.003 * sleepy + 0.006 * laughing - (m === 'hit' ? 0.008 * ease(t, 0.31, 0.68) : 0);
    angle(f.tail, p.tail, 0, p.sway);
    angle(f.locks, p.tail * 0.23, 0, -p.sway * 0.55);
    angle(f.front, p.front, 0, p.sway * 0.18);
    angle(f.back, p.back, 0, -p.sway * 0.38);
    angle(f.hem, m === 'chapel' ? -64 * ease(t, 0.47, 0.76) : 0);
    angle(f.fingers, 0, 0, p.open * 54);
    aim(f.bamboo, p.pitch, p.turn + p.yaw, 0);
    f.bamboo.position.copy(staffOrigin).add(axis.set(0, 0.58, 0).applyQuaternion(f.bamboo.quaternion));
    aim(f.leaf, 0, p.turn + p.twist, p.brim);
    f.leaf.position.copy(hatOrigin);
    f.leaf.scale.setScalar(hatOut ? 0 : p.hat);
    f.bamboo.scale.setScalar(p.stick);
  }
  return move;
}
