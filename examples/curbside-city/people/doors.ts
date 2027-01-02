/**
 * In at a car's door and out again (`InAndOut`). For the game the player is in the car, or out of it, from the moment
 * they ask; this is what is seen of it: a run round the car to the door, a hand on the handle, down into the seat, the
 * door shut behind them, and all of that the other way about. It never holds anything up: touch the pedals and they are
 * in, move the stick and they are off.
 */
import * as THREE from 'three/webgpu';
import { clipOfPoses, type AnimCharacter, type AnimPose, type AnimSkeleton, type AnimSpot, type AnimTarget } from '../../../src/animation/index';
import { allAtOnce, type Steps } from '../../../src/index';
import { humanoidDims, HumanoidPoser, type HumanoidBone, type PoseKey } from '../../../src/assets/humanoid/index';
import { CarDoor, doorOf, type DoorPlace, type Side } from './carDoor';
import CAR_IN from './boardFromVideo.json';
import CAR_OUT from './exitLowCar.json';
import TALL_IN from './boardVan.json';

/** Nobody runs to a door faster than this, m/s, or longer than this, s. */
const RUN = 5;
const LONGEST = 1.05;
/** Nor turns faster, rad/s. */
const TURN = 10;
/** An arm reaches this far from between the shoulders, m, and those are this high. */
const ARM = 0.8;
const SHOULDERS = 1.35;
/** Nor to one further away than this, m: round a long lorry in that time nobody runs. */
const FARTHEST = 8.5;
/** At the door: when the hand is on it, it opens, they go in, sit, s. */
const PULL = 0.07;
const STEP_IN = 0.17;
const SITS = 0.5;
/** Getting in when the car is wanted now, s; from further than this, m, nobody sees them do it. */
const NOW = 0.1;
const NOW_FROM = 1.25;
/** Out: when they leave the seat, have a foot on the street, stand in the doorway, and are out of the way of the door, s. */
const RISE = 0.07;
export const LANDS = 0.2;
export const STANDS = 0.36;
export const OUT = 0.49;
/** How far a door opens, rad, and how fast, rad/s: shut or pulled, and pushed by somebody who wants out. */
export const OPEN = 1.2;
export const SWINGS = 5.5;
export const PUSHES = 9;
/** Somebody's middle stays this far from where the rear edge of a door swings, m. */
const CLEAR = 0.52;
/** A door falls shut when whoever got out by it is this far from there, m, arms and all, or after this, s. */
const AWAY = 0.65;
const WAITS = 0.4;
/** Hips of somebody in a seat, over the seat's spot, m, and what a head needs under a roof. */
const HIPS = 0.5;
const HEAD = 0.9;
/** Seconds of the motion into the seat. */
export const BOARD = 0.36;
/** A car that goes faster than this takes nobody along at its door, m/s. */
export const AT_REST = 1.2;

export interface Car {
  /** The car as it is drawn: +Z ahead, +X its left, on the ground at y 0. */
  readonly root: THREE.Object3D;
  readonly mesh: THREE.Mesh;
}

/**
 * In and out as somebody does it in a clip, in this many seconds (`?board=2.9`: at the first clip's own pace; `?board=0`:
 * the old way). Into a car: a step to the seat, the inner leg in, down with the head out until it is under the roof, the
 * outer leg in, the door, the wheel; out of it: the outer leg, ducked under the roof, and up. Into a van: a foot on its
 * step, a hand on the wheel and one on the roof's edge, and up. Set by `scripts/motion/`, from the seat's place: +x out,
 * +z ahead; each for a high seat, with limbs of their own for a low one.
 */
