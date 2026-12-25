/**
 * What every backend shares: ids, checked specs, fixed stepping and interpolation, kinematic motion, water, sensors,
 * events, characters and snapshots. A backend only moves dynamic bodies, finds contacts and answers queries, so games
 * get the same behaviour around the solver whichever they pick.
 */
import { Quaternion, Vector3 } from 'three';
import { Character, type CharacterRecord } from './character';
import { atan2, mulQ, rotate, spinQ, square, toQ4, toV3, unit, type V3 } from './math';
import { bodyMass, FLOAT_STRIDE, floatPoints, shapeDef, type ShapeDef } from './shapes';
import { StateReader, StateWriter } from './state';
import type {
  PhysicsBodyId, PhysicsBodyKind, PhysicsBodySpec, PhysicsCharacterSpec, PhysicsHitEvent, PhysicsJointId, PhysicsJointMotor, PhysicsJointSpec, PhysicsJointState, PhysicsCharacter, PhysicsContact,
  PhysicsEvents, PhysicsFilter, PhysicsHit, PhysicsOverlap, PhysicsRotation, PhysicsShape, PhysicsSnapshot, PhysicsStats, PhysicsVector, PhysicsWater,
  PhysicsWorld, PhysicsWorldOptions,
} from './types';

/** A checked body: plain data, never changed after it is made. */
export interface BodyDef {
  kind: PhysicsBodyKind;
  shapes: ShapeDef[];
  mass: number;
  friction: number;
  restitution: number;
  linearDamping: number;
  angularDamping: number;
  gravityScale: number;
  layer: number;
  mask: number;
  sensor: boolean;
  continuous: boolean;
  canSleep: boolean;
  hitImpulse: number;
  floats: boolean;
  tag?: string;
}

/** A checked joint. Anchors, axes and the turn from a to b are in the bodies' own frames (origin, not centre of mass). */
export interface JointDef {
  kind: PhysicsJointSpec['kind'];
  a: number;
  b: number;
  collide: boolean;
  anchorA: V3;
  anchorB: V3;
  /** Along the axis in a's frame, and the rotation of b as seen from a when made. */
  axis: V3;
  turn: [number, number, number, number];
  limits: [number, number] | null;
  motor: PhysicsJointMotor | null;
  /** Springs and `hold`. */
  length: number;
  stiffness: number;
  damping: number;
  force: number;
}

/** A motor going slower than this, m/s or rad/s, has arrived. */
const CREEP = 0.002;

export interface MassInfo {
  mass: number;
  volume: number;
  center: V3;
  /** kg·m² about the centre: xx, yy, zz, xy, xz, yz. */
  inertia: number[];
  points: Float64Array;
  /** Furthest any part reaches from the centre of mass, and along each of the body's own axes. */
  reach: number;
  span: V3;
}

export interface HitRecord {
  a: number;
  b: number;
  impulse: number;
  x: number;
  y: number;
  z: number;
  nx: number;
  ny: number;
  nz: number;
}

/** One thing a query found, by slot. */
export interface Found {
  slot: number;
  t: number;
  x: number;
  y: number;
  z: number;
  nx: number;
  ny: number;
  nz: number;
}

const SLOTS = 1048576;
const infos = new WeakMap<BodyDef, MassInfo>();
const finite = (v: number | undefined, fallback: number, what: string, min = -Infinity, max = Infinity): number => {
  const r = v ?? fallback;
  if (!Number.isFinite(r) || r < min || r > max) throw new RangeError(`Invalid ${what}`);
  return r;
};

export function massInfo(def: BodyDef): MassInfo {
  let info = infos.get(def);
  if (info) return info;
  const m = bodyMass(def.shapes), k = m.volume > 0 ? def.mass / m.volume : 0;
  let reach = 0;
  const p: V3 = [0, 0, 0], span: V3 = [0, 0, 0];
  for (const d of def.shapes) {
    const at = (x: number, y: number, z: number, r = 0): void => {
      rotate(d.rotation, 0, x, y, z, p, 0);
      for (let k = 0; k < 3; k++) {
        p[k] += d.offset[k] - m.center[k];
        span[k] = Math.max(span[k], r + Math.abs(p[k]));
      }
      reach = Math.max(reach, r + Math.sqrt(p[0] * p[0] + p[1] * p[1] + p[2] * p[2]));
    };
    if (d.kind === 'sphere') at(0, 0, 0, d.radius);
    else if (d.kind === 'capsule') for (const s of [-1, 1]) at(0, s * (d.height / 2 - d.radius), 0, d.radius);
    else if (d.kind === 'box') for (let i = 0; i < 8; i++) at((i & 1 ? d.size[0] : -d.size[0]) / 2, (i & 2 ? d.size[1] : -d.size[1]) / 2, (i & 4 ? d.size[2] : -d.size[2]) / 2);
    else if (d.kind === 'convex') for (let i = 0; i < d.points.length; i += 3) at(d.points[i], d.points[i + 1], d.points[i + 2]);
  }
  info = {
    mass: def.mass, volume: m.volume, center: m.center, inertia: m.inertia.map((v) => v * k), reach, span,
    points: def.kind === 'dynamic' && def.floats ? floatPoints(def.shapes) : new Float64Array(0),
  };
  infos.set(def, info);
  return info;
}

function grow(a: Float64Array, n: number): Float64Array<ArrayBuffer> {
  const b = new Float64Array(n);
  b.set(a.subarray(0, Math.min(n, a.length)));
  return b;
}

const V = new Float64Array(6);
const P: V3 = [0, 0, 0];

export abstract class PhysicsWorldBase implements PhysicsWorld {
  abstract readonly backend: string;
  /** Of the solver: its snapshots fit no other. */
  protected abstract readonly version: string;
  readonly gravity: Vector3;
  readonly fixedStep: number;
  protected readonly substeps: number;
  private readonly maxSteps: number;
  protected water: PhysicsWater | null;
  tick = 0;
  private left = 0;
  /** Gravity of the last tick: what sleeps must wake when it changes. */
  private pull: V3;

  /** By slot. A free slot has no def. */
  protected readonly defs: (BodyDef | undefined)[] = [];
  protected gens: number[] = [];
  private free: number[] = [];
  /** Position and rotation of each body's own frame after the last tick, and one tick before. */
  protected poses = new Float64Array(7 * 16);
  private before = new Float64Array(7 * 16);
  /** Force and torque (about the centre of mass) for the next tick; `pushed` lists who has any. */
  protected force = new Float64Array(6 * 16);
  protected readonly pushed: number[] = [];
  /** Kinematic bodies: speed they were given, where they must be after this tick, and the speed that takes. */
  private own = new Float64Array(6 * 16);
  protected goal = new Float64Array(7 * 16);
  protected drive = new Float64Array(6 * 16);
  private asked = new Uint8Array(16);

