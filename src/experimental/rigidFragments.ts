import { Quaternion, Vector3 } from 'three';
import type { Triple } from './scene';

export interface RigidFragmentSpec {
  position: Triple;
  size: Triple;
  mass?: number;
  velocity?: Triple;
  spin?: Triple;
}

/** Live simulation state. Read it for rendering, use impulse() for changes. */
export interface RigidFragment {
  readonly position: Vector3;
  readonly rotation: Quaternion;
  readonly velocity: Vector3;
  readonly spin: Vector3;
  readonly asleep: boolean;
}

const H = 1 / 120;
const UP = new Vector3(0, 1, 0);
const SKIN = 0.0005;
const REST_TICKS = 40;

function check(v: Triple, bound: number) {
  if (v.length !== 3 || ![v[0], v[1], v[2]].every((n) => Number.isFinite(n) && Math.abs(n) <= bound))
    throw RangeError('Invalid rigid fragment vector');
}

class Box implements RigidFragment {
  readonly position = new Vector3();
  readonly velocity = new Vector3();
  readonly spin = new Vector3();
  readonly rotation = new Quaternion();
  readonly axes = [new Vector3(1, 0, 0), new Vector3(0, 1, 0), new Vector3(0, 0, 1)];
  readonly half: number[];
  readonly inertia: number[];
  readonly inv: number;
  readonly radius: number;
  resting = 0;
  supported = false;
  restingOn: Box | null = null;
  get asleep() {
    return this.resting >= REST_TICKS;
  }

  constructor({ position, size, mass = 1, velocity = [0, 0, 0], spin = [0, 0, 0] }: RigidFragmentSpec) {
    check(position, 1e6);
    check(size, 10);
    check(velocity, 50);
    check(spin, 100);
    if (!Number.isFinite(mass) || !(mass >= 0.01 && mass <= 1000) || !size.every((s) => s >= 0.04))
      throw RangeError('Invalid fragment mass or dimensions');
    this.inv = 1 / mass;
    this.position.fromArray(position);
    this.velocity.fromArray(velocity);
    this.spin.fromArray(spin);
    this.half = size.map((s) => s / 2);
    this.radius = Math.hypot(...this.half);
    this.inertia = size.map((_, i) => (12 * this.inv) / (size[(i + 1) % 3] ** 2 + size[(i + 2) % 3] ** 2));
  }

  // The box axes are the principal directions of the inverse inertia tensor.
  inverseInertia(torque: Vector3, out: Vector3) {
    out.set(0, 0, 0);
    for (let i = 0; i < 3; i++) out.addScaledVector(this.axes[i], this.axes[i].dot(torque) * this.inertia[i]);
    return out;
  }

  extent(axis: Vector3) {
    let r = 0;
    for (let i = 0; i < 3; i++) r += this.half[i] * Math.abs(axis.dot(this.axes[i]));
    return r;
  }

  // Support point on the incident feature. For a face, choose the point nearest the opposing centre.
  support(axis: Vector3, toward: number, delta: Vector3, out: Vector3) {
    out.copy(this.position);
    for (let i = 0; i < 3; i++) {
      const t = this.axes[i].dot(axis) * toward,
        half = this.half[i];
      out.addScaledVector(
        this.axes[i],
        Math.abs(t) > 0.01
          ? Math.sign(t) * half
          : Math.max(-half, Math.min(half, toward * delta.dot(this.axes[i]))),
      );
    }
  }
}

/**
 * Small fixed-capacity Y-up rigid box simulation. A step consumes at most eight
 * 120 Hz ticks. Time beyond that budget is dropped after a stall. Contacts use
 * discrete OBB overlap, three impulse passes and Coulomb friction.
 */
export class RigidFragments {
  private readonly boxes: Box[] = [];
  private accumulator = 0;
  private readonly turn = new Quaternion();
  private readonly axis = new Vector3();
  private readonly normal = new Vector3();
  private readonly offset = new Vector3();
  private readonly point = new Vector3();
  private readonly other = new Vector3();
  private readonly ra = new Vector3();
  private readonly rb = new Vector3();
  private readonly torque = new Vector3();
  private readonly angular = new Vector3();
  private readonly relative = new Vector3();
  private readonly temp = new Vector3();
  private depth = 0;
  /** What counts as at rest is as much faster as a tick of gravity is than on Earth: a resting box is pulled that far into the ground each tick. */
  private readonly calm: number;

