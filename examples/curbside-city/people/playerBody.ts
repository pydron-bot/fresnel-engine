/**
 * The player's body as it is seen (`PlayerBody`), on the engine's character animation. The game moves the player by its
 * own rules and never asks here: this follows, once for every drawn frame. The feet hold their spot and find kerbs and
 * steps, the legs go the way the player goes while the arms point where they aim, the body leans into a bend and a
 * push, and nothing jumps from one thing to the next: from a fall, a climb, a seat, back onto the feet.
 */
import * as THREE from 'three/webgpu';
import { AnimCharacter, AnimLibrary, Animator, type AnimDriver, type AnimGraph, type AnimMotionOptions, type AnimPose } from '../../../src/animation/index';
import { allAtOnce, type Steps } from '../../../src/index';
import { CarDoor } from './carDoor';
import { AT_REST, boardClips, FILM_NAMES, filmClipSteps, InAndOut, smooth, type Car, type FilmKind } from './doors';
import { Shove } from './shove';
import { BODY, bodySkeleton } from './skeleton';
import { PEOPLE_RUN_SPEED, PEOPLE_WALK_SPEED } from '../peopleSpec';

/** Fastest turn on the feet, rad/s, and how eagerly the body follows the way. */
const TURN = 18;
const TURN_EASE = 14;
/** Legs turn this far from where the arms point, rad; past the second they walk backwards, and ahead again below the third. */
const ASIDE = 1.2;
const BACK = 1.85;
const AHEAD = 1.55;
/** Arms that aim swing round at most this fast, rad/s; for a shot they are there at once. */
const SWING = 22;
/** Arms that hold something up without using it come down after this, s. */
const LOWERS = 3;
/** Slower than this is standing, m/s. */
const STILL = 0.3;
/** Further than this in one frame is somewhere else, not a step, m. */
const ELSEWHERE = 2.5;
/** The same for getting off something: the game puts them this far beside it, further when a wall is in the way. */
const BESIDE = 4.5;
/** Nobody comes after where the game has them faster than this, m/s. */
const CATCHES = 11.5;
/** To something with a saddle they run from this far, m, at this speed, m/s, and get on from here, m. */
const COMES = 6;
const RUNS_UP = 6;
const MOUNTS = 0.9;
/** Leaning: rad for a m/s² ahead and to the side, and at most. */
const LEAN = 0.011;
const MOST_LEAN = 0.15;

/** Faster than this the game has them go while they still get out, m/s: then they hurry. */
const HURRY_FROM = 0.6;
/** How fast the body goes after where the game has it, m/s; and from a car when there is no hurry. */
const RUNS_AFTER = 6;
const WALKS_AFTER = 2;

/** What the arms can hold, and what they do once, by the names the weapons have for them. */
const HOLDS = { aim: 'Aim', aimboth: 'AimBoth', aimrocket: 'AimRocket' } as const;
const ACTS = { shoot: 'Shoot', shootboth: 'ShootBoth', shootrocket: 'ShootRocket', punch: 'Punch', punch2: 'Punch2', uppercut: 'Uppercut', throw: 'Throw', stagger: 'Stagger' } as const;
export type Hold = keyof typeof HOLDS;
export type Act = keyof typeof ACTS;

const UPPER = ['chest'] as const;
/** What somebody rests on: how far under a bone, and ahead of it, that is, m. */
const RESTS: readonly { readonly bone: string; readonly points: readonly (readonly [number, number])[] }[] = [
  ...['footL', 'footR'].map((bone) => ({ bone, points: [[-0.075, 0.17], [-0.075, -0.07]] as const })),
  ...['shinL', 'shinR'].map((bone) => ({ bone, points: [[0, 0.06]] as const })),
  ...['handL', 'handR'].map((bone) => ({ bone, points: [[-0.05, 0]] as const })),
  { bone: 'hips', points: [[0, -0.12]] as const },
];

