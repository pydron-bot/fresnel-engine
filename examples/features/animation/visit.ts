/**
 * Somebody walks to a car, opens it, gets in, sits, gets out, is pushed and finds their balance (`Visit`): the scene
 * of the animation page without its pictures, so that a test plays the same thing.
 */
import { Quaternion, Vector3 } from 'three';
import { AnimPhysics, buildHumanoidClips, HUMANOID_BODY, humanoidDims, HumanoidPoser, humanoidSkeleton, type BodyPoint, type HumanoidDims, type PoseKey } from 'fresnel-engine/characters';
import {
  AnimCharacter, Animator, AnimLibrary, clipOfPoses, type AnimCharacterSave, type AnimFrame, type AnimGraph, type AnimSpot, type AnimTarget,
} from 'fresnel-engine/experimental';

export const WALK = 1.3;
export const RUN = 5.5;
/** Hips of somebody in the seat over the ground, m. */
const SEAT = 0.56;
const BOARD = 1.5;

/** The car: its middle on the ground, ahead along +Z. It is driven from the left, which is +X. */
export const CAR = { width: 1.8, length: 4.2, hinge: new Vector3(0.9, 0, 0.62), door: 1.18, handle: new Vector3(0.96, 1, -0.42), wheel: new Vector3(0.4, SEAT + 0.29, 0.43) };
const SEATED: AnimSpot = { x: 0.4, y: 0, z: -0.12, yaw: 0 };
/** Before the closed door, out of its way while it opens, and in the open doorway. */
const AT_DOOR: AnimSpot = { x: 1.32, z: -0.72, yaw: -Math.PI / 2 + 0.2 };
const ASIDE: AnimSpot = { x: 1.52, z: -0.95, yaw: -Math.PI / 2 + 0.55 };
const IN_DOORWAY: AnimSpot = { x: 1.34, z: -0.32, yaw: -Math.PI / 2 + 0.35 };
const OPEN = 1.05;

export type Params = { speed: number; seated: boolean; wave: boolean };

export const GRAPH: AnimGraph<Params> = {
  params: { speed: 0, seated: false, wave: false },
  layers: [
    {
      name: 'body',
      start: 'ground',
      states: {
        ground: { motion: { by: 'speed', at: [[0, 'Idle'], [WALK, 'Walk'], [RUN, 'Run']], follow: 0.22 } },
        board: { motion: 'Board', next: 'seat', fade: 0.25 },
        seat: { motion: 'Ride' },
        alight: { motion: { play: 'Board', rate: -1 }, next: 'ground', fade: 0.3 },
      },
      transitions: [
        { from: 'ground', to: 'board', when: { seated: true }, fade: 0.35 },
        { from: ['seat', 'board'], to: 'alight', when: { seated: false }, fade: 0.3, at: 1 },
        { from: 'alight', to: 'board', when: { seated: true }, fade: 0.3 },
      ],
    },
    {
      name: 'arm',
      start: 'none',
      bones: ['upperArmL'],
      states: { none: { motion: null }, wave: { motion: 'Wave' } },
      transitions: [
        { from: 'none', to: 'wave', when: { wave: true }, fade: 0.3 },
        { from: 'wave', to: 'none', when: { wave: false }, fade: 0.35 },
      ],
    },
  ],
};

