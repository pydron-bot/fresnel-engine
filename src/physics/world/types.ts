/**
 * The common physics interface: one contract for rigid bodies, joints, queries, water and characters that a game (or
 * Studio) writes against, whichever solver runs behind it. {@link createPhysicsWorld} is the engine's own solver,
 * {@link createRapierWorld} an adapter over Rapier; docs/roadmap/physics-world.md compares them.
 *
 * Units are metres, kilograms, seconds and radians, and +Y is up. Vectors may be tuples or anything with x, y and z,
 * so a `THREE.Vector3` works.
 */
import type { Quaternion, Vector3 } from 'three';

export type PhysicsVector = readonly [number, number, number] | { readonly x: number; readonly y: number; readonly z: number };
export type PhysicsRotation =
  | readonly [number, number, number, number]
  | { readonly x: number; readonly y: number; readonly z: number; readonly w: number };

/**
 * Identifies a body; an id is never used twice. `restore` goes back with the ids too: what was added after the snapshot is
 * gone, and what is added from there on may get its id. Forget those ids when you go back.
 */
export type PhysicsBodyId = number;
export type PhysicsJointId = number;
/** Identifies a character. Its capsule is a body too: see {@link PhysicsCharacter.body}. */
export type PhysicsCharacterId = number;

interface ShapePlacement {
  /** Where the shape sits on its body. */
  offset?: PhysicsVector;
  rotation?: PhysicsRotation;
}

/** One solid shape. Give a body several to make a compound. Meshes and height fields can't be on dynamic bodies. */
export type PhysicsShape = ShapePlacement &
  (
    | { kind: 'box'; /** Full width, height and depth. */ size: PhysicsVector }
    | { kind: 'sphere'; radius: number }
    | { kind: 'capsule'; radius: number; /** Along Y, both round ends included. */ height: number }
    | { kind: 'convex'; /** x, y, z of each corner; the hull is worked out, and kept to 64 corners. */ points: ArrayLike<number> }
    | {
        kind: 'heightfield';
        /** Samples along X, then along Z: `heights[row * columns + column]`. */
        columns: number;
        rows: number;
        heights: ArrayLike<number>;
        /** The whole field's width (X) and depth (Z), centred on the body. */
        size: readonly [number, number];
      }
    | {
        kind: 'mesh';
        vertices: ArrayLike<number>;
        /** Three per triangle, counter-clockwise seen from the solid side. */
        indices: ArrayLike<number>;
      }
  );

export type PhysicsBodyKind = 'dynamic' | 'static' | 'kinematic';

export interface PhysicsBodySpec {
  /** `dynamic` (default) is moved by forces, `kinematic` by you, `static` by nobody. */
  kind?: PhysicsBodyKind;
  shape: PhysicsShape | readonly PhysicsShape[];
  position?: PhysicsVector;
  rotation?: PhysicsRotation;
  velocity?: PhysicsVector;
  /** rad/s about each world axis. */
  spin?: PhysicsVector;
  /** kg. Default: volume × `density`. */
  mass?: number;
  /** kg/m³, used when `mass` is left out. Default 500; water is 1000, so a default body floats. */
  density?: number;
  /** 0 is ice. Two bodies touch with the mean of theirs. Default 0.6. */
  friction?: number;
  /** 0 stops dead, 1 bounces back as fast. The higher of two counts. Default 0. */
  restitution?: number;
  /** Speed lost per second, as a rate (default 0.02), and the same for spin (default 0.1). */
  linearDamping?: number;
  angularDamping?: number;
  gravityScale?: number;
  /** The one layer this body is in, 0 to 15. Default 0. */
  layer?: number;
  /** The layers it touches, one bit each ({@link layerMask}). Both bodies must agree. Default all. */
  mask?: number;
  /** Touches nothing, and reports who enters and leaves. A dynamic one falls, or goes along with what it is joined to. */
  sensor?: boolean;
  /**
   * Can't pass through anything, however thin and fast, and nothing through it (on Rapier a bullet in a crowd now and
   * then still does). Costs more while things are fast. It may clip a corner by up to a tenth of its size, or 1 cm. Only
   * the way it goes counts, not how it turns.
   */
  continuous?: boolean;
  /** Set false for a body that must never sleep. */
  canSleep?: boolean;
  /** Report a `hit` when something pushes this body with at least this much in one tick, N·s. */
  hitImpulse?: number;
  /** Set false to sink in water whatever the density. */
  floats?: boolean;
  /** Your own label, kept in snapshots. */
  tag?: string;
}