type Params = { speed: number; pace: number; board: number; low: number; film: number };
const GAIT = { by: 'speed', at: [[0, 'Idle'], [PEOPLE_WALK_SPEED, 'Walk'], [PEOPLE_RUN_SPEED, 'Run']], follow: 0.05 } as const;
/** In and out as in the clips, left and right, for a high seat and a low one. */
const FILMS = Object.fromEntries(FILM_NAMES.flatMap((k) => ['Left', 'Right'].map((side) => [`${k}${side}`, { motion: { play: { by: 'low' as const, at: [[0, `${k}${side}`], [1, `${k}Low${side}`]] as const }, rate: 'film' as const } }])));
const GRAPH: AnimGraph<Params> = {
  params: { speed: 0, pace: 1, board: 1, low: 0, film: 1 },
  layers: [
    {
      name: 'body',
      start: 'ground',
      states: {
        ground: { motion: { play: GAIT, rate: 'pace' } },
        air: { motion: { play: 'Run', rate: 0.3 } },
        ride: { motion: 'Ride' },
        kneel: { motion: 'Arrested' },
        boardleft: { motion: { play: 'BoardLeft', rate: 'board' } },
        boardright: { motion: { play: 'BoardRight', rate: 'board' } },
        ...FILMS,
        rise: { motion: { play: 'GetUpFast', rate: 0.75 }, next: 'ground', fade: 0.2 },
      },
    },
    {
      name: 'arms',
      start: 'none',
      bones: UPPER,
      states: { none: { motion: null }, ...Object.fromEntries(Object.entries(HOLDS).map(([k, motion]) => [k, { motion }])) },
    },
    {
      name: 'act',
      start: 'none',
      bones: UPPER,
      states: { none: { motion: null }, ...Object.fromEntries(Object.entries(ACTS).map(([k, play]) => [k, { motion: { play, rate: 1.15 }, next: 'none', fade: 0.14 }])) },
    },
  ],
};

/** How things are with the player in this frame. The game keeps one and fills it in. */
export interface PlayerNow {
  /** Where the game draws them, their feet, and which way they face. */
  x: number;
  y: number;
  z: number;
  yaw: number;
  on: 'ground' | 'air' | 'water';
  /** A stick, a mouse or a shot points the arms: they do so at once, wherever the legs go. */
  aims: boolean;
  /** What the arms hold, or null. */
  hold: Hold | null;
  /** On the knees, held by the police. */
  kneels: boolean;
  /** Bones that something else moves: a fall, a climb into a boat. The body is as they are. */
  led: THREE.Object3D | null;
  /** How much higher than those the ground is drawn, m. */
  lift: number;
  /** What they sit on: an object, and where the body stands in it. */
  seat: { on: THREE.Object3D; x: number; y: number; z: number } | null;
}

const P = new THREE.Vector3(), V = new THREE.Vector3(), ONE = new THREE.Vector3(1, 1, 1), UP = new THREE.Vector3(0, 1, 0), Q = new THREE.Quaternion(), M = new THREE.Matrix4();

/** The body as bones that something else moves are. */
class Led implements AnimDriver {
  rig: THREE.Object3D | null = null;
  lift = 0;
  private bones: (THREE.Object3D | null)[] = [];
  private of: THREE.Object3D | null = null;
  constructor(private readonly body: AnimCharacter) {}

  /** Bones where they are now. */
  look(rig: THREE.Object3D): void {
    if (this.of !== rig) this.bones = this.body.animator.skeleton.bind((this.of = rig));
    this.rig = rig;
    rig.updateWorldMatrix(true, true);
  }

  /** Where the hips are: under them the body's root goes along. */
  under(out: { x: number; z: number }): void {
    const m = this.bones[1]!.matrixWorld.elements;
    out.x = m[12];
    out.z = m[14];
  }

  /** The way somebody who lies there gets up: from the head to the hips. */
  lies(): number {
    const h = this.bones[1]!.matrixWorld.elements, n = this.bones[5]!.matrixWorld.elements;
    return Math.atan2(h[12] - n[12], h[14] - n[14]);
  }