const asked = typeof location === 'undefined' ? null : new URLSearchParams(location.search).get('board');
export const FILMED = asked === null || !Number.isFinite(Number(asked)) ? 1.5 : Math.max(0, Math.min(4, Number(asked)));
interface Film {
  readonly seat: number;
  /** The hips, frame by frame: out, up, ahead. */
  readonly way: readonly (readonly number[])[];
  readonly turns: Readonly<Record<string, readonly number[]>>;
  readonly low: { readonly seat: number; readonly hips: readonly number[]; readonly turns: Readonly<Record<string, readonly number[]>> };
  /** From when to when the body's root goes from the street's height to the seat's, or back: both feet are in the car at the seat's end of it. */
  readonly rises: readonly [number, number];
  /** In: when the hand pulls the door. Out: when the first shoe stands on the street. */
  readonly mark: number;
}
/** The same the other way about. */
const back = ({ seat, way, turns, low, rises, mark }: Film): Film => {
  const over = (of: Film['turns']): Film['turns'] => Object.fromEntries(Object.entries(of).map(([k, q]) => [k, q.map((_, i) => q[q.length - 4 - (i - (i % 4)) + (i % 4)])]));
  return { seat, way: [...way].reverse(), turns: over(turns), low: { seat: low.seat, hips: [...low.hips].reverse(), turns: over(low.turns) }, rises: [1 - rises[1], 1 - rises[0]], mark: 1 - mark };
};
const TALL = { ...TALL_IN, rises: [0.38, 0.8], mark: 0.78 } as const;
const FILMS = {
  car: { in: { ...CAR_IN, rises: [0.3, 0.5], mark: 0.77 }, out: { ...CAR_OUT, rises: [0.18, 0.345], mark: 0.35 } },
  tall: { in: TALL, out: { ...back(TALL), mark: 0.62 } },
} as const satisfies Record<string, Record<'in' | 'out', Film>>;
/** What somebody gets into as in a clip: a car, or something taller with a step. */
export type FilmKind = keyof typeof FILMS;
/** Of the way in: when the first step is done. */
const STEPPED = 0.12;
/** To the step of something tall from where its door is pulled open, s. */
const CLOSER = 0.3;
/** Seats this much higher than the sedan's, or lower than a sports car's, are got into the other way, m. */
const ALIKE = 0.2;
/** Roofs of cars, and of what has a step, end at these, m. */
const LOW_ROOF = 1.7;
const HIGH_ROOF = 2.4;
/** Whoever wants to go on gets out this much faster, and is that fast within this, s. */
const HURRIES = 3.5;
const HURRIED = 0.08;
/** They then go as soon as both shoes are on the street. */
const SOON = 0.8;
/** And away from the open door at this speed, m/s; in a hurry (times how much faster) at this. */
const STROLLS = 1.5;
const STRIDES = 2.1;
/** With room between its edge and the arm, m. */
const ASIDE = 0.12;
const filmAt = ({ way }: Film, u: number, c: 0 | 1 | 2): number => {
  const at = Math.max(0, Math.min(1, u)) * (way.length - 1), i = Math.min(way.length - 2, Math.floor(at));
  return way[i][c] + (way[i + 1][c] - way[i][c]) * (at - i);
};
/** How much of the way from the street's height to the seat's the body's root has gone. */
const filmUp = ({ rises: [from, to] }: Film, u: number): number => ease((u - from) / (to - from));
/** The names of its clips: `tallinLeft`, and `tallinLowLeft` for the low seat. */
export const FILM_NAMES = FILMED > 0 ? (Object.keys(FILMS) as FilmKind[]).flatMap((k) => [`${k}in`, `${k}out`]) : [];
export function* filmClipSteps(skeleton: AnimSkeleton): Steps<THREE.AnimationClip[]> {
  const clips: THREE.AnimationClip[] = [];
  if (!FILMED) return clips;
  const poser = new HumanoidPoser(humanoidDims());
  poser.apply({});
  const rest = skeleton.read(skeleton.names.map((b) => poser.bone(b as HumanoidBone)));
  for (const kind of Object.keys(FILMS) as FilmKind[]) for (const to of ['in', 'out'] as const) {
    const film: Film = FILMS[kind][to], n = film.way.length;
    const keys = (seat: number, hips: (f: number) => number, own: Film['turns']) => film.way.map((_, f) => {
      const pose = rest.slice(), u = f / (n - 1), up = to === 'in' ? filmUp(film, u) : 1 - filmUp(film, u);
      skeleton.names.forEach((b, i) => {
        const q = own[b] ?? film.turns[b];
        if (q) pose.set(q.slice(f * 4, f * 4 + 4), i * 7 + 3);
        if (b === 'hips') pose.set([0, hips(f) - (seat - HIPS) * up, 0], i * 7);
      });
      return { at: u * FILMED, pose, straight: true };
    });
    const both = (name: string, of: ReturnType<typeof keys>): THREE.AnimationClip[] => [clipOfPoses(skeleton, `${name}Left`, of, 60), clipOfPoses(skeleton, `${name}Right`, of.map((k) => ({ ...k, pose: mirrored(skeleton, k.pose) })), 60)];
    clips.push(...both(kind + to, keys(film.seat, (f) => film.way[f][1], {})));
    yield 'models: in and out of cars';
    clips.push(...both(`${kind + to}Low`, keys(film.low.seat, (f) => film.low.hips[f], film.low.turns)));
    yield 'models: in and out of cars';
  }
  return clips;
}
export const filmClips = (skeleton: AnimSkeleton): THREE.AnimationClip[] => allAtOnce(filmClipSteps(skeleton));

const Y = new THREE.Vector3(0, 1, 0), V = new THREE.Vector3(), WAS = new THREE.Vector3(), ONE = new THREE.Vector3();
const ease = (t: number): number => { const u = Math.max(0, Math.min(1, t)); return u * u * (3 - 2 * u); };
/** How somebody gets in and out by this door: as into a car, as into a van, or (null) the quick way, as into a truck. */
export const filmOf = (p: DoorPlace): FilmKind | null => {
  const high = seatOf(p, { x: 0, y: 0, z: 0, yaw: 0 }).y + HIPS, { car, tall } = FILMS;
  if (!FILMED) return null;
  if (p.roof < LOW_ROOF) return high < car.in.seat + ALIKE && high > car.in.low.seat - ALIKE / 2 ? 'car' : null;
  // (A camper's door begins over its seat.)
  return p.roof < HIGH_ROOF && high <= tall.in.seat && high >= tall.in.low.seat && p.bottom < high - 0.25 ? 'tall' : null;
};
/** Whether they get in by this door as in a clip. Such a car has a cabin to get into. */
export const likeFilm = (p: DoorPlace): boolean => filmOf(p) !== null;
/** How far somebody at a door turns in a frame of what is left, rad. */
const turned = (left: number, dt: number): number => Math.max(-TURN * dt, Math.min(TURN * dt, left * (1 - Math.exp(-dt * 16))));
const wrap = (a: number): number => Math.atan2(Math.sin(a), Math.cos(a));