  protected readonly jointDefs: (JointDef | undefined)[] = [];
  private jointGens: number[] = [];
  private jointFree: number[] = [];

  private sensors: number[] = [];
  private within: number[][] = [];
  private people: Character[] = [];
  private nextPerson = 1;
  private readonly listeners: { [K in keyof PhysicsEvents]: Set<(e: PhysicsEvents[K]) => void> } = {
    enter: new Set(), exit: new Set(), hit: new Set(), before: new Set(), after: new Set(),
  };
  private ticking = false;
  private gone = false;
  /** Sensors removed since the last tick, each with a body that was inside. */
  private parted: number[] = [];

  constructor(options: PhysicsWorldOptions = {}) {
    this.pull = toV3(options.gravity ?? [0, -9.81, 0], 'gravity');
    this.gravity = new Vector3(...this.pull);
    this.fixedStep = finite(options.step, 1 / 60, 'step', 1e-4, 0.1);
    this.substeps = finite(options.substeps, 4, 'substeps', 1, 32) | 0;
    this.maxSteps = finite(options.maxSteps, 5, 'maxSteps', 1, 1000) | 0;
    this.water = options.water ?? null;
  }

  // ---- What a backend does ----

  protected abstract attach(slot: number, def: BodyDef, info: MassInfo): void;
  protected abstract detach(slot: number): void;
  /** The pose of `slot` was set by hand. */
  protected abstract placed(slot: number): void;
  /** Speed of the centre of mass, then spin. */
  protected abstract readSpeed(slot: number, out: Float64Array): void;
  protected abstract writeSpeed(slot: number, speed: Float64Array): void;
  /** N·s at the centre of mass and N·m·s about it. */
  protected abstract kick(slot: number, x: number, y: number, z: number, tx: number, ty: number, tz: number): void;
  protected abstract isAsleep(slot: number): boolean;
  protected abstract rouse(slot: number): void;
  protected abstract attachJoint(slot: number, def: JointDef): void;
  protected abstract detachJoint(slot: number): void;
  protected abstract motorChanged(slot: number, def: JointDef): void;
  /** One fixed step: read `force`, `goal` and `drive`, move dynamic bodies and write their `poses`. */
  protected abstract solve(): void;
  protected abstract findRay(o: V3, d: V3, far: number, passes: (slot: number) => boolean): Found | null;
  protected abstract findRays(o: V3, d: V3, far: number, passes: (slot: number) => boolean): Found[];
  protected abstract findCast(shape: ShapeDef, p: V3, q: [number, number, number, number], d: V3, far: number, passes: (slot: number) => boolean): Found | null;
  /** `t` is the depth. One per body. */
  protected abstract findOverlaps(shape: ShapeDef, p: V3, q: [number, number, number, number], passes: (slot: number) => boolean): Found[];
  /** Slots of the dynamic and kinematic bodies in a sensor, in any order. */
  protected abstract inSensor(slot: number, out: number[]): void;
  protected abstract hits(out: HitRecord[]): void;
  protected abstract touching(): (HitRecord & { sep: number })[];
  protected abstract save(out: StateWriter): void;
  /** Bodies, joints and poses have been set; `same(slot)` says whether a body or joint is the one already attached. */
  protected abstract load(from: StateReader, before: { defs: (BodyDef | undefined)[]; joints: (JointDef | undefined)[] }): void;
  protected abstract measure(): { awake: number; contacts: number; memory: number };
  protected abstract close(): void;

  private open(): void {
    if (this.gone) throw new Error('This physics world was disposed');
  }

  // ---- Ids ----

  protected idOf(slot: number): PhysicsBodyId {
    return this.gens[slot] * SLOTS + slot;
  }

  protected slotOf(body: PhysicsBodyId): number {
    const slot = body % SLOTS;
    if (!this.defs[slot] || this.gens[slot] * SLOTS + slot !== body) throw new RangeError(`No body ${body}`);
    return slot;
  }

  private jointSlot(joint: PhysicsJointId): number {
    const slot = joint % SLOTS;
    if (!this.jointDefs[slot] || this.jointGens[slot] * SLOTS + slot !== joint) throw new RangeError(`No joint ${joint}`);
    return slot;
  }

  // ---- Bodies ----

  addBody(spec: PhysicsBodySpec): PhysicsBodyId {
    this.open();
    const kind = spec.kind ?? 'dynamic';
    if (kind !== 'dynamic' && kind !== 'static' && kind !== 'kinematic') throw new RangeError(`Unknown body kind ${kind as string}`);
    const shapes = (Array.isArray(spec.shape) ? (spec.shape as PhysicsShape[]) : [spec.shape as PhysicsShape]).map(shapeDef);
    if (!shapes.length) throw new RangeError('A body needs a shape');
    const hollow = shapes.some((s) => s.kind === 'mesh' || s.kind === 'heightfield');
    if (hollow && kind === 'dynamic') throw new RangeError('A mesh or height field has no inside: use convex shapes for a dynamic body');
    if (hollow && spec.sensor) throw new RangeError('A mesh or height field has no inside: use solid shapes for a sensor');
    const layer = finite(spec.layer, 0, 'layer', 0, 15);
    if (!Number.isInteger(layer)) throw new RangeError('Invalid layer');
    const volume = kind === 'dynamic' ? bodyMass(shapes).volume : 0;
    const def: BodyDef = {
      kind,
      shapes,
      mass: kind === 'dynamic' ? finite(spec.mass, volume * finite(spec.density, 500, 'density', 1e-3), 'mass', 1e-6) : 0,
      friction: finite(spec.friction, 0.6, 'friction', 0),
      restitution: finite(spec.restitution, 0, 'restitution', 0, 1),
      linearDamping: finite(spec.linearDamping, 0.02, 'linear damping', 0),
      angularDamping: finite(spec.angularDamping, 0.1, 'angular damping', 0),
      gravityScale: finite(spec.gravityScale, 1, 'gravity scale'),
      layer,
      mask: finite(spec.mask, 0xffff, 'mask') & 0xffff,
      sensor: spec.sensor ?? false,
      continuous: spec.continuous ?? false,
      canSleep: spec.canSleep ?? true,
      hitImpulse: finite(spec.hitImpulse, 0, 'hit impulse', 0),
      floats: spec.floats ?? true,
      ...(spec.tag === undefined ? {} : { tag: spec.tag }),
    };
    const p = toV3(spec.position ?? [0, 0, 0], 'position'), q = toQ4(spec.rotation);
    const v = toV3(spec.velocity ?? [0, 0, 0], 'velocity'), w = toV3(spec.spin ?? [0, 0, 0], 'spin');
    const slot = this.free.pop() ?? this.defs.length;
    this.gens[slot] = (this.gens[slot] ?? 0) + 1;
    this.room(slot + 1);
    this.defs[slot] = def;
    this.poses.set([...p, ...q], slot * 7);
    this.before.set([...p, ...q], slot * 7);
    this.force.fill(0, slot * 6, slot * 6 + 6);
    this.drive.fill(0, slot * 6, slot * 6 + 6);
    this.own.set([...v, ...w], slot * 6);
    this.asked[slot] = 0;
    this.attach(slot, def, massInfo(def));
    if (kind === 'dynamic') this.writeSpeed(slot, this.own.slice(slot * 6, slot * 6 + 6));
    if (def.sensor) {
      this.sensors.push(slot);
      this.within[slot] = [];
    }
    return this.idOf(slot);
  }