  drive(_dt: number, out: AnimPose): boolean {
    const b = this.body, { size, rest } = b.animator.skeleton;
    // The first bone at rest, the hips where they are from the root, the others as they hang on each other.
    P.set(b.x, b.y - this.lift, b.z);
    M.compose(P, Q.setFromAxisAngle(UP, b.yaw), ONE).invert().multiply(this.bones[1]!.matrixWorld).decompose(P, Q, V);
    for (let k = 0; k < 7; k++) out[k] = rest[k];
    P.toArray(out, 7);
    Q.toArray(out, 10);
    for (let k = 0; k < 3; k++) out[7 + k] -= rest[k];
    for (let i = 2; i < size; i++) {
      const o = this.bones[i]!;
      o.position.toArray(out, i * 7);
      o.quaternion.toArray(out, i * 7 + 3);
    }
    return true;
  }
}

const wrap = (a: number): number => Math.atan2(Math.sin(a), Math.cos(a));
const limit = (v: number, most: number): number => Math.max(-most, Math.min(most, v));

/** What a player's model can do, made once for each: its clips, ready to play. All at once it takes 47 ms on a desktop. */
export const playerLibrary = (model: THREE.Object3D, clips: readonly THREE.AnimationClip[]): AnimLibrary => allAtOnce(playerLibrarySteps(model, clips));

/** {@link playerLibrary}, a clip at a time. */
export function* playerLibrarySteps(model: THREE.Object3D, clips: readonly THREE.AnimationClip[]): Steps<AnimLibrary> {
  const skeleton = bodySkeleton(model);
  const once = { loop: false } as const;
  const all = [...clips, ...boardClips(skeleton), ...(yield* filmClipSteps(skeleton))];
  const how: Record<string, AnimMotionOptions> = {
    Walk: { speed: PEOPLE_WALK_SPEED }, Run: { speed: PEOPLE_RUN_SPEED }, GetUpFast: once, BoardLeft: once, BoardRight: once,
    ...Object.fromEntries(FILM_NAMES.flatMap((k) => ['Left', 'Right', 'LowLeft', 'LowRight'].map((end) => [k + end, once]))),
    ...Object.fromEntries(Object.values(ACTS).map((name) => [name, once])),
  };
  for (const name of Object.keys(how)) if (!all.some((c) => c.name === name)) throw new RangeError(`There is no clip called ${name}`);
  const library = new AnimLibrary(skeleton);
  for (const clip of all) {
    library.add(clip, how[clip.name]);
    yield 'models: how the player moves';
  }
  return library;
}

export class PlayerBody {
  readonly character: AnimCharacter;
  readonly animator: Animator<Params>;
  private readonly bones: readonly (THREE.Object3D | null)[];
  private readonly led: Led;
  /** Whether it has been seen since it was last put somewhere. */
  private fresh = true;
  private state: 'ground' | 'air' | 'water' | 'seat' | 'kneel' | 'led' | 'door' = 'ground';
  /** What the arms do, and what the game last gave them to hold. */
  private hold: Hold | null = null;
  private holds: Hold | null | undefined = null;
  /** Where the game had them, and where they were drawn. */
  private readonly was = { x: 0, z: 0 };
  private readonly at = { x: 0, z: 0 };
  private readonly drawn = { x: 0, z: 0 };
  /** How fast the game had them go, m/s. */
  private readonly goes = { x: 0, z: 0 };
  /** They come round an open door, and that takes them a moment more. */
  private trails = false;
  /** Behind where the game has them, after a car door, at which speed they come from there, and how much of that is left. */
  private readonly late = { x: 0, z: 0, vx: 0, vz: 0, time: 0, seconds: 0 };
  /** In and out of cars. */
  readonly cars: InAndOut;
  /** The way it goes, m/s, and how that changes: ahead and to the left. */
  private vx = 0;
  private vz = 0;
  private lead = 0;
  private side = 0;
  private back = false;
  /** How far the arms have turned from the legs to where the game points them, 0 … 1. */
  private aimed = 0;
  /** How long they have held it up for nothing, s. */
  private idle = 0;
  private points = 0;
  private readonly shove = new Shove();
  private rising = 0;
  /** How long they have been running to a saddle, s. */
  private coming = 0;
  private readonly spot = { x: 0, y: 0, z: 0, yaw: 0 };
  private readonly seat = { position: new THREE.Vector3(), quaternion: new THREE.Quaternion() };
  private readonly gaze = { x: 0, y: 0, z: 0 };