/** A pose seen in a mirror: left is right. */
function mirrored(skeleton: AnimSkeleton, pose: AnimPose): AnimPose {
  const out = pose.slice(), { names } = skeleton;
  names.forEach((name, i) => {
    const j = names.indexOf(name.endsWith('L') ? `${name.slice(0, -1)}R` : name.endsWith('R') ? `${name.slice(0, -1)}L` : name) * 7, o = i * 7;
    out.set([-pose[j], pose[j + 1], pose[j + 2], pose[j + 3], -pose[j + 4], -pose[j + 5], pose[j + 6]], o);
  });
  return out;
}

/** Every number of `a` on its way to that of `b`; one that only one of them has is 0 in the other. */
function between<T>(a: T | undefined, b: T | undefined, u: number): T {
  const like = a ?? b;
  if (typeof like === 'number') return ((((a as number) ?? 0) * (1 - u) + ((b as number) ?? 0) * u) as T);
  const each = (k: string): unknown => between((a as Record<string, unknown> | undefined)?.[k], (b as Record<string, unknown> | undefined)?.[k], u);
  if (Array.isArray(like)) return like.map((_, k) => each(String(k))) as T;
  return Object.fromEntries([...new Set([...Object.keys(a ?? {}), ...Object.keys(b ?? {})])].map((k) => [k, each(k)])) as T;
}

/** From the open doorway into the seat, for the left door and the right: the far leg first, the head under the roof, down. */
export function boardClips(skeleton: AnimSkeleton): THREE.AnimationClip[] {
  const dims = humanoidDims(), poser = new HumanoidPoser(dims), { ankle, offsets } = dims, seat = HIPS - dims.hipY;
  const pose = (key: PoseKey): AnimPose => {
    poser.apply(key);
    return skeleton.read(skeleton.names.map((n) => poser.bone(n as HumanoidBone)));
  };
  const marks: { at: number; key: PoseKey }[] = [
    { at: 0, key: { rot: { upperArmL: [2, 0, 5], upperArmR: [2, 0, -5], lowerArmL: [-12, 0, 0], lowerArmR: [-12, 0, 0] }, ik: { legL: { target: [offsets.thighL.x, ankle, 0], pole: [0.1, 0, 1], end: [0, 0, 0] }, legR: { target: [offsets.thighR.x, ankle, 0], pole: [-0.1, 0, 1], end: [0, 0, 0] } } } },
    { at: 0.13, key: {
      root: [0, -0.24, -0.1],
      rot: { spine: [30, 0, 0], chest: [22, 0, 0], neck: [8, 0, 0], head: [-14, 0, 0], upperArmL: [-26, 0, 12], lowerArmL: [-35, 0, 0], upperArmR: [-40, 0, -10], lowerArmR: [-45, 0, 0] },
      ik: { legL: { target: [0.11, ankle, 0], pole: [0.1, 0, 1], end: [0, 0, 0] }, legR: { target: [-0.14, 0.44, 0.3], pole: [-0.2, 0, 1], end: [6, 0, 0] } },
    } },
    { at: 0.25, key: {
      root: [0, seat * 0.86, -0.04],
      rot: { spine: [26, 0, 0], chest: [18, 0, 0], neck: [6, 0, 0], head: [-10, 0, 0], upperArmL: [-25, 0, 24], lowerArmL: [-50, 0, 0], upperArmR: [-45, 0, -8], lowerArmR: [-50, 0, 0] },
      ik: { legL: { target: [0.36, 0.38, 0.12], pole: [0.5, 0, 1], end: [10, 15, 0] }, legR: { target: [-0.14, 0.42, 0.45], pole: [-0.3, 0.2, 1], end: [-4, 0, 0] } },
    } },
    { at: BOARD, key: {
      root: [0, seat, 0],
      rot: { spine: [6, 0, 0], chest: [8, 0, 0], head: [-6, 0, 0], upperArmL: [-40, 0, 10], lowerArmL: [-55, 0, 0], upperArmR: [-40, 0, -10], lowerArmR: [-55, 0, 0] },
      ik: { legL: { target: [0.14, 0.42, 0.48], pole: [0.3, 0.2, 1], end: [-8, 0, 0] }, legR: { target: [-0.14, 0.42, 0.48], pole: [-0.3, 0.2, 1], end: [-8, 0, 0] } },
    } },
  ];
  // The places of the feet go evenly from one mark to the next, not the turns of the legs: a shoe that stands stays on the street.
  const keys = [{ at: 0, pose: pose(marks[0].key) }];
  for (let i = 1; i < marks.length; i++) for (let n = 1; n <= 4; n++) {
    const from = marks[i - 1], to = marks[i];
    keys.push({ at: from.at + ((to.at - from.at) * n) / 4, pose: pose(between(from.key, to.key, n / 4)) });
  }
  return [clipOfPoses(skeleton, 'BoardLeft', keys), clipOfPoses(skeleton, 'BoardRight', keys.map((k) => ({ at: k.at, pose: mirrored(skeleton, k.pose) })))];
}

interface Spot { x: number; y: number; z: number; yaw: number }

/** The driver's seat, or the one beside it, in the car's space: where the body's root is. */
function seatOf(p: DoorPlace, s: Spot): Spot {
  // Low enough for the roof; the ones who sit across get in there and are at the wheel all the same.
  s.x = p.side * p.out * 0.42;
  s.y = Math.min(p.belt - 0.42, p.roof - HEAD) - HIPS;
  s.z = (p.front + p.rear) / 2 - 0.25;
  s.yaw = 0;
  return s;
}