  constructor(
    readonly capacity = 30,
    private readonly floor: number | ((x: number, z: number) => number) = 0,
    /** m/s², up to 25: a game whose cars and props fall faster than on Earth can have its debris do so too. */
    private readonly gravity = 9.81,
  ) {
    if (!Number.isInteger(capacity) || capacity < 1 || capacity > 64)
      throw RangeError('Invalid fragment capacity');
    if (typeof floor !== 'function' && !Number.isFinite(floor)) throw RangeError('Invalid floor');
    if (!(gravity >= 0 && gravity <= 25)) throw RangeError('Invalid gravity');
    this.calm = Math.max(1, gravity / 9.81);
  }
  get bodies(): readonly RigidFragment[] {
    return this.boxes;
  }
  get awake() {
    let n = 0;
    for (const b of this.boxes) if (!b.asleep) n++;
    return n;
  }
  add(spec: RigidFragmentSpec) {
    if (this.boxes.length === this.capacity) throw RangeError('Fragment capacity exceeded');
    const b = new Box(spec);
    this.limit(b);
    return this.boxes.push(b) - 1;
  }
  clear() {
    this.boxes.length = 0;
    this.accumulator = 0;
  }

  /** Apply momentum in N·s at a world-axis offset in metres from the centre of mass. */
  impulse(index: number, momentum: Triple, offset: Triple = [0, 0, 0]) {
    const b = this.boxes[index];
    if (!Number.isInteger(index) || !b) throw RangeError('Unknown fragment');
    check(momentum, 1e4);
    check(offset, 10);
    if (momentum.every((v) => v === 0)) return;
    b.resting = 0;
    this.apply(b, this.ra.fromArray(offset), this.axis.fromArray(momentum), 1);
    this.limit(b);
  }

  step(dt: number) {
    if (!Number.isFinite(dt) || dt < 0) throw RangeError('Invalid fragment delta');
    this.accumulator += Math.min(dt, H * 8);
    const ticks = Math.min(8, Math.floor((this.accumulator + 1e-12) / H));
    this.accumulator = Math.max(0, this.accumulator - ticks * H);
    for (let i = 0; i < ticks && this.awake; i++) this.tick();
    return ticks;
  }

  private limit(b: Box) {
    b.velocity.clampLength(0, 50);
    b.spin.clampLength(0, 100);
  }

  private tick() {
    for (const b of this.boxes) {
      // Resume gravity as soon as a resting support moves.
      if (b.asleep && b.restingOn && !b.restingOn.asleep) b.resting = 0;
      if (b.asleep) continue;
      b.supported = false;
      b.restingOn = null;
      b.velocity.y -= this.gravity * H;
      this.limit(b);
      b.position.addScaledVector(b.velocity, H);
      const speed = b.spin.length();
      if (speed > 1e-8) {
        this.turn.setFromAxisAngle(this.axis.copy(b.spin).multiplyScalar(1 / speed), speed * H);
        b.rotation.premultiply(this.turn).normalize();
        b.axes[0].set(1, 0, 0).applyQuaternion(b.rotation);
        b.axes[1].set(0, 1, 0).applyQuaternion(b.rotation);
        b.axes[2].set(0, 0, 1).applyQuaternion(b.rotation);
      }
    }
    for (let pass = 0; pass < 3; pass++) {
      for (let i = 0; i < this.boxes.length; i++) {
        const a = this.boxes[i];
        for (let j = i + 1; j < this.boxes.length; j++) {
          const b = this.boxes[j];
          if ((a.asleep && b.asleep) || a.position.distanceToSquared(b.position) > (a.radius + b.radius) ** 2)
            continue;
          this.pair(a, b);
        }
      }
      for (const b of this.boxes) if (!b.asleep) this.ground(b);
    }
    for (const b of this.boxes) {
      if (b.asleep) continue;
      this.limit(b);
      if (b.supported) {
        b.spin.multiplyScalar(0.94);
        b.velocity.multiplyScalar(0.985);
      }
      if (b.supported && b.velocity.lengthSq() < (0.05 * this.calm) ** 2 && b.spin.lengthSq() < (0.32 * this.calm) ** 2) {
        if (++b.resting === REST_TICKS) {
          b.spin.set(0, 0, 0);
          b.velocity.set(0, 0, 0);
        }
      } else b.resting = 0;
    }
  }