  /**
   * `model` stands in the scene by itself. `tread`: how high somebody stands at a place, `underfoot`: the same for a
   * shoe, with the kerbs. `door`: the one that opens, if the game keeps it.
   */
  constructor(readonly model: THREE.Object3D, library: AnimLibrary, readonly tread: (x: number, z: number) => number, underfoot: (x: number, z: number) => number, door = new CarDoor(new THREE.MeshBasicNodeMaterial())) {
    this.animator = new Animator(library, GRAPH);
    this.character = new AnimCharacter(this.animator, { body: BODY, groundAt: underfoot });
    this.bones = library.skeleton.bind(model);
    this.led = new Led(this.character);
    this.cars = new InAndOut(door);
  }

  /** Whether they are on their way into a car, and still to be seen. */
  get entering(): boolean { return this.cars.step === 'run' || this.cars.step === 'door'; }

  /** Whether they are on their way out and still in the car: the hands hold on to it. */
  get leaving(): boolean { return this.cars.step === 'out' && !this.character.feet; }

  /** Into a car the game already has them in. `free`: whether somebody can stand at a place. */
  getIn(car: Car, free: (x: number, z: number) => boolean): void {
    if (!this.fresh && this.cars.at === car.root && this.cars.again(this)) return;
    this.cars.stop(this);
    if (this.fresh || this.character.driven || this.state === 'water') return;
    const c = this.character, { tipAhead, tipLeft, twist } = c;
    if (!this.cars.enter(this, car, free, this.vx, this.vz)) return;
    this.quiet(0.2);
    // It straightens up on the way.
    c.tipAhead = tipAhead;
    c.tipLeft = tipLeft;
    c.twist = twist;
    c.look(null);
    this.state = 'door';
  }

  /** Out of a car, to where the game has them now. */
  getOut(car: Car, x: number, z: number, free: (x: number, z: number) => boolean): void {
    const c = this.character;
    if (this.entering && this.cars.at === car.root) {
      this.turnBack(x, z);
      return;
    }
    this.cars.stop(this);
    if (!this.cars.leave(this, car, x, z, free)) return;
    this.quiet();
    this.was.x = x;
    this.was.z = z;
    c.look(null);
    this.rests();
    this.fresh = false;
    this.state = 'door';
  }

  /** The car they get in or out of is gone, or another one stands there: on their feet, and after where the game has them. */
  carGone(): void {
    const seen = this.cars.step !== 'none';
    this.cars.letGo(this);
    if (seen) this.behind(this.was.x, this.was.z);
  }

  /** What they hold stays down until they use it, also when it is the first they see of it. */
  private rests(): void {
    this.idle = LOWERS;
    this.holds = undefined;
  }

  /** Not in yet, and out again: from where they are. */
  turnBack(x: number, z: number): void {
    this.cars.stop(this);
    this.behind(x, z);
  }

  /** In a car's seat or up from it. */
  board(side: 1 | -1, up: boolean, film?: { kind: FilmKind; low: number }): void {
    if (film) {
      this.animator.set('low', film.low);
      this.pace(1);
      return void this.animator.go(`${film.kind}${up ? 'out' : 'in'}${side > 0 ? 'Left' : 'Right'}`, { fade: up ? 0 : 0.12 });
    }
    this.animator.set('board', up ? -1 : 1);
    this.animator.go(side > 0 ? 'boardleft' : 'boardright', { fade: up ? 0 : 0.08, at: up ? 1 : 0 });
  }

  /** Down in a car's seat, from half way up. */
  settle(side: 1 | -1): void {
    this.animator.set('board', 1);
    this.animator.go(side > 0 ? 'boardleft' : 'boardright', { fade: 0.1, at: 1 });
  }

  /** How fast they get out, 1: as in the clip. */
  pace(rate: number): void {
    this.animator.set('film', rate);
  }

  /** On the legs at this speed. */
  feet(speed: number): void {
    const a = this.animator;
    if (a.state() !== 'ground') a.go('ground', { fade: 0.12 });
    a.set('speed', Math.max(0, speed));
    a.set('pace', Math.max(1, speed / PEOPLE_RUN_SPEED));
  }