/** The standard clips and two made here: getting in, and a wave with the left hand. */
export function makeLibrary(dims: HumanoidDims, ground: readonly BodyPoint[] = []): AnimLibrary {
  const clips = buildHumanoidClips(dims, ground, { walkSpeed: WALK, runSpeed: RUN, rideHip: SEAT });
  const skeleton = humanoidSkeleton(dims), poser = new HumanoidPoser(dims);
  const pose = (key: PoseKey): Float64Array => {
    poser.apply(key);
    return skeleton.read(skeleton.names.map((n) => poser.bone(n as 'root')));
  };
  const h = dims.h, stand: PoseKey['rot'] = { upperArmL: [2, 0, 5], upperArmR: [2, 0, -5], lowerArmL: [-12, 0, 0], lowerArmR: [-12, 0, 0] };
  const seat = SEAT - dims.hipY;
  // From the doorway: the right foot first, the head under the roof, down, and the left foot after.
  const board = clipOfPoses(skeleton, 'Board', [
    { at: 0, pose: pose({ rot: stand }) },
    { at: 0.42, pose: pose({
      root: [0.02, -0.07 * h, 0],
      rot: { spine: [16, 0, 0], chest: [14, 0, 0], head: [8, 0, 0], upperArmL: [-18, 0, 12], lowerArmL: [-35, 0, 0], upperArmR: [-30, 0, -10], lowerArmR: [-45, 0, 0] },
      ik: { legL: { target: [0.11, dims.ankle, 0], pole: [0.1, 0, 1], end: [0, 0, 0] }, legR: { target: [-0.14, 0.36, 0.3], pole: [-0.2, 0, 1], end: [6, 0, 0] } },
    }) },
    { at: 0.86, pose: pose({
      root: [0, seat * 0.72, -0.04],
      rot: { spine: [20, 0, 0], chest: [16, 0, 0], head: [2, 0, 0], upperArmL: [-25, 0, 24], lowerArmL: [-50, 0, 0], upperArmR: [-45, 0, -8], lowerArmR: [-50, 0, 0] },
      ik: { legL: { target: [0.36, 0.2, 0.12], pole: [0.5, 0, 1], end: [10, 15, 0] }, legR: { target: [-0.14, 0.27, 0.45], pole: [-0.3, 0.2, 1], end: [-4, 0, 0] } },
    }) },
    { at: 1.18, pose: pose({
      root: [0, seat, 0],
      rot: { spine: [10, 0, 0], chest: [10, 0, 0], head: [-6, 0, 0], upperArmL: [-40, 0, 14], lowerArmL: [-50, 0, 0], upperArmR: [-45, 0, -8], lowerArmR: [-50, 0, 0] },
      ik: { legL: { target: [0.22, 0.36, 0.4], pole: [0.5, 0.3, 1], end: [-2, 8, 0] }, legR: { target: [-0.14, 0.27, 0.48], pole: [-0.3, 0.2, 1], end: [-8, 0, 0] } },
    }) },
    { at: BOARD, pose: pose({
      root: [0, seat, 0],
      rot: { hips: [-4, 0, 0], spine: [6, 0, 0], chest: [8, 0, 0], head: [-10, 0, 0] },
      ik: {
        legL: { target: [0.14, 0.27, 0.48], pole: [0.3, 0.2, 1], end: [-8, 0, 0] }, legR: { target: [-0.14, 0.27, 0.48], pole: [-0.3, 0.2, 1], end: [-8, 0, 0] },
        armL: { target: [0.25, SEAT + 0.29, 0.55], pole: [0.6, -0.5, -0.5], end: [-70, 0, -15] }, armR: { target: [-0.25, SEAT + 0.29, 0.55], pole: [-0.6, -0.5, -0.5], end: [-70, 0, 15] },
      },
    }) },
  ]);
  const wave = clipOfPoses(skeleton, 'Wave', [0, 0.3, 0.6].map((at, i) => ({ at, pose: pose({ rot: { upperArmL: [-150, 0, i === 1 ? 34 : 14], lowerArmL: [-28, 0, i === 1 ? 10 : -14] } }) })));
  return new AnimLibrary(skeleton, [...clips, board, wave], {
    Walk: { speed: WALK, marks: [{ at: 0, name: 'left foot' }, { at: 0.5, name: 'right foot' }] },
    Run: { speed: RUN, marks: [{ at: 0, name: 'left foot' }, { at: 0.5, name: 'right foot' }] },
    Board: { loop: false, marks: [{ at: 0.75, name: 'seat' }] },
  });
}

type Point = { x: number; z: number };
const CORNERS: Point[] = [[1, 1], [1, -1], [-1, -1], [-1, 1]].map(([x, z]) => ({ x: x * (CAR.width / 2 + 0.6), z: z * (CAR.length / 2 + 0.6) }));
const apart = (a: Point, b: Point): number => Math.hypot(a.x - b.x, a.z - b.z);
/** Whether the straight way from one place to another keeps a shoulder's breadth from the car. */
function clear(a: Point, b: Point): boolean {
  let from = 0, to = 1;
  for (const [p, q, most] of [[a.x, b.x, CAR.width / 2 + 0.35], [a.z, b.z, CAR.length / 2 + 0.35]]) {
    if (p === q) {
      if (Math.abs(p) >= most) return true;
      continue;
    }
    const s = (-most - p) / (q - p), t = (most - p) / (q - p);
    from = Math.max(from, Math.min(s, t));
    to = Math.min(to, Math.max(s, t));
  }
  return from >= to;
}