  private room(n: number): void {
    if (n * 7 <= this.poses.length) return;
    const c = Math.max(n, (this.poses.length / 7) * 2);
    this.poses = grow(this.poses, c * 7);
    this.before = grow(this.before, c * 7);
    this.goal = grow(this.goal, c * 7);
    this.force = grow(this.force, c * 6);
    this.own = grow(this.own, c * 6);
    this.drive = grow(this.drive, c * 6);
    const asked = new Uint8Array(c);
    asked.set(this.asked);
    this.asked = asked;
  }

  removeBody(body: PhysicsBodyId): void {
    const slot = this.slotOf(body);
    const person = this.people.find((c) => c.body === body);
    if (person) this.people.splice(this.people.indexOf(person), 1);
    for (let j = 0; j < this.jointDefs.length; j++) {
      const d = this.jointDefs[j];
      if (d && (d.a === slot || d.b === slot)) this.dropJoint(j);
    }
    this.detach(slot);
    if (this.defs[slot]!.sensor) {
      this.sensors.splice(this.sensors.indexOf(slot), 1);
      for (const other of this.within[slot]) this.parted.push(body, other);
      this.within[slot] = [];
    }
    const pushed = this.pushed.indexOf(slot);
    if (pushed >= 0) this.pushed.splice(pushed, 1);
    this.defs[slot] = undefined;
    this.free.push(slot);
  }

  hasBody(body: PhysicsBodyId): boolean {
    const slot = body % SLOTS;
    return !!this.defs[slot] && this.gens[slot] * SLOTS + slot === body;
  }

  bodies(): PhysicsBodyId[] {
    const out: PhysicsBodyId[] = [];
    this.defs.forEach((d, slot) => d && out.push(this.idOf(slot)));
    return out;
  }

  bodyKind(body: PhysicsBodyId): PhysicsBodyKind {
    return this.defs[this.slotOf(body)]!.kind;
  }

  bodyTag(body: PhysicsBodyId): string | undefined {
    return this.defs[this.slotOf(body)]!.tag;
  }

  bodyShapes(body: PhysicsBodyId): readonly PhysicsShape[] {
    return this.defs[this.slotOf(body)]!.shapes;
  }

  isSensor(body: PhysicsBodyId): boolean {
    return this.defs[this.slotOf(body)]!.sensor;
  }

  mass(body: PhysicsBodyId): number {
    return this.defs[this.slotOf(body)]!.mass;
  }

  position(body: PhysicsBodyId, out: Vector3): Vector3 {
    const k = this.slotOf(body) * 7;
    return out.set(this.poses[k], this.poses[k + 1], this.poses[k + 2]);
  }

  rotation(body: PhysicsBodyId, out: Quaternion): Quaternion {
    const k = this.slotOf(body) * 7;
    return out.set(this.poses[k + 3], this.poses[k + 4], this.poses[k + 5], this.poses[k + 6]);
  }

  private speedOf(slot: number, out: Float64Array): Float64Array {
    const kind = this.defs[slot]!.kind;
    if (kind === 'dynamic') this.readSpeed(slot, out);
    else if (kind === 'kinematic') out.set(this.drive.subarray(slot * 6, slot * 6 + 6));
    else out.fill(0);
    return out;
  }

  velocity(body: PhysicsBodyId, out: Vector3): Vector3 {
    this.speedOf(this.slotOf(body), V);
    return out.set(V[0], V[1], V[2]);
  }

  spin(body: PhysicsBodyId, out: Vector3): Vector3 {
    this.speedOf(this.slotOf(body), V);
    return out.set(V[3], V[4], V[5]);
  }

  velocityAt(body: PhysicsBodyId, point: PhysicsVector, out: Vector3): Vector3 {
    const slot = this.slotOf(body), p = toV3(point);
    this.speedOf(slot, V);
    this.centre(slot, P);
    const x = p[0] - P[0], y = p[1] - P[1], z = p[2] - P[2];
    return out.set(V[0] + V[4] * z - V[5] * y, V[1] + V[5] * x - V[3] * z, V[2] + V[3] * y - V[4] * x);
  }

  /** World position of the centre of mass. */
  protected centre(slot: number, out: V3): V3 {
    const c = massInfo(this.defs[slot]!).center, k = slot * 7;
    rotate(this.poses, k + 3, c[0], c[1], c[2], out, 0);
    for (let i = 0; i < 3; i++) out[i] += this.poses[k + i];
    return out;
  }

  pose(body: PhysicsBodyId, position: Vector3, rotation: Quaternion): void {
    const k = this.slotOf(body) * 7, a = this.alpha, p = this.before, c = this.poses;
    position.set(p[k] + (c[k] - p[k]) * a, p[k + 1] + (c[k + 1] - p[k + 1]) * a, p[k + 2] + (c[k + 2] - p[k + 2]) * a);
    // Straight between two close rotations and then made unit length: no trigonometry for hundreds of bodies.
    const dot = p[k + 3] * c[k + 3] + p[k + 4] * c[k + 4] + p[k + 5] * c[k + 5] + p[k + 6] * c[k + 6], s = dot < 0 ? -a : a;
    rotation
      .set(p[k + 3] * (1 - a) + c[k + 3] * s, p[k + 4] * (1 - a) + c[k + 4] * s, p[k + 5] * (1 - a) + c[k + 5] * s, p[k + 6] * (1 - a) + c[k + 6] * s)
      .normalize();
  }