  height(x: number, z: number, dt: number): number {
    const y = this.character.y, to = this.tread(x, z);
    return y + (to - y) * (1 - Math.exp(-dt * 16));
  }

  /** The body is here, the game has it there: it catches up. */
  private behind(x: number, z: number, pace = RUNS_AFTER): void {
    const { character: c, late } = this;
    late.x = c.x - x;
    late.z = c.z - z;
    late.vx = this.vx;
    late.vz = this.vz;
    late.time = 0;
    late.seconds = Math.max(0.3, Math.hypot(late.x, late.z) / pace);
    this.was.x = x;
    this.was.z = z;
    this.drawn.x = c.x;
    this.drawn.z = c.z;
    this.state = 'door';
  }

  /** The next frame shows it where the game has it then, however far that is. */
  elsewhere(): void {
    this.fresh = true;
  }

  /** A shot, a blow, a throw. */
  act(name: string): void {
    if (name in ACTS) this.animator.go(name, { layer: 'act', fade: 0.06 });
  }

  /** Pushed this way at this speed, m/s: a car nudges them, a fist lands. They stumble, and stay up. */
  push(x: number, z: number, speed: number): void {
    if (this.state !== 'ground' || !this.shove.push(x, z, speed)) return;
    if (speed > 2.5 && this.animator.state('act') === 'none') this.act('stagger');
  }

  /** One drawn frame, `dt` seconds after the last. */
  update(dt: number, now: PlayerNow): void {
    this.cars.swing(dt);
    if (dt <= 0 && !this.fresh) return;
    if (this.cars.step !== 'none') {
      if (now.led || now.seat || now.kneels) {
        const out = this.cars.step === 'out';
        this.cars.stop(this);
        // Arrested half way out: they sink to their knees on the way there, not in one frame.
        if (out && !now.led && !now.seat) this.behind(this.was.x, this.was.z);
      } else if (this.cars.step === 'out') {
        // Whoever moves the stick or aims is not kept waiting.
        const goes = dt > 0 ? Math.hypot(now.x - this.was.x, now.z - this.was.z) / dt : 0;
        const hurry = now.aims || goes > HURRY_FROM, out = this.cars.goOut(dt, this, hurry);
        if (out) return this.shown(dt, now);
        // The speed they come with is on top of the way the game goes.
        this.vx -= this.goes.x;
        this.vz -= this.goes.z;
        this.behind(this.was.x, this.was.z, hurry ? RUNS_AFTER : WALKS_AFTER);
        this.vx += this.goes.x;
        this.vz += this.goes.z;
      } else {
        if (!this.cars.goIn(dt, this)) this.fresh = true;
        return this.shown(dt, now);
      }
    }
    if (now.led) this.follow(dt, now, now.led);
    else if (now.seat) this.sit(dt, now);
    else this.stand(dt, now);
    this.fresh = false;
    this.character.write(this.model, this.bones);
    if (this.rising > 0) this.model.position.y -= this.above();
  }

  /** How far whatever of them is lowest is over the ground, m: halfway up they still rest on something. */
  private above(): number {
    const c = this.character, { skeleton } = this.animator, { at } = c.model;
    let least = Infinity;
    for (const { bone, points } of RESTS) {
      const o = skeleton.bone(bone) * 7;
      Q.set(at[o + 3], at[o + 4], at[o + 5], at[o + 6]);
      for (const [y, z] of points) least = Math.min(least, P.set(0, y, z).applyQuaternion(Q).y + at[o + 1]);
    }
    return least - this.tread(c.x, c.z) + c.y;
  }

  private shown(dt: number, now: PlayerNow): void {
    const c = this.character, left = Math.exp(-dt / 0.08), { x, z } = c;
    c.tipAhead *= left;
    c.tipLeft *= left;
    c.twist *= left;
    c.update(dt);
    c.write(this.model, this.bones);
    // How fast they are seen to go, and how fast the game has them go.
    this.vx = (c.x - x) / dt;
    this.vz = (c.z - z) / dt;
    this.goes.x = (now.x - this.was.x) / dt;
    this.goes.z = (now.z - this.was.z) / dt;
    this.was.x = now.x;
    this.was.z = now.z;
  }

  dispose(): void {
    this.cars.dispose();
  }

  // ---- As something else has it