/** How far out of the car somebody is and how far back from the hinge, m: in the doorway, and out of the door's way. */
const doorway = (p: DoorPlace): readonly [number, number] => [0.4, (p.front - p.rear) * 0.9];
function past(p: DoorPlace): readonly [number, number] {
  const back = p.front - p.rear, far = p.front - p.rear + CLEAR;
  return [Math.sqrt(far * far - back * back), back];
}
/** On a smooth way from `a` with speed `va` to `b` with `vb` in `seconds`, at `u` 0 … 1 of it. */
export function smooth(a: number, va: number, b: number, vb: number, seconds: number, u: number): number {
  const v = 1 - u;
  return v * v * ((1 + 2 * u) * a + u * seconds * va) + u * u * ((3 - 2 * u) * b - v * seconds * vb);
}

/**
 * Where somebody is `t` s after they began to get up from the seat, in the car's space: up, out into the doorway, and on
 * behind the open door until it can shut. `s.y` is the seat's height; returns how much of the way down to the street
 * they are, 0 … 1.
 */
export function wayOut(p: DoorPlace, t: number, s: Spot): number {
  const { x, z } = seatOf(p, s), sx = x * p.side - p.out, sz = p.front - z, [dx, dz] = doorway(p), [px, pz] = past(p);
  const k = Math.max(0, Math.min(1, (t - RISE) / (STANDS - RISE))), u = Math.max(0, Math.min(1, (t - STANDS) / (OUT - STANDS)));
  // Through the doorway at the speed they go on with.
  const vx = (px - sx) / (OUT - RISE), vz = (pz - sz) / (OUT - RISE), a = u > 0;
  const out = a ? smooth(dx, vx, px, vx * 0.8, OUT - STANDS, u) : smooth(sx, 0, dx, vx, STANDS - RISE, k);
  const back = a ? smooth(dz, vz, pz, 0, OUT - STANDS, u) : smooth(sz, 0, dz, vz, STANDS - RISE, k);
  s.x = p.side * (p.out + out);
  s.z = p.front - back;
  s.yaw = p.side * ((Math.PI / 2 - 0.35) * ease(k * 1.4) + 0.6 * ease(u));
  return ease(k * 1.3);
}

/** Keep somebody at `s`, in the car's space, away from a door that stands this far open. True when it is in their way. */
function offLeaf(p: DoorPlace, angle: number, s: { x: number; z: number }): boolean {
  const far = (p.front - p.rear + CLEAR - 0.02) * Math.min(1, angle / 0.8), x = s.x * p.side - p.out, z = s.z - p.front, d = Math.hypot(x, z);
  if (d >= far) return false;
  s.x = p.side * (p.out + (d > 1e-3 ? (x * far) / d : far));
  s.z = p.front + (d > 1e-3 ? (z * far) / d : 0);
  return true;
}

/** How high in a car's space the ground at this height is under a place in it. */
export function groundIn(m: THREE.Matrix4, ground: number, x: number, z: number): number {
  const e = m.elements;
  return (ground - (e[1] * x + e[9] * z + e[13])) / e[5];
}

/** What the body does while this moves it. */
interface Body {
  readonly character: AnimCharacter;
  /** Into the seat or up out of it through the left door or the right, `film`: as in this clip, with a seat that is this low, 0 … 1; or on its feet. */
  board(side: Side, up: boolean, film?: { kind: FilmKind; low: number }): void;
  /** Down in the seat behind this door. */
  settle(side: Side): void;
  /** How fast it does that. */
  pace(rate: number): void;
  feet(speed: number): void;
  /** How high it stands at a place, smoothly, and how high that place is. */
  height(x: number, z: number, dt: number): number;
  tread(x: number, z: number): number;
}

/** Whether somebody can stand this far out from a door and behind its rear edge. */
function roomBy(car: Car, p: DoorPlace, out: number, back: number, free: (x: number, z: number) => boolean): boolean {
  V.set(p.side * (p.out + out), 0, p.rear - back).applyMatrix4(car.root.matrixWorld);
  return free(V.x, V.z);
}
/** Whether there is room to get out of a car by this door: it stands upright, and nothing is in the way. */
export function hasRoom(car: Car, p: DoorPlace, free: (x: number, z: number) => boolean): boolean {
  car.root.updateWorldMatrix(true, false);
  return car.root.matrixWorld.elements[5] >= 0.8 && roomBy(car, p, 0.4, -0.2, free) && roomBy(car, p, past(p)[0], -0.15, free);
}

type Step = 'none' | 'run' | 'door' | 'out';

export class InAndOut {
  step: Step = 'none';
  private car: Car | null = null;
  private place: DoorPlace | null = null;
  private time = 0;
  /** The way to the door, in the car's space: x, z for each corner, and how long it is. */
  private readonly way = new Float64Array(8);
  private corners = 0;
  private long = 0;
  private lasts = 0;
  /** The speed it begins with. */
  private sets = 0;
  /** Where it began, for a hurry. */
  private readonly from = { x: 0, y: 0, z: 0, yaw: 0 };
  private hurry = -1;
  private wants = 0;
  private reaching: 'left' | 'right' | null = null;
  private boards = false;
  private film: FilmKind | null = null;
  /** How fast they get out, for a hurry. */
  private rate = 1;
  /** When they were out of the seat as in the clip and walked off, or -1. */
  private off = -1;
  /** How much of that walk is behind them, 0 … 1. */
  private walked = 0;
  /** They got out by the door that still stands open, this long ago, s; below 0: nobody did. */
  private left = -1;
  private gone = false;
  private readonly sits = { x: 0, y: 0, z: 0, yaw: 0 };
  private readonly frame = { position: new THREE.Vector3(), quaternion: new THREE.Quaternion() };
  private readonly leaf = { position: new THREE.Vector3(), quaternion: new THREE.Quaternion() };
  /** The handle, in the world, and what a hand goes for: that, or as far towards it as an arm is long. */
  readonly handle = new THREE.Vector3();
  private readonly grasp = { x: 0, y: 0, z: 0 } satisfies AnimTarget;
  private readonly spot: Spot = { x: 0, y: 0, z: 0, yaw: 0 };