  teleport(body: PhysicsBodyId, position: PhysicsVector, rotation?: PhysicsRotation): void {
    const slot = this.slotOf(body), k = slot * 7, p = toV3(position, 'position');
    this.poses.set(p, k);
    if (rotation) this.poses.set(toQ4(rotation), k + 3);
    this.before.set(this.poses.subarray(k, k + 7), k);
    this.asked[slot] = 0;
    this.placed(slot);
  }

  moveTo(body: PhysicsBodyId, position: PhysicsVector, rotation?: PhysicsRotation): void {
    const slot = this.slotOf(body), k = slot * 7;
    if (this.defs[slot]!.kind !== 'kinematic') throw new RangeError('Only a kinematic body can be moved to a place; use teleport or a velocity');
    this.goal.set(toV3(position, 'position'), k);
    this.goal.set(rotation ? toQ4(rotation) : this.poses.subarray(k + 3, k + 7), k + 3);
    this.asked[slot] = 1;
  }

  private setSpeed(body: PhysicsBodyId, value: V3, at: 0 | 3): void {
    const slot = this.slotOf(body), kind = this.defs[slot]!.kind;
    if (kind === 'static') throw new RangeError('A static body has no velocity');
    if (kind === 'kinematic') {
      this.own.set(value, slot * 6 + at);
      return;
    }
    const v = new Float64Array(6);
    this.readSpeed(slot, v);
    v.set(value, at);
    this.writeSpeed(slot, v);
    this.rouse(slot);
  }

  setVelocity(body: PhysicsBodyId, velocity: PhysicsVector): void {
    this.setSpeed(body, toV3(velocity, 'velocity'), 0);
  }

  setSpin(body: PhysicsBodyId, spin: PhysicsVector): void {
    this.setSpeed(body, toV3(spin, 'spin'), 3);
  }

  applyImpulse(body: PhysicsBodyId, impulse: PhysicsVector, point?: PhysicsVector): void {
    const slot = this.slotOf(body), j = toV3(impulse, 'impulse');
    if (this.defs[slot]!.kind !== 'dynamic') return;
    const t = this.lever(slot, j, point);
    this.rouse(slot);
    this.kick(slot, j[0], j[1], j[2], t[0], t[1], t[2]);
  }

  private lever(slot: number, f: V3, point?: PhysicsVector): V3 {
    if (!point) return [0, 0, 0];
    const p = toV3(point, 'point');
    this.centre(slot, P);
    const x = p[0] - P[0], y = p[1] - P[1], z = p[2] - P[2];
    return [y * f[2] - z * f[1], z * f[0] - x * f[2], x * f[1] - y * f[0]];
  }

  applyForce(body: PhysicsBodyId, force: PhysicsVector, point?: PhysicsVector): void {
    const slot = this.slotOf(body), f = toV3(force, 'force');
    if (this.defs[slot]!.kind !== 'dynamic') return;
    const t = this.lever(slot, f, point);
    this.rouse(slot);
    this.addForce(slot, f[0], f[1], f[2], t[0], t[1], t[2]);
  }

  applyTorque(body: PhysicsBodyId, torque: PhysicsVector): void {
    const slot = this.slotOf(body), t = toV3(torque, 'torque');
    if (this.defs[slot]!.kind !== 'dynamic') return;
    this.rouse(slot);
    this.addForce(slot, 0, 0, 0, t[0], t[1], t[2]);
  }

  private addForce(slot: number, x: number, y: number, z: number, tx: number, ty: number, tz: number): void {
    const f = this.force, k = slot * 6;
    if (!this.pushed.includes(slot)) this.pushed.push(slot);
    f[k] += x;
    f[k + 1] += y;
    f[k + 2] += z;
    f[k + 3] += tx;
    f[k + 4] += ty;
    f[k + 5] += tz;
  }

  asleep(body: PhysicsBodyId): boolean {
    const slot = this.slotOf(body);
    return this.defs[slot]!.kind === 'dynamic' && this.isAsleep(slot);
  }

  wake(body: PhysicsBodyId): void {
    const slot = this.slotOf(body);
    if (this.defs[slot]!.kind === 'dynamic') this.rouse(slot);
  }

  // ---- Joints ----

  addJoint(spec: PhysicsJointSpec): PhysicsJointId {
    const a = this.slotOf(spec.a), b = this.slotOf(spec.b);
    if (a === b) throw new RangeError('A joint needs two bodies');
    if (this.defs[a]!.kind !== 'dynamic' && this.defs[b]!.kind !== 'dynamic') throw new RangeError('A joint needs at least one dynamic body');
    const local = (slot: number, v: V3, point: boolean): V3 => {
      const k = slot * 7, out: V3 = [0, 0, 0], s = point ? 1 : 0, q = this.poses;
      rotate([-q[k + 3], -q[k + 4], -q[k + 5], q[k + 6]], 0, v[0] - s * q[k], v[1] - s * q[k + 1], v[2] - s * q[k + 2], out, 0);
      return out;
    };
    const [pa, pb] = (spec.kind === 'spring' ? [spec.anchorA, spec.anchorB] : [spec.anchor, spec.anchor]).map((p) => toV3(p, 'anchor'));
    const qa = this.poses.subarray(a * 7 + 3, a * 7 + 7), qb = this.poses.subarray(b * 7 + 3, b * 7 + 7);
    const turns = spec.kind === 'hinge' || spec.kind === 'slider';
    let limits: [number, number] | null = null;
    if (turns && spec.limits) {
      limits = [finite(spec.limits[0], 0, 'joint limit'), finite(spec.limits[1], 0, 'joint limit')];
      if (limits[0] > limits[1] || (spec.kind === 'hinge' && (limits[0] < -Math.PI || limits[1] > Math.PI))) throw new RangeError('Invalid joint limits');
    }
    const hold = spec.kind === 'ball' ? spec.hold : spec.kind === 'spring' ? { ...spec, force: Infinity } : undefined;
    const def: JointDef = {
      kind: spec.kind, a, b, collide: spec.collide ?? false, limits,
      anchorA: local(a, pa, true),
      anchorB: local(b, pb, true),
      axis: turns ? local(a, unit(toV3(spec.axis, 'axis'), 'A joint axis'), false) : [1, 0, 0],
      turn: mulQ([-qa[0], -qa[1], -qa[2], qa[3]], [qb[0], qb[1], qb[2], qb[3]]),
      motor: turns ? checkMotor(spec.motor ?? null) : null,
      length: spec.kind === 'spring' ? finite(spec.length, Math.sqrt(square(pa[0] - pb[0]) + square(pa[1] - pb[1]) + square(pa[2] - pb[2])), 'spring length', 0) : 0,
      stiffness: finite(hold?.stiffness, 0, 'stiffness', 0),
      damping: finite(hold?.damping, 0, 'damping', 0),
      force: hold ? (hold.force === Infinity ? Number.MAX_VALUE : finite(hold.force, 0, 'force', 0)) : 0,
    };
    const slot = this.jointFree.pop() ?? this.jointDefs.length;
    this.jointGens[slot] = (this.jointGens[slot] ?? 0) + 1;
    this.jointDefs[slot] = def;
    this.attachJoint(slot, def);
    for (const s of [a, b]) if (this.defs[s]!.kind === 'dynamic') this.rouse(s);
    return this.jointGens[slot] * SLOTS + slot;
  }