  private follow(dt: number, now: PlayerNow, rig: THREE.Object3D): void {
    const c = this.character, s = this.spot, led = this.led;
    led.look(rig);
    led.lift = now.lift;
    led.under(s);
    s.y = this.tread(s.x, s.z);
    s.yaw = c.yaw;
    if (!c.driven) {
      if (this.fresh) c.place(s);
      else {
        c.ride(null, 0);
        c.moveRoot(s);
      }
      this.quiet();
      c.hand(led, this.fresh ? 0 : 0.14);
    }
    this.state = 'led';
    this.rising = 0;
    c.carry(s);
    c.update(dt);
  }

  /** Nothing of what it did goes on while something else has it. */
  private quiet(fade = 0): void {
    const c = this.character;
    c.tipAhead = c.tipLeft = c.twist = 0;
    this.aimed = this.lead = this.side = this.vx = this.vz = 0;
    this.shove.stop();
    if (this.hold) this.animator.go('none', { layer: 'arms', fade });
    this.hold = null;
    if (this.animator.state('act') !== 'none') this.animator.go('none', { layer: 'act', fade });
  }

  // ---- In a seat

  private sit(dt: number, now: PlayerNow): void {
    const c = this.character, at = now.seat!, q = this.seat, s = this.spot;
    at.on.updateWorldMatrix(true, false);
    const e = at.on.matrixWorld.elements, moves = this.coming > 0 ? Math.hypot(e[12] - q.position.x, e[14] - q.position.z) / dt : 0;
    at.on.matrixWorld.decompose(q.position, q.quaternion, V);
    if (this.state !== 'seat' && moves < AT_REST && this.runUp(dt, q.position)) return;
    const near = this.coming > 0 ? COMES : ELSEWHERE;
    this.coming = 0;
    // From here they get off, however far it has taken them.
    this.was.x = q.position.x;
    this.was.z = q.position.z;
    this.rests();
    s.x = at.x;
    s.y = at.y;
    s.z = at.z;
    s.yaw = 0;
    if (this.state !== 'seat' || this.fresh || c.frame !== q) {
      c.feet = false;
      this.rising = 0;
      this.quiet();
      const gap = Math.hypot(c.x - q.position.x, c.y - q.position.y, c.z - q.position.z), far = c.driven || this.fresh || gap > near;
      if (c.driven) c.hand(null, 0.2);
      this.animator.go('ride', { fade: far ? 0 : 0.25 });
      if (far) c.place(s, q);
      else {
        c.ride(q, 0.25);
        c.glide(s, Math.max(0.36, gap / 8));
      }
      c.look(null);
      this.state = 'seat';
    }
    if (!c.gliding) c.carry(s);
    c.update(dt);
  }

  /** To the saddle first, from a few steps away. False when they are there, or it is not worth it. */
  private runUp(dt: number, to: THREE.Vector3): boolean {
    const c = this.character, s = this.spot, dx = to.x - c.x, dz = to.z - c.z, far = Math.hypot(dx, dz);
    if (this.fresh || c.driven || this.state === 'water' || far < MOUNTS || far > COMES || Math.abs(to.y - c.y) > 1) return false;
    if (this.coming === 0) {
      this.quiet(0.2);
      c.look(null);
      c.ride(null, 0);
      c.feet = true;
    }
    this.coming += dt;
    const way = Math.atan2(dx, dz), v = Math.min(RUNS_UP, 2 + 24 * this.coming, 2.5 + 5 * (far - MOUNTS));
    s.x = c.x + Math.sin(way) * v * dt;
    s.z = c.z + Math.cos(way) * v * dt;
    s.y = this.height(s.x, s.z, dt);
    s.yaw = c.yaw + wrap(way - c.yaw) * (1 - Math.exp(-TURN_EASE * dt));
    this.feet(v);
    this.state = 'door';
    c.carry(s);
    c.update(dt);
    return true;
  }

  // ---- On its feet