  constructor(readonly door: CarDoor) {}

  /** The car this is about, while it is about one. */
  get at(): THREE.Object3D | null { return this.car?.root ?? null; }

  /**
   * In, from where the body is and goes, m/s. `free`: whether somebody can stand at a place. False when there is no door to use: then
   * the game goes on without.
   */
  enter(body: Body, car: Car, free: (x: number, z: number) => boolean, vx: number, vz: number): boolean {
    const c = body.character, at = this.local(car, c.x, c.y, c.z), { x, z } = at, place = this.choose(car, free, x, z);
    if (!place) return false;
    this.take(car, place);
    this.step = 'run';
    this.from.x = x;
    this.from.z = z;
    this.lasts = Math.max(0.2, Math.min(LONGEST, this.long / RUN));
    // Whoever runs that way already goes on at that speed.
    this.along(0);
    const yaw = this.facing(this.spot.yaw);
    this.sets = Math.max(0, Math.min((1.5 * this.long) / this.lasts, vx * Math.sin(yaw) + vz * Math.cos(yaw)));
    return true;
  }

  /** Out, on the side of the car where the game puts them (`x`, `z`), from the seat. */
  leave(body: Body, car: Car, x: number, z: number, free: (x: number, z: number) => boolean): boolean {
    const to = this.local(car, x, 0, z), side: Side = to.x < 0 ? -1 : 1, place = doorOf(car.mesh.geometry, side);
    if (!place || !hasRoom(car, place, free) || Math.abs(to.x) < place.out || Math.hypot(to.x - place.out * side, to.z - place.rear) > 4.5) return false;
    this.take(car, place);
    this.step = 'out';
    const c = body.character;
    c.feet = false;
    c.ride(null, 0);
    c.place(this.seat(), this.frame);
    this.rate = 1;
    this.off = -1;
    this.walked = 0;
    body.board(side, true, this.filmed('out'));
    return true;
  }

  /** In again after all, straight back into the seat. False once a shoe is on the street: then it is the whole way. */
  again(body: Body): boolean {
    if (this.step !== 'out' || body.character.feet) return false;
    this.step = 'door';
    this.boards = true;
    this.hurry = 0;
    this.wants = 0;
    body.settle(this.place!.side);
    return true;
  }

  /** The car is gone, or is another one now: so is its door. */
  letGo(body: Body): void {
    this.stop(body);
    this.door.off();
    this.car = this.place = null;
  }

  /** Off, wherever it is: something else has the body. The door falls shut. */
  stop(body: Body | null): void {
    if (this.step !== 'none' && body) {
      const c = body.character;
      if (this.reaching) c.reach(this.reaching, null, 0.1);
      if (c.frame && !c.driven) c.ride(null, 0);
    }
    this.reaching = null;
    this.step = 'none';
    this.wants = 0;
  }

  /** The side of the door they are on the way to or at, on this car; null: none. */
  sideOf(root: THREE.Object3D): Side | null { return this.car?.root === root && this.step !== 'none' ? this.place!.side : null; }

  /** Somebody else comes out of that door first: it opens before they are there. */
  early(): void {
    if (this.step === 'run') this.wants = OPEN;
  }

  /** The car goes, or somebody does: in at once. */
  now(): void {
    if ((this.step === 'run' || this.step === 'door') && this.hurry < 0) this.hurry = 0;
  }

  /** The door falls shut after them, and is gone when it is. Call it every frame. */
  swing(dt: number): void {
    const { door } = this;
    if (!this.car || dt <= 0) return;
    if (this.left >= 0 && ((this.left += dt) > WAITS || this.gone)) this.wants = 0;
    // As in the clip it is pushed open no faster than the leg comes after.
    const left = this.wants - door.angle, most = (this.step !== 'out' ? SWINGS : this.film ? SWINGS * 0.8 * this.rate : PUSHES) * dt;
    door.open(door.angle + Math.max(-most, Math.min(most, left)));
    if (this.step === 'none' && door.angle < 0.01) {
      door.off();
      this.car = this.place = null;
    }
  }

  /** Keep somebody who got out, at `at` in the world, clear of the door until it is shut. False when it is. */
  clears(at: { x: number; z: number }): boolean {
    if (!this.car || this.left < 0 || this.step !== 'none' || this.door.angle <= 0) return false;
    const s = this.spot, p = this.place!, l = this.local(this.car, at.x, 0, at.z);
    s.x = l.x;
    s.z = l.z;
    this.gone = Math.hypot(s.x * p.side - p.out, s.z - p.front) > p.front - p.rear + AWAY;
    if (!offLeaf(p, this.door.angle, s)) return true;
    this.world(s);
    at.x = s.x;
    at.z = s.z;
    return true;
  }