  private dropJoint(slot: number): void {
    const d = this.jointDefs[slot]!;
    for (const s of [d.a, d.b]) if (this.defs[s]!.kind === 'dynamic') this.rouse(s);
    this.detachJoint(slot);
    this.jointDefs[slot] = undefined;
    this.jointFree.push(slot);
  }

  removeJoint(joint: PhysicsJointId): void {
    this.dropJoint(this.jointSlot(joint));
  }

  hasJoint(joint: PhysicsJointId): boolean {
    const slot = joint % SLOTS;
    return !!this.jointDefs[slot] && this.jointGens[slot] * SLOTS + slot === joint;
  }

  joints(): PhysicsJointId[] {
    return this.jointDefs.flatMap((d, slot) => (d ? [this.jointGens[slot] * SLOTS + slot] : []));
  }

  jointAnchors(joint: PhysicsJointId, a: Vector3, b: Vector3): void {
    const d = this.jointDefs[this.jointSlot(joint)]!, q = new Quaternion(), p = new Vector3();
    this.pose(this.idOf(d.a), p, q);
    a.set(...d.anchorA).applyQuaternion(q).add(p);
    this.pose(this.idOf(d.b), p, q);
    b.set(...d.anchorB).applyQuaternion(q).add(p);
  }

  setMotor(joint: PhysicsJointId, motor: PhysicsJointMotor | null): void {
    const slot = this.jointSlot(joint), old = this.jointDefs[slot]!;
    if (old.kind !== 'hinge' && old.kind !== 'slider') throw new RangeError('Only hinges and sliders have motors');
    const def = (this.jointDefs[slot] = { ...old, motor: checkMotor(motor) });
    this.motorChanged(slot, def);
    for (const s of [def.a, def.b]) if (this.defs[s]!.kind === 'dynamic') this.rouse(s);
  }

  jointState(joint: PhysicsJointId): PhysicsJointState {
    return this.stateOf(this.jointDefs[this.jointSlot(joint)]!);
  }

  private stateOf(d: JointDef): PhysicsJointState {
    const ka = d.a * 7, kb = d.b * 7, q = this.poses;
    if (d.kind === 'fixed' || d.kind === 'ball') return { position: 0, speed: 0 };
    const pa: V3 = [0, 0, 0], pb: V3 = [0, 0, 0], u: V3 = [0, 0, 0], va = new Vector3(), vb = new Vector3();
    rotate(q, ka + 3, d.anchorA[0], d.anchorA[1], d.anchorA[2], pa, 0);
    rotate(q, kb + 3, d.anchorB[0], d.anchorB[1], d.anchorB[2], pb, 0);
    rotate(q, ka + 3, d.axis[0], d.axis[1], d.axis[2], u, 0);
    for (let k = 0; k < 3; k++) {
      pa[k] += q[ka + k];
      pb[k] += q[kb + k];
    }
    if (d.kind === 'hinge') {
      this.spin(this.idOf(d.a), va);
      this.spin(this.idOf(d.b), vb);
      return { position: hingeAngle(d, q, ka + 3, q, kb + 3), speed: (vb.x - va.x) * u[0] + (vb.y - va.y) * u[1] + (vb.z - va.z) * u[2] };
    }
    const x = pb[0] - pa[0], y = pb[1] - pa[1], z = pb[2] - pa[2];
    this.velocityAt(this.idOf(d.b), pb, vb);
    if (d.kind === 'slider') {
      this.velocityAt(this.idOf(d.a), pb, va);
      vb.sub(va);
      return { position: x * u[0] + y * u[1] + z * u[2], speed: vb.x * u[0] + vb.y * u[1] + vb.z * u[2] };
    }
    this.velocityAt(this.idOf(d.a), pa, va);
    vb.sub(va);
    const l = Math.sqrt(x * x + y * y + z * z);
    return { position: l, speed: l > 1e-9 ? (vb.x * x + vb.y * y + vb.z * z) / l : 0 };
  }

  // ---- Queries ----

  private passer(f: PhysicsFilter | undefined): (slot: number) => boolean {
    this.open();
    const mask = f?.mask ?? 0xffff, sensors = f?.sensors ?? false, test = f?.test, ex = f?.exclude;
    const out = ex === undefined ? [] : typeof ex === 'number' ? [ex] : ex;
    return (slot) => {
      const d = this.defs[slot]!;
      if (!(mask & (1 << d.layer)) || (d.sensor && !sensors)) return false;
      const id = this.idOf(slot);
      return !out.includes(id) && (!test || test(id));
    };
  }

  private hit(f: Found): PhysicsHit {
    return { body: this.idOf(f.slot), distance: f.t, point: new Vector3(f.x, f.y, f.z), normal: new Vector3(f.nx, f.ny, f.nz) };
  }

  raycast(origin: PhysicsVector, direction: PhysicsVector, distance: number, filter?: PhysicsFilter): PhysicsHit | null {
    const f = this.findRay(toV3(origin, 'origin'), unit(toV3(direction, 'direction')), finite(distance, 0, 'distance', 0), this.passer(filter));
    return f && this.hit(f);
  }

  raycastAll(origin: PhysicsVector, direction: PhysicsVector, distance: number, filter?: PhysicsFilter): PhysicsHit[] {
    const found = this.findRays(toV3(origin, 'origin'), unit(toV3(direction, 'direction')), finite(distance, 0, 'distance', 0), this.passer(filter));
    const nearest = new Map<number, Found>();
    for (const f of found) {
      const old = nearest.get(f.slot);
      if (!old || f.t < old.t) nearest.set(f.slot, f);
    }
    return [...nearest.values()].sort((a, b) => a.t - b.t || a.slot - b.slot).map((f) => this.hit(f));
  }