export type Step = 'walk' | 'reach' | 'open' | 'board' | 'seated' | 'alight' | 'close' | 'free' | 'body';

const wrap = (a: number): number => Math.atan2(Math.sin(a), Math.cos(a));

export class Visit {
  readonly character: AnimCharacter;
  readonly animator: Animator<Params>;
  readonly physics: AnimPhysics;
  readonly car: AnimFrame & { position: Vector3; quaternion: Quaternion };
  /** How far the door is open, rad. */
  door = 0;
  step: Step = 'free';
  private time = 0;
  private aside = false;
  private stepped = false;
  private wanted: { x: number; z: number; speed: number } | null = null;
  private readonly leaf: AnimFrame & { position: Vector3; quaternion: Quaternion } = { position: new Vector3(), quaternion: new Quaternion() };
  private readonly handle: AnimTarget;
  private readonly spot = new Vector3();
  private readonly up = new Vector3(0, 1, 0);

  constructor(library: AnimLibrary, readonly dims = humanoidDims(), start: AnimSpot = { x: 5, z: -4.5, yaw: -0.6 }) {
    this.animator = new Animator(library, GRAPH);
    this.character = new AnimCharacter(this.animator, { body: HUMANOID_BODY });
    this.physics = new AnimPhysics(this.character, {
      standing: 'ground', proportions: { height: dims.h },
      world: { boxes: [
        { cx: 0, cy: 0.52, cz: 0, hx: CAR.width / 2, hy: 0.36, hz: CAR.length / 2 },
        { cx: 0, cy: 1.12, cz: -0.35, hx: CAR.width / 2 - 0.15, hy: 0.24, hz: 1.05 },
      ] },
    });
    this.car = { position: new Vector3(0, 0, 0), quaternion: new Quaternion() };
    this.handle = { x: 0.05, y: CAR.handle.y, z: CAR.handle.z - CAR.hinge.z, on: this.leaf };
    this.character.place(start);
    this.moveDoor(0);
  }

  /** Go to the car and get in. */
  enter(): void {
    if (this.step !== 'free') return;
    this.go('walk');
  }

  leave(): void {
    if (this.step === 'seated') this.go('alight');
  }

  /** Walk to a place, when nothing else is going on. */
  walkTo(x: number, z: number, speed = WALK): void {
    if (this.step !== 'free') return;
    // A place in or right at the car is beside it.
    const w = CAR.width / 2 + 0.5, l = CAR.length / 2 + 0.5;
    if (Math.abs(x) < w && Math.abs(z) < l) {
      if (w - Math.abs(x) < l - Math.abs(z)) x = x < 0 ? -w : w;
      else z = z < 0 ? -l : l;
    }
    this.wanted = { x, z, speed };
  }

  /** N·s, in the world. */
  push(x: number, z: number): void {
    if (this.step === 'seated' || this.step === 'board' || this.step === 'alight') return;
    this.wanted = null;
    this.animator.set('speed', 0);
    this.physics.push({ x, y: 0, z });
    this.go('body');
  }

  /** Go on from a moment saved while nothing else was going on. */
  goBack(to: AnimCharacterSave): void {
    this.character.restore(to);
    this.wanted = null;
    this.go('free');
  }

  private go(step: Step): void {
    this.step = step;
    this.time = 0;
    this.aside = this.stepped = false;
  }

  private world(s: AnimSpot): AnimSpot {
    this.spot.set(s.x, s.y ?? 0, s.z).applyQuaternion(this.car.quaternion).add(this.car.position);
    const q = this.car.quaternion;
    return { x: this.spot.x, y: this.spot.y, z: this.spot.z, yaw: s.yaw + 2 * Math.atan2(q.y, q.w) };
  }

  /** The door swings, faster in the middle than at its ends. */
  private moveDoor(dt: number, to = this.door): void {
    const left = to - this.door, ease = Math.min(1, 0.25 + 6 * Math.min(this.door, Math.abs(left)));
    this.door += Math.max(-dt * 1.5 * ease, Math.min(dt * 1.5 * ease, left));
    this.leaf.quaternion.setFromAxisAngle(this.up, -this.door).premultiply(this.car.quaternion);
    this.leaf.position.copy(CAR.hinge).applyQuaternion(this.car.quaternion).add(this.car.position);
  }

