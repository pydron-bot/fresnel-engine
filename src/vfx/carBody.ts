/**
 * Car body motion for the renderer (1:1 original Curbside `render/fxCarBody.ts` + `fxMotion.ts`'s `Spring`): the
 * body leans out of turns, dips its nose under braking and squats when it launches, jolts and squashes on impacts,
 * slams down and bounces on landing, and hops and tumbles when a blast goes off under it. Purely visual (the
 * simulation stays flat 2D): it only sets a car root's pitch, roll, height and scale after the game has placed it.
 *
 * Accelerations come from the change in velocity, smoothed, so it works the same for the player, AI traffic and cars
 * shoved by a blast. Pure (no three.js), unit-tested against the original run headlessly.
 */

/** A damped spring toward `target` (semi-implicit Euler, sub-stepped past 1/50 s so stiff springs stay stable). */
export class Spring {
  value = 0;
  velocity = 0;
  target = 0;

  constructor(
    public stiffness = 120,
    public damping = 14,
  ) {}

  /** Instant change of velocity (a hit). */
  kick(v: number): void {
    this.velocity += v;
  }

  step(dt: number): void {
    const n = dt > 1 / 50 ? Math.ceil(dt * 50) : 1;
    const h = dt / n;
    for (let i = 0; i < n; i++) {
      const a = this.stiffness * (this.target - this.value) - this.damping * this.velocity;
      this.velocity += a * h;
      this.value += this.velocity * h;
    }
  }

  reset(value = 0): void {
    this.value = value;
    this.velocity = 0;
    this.target = value;
  }
}

/** The parts of a sim vehicle the body reads (nose along `(sin heading, cos heading)`). */
export interface BodySim {
  x: number;
  z: number;
  heading: number;
  vx: number;
  vz: number;
}

/** Roll (rad) per m/s² of sideways acceleration; lean is outward. */
export const ROLL_PER_ACCEL = 0.0032;
/** Pitch (rad) per m/s² of forward acceleration; braking dips the nose. */
export const PITCH_PER_ACCEL = 0.0024;
export const MAX_ROLL = 0.11;
export const MAX_PITCH = 0.08;
/** How quickly the velocity estimate follows (sets the acceleration smoothing), 1/s. */
export const BODY_ACCEL_RATE = 9;
const GRAVITY = 22;
/** A jump this big between frames is a teleport (respawn, recycling), not motion. */
const TELEPORT = 12;

/**
 * One car's body (the original `CarBody`; named apart from the collision `CarBody` footprint): three underdamped
 * springs (`pitch` 95 / 9.5, `roll` 95 / 9.5, `squash` 260 / 11) and a blast hop.
 */
export class CarBodyMotion {
  /** Rotation about the car's left axis: positive dips the nose. */
  readonly pitch = new Spring(95, 9.5);
  /** Rotation about the car's forward axis: positive lifts the left side. */
  readonly roll = new Spring(95, 9.5);
  /** Vertical squash: scale.y = 1 + value (negative squashes). */
  readonly squash = new Spring(260, 11);
  /** Height above the ground from a blast hop, m. */
  hop = 0;
  hopVelocity = 0;
  private svx = 0;
  private svz = 0;
  private lastX = 0;
  private lastZ = 0;
  private tracked = false;

  /** Follow the sim one frame: lean from acceleration, settle the springs, fly any hop. */
  step(sim: BodySim, dt: number): void {
    if (dt <= 0) return;
    if (!this.tracked || Math.abs(sim.x - this.lastX) > TELEPORT || Math.abs(sim.z - this.lastZ) > TELEPORT) {
      this.reset(sim);
    }
    this.lastX = sim.x;
    this.lastZ = sim.z;
    // Smoothed velocity lags a steady acceleration a by a / rate: (v - smoothed) * rate ≈ a.
    const k = 1 - Math.exp(-BODY_ACCEL_RATE * dt);
    const ax = (sim.vx - this.svx) * BODY_ACCEL_RATE;
    const az = (sim.vz - this.svz) * BODY_ACCEL_RATE;
    this.svx += (sim.vx - this.svx) * k;
    this.svz += (sim.vz - this.svz) * k;
    const s = Math.sin(sim.heading);
    const c = Math.cos(sim.heading);
    const forward = ax * s + az * c;
    // The car's left axis is (cos h, -sin h).
    const left = ax * c - az * s;
    this.roll.target = clampAbs(left * ROLL_PER_ACCEL, MAX_ROLL);
    this.pitch.target = clampAbs(-forward * PITCH_PER_ACCEL, MAX_PITCH);
    this.roll.step(dt);
    this.pitch.step(dt);
    this.squash.step(dt);
    if (this.hop > 0 || this.hopVelocity > 0) {
      this.hopVelocity -= GRAVITY * dt;
      this.hop += this.hopVelocity * dt;
      if (this.hop <= 0) {
        this.hop = 0;
        // One small bounce, then it stays down.
        this.hopVelocity = this.hopVelocity < -3 ? -this.hopVelocity * 0.3 : 0;
        if (this.hopVelocity > 0) this.squash.kick(-1.2);
      }
    }
  }