  castShape(shape: PhysicsShape, position: PhysicsVector, rotation: PhysicsRotation | null, direction: PhysicsVector, distance: number, filter?: PhysicsFilter): PhysicsHit | null {
    return this.castDef(solidQuery(shape), toV3(position, 'position'), toQ4(rotation), unit(toV3(direction, 'direction')), finite(distance, 0, 'distance', 0), filter);
  }

  /** {@link castShape} with everything checked already. */
  castDef(shape: ShapeDef, p: V3, q: [number, number, number, number], d: V3, far: number, filter?: PhysicsFilter): PhysicsHit | null {
    const f = this.findCast(shape, p, q, d, far, this.passer(filter));
    return f && this.hit(f);
  }

  overlap(shape: PhysicsShape, position: PhysicsVector, rotation?: PhysicsRotation | null, filter?: PhysicsFilter): PhysicsOverlap[] {
    return this.overlapDef(solidQuery(shape), toV3(position, 'position'), toQ4(rotation), filter);
  }

  overlapDef(shape: ShapeDef, p: V3, q: [number, number, number, number], filter?: PhysicsFilter): PhysicsOverlap[] {
    return this.findOverlaps(shape, p, q, this.passer(filter))
      .sort((a, b) => a.slot - b.slot)
      .map((f) => ({ body: this.idOf(f.slot), depth: f.t, point: new Vector3(f.x, f.y, f.z), normal: new Vector3(f.nx, f.ny, f.nz) }));
  }

  inside(sensor: PhysicsBodyId): PhysicsBodyId[] {
    const slot = this.slotOf(sensor);
    if (!this.defs[slot]!.sensor) throw new RangeError('This body is not a sensor');
    return this.within[slot].filter((id) => this.hasBody(id));
  }

  contacts(): PhysicsContact[] {
    return this.touching().map((c) => ({
      a: this.idOf(c.a), b: this.idOf(c.b), point: new Vector3(c.x, c.y, c.z), normal: new Vector3(c.nx, c.ny, c.nz), separation: c.sep,
    }));
  }

  // ---- Characters ----

  addCharacter(spec: PhysicsCharacterSpec): PhysicsCharacter {
    const c = new Character(this, this.nextPerson++, spec);
    this.people.push(c);
    return c;
  }

  characters(): readonly PhysicsCharacter[] {
    return this.people;
  }

  /** Where a body's point will be after this tick if it goes on as it does now. */
  carried(body: PhysicsBodyId, x: number, y: number, z: number, out: Vector3): Vector3 {
    const slot = this.slotOf(body), k = slot * 7, d = this.defs[slot]!;
    if (d.kind === 'static') return out.set(x, y, z);
    if (d.kind === 'dynamic') {
      this.velocityAt(body, [x, y, z], out);
      return out.set(x + out.x * this.fixedStep, y + out.y * this.fixedStep, z + out.z * this.fixedStep);
    }
    const p: V3 = [0, 0, 0], q = this.poses, g = this.goal;
    rotate([-q[k + 3], -q[k + 4], -q[k + 5], q[k + 6]], 0, x - q[k], y - q[k + 1], z - q[k + 2], p, 0);
    rotate(g, k + 3, p[0], p[1], p[2], p, 0);
    return out.set(p[0] + g[k], p[1] + g[k + 1], p[2] + g[k + 2]);
  }

  // ---- Time ----

  get time(): number {
    return this.tick * this.fixedStep;
  }

  get alpha(): number {
    return Math.min(1, this.left / this.fixedStep);
  }

  step(dt: number): number {
    this.open();
    if (!Number.isFinite(dt) || dt < 0) throw new RangeError('Invalid time step');
    if (this.ticking) throw new Error('A physics world can’t be stepped from its own events');
    this.left += dt;
    let n = 0;
    while (!this.gone && this.left >= this.fixedStep * (1 - 1e-9) && n < this.maxSteps) {
      this.left = Math.max(0, this.left - this.fixedStep);
      this.advance();
      n++;
    }
    // A stall is dropped, not caught up.
    if (this.left >= this.fixedStep) this.left %= this.fixedStep;
    return n;
  }

  advance(ticks = 1): void {
    this.open();
    if (!Number.isInteger(ticks) || ticks < 0) throw new RangeError('Invalid number of ticks');
    if (this.ticking) throw new Error('A physics world can’t be stepped from its own events');
    this.ticking = true;
    try {
      // An event may dispose of the world: the next level, for one.
      for (let i = 0; i < ticks && !this.gone; i++) this.one();
    } finally {
      this.ticking = false;
    }
  }

  private one(): void {
    const about = { tick: this.tick + 1, time: this.time, step: this.fixedStep };
    for (const f of this.listeners.before) f(about);
    if (this.gone) return;
    this.gravitate();
    this.before.set(this.poses);
    this.kinematics();
    for (const c of [...this.people].sort((a, b) => a.id - b.id)) c.update(this.fixedStep);
    this.float();
    this.motors();
    this.solve();
    for (const slot of this.pushed) this.force.fill(0, slot * 6, slot * 6 + 6);
    this.pushed.length = 0;
    for (let s = 0; s < this.defs.length; s++) {
      if (this.defs[s]?.kind !== 'kinematic') continue;
      this.poses.set(this.goal.subarray(s * 7, s * 7 + 7), s * 7);
      this.asked[s] = 0;
    }
    this.tick++;
    this.report();
    for (const c of this.people) c.settle();
    for (const f of this.listeners.after) f({ tick: this.tick, time: this.time, step: this.fixedStep });
  }

  private gravitate(): void {
    const g = toV3(this.gravity, 'gravity'), old = this.pull;
    if (g[0] === old[0] && g[1] === old[1] && g[2] === old[2]) return;
    this.pull = g;
    this.rouseAll();
  }

  private rouseAll(): void {
    for (let s = 0; s < this.defs.length; s++) if (this.defs[s]?.kind === 'dynamic') this.rouse(s);
  }

  /** A motor that is still turning something keeps it awake, however slowly it goes. */
  private motors(): void {
    for (const d of this.jointDefs) {
      if (!d || (d.kind !== 'hinge' && d.kind !== 'slider') || !d.motor) continue;
      const awake = [d.a, d.b].filter((s) => this.defs[s]!.kind === 'dynamic' && !this.isAsleep(s));
      if (awake.length && Math.abs(this.stateOf(d).speed) > CREEP) for (const s of awake) this.rouse(s);
    }
  }

  private kinematics(): void {
    for (let s = 0; s < this.defs.length; s++) if (this.defs[s]?.kind === 'kinematic') this.plan(s);
  }