/** Turns towards or keeps at a speed or a target, never pushing harder than `force` (N, or N·m on a hinge). */
export type PhysicsJointMotor =
  | { speed: number; force: number }
  | { target: number; /** N/m or N·m/rad. */ stiffness: number; /** N·s/m or N·m·s/rad. */ damping: number; force: number };

/**
 * Two bodies held together. Anchors and axes are given in world space, where the bodies are now. `b` may be a static
 * body. Joined bodies pass through each other unless `collide` is set.
 */
export type PhysicsJointSpec = { a: PhysicsBodyId; b: PhysicsBodyId; collide?: boolean } & (
  | { kind: 'fixed'; anchor: PhysicsVector }
  | {
      kind: 'ball';
      anchor: PhysicsVector;
      /** Holds the bodies in the pose they were joined in, like a muscle. */
      hold?: { stiffness: number; damping: number; force: number };
    }
  | {
      kind: 'hinge';
      anchor: PhysicsVector;
      axis: PhysicsVector;
      /** Smallest and largest angle of `b` from where it is now, within ±π. */
      limits?: readonly [number, number];
      motor?: PhysicsJointMotor;
    }
  | {
      kind: 'slider';
      anchor: PhysicsVector;
      axis: PhysicsVector;
      /** Smallest and largest travel of `b` along `axis` from where it is now. */
      limits?: readonly [number, number];
      motor?: PhysicsJointMotor;
    }
  | {
      kind: 'spring';
      anchorA: PhysicsVector;
      anchorB: PhysicsVector;
      /** Default: how far apart the anchors are now. */
      length?: number;
      /** N/m and N·s/m. */
      stiffness: number;
      damping: number;
    }
);

export interface PhysicsJointState {
  /** Angle of a hinge or travel of a slider from where it was made; length of a spring; 0 for the others. */
  position: number;
  /** How fast that changes. */
  speed: number;
}

export interface PhysicsFilter {
  /** Layers to look at (default all). */
  mask?: number;
  exclude?: PhysicsBodyId | readonly PhysicsBodyId[];
  /** Also report sensors (default false). */
  sensors?: boolean;
  /** Return false to look past a body. */
  test?: (body: PhysicsBodyId) => boolean;
}

export interface PhysicsHit {
  body: PhysicsBodyId;
  /** From the origin along the direction, m. */
  distance: number;
  point: Vector3;
  /** Out of the body that was hit. */
  normal: Vector3;
}

export interface PhysicsOverlap {
  body: PhysicsBodyId;
  /** Move the shape this far along `normal` to part them. */
  depth: number;
  normal: Vector3;
  point: Vector3;
}

export interface PhysicsContact {
  a: PhysicsBodyId;
  b: PhysicsBodyId;
  point: Vector3;
  /** From a to b. */
  normal: Vector3;
  /** Negative while they overlap. */
  separation: number;
}

export interface PhysicsSensorEvent {
  sensor: PhysicsBodyId;
  other: PhysicsBodyId;
  tick: number;
}

export interface PhysicsHitEvent {
  a: PhysicsBodyId;
  b: PhysicsBodyId;
  /** How hard they were pushed apart in this tick, N·s. */
  impulse: number;
  point: Vector3;
  /** From a to b. */
  normal: Vector3;
  tick: number;
}

export interface PhysicsEvents {
  /** Something came into a sensor, or left it (by moving, or by being removed). */
  enter: PhysicsSensorEvent;
  exit: PhysicsSensorEvent;
  /** A body with `hitImpulse` was hit that hard. */
  hit: PhysicsHitEvent;
  /**
   * Just before and after each fixed step: move kinematic bodies and apply forces in the first. `tick` counts the steps
   * from 1 and `time` is the simulated time at that moment.
   */
  before: { tick: number; time: number; step: number };
  after: { tick: number; time: number; step: number };
}

/** Water for bodies to float in. Any function will do, such as an ocean's or a `HullWater`. */
export interface PhysicsWater {
  /** Height of the surface at a point, m; −Infinity where there is none. `time` is simulated seconds. */
  heightAt(x: number, z: number, time: number): number;
  /** kg/m³ (default 1000). */
  density?: number;
  /** How much it slows what moves through it (default 1). */
  drag?: number;
  /** Current at a point, m/s. */
  flowAt?(x: number, z: number, time: number, out: { x: number; y: number; z: number }): void;
}