  /** One frame of getting in. True while there is somebody to see. */
  goIn(dt: number, body: Body): boolean {
    const c = body.character, p = this.place!, { side } = p, s = this.spot;
    this.look();
    V.set(c.x, c.y + SHOULDERS, c.z);
    const far = V.distanceTo(this.handle);
    Object.assign(this.grasp, V.lerp(this.handle, Math.min(1, ARM / far)));
    this.time += dt;
    if (this.hurry >= 0) {
      this.lets(body);
      this.wants = 0;
      const at = this.local(this.car!, c.x, c.y, c.z), seat = this.seat();
      if (this.hurry === 0 && Math.hypot(at.x - seat.x, at.z - seat.z) > NOW_FROM) {
        // Too far to fly there.
        this.stop(null);
        return false;
      }
      // From wherever they are on the way in.
      if (this.hurry === 0 && this.boards) this.begins(c);
      this.hurry += dt;
      if (this.step === 'run') {
        this.step = 'door';
        this.time = STEP_IN;
      }
    }
    if (this.step === 'run') {
      const u = Math.min(1, this.time / this.lasts), v = 1 - u, done = this.long * u * u * (3 - 2 * u) + this.sets * this.lasts * u * v * v;
      this.along(done);
      const from = this.lasts - this.time;
      if (from < 0.24 && !this.reaching) this.hold(body, Math.max(0, from) + PULL);
      const facing = this.facing(from < 0.22 ? -side * (Math.PI / 2 - 0.2) : s.yaw), turn = wrap(facing - c.yaw);
      this.world(s);
      s.y = body.height(s.x, s.z, dt);
      s.yaw = c.yaw + turned(turn, dt);
      c.feet = true;
      c.carry(s);
      body.feet((this.long / this.lasts) * 6 * u * v + this.sets * v * (1 - 3 * u));
      if (u >= 1) {
        this.step = 'door';
        this.time = 0;
      }
      return true;
    }
    const t = this.time;
    const film = this.film && FILMS[this.film].in, steps = this.film === 'tall' ? STEP_IN + CLOSER : STEP_IN, sits = film ? steps + FILMED * film.mark : SITS;
    if (t > PULL && this.hurry < 0) this.wants = t < sits ? OPEN : 0;
    if (t < steps && this.hurry < 0) {
      this.stand(p);
      if (film && t > STEP_IN) {
        // A step closer: a tall door is a long one, and was pulled open from behind it.
        const k = ease((t - STEP_IN) / CLOSER), seat = this.seat();
        this.lets(body);
        s.x += (seat.x + side * film.way[0][0] - s.x) * k;
        s.z += (seat.z + film.way[0][2] - s.z) * k;
      }
      s.yaw = this.facing(-side * (film ? 0.25 : Math.PI / 2 - 0.2));
      this.world(s);
      s.y = body.height(s.x, s.z, dt);
      s.yaw = c.yaw + turned(wrap(s.yaw - c.yaw), dt);
      body.feet(t > STEP_IN && dt > 0 ? Math.hypot(s.x - c.x, s.z - c.z) / dt : 0);
      c.carry(s);
      return true;
    }
    this.lets(body);
    if (!this.boards) {
      this.boards = true;
      c.feet = false;
      c.ride(this.frame, 0.12);
      body.board(side, false, this.filmed('in'));
      // From here it is measured in the car: it may roll, lean or be hit.
      this.begins(c);
    }
    const seat = this.seat(), k = this.hurry >= 0 ? ease(this.hurry / NOW) : ease((t - steps) / (SITS - STEP_IN)), f = this.from;
    s.x = f.x + (seat.x - f.x) * k;
    s.y = f.y + (seat.y! - f.y) * ease(k * 1.4 - 0.2);
    s.z = f.z + (seat.z - f.z) * ease(k * 1.5);
    s.yaw = f.yaw * (1 - ease(k * 1.2 - 0.2));
    if (film && this.hurry < 0) {
      // What this car and the place they stand at differ by is made up for during the first step; then the foot stays.
      const u = (t - steps) / FILMED, left = 1 - ease(u / STEPPED);
      s.x = seat.x + side * filmAt(film, u, 0) + (f.x - seat.x - side * filmAt(film, 0, 0)) * left;
      s.y = f.y + (seat.y! - f.y) * filmUp(film, u);
      s.z = seat.z + filmAt(film, u, 2) + (f.z - seat.z - filmAt(film, 0, 2)) * left;
      s.yaw = f.yaw * left;
      c.carry(s);
      // Seen until the door is as good as shut.
      if (u < 1 || this.door.angle > 0.12) return true;
      this.stop(null);
      return false;
    }
    c.carry(s);
    if (k < 1) return true;
    // In the seat, behind the glass, and still carried by the car for this last frame.
    this.stop(null);
    return false;
  }

  /** Out, and the door stays open for them. */
  private out(body: Body): false {
    this.stop(body);
    this.left = 0;
    this.gone = false;
    this.wants = OPEN;
    return false;
  }