  /** Work out `goal` and `drive` of a kinematic body from what was asked of it. */
  private plan(s: number): void {
    const k = s * 7, v = s * 6, { poses, goal, drive, own } = this, h = this.fixedStep, c = massInfo(this.defs[s]!).center;
    const now: V3 = this.centre(s, [0, 0, 0]), then: V3 = [0, 0, 0];
    if (!this.asked[s]) {
      for (let i = 3; i < 7; i++) goal[k + i] = poses[k + i];
      if (own[v + 3] || own[v + 4] || own[v + 5]) spinQ(goal, k + 3, own[v + 3], own[v + 4], own[v + 5], h);
      rotate(goal, k + 3, c[0], c[1], c[2], then, 0);
      for (let i = 0; i < 3; i++) goal[k + i] = own[v + i] || own[v + 3] || own[v + 4] || own[v + 5] ? now[i] + own[v + i] * h - then[i] : poses[k + i];
      for (let i = 0; i < 6; i++) drive[v + i] = own[v + i];
      return;
    }
    rotate(goal, k + 3, c[0], c[1], c[2], then, 0);
    for (let i = 0; i < 3; i++) drive[v + i] = (goal[k + i] + then[i] - now[i]) / h;
    const d = mulQ([goal[k + 3], goal[k + 4], goal[k + 5], goal[k + 6]], [-poses[k + 3], -poses[k + 4], -poses[k + 5], poses[k + 6]]);
    const s2 = (d[3] < 0 ? -2 : 2) / h;
    for (let i = 0; i < 3; i++) drive[v + 3 + i] = d[i] * s2;
  }

  /** Would this body touch something on a layer? */
  touches(body: PhysicsBodyId, layer: number): boolean {
    return (this.defs[this.slotOf(body)]!.mask & (1 << layer)) !== 0;
  }

  /** Height of its centre of mass. */
  middle(body: PhysicsBodyId): number {
    return this.centre(this.slotOf(body), P)[1];
  }

  /** Characters set their own body's move after the others are planned. */
  driveTo(body: PhysicsBodyId, x: number, y: number, z: number): void {
    this.moveTo(body, [x, y, z]);
    this.plan(this.slotOf(body));
  }

  // ---- Water ----

  setWater(water: PhysicsWater | null): void {
    this.water = water;
    this.rouseAll();
  }

  private float(): void {
    const w = this.water;
    if (!w) return;
    const rho = w.density ?? 1000, drag = w.drag ?? 1, t = this.time, h = this.fixedStep, g = this.gravity, flow = { x: 0, y: 0, z: 0 };
    const c: V3 = [0, 0, 0], p: V3 = [0, 0, 0], e: V3 = [0, 0, 0], q = this.poses;
    for (let s = 0; s < this.defs.length; s++) {
      const def = this.defs[s];
      if (!def || def.kind !== 'dynamic' || !def.floats || def.sensor) continue;
      const info = massInfo(def), pts = info.points;
      this.centre(s, c);
      if (!pts.length || c[1] - info.reach > w.heightAt(c[0], c[2], t) + info.reach + 1) continue;
      this.readSpeed(s, V);
      const k = s * 7;
      let wet = 0, fx = 0, fy = 0, fz = 0, tx = 0, ty = 0, tz = 0;
      for (let i = 0; i < pts.length; i += FLOAT_STRIDE) {
        rotate(q, k + 3, pts[i], pts[i + 1], pts[i + 2], p, 0);
        const x = p[0] + q[k], y = p[1] + q[k + 1], z = p[2] + q[k + 2];
        let tall = 0;
        for (let a = 0; a < 9; a += 3) {
          rotate(q, k + 3, pts[i + 4 + a], pts[i + 5 + a], pts[i + 6 + a], e, 0);
          tall += e[1] < 0 ? -e[1] : e[1];
        }
        const deep = (w.heightAt(x, z, t) - y) / tall + 0.5;
        if (!(deep > 0)) continue;
        const v = pts[i + 3] * (deep < 1 ? deep : 1);
        wet += v;
        const rx = x - c[0], ry = y - c[1], rz = z - c[2];
        let ux = V[0] + V[4] * rz - V[5] * ry, uy = V[1] + V[5] * rx - V[3] * rz, uz = V[2] + V[3] * ry - V[4] * rx;
        if (w.flowAt) {
          flow.x = flow.y = flow.z = 0;
          w.flowAt(x, z, t, flow);
          ux -= flow.x;
          uy -= flow.y;
          uz -= flow.z;
        }
        // Drag grows with speed, and is divided so that it can slow the piece but never turn it round.
        const share = (info.mass * pts[i + 3]) / info.volume;
        let b = rho * v * drag * (0.6 + 1.2 * Math.sqrt(ux * ux + uy * uy + uz * uz));
        b /= 1 + (b * h) / share;
        const jx = -rho * v * g.x - b * ux, jy = -rho * v * g.y - b * uy, jz = -rho * v * g.z - b * uz;
        fx += jx;
        fy += jy;
        fz += jz;
        tx += ry * jz - rz * jy;
        ty += rz * jx - rx * jz;
        tz += rx * jy - ry * jx;
      }
      if (!wet) continue;
      const part = wet / info.volume, sinks = info.volume * rho < info.mass;
      // What floats stays awake with the water; what lies on the bottom may sleep.
      if (!sinks) this.rouse(s);
      else if (this.isAsleep(s)) continue;
      const turn = 0.4 * info.mass * info.reach * info.reach * part * drag * 0.8;
      this.addForce(s, fx, fy, fz, tx - V[3] * turn, ty - V[4] * turn, tz - V[5] * turn);
    }
  }

  // ---- Events ----

  on<K extends keyof PhysicsEvents>(event: K, listener: (event: PhysicsEvents[K]) => void): () => void {
    const set = this.listeners[event] as Set<(e: PhysicsEvents[K]) => void>;
    if (!set) throw new RangeError(`Unknown physics event ${event}`);
    set.add(listener);
    return () => void set.delete(listener);
  }