export interface PhysicsCharacterSpec {
  /** Where the feet are. */
  position: PhysicsVector;
  /** Default 0.3 and 1.8 m. */
  radius?: number;
  height?: number;
  /** The steepest ground it can stand on, degrees (default 50). */
  maxSlope?: number;
  /** The highest step it walks up, m (default 0.35). */
  stepHeight?: number;
  /** kg, pressing on what it stands on (default 75). */
  mass?: number;
  /** The hardest it pushes a dynamic body, N (default 400). 0 never moves one. */
  push?: number;
  gravityScale?: number;
  layer?: number;
  mask?: number;
  tag?: string;
}

/** A person-shaped capsule that walks: slopes, steps, moving platforms, pushing. Moved once per fixed step. */
export interface PhysicsCharacter {
  readonly id: PhysicsCharacterId;
  /** Its kinematic body, for filters, sensors and events. */
  readonly body: PhysicsBodyId;
  /** Where the feet are after the last fixed step. */
  readonly position: Vector3;
  /** Its own speed over the ground it stands on, m/s: what it managed, not what was asked. */
  readonly velocity: Vector3;
  readonly grounded: boolean;
  /** What it stands on, or null in the air. */
  readonly ground: PhysicsBodyId | null;
  readonly groundNormal: Vector3;
  /** Walk at this speed over the ground, m/s, until told otherwise. */
  walk(x: number, z: number): void;
  /** Leave the ground at this speed, m/s. Does nothing in the air; returns whether it did. */
  jump(speed: number): boolean;
  teleport(feet: PhysicsVector): void;
  /** Interpolated feet for drawing. */
  pose(out: Vector3): Vector3;
  remove(): void;
}

/** Everything needed to go on from this moment. It can be cloned, posted and stored; see {@link encodePhysicsSnapshot}. */
export interface PhysicsSnapshot {
  readonly format: 1;
  readonly backend: string;
  /** Of the solver. A snapshot of one version of Rapier can't be restored on another. */
  readonly version: string;
  /** Options it was made with. The world it is restored in must have the same. */
  readonly step: number;
  readonly substeps: number;
  readonly tick: number;
  readonly bodies: readonly unknown[];
  readonly joints: readonly unknown[];
  readonly characters: readonly unknown[];
  readonly state: Uint8Array;
}

export interface PhysicsStats {
  bodies: number;
  awake: number;
  joints: number;
  /** Pairs of shapes touching or about to. */
  contacts: number;
  /** Bytes the solver holds for this world; for Rapier, the size of its state. */
  memory: number;
}

export interface PhysicsWorldOptions {
  /** Default 0, −9.81, 0. Change `world.gravity` later as you like: it wakes what sleeps, and snapshots keep it. */
  gravity?: PhysicsVector;
  /** Seconds per fixed step (default 1/60). */
  step?: number;
  /** Solver passes within a step (default 4). More holds taller stacks and heavier loads. */
  substeps?: number;
  /** Fixed steps one `step(dt)` may take before time is dropped (default 5). */
  maxSteps?: number;
  water?: PhysicsWater | null;
}

export interface PhysicsWorld {
  /** `builtin`, `rapier`, or another adapter's name. */
  readonly backend: string;
  /** Seconds per fixed step. */
  readonly fixedStep: number;
  /** Fixed steps taken. */
  readonly tick: number;
  /** Simulated seconds. */
  readonly time: number;
  /** How far the picture is between the last two fixed steps, 0 to 1. */
  readonly alpha: number;
  readonly gravity: Vector3;

  /** Advance by frame time. Runs whole fixed steps and keeps the rest for next time. Returns how many ran. */
  step(dt: number): number;
  /** Run exactly this many fixed steps, for tests, replays and servers. */
  advance(ticks?: number): void;

  addBody(spec: PhysicsBodySpec): PhysicsBodyId;
  /** Also removes its joints, and wakes what it touched. */
  removeBody(body: PhysicsBodyId): void;
  hasBody(body: PhysicsBodyId): boolean;
  /** Every body, oldest slot first; the characters' too. */
  bodies(): PhysicsBodyId[];
  bodyKind(body: PhysicsBodyId): PhysicsBodyKind;
  bodyTag(body: PhysicsBodyId): string | undefined;
  bodyShapes(body: PhysicsBodyId): readonly PhysicsShape[];
  isSensor(body: PhysicsBodyId): boolean;
  mass(body: PhysicsBodyId): number;

  /** Where the body is after the last fixed step. */
  position(body: PhysicsBodyId, out: Vector3): Vector3;
  rotation(body: PhysicsBodyId, out: Quaternion): Quaternion;
  /** Of its centre of mass. */
  velocity(body: PhysicsBodyId, out: Vector3): Vector3;
  spin(body: PhysicsBodyId, out: Vector3): Vector3;
  velocityAt(body: PhysicsBodyId, point: PhysicsVector, out: Vector3): Vector3;
  /** Interpolated for drawing: `world.pose(id, mesh.position, mesh.quaternion)`. */
  pose(body: PhysicsBodyId, position: Vector3, rotation: Quaternion): void;