  /** One frame of getting out as in a clip. */
  private filmOut(dt: number, body: Body, film: Film, hurry: boolean): boolean {
    const c = body.character, { side } = this.place!, s = this.spot, was = WAS.copy(this.frame.position);
    if (hurry) this.rate = Math.min(HURRIES, this.rate + ((HURRIES - 1) * dt) / HURRIED);
    body.pace(this.rate);
    this.time += dt * this.rate;
    const u = this.time / FILMED, up = 1 - filmUp(film, u), seat = this.seat();
    this.look();
    if (u >= film.mark && was.distanceTo(this.frame.position) > AT_REST * dt) {
      // Something pushes the car away: whoever has a foot on the street stays there.
      this.stop(body);
      return false;
    }
    // (In a hurry the last of straightening up is done on the way.)
    const walks = this.off >= 0;
    if (!walks && (u >= 1 || (this.rate > 2 && u > SOON))) this.off = this.time;
    if (this.off >= 0) {
      // Straight away from the car, until the door can swing behind them.
      const p = this.place!, on = this.off / FILMED, x = seat.x * side + filmAt(film, on, 0) - p.out, z0 = seat.z + filmAt(film, on, 2) - p.front, z = z0 - ASIDE, far = p.front - p.rear + CLEAR;
      const go = Math.max(0, Math.sqrt(Math.max(0, far * far - z * z)) - x);
      // (Step by step: who begins to hurry goes on from where they are.)
      if (walks) this.walked += (dt * this.rate) / Math.max(0.05, go / (this.rate > 2 ? STRIDES : STROLLS));
      const k = this.walked;
      if (k >= 1) return this.out(body);
      s.x = side * (p.out + x + go * smooth(0, 0, 1, 1, 1, k));
      s.z = p.front + z0 - ASIDE * ease(k);
      this.world(s);
      s.y = body.height(s.x, s.z, dt);
      if (c.frame) c.ride(null, 0.1);
      c.feet = true;
      s.yaw = c.yaw + turned(wrap(this.facing(side * 1.3) - c.yaw), dt);
      if (dt > 0) body.feet(Math.hypot(s.x - c.x, s.z - c.z) / dt);
      c.carry(s);
      return true;
    }
    if (u > 0.06) this.wants = OPEN;
    s.x = seat.x + side * filmAt(film, u, 0);
    s.z = seat.z + filmAt(film, u, 2);
    V.set(s.x, 0, s.z).applyMatrix4(this.car!.root.matrixWorld);
    const ground = groundIn(this.car!.root.matrixWorld, body.tread(V.x, V.z), s.x, s.z);
    s.y = ground + (seat.y! - ground) * up;
    s.yaw = 0;
    if (u >= film.mark) {
      // A shoe is on the street, and they are no longer part of the car.
      if (c.frame) c.ride(null, 0.1);
      c.feet = true;
      const { y } = V.set(s.x, s.y, s.z).applyMatrix4(this.car!.root.matrixWorld);
      s.yaw = this.facing(0);
      this.world(s);
      s.y = y;
    }
    c.carry(s);
    return true;
  }

  /** One frame of getting out. `hurry`: they want to go on, or to shoot. False when they are out of the door's way, and the game has them again. */
  goOut(dt: number, body: Body, hurry = false): boolean {
    if (this.film) return this.filmOut(dt, body, FILMS[this.film].out, hurry);
    const c = body.character, p = this.place!, s = this.spot;
    if (this.time + dt > OUT + 1e-4) return this.out(body);
    const was = WAS.copy(this.frame.position);
    this.look();
    if (this.time >= LANDS && was.distanceTo(this.frame.position) > AT_REST * dt) {
      // Something pushes the car away: whoever has a foot on the street stays there.
      this.stop(body);
      return false;
    }
    this.time += dt;
    this.wants = OPEN;
    const down = wayOut(p, this.time, s), { x, y, z } = s, yaw = this.facing(s.yaw);
    this.world(s);
    const ground = body.tread(s.x, s.z);
    if (this.time < LANDS) {
      s.x = x;
      s.z = z;
      s.y = y + (groundIn(this.car!.root.matrixWorld, ground, x, z) - y) * down;
      c.carry(s);
      return true;
    }
    // On their own feet from here.
    if (c.frame) c.ride(null, 0.1);
    c.feet = true;
    s.y = V.set(x, y + (groundIn(this.car!.root.matrixWorld, ground, x, z) - y) * down, z).applyMatrix4(this.car!.root.matrixWorld).y;
    s.yaw = yaw;
    if (dt > 0 && this.time >= STANDS) body.feet(Math.hypot(s.x - c.x, s.z - c.z) / dt);
    c.carry(s);
    return true;
  }

  dispose(): void {
    this.door.dispose();
  }

  // ---- Where things are

  private take(car: Car, place: DoorPlace): void {
    if (this.car?.root !== car.root || this.place !== place) this.door.on(car.mesh, place);
    this.car = car;
    this.place = place;
    this.time = 0;
    this.hurry = -1;
    this.boards = false;
    this.film = filmOf(place);
    this.left = -1;
    this.wants = 0;
    this.look();
  }

  /** The nearer door that somebody can stand at and get to, with the way there from `x`, `z` in the car's space. */
  private choose(car: Car, free: (x: number, z: number) => boolean, x: number, z: number): DoorPlace | null {
    // The driver's, unless the way round to it is all there is to it.
    for (const side of x < -0.4 ? ([-1, 1] as const) : ([1, -1] as const)) {
      const place = doorOf(car.mesh.geometry, side);
      if (!place || !this.stands(car, place, free)) continue;
      // The short way round the car, or the other.
      for (const long of [false, true]) {
        this.route(car, place, x, z, long);
        if (this.long <= FARTHEST && this.goes(car, free)) return place;
      }
    }
    return null;
  }

  /** The clip for this door, and how low its seat is. */
  private filmed(to: 'in' | 'out'): { kind: FilmKind; low: number } | undefined {
    if (!this.film) return undefined;
    const { seat, low } = FILMS[this.film][to];
    return { kind: this.film, low: Math.max(0, Math.min(1, (seat - HIPS - this.seat().y!) / (seat - low.seat))) };
  }