  private stand(dt: number, now: PlayerNow): void {
    const c = this.character, a = this.animator, s = this.spot;
    // Off again before they were on it.
    if (this.coming > 0 && !this.fresh) this.behind(now.x, now.z);
    this.coming = 0;
    const on = now.kneels ? 'kneel' : now.on, was = this.state, at = this.at, late = this.late;
    at.x = now.x;
    at.z = now.z;
    if (late.time < late.seconds) {
      late.time += dt;
      const { seconds } = late, u = Math.min(1, late.time / seconds);
      at.x += smooth(late.x, late.vx, 0, 0, seconds, u);
      at.z += smooth(late.z, late.vz, 0, 0, seconds, u);
    }
    if (this.cars.clears(at) || this.trails) {
      // Round an open door in as many frames as that takes.
      const dx = at.x - this.drawn.x, dz = at.z - this.drawn.z, far = Math.hypot(dx, dz), most = CATCHES * dt;
      this.trails = far > most;
      if (this.trails) {
        at.x = this.drawn.x + (dx / far) * most;
        at.z = this.drawn.z + (dz / far) * most;
      }
    }
    const floor = this.tread(at.x, at.z);
    // How high: on what is drawn there; in the air and in the water where the game has them, over what is drawn.
    const y = now.on === 'ground' ? floor : Math.max(now.y, now.on === 'air' ? floor : -Infinity);
    s.x = at.x;
    s.z = at.z;
    if (this.fresh || (was !== 'led' && Math.hypot(now.x - this.was.x, now.z - this.was.z) > (was === 'seat' ? BESIDE : ELSEWHERE))) {
      late.seconds = 0;
      this.trails = false;
      s.x = at.x = now.x;
      s.z = at.z = now.z;
      s.y = y;
      s.yaw = now.yaw;
      this.drawn.x = now.x;
      this.drawn.z = now.z;
      this.quiet();
      if (c.driven) c.hand(null, 0);
      c.place(s);
      a.go(on === 'kneel' ? 'kneel' : 'ground', { fade: 0 });
      this.rising = 0;
      this.points = now.yaw;
      this.state = on;
    } else if (was === 'led') {
      this.back2feet(on, now);
    } else {
      if (was === 'seat') {
        // Off it and onto the feet beside it.
        s.y = y;
        s.yaw = now.yaw;
        a.go('ground', { fade: 0 });
        c.moveRoot(s, Math.max(0.35, Math.hypot(c.x - s.x, c.z - s.z) / 5));
      }
      if (on === 'kneel' && was !== 'kneel') {
        this.quiet();
        a.go('kneel', { fade: 0.3 });
      } else if (on === 'air' && was !== 'air') a.go('air', { fade: 0.14, at: a.progress() % 1 });
      else if (a.state() !== 'ground' && a.state() !== 'rise' && on !== 'kneel' && on !== 'air') a.go('ground', { fade: 0.16 });
      this.state = on;
    }
    if (this.fresh || was === 'led' || was === 'seat') {
      this.drawn.x = at.x;
      this.drawn.z = at.z;
    }
    if (dt > 0) this.go(dt, now, on);
    s.x += this.shove.x;
    s.z += this.shove.z;
    this.drawn.x = at.x;
    this.drawn.z = at.z;
    this.was.x = now.x;
    this.was.z = now.z;
    c.feet = on === 'ground' && this.rising <= 0.25;
    s.y = c.y + (y - c.y) * (Math.abs(y - c.y) > 0.7 || on === 'air' ? 1 : 1 - Math.exp(-dt * 16));
    c.carry(s);
    c.update(dt);
  }

  /** What had it lets go: up from the ground, or on from where a climb ends. */
  private back2feet(on: 'ground' | 'air' | 'water' | 'kneel', now: PlayerNow): void {
    const c = this.character, s = this.spot, lies = this.led.rig ? c.model.at[7 + 1] < 0.55 : false;
    s.y = c.y;
    s.yaw = lies && on === 'ground' ? this.led.lies() : now.yaw;
    c.moveRoot(s);
    this.rising = 0;
    if (on === 'kneel') this.animator.go('kneel', { fade: 0 });
    else if (lies && on === 'ground') {
      this.animator.go('rise', { fade: 0 });
      this.rising = 1;
    } else this.animator.go('ground', { fade: 0 });
    c.hand(null, lies ? 0.4 : 0.3);
    this.state = on;
  }