  private ground(b: Box) {
    const y = typeof this.floor === 'number' ? this.floor : this.floor(b.position.x, b.position.z);
    if (!Number.isFinite(y)) throw RangeError('Invalid fragment surface');
    const bottom = b.position.y - b.extent(UP);
    if (bottom > y + SKIN) return;
    b.supported = true;
    b.restingOn = null;
    if (bottom < y) b.position.y += y - bottom;
    for (let mask = 0; mask < 8; mask++) {
      this.ra.set(0, 0, 0);
      for (let i = 0; i < 3; i++) this.ra.addScaledVector(b.axes[i], (mask & (1 << i) ? 1 : -1) * b.half[i]);
      if (b.position.y + this.ra.y <= y + SKIN) this.resolve(b, undefined, UP);
    }
  }

  private overlap(a: Box, b: Box, n: Vector3) {
    const d = this.offset.dot(n),
      depth = a.extent(n) + b.extent(n) - Math.abs(d);
    if (depth <= 0) return false;
    if (depth < this.depth) {
      this.depth = depth;
      this.normal.copy(n).multiplyScalar(d < 0 ? -1 : 1);
    }
    return true;
  }

  private pair(a: Box, b: Box) {
    // Separating axes are the six face normals and the nine edge crosses.
    this.offset.subVectors(a.position, b.position);
    this.depth = Infinity;
    for (let i = 0; i < 3; i++) {
      if (!this.overlap(a, b, a.axes[i]) || !this.overlap(a, b, b.axes[i])) return;
    }
    for (const u of a.axes)
      for (const v of b.axes) {
        this.axis.crossVectors(u, v);
        if (this.axis.lengthSq() > 1e-10 && !this.overlap(a, b, this.axis.normalize())) return;
      }
    const n = this.normal;
    if (n.y > 0.5 && !a.asleep && (b.supported || b.asleep)) {
      a.supported = true;
      a.restingOn = b;
    }
    if (n.y < -0.5 && !b.asleep && (a.supported || a.asleep)) {
      b.supported = true;
      b.restingOn = a;
    }
    a.support(n, -1, this.offset, this.point);
    b.support(n, 1, this.offset, this.other);
    this.point.lerp(this.other, 0.5);
    this.ra.subVectors(this.point, a.position);
    this.rb.subVectors(this.point, b.position);
    this.resolve(a, b, n);
    const ia = a.asleep ? 0 : a.inv,
      ib = b.asleep ? 0 : b.inv;
    const push = (Math.max(0, this.depth - SKIN) * 0.8) / (ia + ib);
    a.position.addScaledVector(n, push * ia);
    b.position.addScaledVector(n, -push * ib);
  }

  private apply(b: Box, r: Vector3, n: Vector3, j: number) {
    b.velocity.addScaledVector(n, b.inv * j);
    this.torque.crossVectors(r, n);
    b.spin.addScaledVector(b.inverseInertia(this.torque, this.angular), j);
  }
  private effective(b: Box, r: Vector3, n: Vector3) {
    if (b.asleep) return 0;
    this.torque.crossVectors(r, n);
    return b.inv + this.torque.dot(b.inverseInertia(this.torque, this.angular));
  }
  private relativeSpeed(a: Box, b: Box | undefined) {
    this.relative.crossVectors(a.spin, this.ra).add(a.velocity);
    if (b) this.relative.sub(this.temp.crossVectors(b.spin, this.rb)).sub(b.velocity);
    return this.relative;
  }
  private resolve(a: Box, b: Box | undefined, n: Vector3) {
    const vn = this.relativeSpeed(a, b).dot(n);
    if (vn >= 0) return;
    if (vn < -0.22 * this.calm) {
      a.resting = 0;
      if (b) b.resting = 0;
    }
    const j =
      (-(vn < -0.8 ? 1.24 : 1) * vn) / (this.effective(a, this.ra, n) + (b ? this.effective(b, this.rb, n) : 0));
    if (!a.asleep) this.apply(a, this.ra, n, j);
    if (b && !b.asleep) this.apply(b, this.rb, n, -j);
    // Recompute slip after the normal impulse, since a corner impact can induce spin.
    const t = this.relativeSpeed(a, b);
    t.addScaledVector(n, -t.dot(n));
    const slip = t.length();
    if (slip < 1e-8) return;
    t.multiplyScalar(1 / slip);
    const f = Math.min(0.55 * j, slip / (this.effective(a, this.ra, t) + (b ? this.effective(b, this.rb, t) : 0)));
    if (!a.asleep) this.apply(a, this.ra, t, -f);
    if (b && !b.asleep) this.apply(b, this.rb, t, f);
  }
}