  /** The last of the way into the seat begins here. */
  private begins(c: AnimCharacter): void {
    const at = this.local(this.car!, c.x, c.y, c.z);
    this.from.yaw = wrap(c.yaw - this.facing(0));
    this.from.x = at.x;
    this.from.y = at.y;
    this.from.z = at.z;
  }

  /** Whether there is nothing in the way to the door. Whoever stands by a wall may walk away from it. */
  private goes(car: Car, free: (x: number, z: number) => boolean): boolean {
    let off = false;
    for (let d = 0; d < this.long; d += 0.25) {
      this.along(d);
      V.set(this.spot.x, 0, this.spot.z).applyMatrix4(car.root.matrixWorld);
      const can = free(V.x, V.z);
      if (!can && (off || d > 0.7)) return false;
      off ||= can;
    }
    return true;
  }

  private stands(car: Car, p: DoorPlace, free: (x: number, z: number) => boolean): boolean {
    car.root.updateWorldMatrix(true, false);
    if (car.root.matrixWorld.elements[5] < 0.8) return false;
    return roomBy(car, p, 0.32, 0.05, free) && roomBy(car, p, 0.62, 0.05, free);
  }

  /** Where the car is now, and its door. */
  private look(): void {
    const { root } = this.car!, p = this.place!, { frame, leaf } = this;
    root.updateWorldMatrix(true, false);
    root.matrixWorld.decompose(frame.position, frame.quaternion, ONE);
    leaf.position.set(p.out * p.side, 0, p.front).applyMatrix4(root.matrixWorld);
    leaf.quaternion.setFromAxisAngle(Y, -this.door.angle * p.side).premultiply(frame.quaternion);
    this.handle.set(p.side * 0.05, Math.max(0.98, Math.min(p.belt - 0.08, 1.25)), p.rear + 0.12 - p.front).applyQuaternion(leaf.quaternion).add(leaf.position);
  }

  /** A place in the world, in the car's space. */
  private local(car: Car, x: number, y: number, z: number): { readonly x: number; readonly y: number; readonly z: number } {
    car.root.updateWorldMatrix(true, false);
    car.root.worldToLocal(V.set(x, y, z));
    return { x: V.x, y: V.y, z: V.z };
  }

  /** A place in the car's space (`x`, `z`) to one in the world. */
  private world(s: { x: number; z: number }): void {
    V.set(s.x, 0, s.z).applyMatrix4(this.car!.root.matrixWorld);
    s.x = V.x;
    s.z = V.z;
  }

  /** A way to face in the car's space, in the world. */
  private facing(yaw: number): number {
    const e = this.car!.root.matrixWorld.elements;
    return Math.atan2(e[8], e[10]) + yaw;
  }

  private seat(): AnimSpot {
    return seatOf(this.place!, this.sits);
  }

  /** Before the door, out of its way. */
  private stand(p: DoorPlace): void {
    this.spot.x = p.side * (p.out + 0.38);
    this.spot.z = p.rear - 0.14;
  }

  /** Round the car's corners, not through it; `long`: round its other end. */
  private route(car: Car, p: DoorPlace, x: number, z: number, long: boolean): void {
    const { way } = this, g = car.mesh.geometry, box = g.boundingBox ?? (g.computeBoundingBox(), g.boundingBox!);
    const wide = p.out + 0.5, front = box.max.z + 0.45, back = box.min.z - 0.45;
    this.stand(p);
    const tx = this.spot.x, tz = this.spot.z;
    let n = 0;
    const add = (ax: number, az: number): void => { way[n++] = ax; way[n++] = az; };
    add(x, z);
    if (x * p.side < p.out) {
      const ahead = Math.abs(z - front) + Math.abs(tz - front) < Math.abs(z - back) + Math.abs(tz - back) !== long, end = ahead ? front : back;
      // From across the car: past its nose or its tail; from there: round the one corner.
      if (z < front && z > back && Math.abs(x) > p.out * 0.6 && x * p.side < 0) add(-p.side * wide, end);
      if (z < front && z > back ? x * p.side < 0 : true) add(p.side * wide, ahead ? Math.max(front, Math.min(z, front + 1)) : Math.min(back, Math.max(z, back - 1)));
    }
    add(tx, tz);
    this.corners = n / 2;
    this.long = 0;
    for (let i = 1; i < this.corners; i++) this.long += Math.hypot(way[i * 2] - way[i * 2 - 2], way[i * 2 + 1] - way[i * 2 - 1]);
  }

  /** The place this far along the way, and which way that goes. */
  private along(done: number): void {
    const { way, spot } = this;
    for (let i = 1; i < this.corners; i++) {
      const x = way[i * 2 - 2], z = way[i * 2 - 1], dx = way[i * 2] - x, dz = way[i * 2 + 1] - z, l = Math.hypot(dx, dz);
      if (done <= l || i === this.corners - 1) {
        const k = l > 0 ? Math.min(1, done / l) : 1;
        spot.x = x + dx * k;
        spot.z = z + dz * k;
        spot.yaw = Math.atan2(dx, dz);
        return;
      }
      done -= l;
    }
  }

  private hold(body: Body, seconds: number): void {
    this.reaching = this.place!.side > 0 ? 'left' : 'right';
    body.character.reach(this.reaching, this.grasp, seconds);
  }

  /** The hand off the handle. */
  private lets(body: Body): void {
    if (!this.reaching) return;
    body.character.reach(this.reaching, null, 0.16);
    this.reaching = null;
  }
}