  /** Put it somewhere at once, without touching what lies between. */
  teleport(body: PhysicsBodyId, position: PhysicsVector, rotation?: PhysicsRotation): void;
  /** Kinematic only: be there at the end of the next fixed step, pushing and carrying on the way. */
  moveTo(body: PhysicsBodyId, position: PhysicsVector, rotation?: PhysicsRotation): void;
  setVelocity(body: PhysicsBodyId, velocity: PhysicsVector): void;
  setSpin(body: PhysicsBodyId, spin: PhysicsVector): void;
  /** N·s, at a world point (default its centre of mass). */
  applyImpulse(body: PhysicsBodyId, impulse: PhysicsVector, point?: PhysicsVector): void;
  /** N for the next fixed step, at a world point (default its centre of mass). */
  applyForce(body: PhysicsBodyId, force: PhysicsVector, point?: PhysicsVector): void;
  /** N·m for the next fixed step. */
  applyTorque(body: PhysicsBodyId, torque: PhysicsVector): void;
  asleep(body: PhysicsBodyId): boolean;
  wake(body: PhysicsBodyId): void;

  addJoint(spec: PhysicsJointSpec): PhysicsJointId;
  removeJoint(joint: PhysicsJointId): void;
  hasJoint(joint: PhysicsJointId): boolean;
  joints(): PhysicsJointId[];
  /** Where a joint holds its two bodies, for drawing: the points differ only as far as the joint gives. */
  jointAnchors(joint: PhysicsJointId, a: Vector3, b: Vector3): void;
  /** Start, change or stop (null) a hinge's or slider's motor. */
  setMotor(joint: PhysicsJointId, motor: PhysicsJointMotor | null): void;
  jointState(joint: PhysicsJointId): PhysicsJointState;

  addCharacter(spec: PhysicsCharacterSpec): PhysicsCharacter;
  characters(): readonly PhysicsCharacter[];

  /** The first thing along a ray, or null. */
  raycast(origin: PhysicsVector, direction: PhysicsVector, distance: number, filter?: PhysicsFilter): PhysicsHit | null;
  /** Every body along a ray, once each, nearest first. */
  raycastAll(origin: PhysicsVector, direction: PhysicsVector, distance: number, filter?: PhysicsFilter): PhysicsHit[];
  /**
   * The first thing a moving box, sphere, capsule or convex shape would touch. Distance 0 if it already touches it and
   * would go deeper; what it is leaving doesn't count.
   */
  castShape(
    shape: PhysicsShape, position: PhysicsVector, rotation: PhysicsRotation | null, direction: PhysicsVector, distance: number, filter?: PhysicsFilter,
  ): PhysicsHit | null;
  /** Everything a box, sphere, capsule or convex shape overlaps, and the way out of each. */
  overlap(shape: PhysicsShape, position: PhysicsVector, rotation?: PhysicsRotation | null, filter?: PhysicsFilter): PhysicsOverlap[];
  /** Who was in a sensor after the last fixed step, without those removed since. For right now use `overlap`. */
  inside(sensor: PhysicsBodyId): PhysicsBodyId[];
  /** Where bodies touch, for tools. */
  contacts(): PhysicsContact[];

  setWater(water: PhysicsWater | null): void;
  /**
   * Called during `step`, in the same order every time. Returns a function that stops listening. Bodies may be added and
   * removed in a listener; an event that was already on its way still comes, so ask `hasBody` first if others remove too.
   */
  on<K extends keyof PhysicsEvents>(event: K, listener: (event: PhysicsEvents[K]) => void): () => void;

  snapshot(): PhysicsSnapshot;
  /**
   * Go back (or on) to a snapshot, of this world or another with the same backend and options. Sends no events. Another
   * `step` or `substeps` is refused. Water is a function, so giving the same one is up to you.
   */
  restore(snapshot: PhysicsSnapshot): void;
  stats(): PhysicsStats;
  /** Let go of everything. From an event it also ends the `step` or `advance` that is under way. */
  dispose(): void;
}

/** The bits for some layers: `mask: layerMask(0, 3)`. */
export function layerMask(...layers: number[]): number {
  let mask = 0;
  for (const l of layers) {
    if (!Number.isInteger(l) || l < 0 || l > 15) throw new RangeError(`Layer ${l} is not 0 to 15`);
    mask |= 1 << l;
  }
  return mask;
}