  /** A hit at world (x, z) of `strength` (closing speed, m/s): the body lurches away from the contact and squashes. */
  impact(sim: BodySim, x: number, z: number, strength: number): void {
    const dx = x - sim.x;
    const dz = z - sim.z;
    const s = Math.sin(sim.heading);
    const c = Math.cos(sim.heading);
    const d = Math.sqrt(dx * dx + dz * dz) || 1;
    const along = (dx * s + dz * c) / d;
    const side = (dx * c - dz * s) / d;
    const k = Math.min(1, strength / 25);
    // Hit on the left (side > 0): the roof sways right, i.e. the left lifts.
    this.roll.kick(side * k * 2.2);
    // Hit at the nose: the nose kicks up a touch (the sim's deceleration dips it after).
    this.pitch.kick(-along * k * 1.4);
    this.squash.kick(-k * 2.2);
  }

  /** A blast at (x, z): up and away, tumbling. `power` 0..1 (1 = the car that blew up, or right next to it). */
  blast(sim: BodySim, x: number, z: number, power: number, rand: () => number = Math.random): void {
    if (power <= 0) return;
    const dx = sim.x - x;
    const dz = sim.z - z;
    const d = Math.sqrt(dx * dx + dz * dz);
    const s = Math.sin(sim.heading);
    const c = Math.cos(sim.heading);
    // Direction away from the blast in car space (random when it's the car itself).
    const a = d > 0.3 ? 0 : rand() * Math.PI * 2;
    const ux = d > 0.3 ? dx / d : Math.cos(a);
    const uz = d > 0.3 ? dz / d : Math.sin(a);
    const along = ux * s + uz * c;
    const side = ux * c - uz * s;
    this.hopVelocity = Math.max(this.hopVelocity, 2 + 4.5 * power);
    this.hop = Math.max(this.hop, 0.01);
    // The near side lifts: pushed toward +side means the far (-side) edge digs in.
    this.roll.kick(-side * power * 4.5 + (rand() - 0.5) * power);
    this.pitch.kick(along * power * 3.5 + (rand() - 0.5) * power);
    this.squash.kick(power * 1.5);
  }

  /** Coming down from a jump at `impact` m/s: the body slams down and bounces on its springs. */
  land(impact: number, rand: () => number = Math.random): void {
    const k = Math.min(1, impact / 14);
    this.squash.kick(-k * 3);
    this.pitch.kick(k * 0.8 * (rand() < 0.5 ? 1 : -1));
  }

  reset(sim?: BodySim): void {
    this.pitch.reset();
    this.roll.reset();
    this.squash.reset();
    this.hop = 0;
    this.hopVelocity = 0;
    this.svx = sim ? sim.vx : 0;
    this.svz = sim ? sim.vz : 0;
    this.lastX = sim ? sim.x : 0;
    this.lastZ = sim ? sim.z : 0;
    this.tracked = sim !== undefined;
  }

  /**
   * Height to raise the root so the lowest corner of the tilted body stays at the ground (the root pivots at the
   * ground centre), plus any hop.
   */
  lift(halfLength = 2.2, halfWidth = 0.95): number {
    return this.hop + Math.abs(this.pitch.value) * halfLength * 0.5 + Math.abs(this.roll.value) * halfWidth * 0.5;
  }
}

/** A body's pose as drawn: rotations (Euler YXZ after the heading), the height to add, and the root's scale. */
export interface CarBodyPose {
  pitch: number;
  roll: number;
  lift: number;
  sx: number;
  sy: number;
  sz: number;
}

/** A pose to reuse with {@link carBodyPose}. */
export function createCarBodyPose(): CarBodyPose {
  return { pitch: 0, roll: 0, lift: 0, sx: 1, sy: 1, sz: 1 };
}

/**
 * The original `applyBody` as numbers: rotation.x = pitch and rotation.z = roll (each clamped to ±0.6, Euler order
 * YXZ: heading, then pitch about the car's own left axis, then roll about its forward axis), the root raised by
 * `lift()` on top of where the game put it, and scale (1 − sq·0.4, 1 + sq, 1 − sq·0.4) with sq the squash clamped
 * to ±0.25.
 */
export function carBodyPose(body: CarBodyMotion, out: CarBodyPose = createCarBodyPose()): CarBodyPose {
  out.pitch = clampAbs(body.pitch.value, 0.6);
  out.roll = clampAbs(body.roll.value, 0.6);
  out.lift = body.lift();
  const sq = Math.max(-0.25, Math.min(0.25, body.squash.value));
  out.sx = 1 - sq * 0.4;
  out.sy = 1 + sq;
  out.sz = 1 - sq * 0.4;
  return out;
}

/** The bits of an Object3D the body writes (three's Object3D fits). */
export interface BodyRoot {
  position: { y: number };
  rotation: { x: number; z: number; order: string };
  scale: { set(x: number, y: number, z: number): unknown };
}

/** Write a body's pose onto a root the game has already placed this frame (position, rotation.y): once per frame. */
export function applyCarBody(root: BodyRoot, body: CarBodyMotion): void {
  if (root.rotation.order !== 'YXZ') root.rotation.order = 'YXZ';
  root.rotation.x = clampAbs(body.pitch.value, 0.6);
  root.rotation.z = clampAbs(body.roll.value, 0.6);
  root.position.y += body.lift();
  const sq = Math.max(-0.25, Math.min(0.25, body.squash.value));
  root.scale.set(1 - sq * 0.4, 1 + sq, 1 - sq * 0.4);
}

function clampAbs(v: number, m: number): number {
  return v < -m ? -m : v > m ? m : v;
}