  private report(): void {
    const tick = this.tick, enter: PhysicsEvents['enter'][] = [], exit: PhysicsEvents['exit'][] = [], slots: number[] = [];
    for (let i = 0; i < this.parted.length; i += 2) exit.push({ sensor: this.parted[i], other: this.parted[i + 1], tick });
    this.parted.length = 0;
    this.sensors.sort((a, b) => a - b);
    for (const s of this.sensors) {
      slots.length = 0;
      this.inSensor(s, slots);
      const now = [...new Set(slots)].map((o) => this.idOf(o)).sort((a, b) => a - b), old = this.within[s], sensor = this.idOf(s);
      for (const other of old) if (!now.includes(other)) exit.push({ sensor, other, tick });
      for (const other of now) if (!old.includes(other)) enter.push({ sensor, other, tick });
      this.within[s] = now;
    }
    const hits: HitRecord[] = [];
    if (this.listeners.hit.size) this.hits(hits);
    hits.sort((p, q) => p.a - q.a || p.b - q.b);
    const struck: PhysicsHitEvent[] = hits.map((c) => ({
      a: this.idOf(c.a), b: this.idOf(c.b), impulse: c.impulse, tick, point: new Vector3(c.x, c.y, c.z), normal: new Vector3(c.nx, c.ny, c.nz),
    }));
    for (const e of exit) for (const f of this.listeners.exit) f(e);
    for (const e of enter) for (const f of this.listeners.enter) f(e);
    for (const e of struck) for (const f of this.listeners.hit) f(e);
  }

  // ---- Snapshots ----

  snapshot(): PhysicsSnapshot {
    this.open();
    const n = this.defs.length, w = new StateWriter();
    w.list([this.left, this.nextPerson, n, this.jointDefs.length, ...this.gravity.toArray(), ...this.pull]).list(this.gens).list(this.free).list(this.jointGens).list(this.jointFree);
    w.put(this.poses, n * 7).put(this.before, n * 7).put(this.own, n * 6).put(this.drive, n * 6).put(this.goal, n * 7).put(this.asked, n);
    w.put(this.force, n * 6).list(this.pushed).list(this.parted).list(this.sensors);
    for (const s of this.sensors) w.list(this.within[s]);
    this.save(w);
    return {
      format: 1, backend: this.backend, version: this.version, step: this.fixedStep, substeps: this.substeps, tick: this.tick, state: w.finish(),
      // Free slots are null: they must come back in the same places.
      bodies: Array.from(this.defs, (d) => d ?? null),
      joints: Array.from(this.jointDefs, (d) => d ?? null),
      characters: this.people.map((c) => c.record()),
    };
  }

  restore(snapshot: PhysicsSnapshot): void {
    if (snapshot.format !== 1) throw new RangeError('Not a physics snapshot this version can read');
    if (snapshot.backend !== this.backend) throw new RangeError(`This snapshot is from the ${snapshot.backend} backend, not ${this.backend}`);
    if (snapshot.version !== this.version) throw new RangeError(`This snapshot is from version ${snapshot.version} of the ${this.backend} backend, not ${this.version}`);
    if (snapshot.step !== this.fixedStep || snapshot.substeps !== this.substeps) throw new RangeError(`This snapshot was made with steps of ${snapshot.step} s in ${snapshot.substeps} parts, not ${this.fixedStep} s in ${this.substeps}`);
    this.open();
    if (this.ticking) throw new Error('A physics world can’t be restored from its own events');
    const r = new StateReader(snapshot.state), before = { defs: this.defs.slice(), joints: this.jointDefs.slice() };
    const [left, person, n, joints, gx, gy, gz, ...pull] = r.list();
    if (n !== snapshot.bodies.length || joints !== snapshot.joints.length) throw new RangeError('This physics snapshot is damaged');
    this.left = left;
    this.gravity.set(gx, gy, gz);
    this.pull = pull as V3;
    this.nextPerson = person;
    this.tick = snapshot.tick;
    this.gens = r.list();
    this.free = r.list();
    this.jointGens = r.list();
    this.jointFree = r.list();
    this.defs.length = this.jointDefs.length = 0;
    for (const d of snapshot.bodies) this.defs.push((d as BodyDef | null) ?? undefined);
    for (const d of snapshot.joints) this.jointDefs.push((d as JointDef | null) ?? undefined);
    this.room(n);
    this.poses.set(r.floats());
    this.before.set(r.floats());
    this.own.set(r.floats());
    this.drive.set(r.floats());
    this.goal.set(r.floats());
    this.asked.set(r.bytesOf());
    this.force.fill(0);
    this.force.set(r.floats());
    this.pushed.splice(0, this.pushed.length, ...r.list());
    this.parted = r.list();
    this.sensors = r.list();
    this.within = [];
    for (const s of this.sensors) this.within[s] = r.list();
    this.load(r, before);
    // Characters a game holds stay the same objects.
    const people = new Map(this.people.map((c) => [c.id, c]));
    this.people = (snapshot.characters as CharacterRecord[]).map((rec) => {
      const c = people.get(rec.id);
      return c?.is(rec) ? c.restore(rec) : Character.from(this, rec);
    });
  }

  stats(): PhysicsStats {
    this.open();
    const m = this.measure();
    const own = [this.poses, this.before, this.force, this.own, this.goal, this.drive].reduce((s, a) => s + a.byteLength, 0);
    return { bodies: this.defs.filter(Boolean).length, joints: this.jointDefs.filter(Boolean).length, awake: m.awake, contacts: m.contacts, memory: m.memory + own };
  }

  dispose(): void {
    if (this.gone) return;
    this.gone = true;
    this.close();
    for (const set of Object.values(this.listeners)) set.clear();
    this.people.length = 0;
    this.defs.length = this.jointDefs.length = this.sensors.length = this.pushed.length = 0;
  }
}

function checkMotor(m: PhysicsJointMotor | null): PhysicsJointMotor | null {
  if (!m) return null;
  finite(m.force, 0, 'motor force', 0);
  if ('speed' in m) finite(m.speed, 0, 'motor speed');
  else {
    finite(m.target, 0, 'motor target');
    finite(m.stiffness, 0, 'motor stiffness', 0);
    finite(m.damping, 0, 'motor damping', 0);
  }
  return { ...m };
}

function solidQuery(shape: PhysicsShape): ShapeDef {
  const d = shapeDef(shape);
  if (d.kind === 'mesh' || d.kind === 'heightfield') throw new RangeError('Cast and overlap with a solid shape, not a mesh or height field');
  return d;
}

/** The angle of b about the hinge's axis since it was made, −π to π. */
export function hingeAngle(d: JointDef, qa: ArrayLike<number>, i: number, qb: ArrayLike<number>, j: number): number {
  const r = mulQ(mulQ([-qa[i], -qa[i + 1], -qa[i + 2], qa[i + 3]], [qb[j], qb[j + 1], qb[j + 2], qb[j + 3]]), [-d.turn[0], -d.turn[1], -d.turn[2], d.turn[3]]);
  const s = r[0] * d.axis[0] + r[1] * d.axis[1] + r[2] * d.axis[2];
  return r[3] < 0 ? 2 * atan2(-s, -r[3]) : 2 * atan2(s, r[3]);
}