  /** Where to walk to first on the way to a place on the ground, so as not to walk through the car, and how far it is from there. */
  private way(x: number, z: number): { x: number; z: number; more: number } {
    const c = this.character, to = { x, z }, from = { x: c.x, z: c.z };
    if (clear(from, to)) return { x, z, more: 0 };
    let best = { x, z, more: 0 }, least = Infinity;
    for (const p of CORNERS) {
      if (!clear(from, p)) continue;
      const more = Math.min(clear(p, to) ? apart(p, to) : Infinity, ...CORNERS.filter((q) => clear(p, q) && clear(q, to)).map((q) => apart(p, q) + apart(q, to)));
      if (apart(from, p) + more < least) {
        least = apart(from, p) + more;
        best = { ...p, more };
      }
    }
    return best;
  }

  /** Walks toward a place; true when it is `near` or closer. */
  private steer(x: number, z: number, cruise: number, near: number, dt: number): boolean {
    const c = this.character, first = this.way(x, z), dx = first.x - c.x, dz = first.z - c.z, far = Math.hypot(dx, dz) + first.more;
    if (far <= near) return true;
    const off = wrap(Math.atan2(dx, dz) - c.yaw);
    const speed = Math.min(cruise, 0.5 + Math.max(0, far - near) * 1.6) * Math.max(0, Math.cos(Math.min(Math.PI / 2, Math.abs(off) * 1.1)));
    this.animator.set('speed', speed);
    c.yaw += Math.max(-3.2 * dt, Math.min(3.2 * dt, off * Math.min(1, 7 * dt)));
    return false;
  }

  update(dt: number): void {
    const c = this.character, a = this.animator;
    this.time += dt;
    switch (this.step) {
      case 'free':
        this.moveDoor(dt, 0);
        if (this.wanted && this.steer(this.wanted.x, this.wanted.z, this.wanted.speed, 0.15, dt)) {
          this.wanted = null;
          a.set('speed', 0);
        }
        break;
      case 'walk': {
        const to = this.world(AT_DOOR);
        c.look(this.handle);
        if (this.steer(to.x, to.z, WALK, 0.45, dt)) {
          a.set('speed', 0);
          c.glide(to, 0.75);
          this.go('reach');
        }
        break;
      }
      case 'reach':
        if (this.time > 0.35) c.reach('right', this.handle, 0.45);
        if (this.time > 1.05) this.go('open');
        break;
      case 'open':
        this.moveDoor(dt, OPEN);
        if (this.door > 0.1 && !this.aside) {
          this.aside = true;
          c.glide(this.world(ASIDE), 0.7);
        }
        if (this.door > 0.4) c.reach('right', null, 0.45);
        if (this.door > OPEN * 0.8 && !this.stepped) {
          this.stepped = true;
          c.glide(this.world(IN_DOORWAY), 0.75);
        }
        if (this.stepped && !c.gliding) {
          c.ride(this.car);
          c.look(null);
          c.feet = false;
          a.set('seated', true);
          c.glide(SEATED, BOARD * 0.8);
          this.go('board');
        }
        break;
      case 'board':
        if (a.state() === 'seat') {
          this.moveDoor(dt, 0);
          if (this.door < 0.01) this.go('seated');
        }
        break;
      case 'seated':
        break;
      case 'alight':
        this.moveDoor(dt, OPEN);
        if (this.door > OPEN * 0.8 && a.get('seated')) {
          a.set('seated', false);
          c.glide({ ...IN_DOORWAY, y: 0 }, BOARD);
        }
        if (!a.get('seated') && a.state() === 'ground') {
          c.ride(null);
          c.feet = true;
          c.glide(this.world(ASIDE), 0.9);
          this.go('close');
        }
        break;
      case 'close':
        if (!c.gliding) this.moveDoor(dt, 0);
        if (this.door < 0.01) this.go('free');
        break;
      case 'body':
        this.moveDoor(dt, 0);
        if (!this.physics.active) this.go('free');
    }
    c.update(dt);
  }
}