  /** Which way it goes and faces, how fast its legs move, and how it leans. */
  private go(dt: number, now: PlayerNow, on: string): void {
    const c = this.character, s = this.spot, a = this.animator;
    if (this.rising > 0) this.rising = Math.max(0, this.rising - dt / 0.85);
    // As it is seen to go: somebody who runs into a wall stands there.
    const k = 1 - Math.exp(-dt / 0.03), ox = this.vx, oz = this.vz;
    this.vx += ((this.at.x - this.drawn.x) / dt - this.vx) * k;
    this.vz += ((this.at.z - this.drawn.z) / dt - this.vz) * k;
    const speed = Math.hypot(this.vx, this.vz), goes = speed > STILL && on !== 'kneel', way = goes ? Math.atan2(this.vx, this.vz) : now.yaw;
    const acting = a.state('act') !== 'none' && a.state('act') !== 'stagger', used = now.aims || acting || (this.holds !== undefined && now.hold !== this.holds);
    this.idle = used ? 0 : this.idle + dt;
    this.holds = now.hold;
    const hold = this.idle < LOWERS ? now.hold : null, aims = (now.aims || hold !== null || acting) && on !== 'kneel' && this.rising <= 0;
    // The legs: along the way, but never further from the arms than a body turns; then they walk backwards.
    let want = now.yaw;
    if (goes && aims) {
      const off = Math.abs(wrap(way - now.yaw));
      this.back = off > (this.back ? AHEAD : BACK);
      want = now.yaw + limit(wrap(way + (this.back ? Math.PI : 0) - now.yaw), ASIDE);
    } else this.back = false;
    const turn = wrap(want - c.yaw), eases = this.rising > 0 ? 5 * (1 - this.rising) : TURN_EASE;
    let by = limit(turn * (1 - Math.exp(-eases * dt)), TURN * dt);
    // Turned away further than the waist goes, the legs come along at once.
    if (aims) {
      const over = Math.abs(wrap(now.yaw - c.yaw - by)) - 1.4;
      if (over > 0) by += Math.sign(turn) * over;
    }
    s.yaw = c.yaw + by;
    this.aimed += ((aims ? 1 : 0) - this.aimed) * (1 - Math.exp(-dt / (aims ? 0.025 : 0.09)));
    if (aims && this.aimed > 0.98) this.aimed = 1;
    // Where the arms point: where the game does, but round to it in more than one frame.
    const off = wrap(now.yaw - this.points);
    this.points = acting || !aims || Math.abs(off) <= SWING * dt ? now.yaw : wrap(this.points + Math.sign(off) * SWING * dt);
    c.twist = limit(wrap(this.points - s.yaw), 1.4) * this.aimed;
    // The legs: how fast.
    const pace = Math.max(1, speed / PEOPLE_RUN_SPEED);
    a.set('speed', on === 'kneel' ? 0 : speed);
    a.set('pace', this.back ? -pace : pace);
    // The lean: into what changes the way, and with a push until it is caught.
    const sn = Math.sin(s.yaw), cs = Math.cos(s.yaw), ax = (this.vx - ox) / dt, az = (this.vz - oz) / dt, soft = 1 - Math.exp(-dt / 0.09);
    const firm = on === 'ground' && this.rising <= 0 ? LEAN : 0;
    this.lead += (limit((ax * sn + az * cs) * firm, MOST_LEAN) - this.lead) * soft;
    this.side += (limit((ax * cs - az * sn) * firm, MOST_LEAN) - this.side) * soft;
    this.shove.update(dt);
    c.tipAhead = this.lead + this.shove.ahead(s.yaw);
    c.tipLeft = this.side + this.shove.left(s.yaw);
    if (hold !== this.hold) {
      this.hold = hold;
      a.go(hold ?? 'none', { layer: 'arms', fade: hold ? 0.12 : 0.35 });
    }
    // The eyes go first where the body turns to.
    if (goes || aims) {
      this.gaze.x = now.x + Math.sin(now.yaw) * 5;
      this.gaze.y = c.y + 1.5;
      this.gaze.z = now.z + Math.cos(now.yaw) * 5;
      c.look(this.gaze);
    } else c.look(null);
  }
}
