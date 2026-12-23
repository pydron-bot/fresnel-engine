/**
 * A powered hull in waves (`BuoyantHull`): physics only, for any boat model and any water that can say how high it is.
 *
 * - Floats on probes along the keel and both sides. Each probe is pushed up by the water over it, so the hull heaves,
 *   pitches and rolls with the sea, leaves a crest when it is driven off one, and slams back.
 * - Planes: speed lifts the bow and cuts the drag. The propeller only pushes while the stern is in the water.
 * - Slides: the keel resists sideways motion without stopping it, waves and wind push the hull about, and it carries
 *   its way when the throttle is cut.
 * - {@link BuoyantHull.push} takes a contact from any collision system and returns how hard it hit.
 *
 * Heading convention as elsewhere in the kit: the bow points along (sin yaw, cos yaw); +pitch lifts the stern,
 * +roll lifts +X (port, seen from the helm).
 */
import * as THREE from 'three';
import { InterpolatedPose } from './interpolation';

export interface HullSpec {
  /** Waterline length and beam, m. */
  length: number;
  beam: number;
  /** How deep the keel sits at rest, m. */
  draft: number;
  /** Flat-water top speed, m/s, and the same with `boost`. */
  topSpeed: number;
  boostSpeed: number;
  /** Seconds from rest to about two thirds of top speed. */
  spoolUp: number;
  /** Yaw rate at full rudder on the plane, rad/s. */
  turnRate: number;
  /** 0 a flat-bottomed skiff … 1 a hull that hardly notices a beam sea (default 0.5). */
  stability?: number;
}

export const LIFEBOAT_HULL: HullSpec = {
  length: 9.4, beam: 3.3, draft: 0.62, topSpeed: 15, boostSpeed: 19, spoolUp: 1.9, turnRate: 0.95, stability: 0.55,
};

export interface HullInput {
  /** −1 … 1; astern is weaker. */
  throttle: number;
  /** −1 … 1, positive turns to starboard (as {@link VehicleControls} steer). */
  steer: number;
  boost?: boolean;
}

/** What the hull floats in. */
export interface HullWater {
  /** Surface height at a point now, m. */
  heightAt(x: number, z: number): number;
}

export interface HullSlam {
  /** Where the hull met the water, world. */
  x: number;
  y: number;
  z: number;
  /** Speed it came down at, m/s. */
  speed: number;
}

interface Probe {
  x: number;
  y: number;
  z: number;
  weight: number;
  lastDepth: number;
  bow: boolean;
  stern: boolean;
}

const G = 9.81;
/** Wind push per (m/s)² of wind over the deck, m/s². */
const WINDAGE = 0.0013;
const wrap = (a: number): number => Math.atan2(Math.sin(a), Math.cos(a));

export class BuoyantHull {
  /** The hull's origin: midships on the waterline. */
  readonly position = new THREE.Vector3();
  readonly velocity = new THREE.Vector3();
  yaw = 0;
  pitch = 0;
  roll = 0;
  yawRate = 0;
  private pitchRate = 0;
  private rollRate = 0;
  /** Engine output that follows the lever, −1 … 1. */
  power = 0;
  /** Share of the probes in the water, 0 … 1, and whether the propeller is one of them. */
  wet = 1;
  propWet = true;
  /** Seconds since the hull was last in the water at all. */
  airborne = 0;
  /** The hardest slam of the last step, or null. */
  slam: HullSlam | null = null;
  /** Scale on engine power, e.g. for damage (default 1). */
  health = 1;

  readonly renderPosition = new THREE.Vector3();
  readonly renderQuaternion = new THREE.Quaternion();
  renderYaw = 0;
  private readonly pose = new InterpolatedPose();
  private readonly holder = new THREE.Object3D();
  private readonly probes: Probe[] = [];
  private readonly slamInfo: HullSlam = { x: 0, y: 0, z: 0, speed: 0 };
  private slamWait = 0;
  /** Where the weight sits along the keel: over the middle of the resting buoyancy, so the hull floats level. */
  private readonly balance: number;

  constructor(readonly spec: HullSpec = LIFEBOAT_HULL) {
    const { length: l, beam: b, draft } = spec;
    // Keel stations bow to stern; the bow rides higher (its forefoot is cut away) and carries less.
    const stations: [z: number, half: number, y: number, w: number][] = [
      [0.47, 0.1, 0.28, 0.09], [0.24, 0.36, 0.06, 0.24], [-0.06, 0.46, 0, 0.3], [-0.42, 0.44, 0, 0.37],
    ];
    for (const [z, half, y, w] of stations) {
      for (const side of [-1, 1]) {
        this.probes.push({ x: side * half * b, y: y * draft * 2 - draft, z: z * l, weight: w / 2, lastDepth: NaN, bow: z > 0.4, stern: z < -0.4 });
      }
    }
    let lift = 0, moment = 0;
    for (const p of this.probes) {
      lift += -p.y * p.weight;
      moment += -p.y * p.weight * p.z;
    }
    this.balance = moment / lift;
    this.holder.rotation.order = 'YXZ';
    this.commit();
    this.pose.snap();
  }

  /** Speed along the bow, m/s (negative astern). */
  get speed(): number {
    return this.velocity.x * Math.sin(this.yaw) + this.velocity.z * Math.cos(this.yaw);
  }

  /** Put the hull somewhere at rest, floating at `y`. */
  place(x: number, y: number, z: number, yaw: number): void {
    this.position.set(x, y, z);
    this.velocity.set(0, 0, 0);
    this.yaw = yaw;
    this.pitch = this.roll = this.yawRate = this.pitchRate = this.rollRate = this.power = this.airborne = 0;
    this.slam = null;
    for (const p of this.probes) p.lastDepth = NaN;
    this.commit();
    this.pose.snap();
    this.interpolate(1);
  }

  /**
   * One fixed step (1/60 s is what it is tuned at; anything up to 1/30 is stable). `wind` is the wind's velocity, m/s:
   * it pushes on what stands out of the water, a little at rest and harder when she drives into it.
   */
  update(dt: number, input: HullInput, water: HullWater, wind?: { x: number; z: number }): void {
    const h = Math.min(Math.max(dt, 0.001), 1 / 30);
    this.pose.capturePrevious();
    const s = this.spec;
    const throttle = THREE.MathUtils.clamp(input.throttle, -1, 1);
    const steer = THREE.MathUtils.clamp(input.steer, -1, 1);
    this.power += (throttle - this.power) * Math.min(1, h * (Math.abs(throttle) > Math.abs(this.power) ? 3.2 : 4.5));

    const sy = Math.sin(this.yaw), cy = Math.cos(this.yaw);
    const sp = Math.sin(this.pitch), cp = Math.cos(this.pitch);
    const sr = Math.sin(this.roll), cr = Math.cos(this.roll);

    let up = 0, torquePitch = 0, torqueRoll = 0, wet = 0, stern = 0, ahead = 0, aheadW = 0, astern = 0, asternW = 0, tiltSide = 0;
    let slam = 0;
    const damping = 4.4;
    for (const p of this.probes) {
      // YXZ Euler on the probe: roll, then pitch, then yaw.
      const x1 = p.x * cr - p.y * sr, y1 = p.x * sr + p.y * cr;
      const y2 = y1 * cp - p.z * sp, z2 = y1 * sp + p.z * cp;
      const wx = this.position.x + x1 * cy + z2 * sy;
      const wz = this.position.z - x1 * sy + z2 * cy;
      const surface = water.heightAt(wx, wz);
      const depth = surface - (this.position.y + y2);
      const rise = Number.isNaN(p.lastDepth) ? 0 : (depth - p.lastDepth) / h;
      p.lastDepth = depth;
      if (p.z > 0) {
        ahead += surface * p.weight;
        aheadW += p.weight;
      } else {
        astern += surface * p.weight;
        asternW += p.weight;
      }
      tiltSide += surface * (p.x > 0 ? 1 : -1) * p.weight;
      if (depth <= 0) continue;
      const under = Math.min(depth / s.draft, 2.6);
      const into = THREE.MathUtils.clamp(rise, -9, 4.5);
      const force = Math.max(0, G * under + damping * into * Math.min(1, under)) * p.weight;
      up += force;
      torquePitch -= force * (p.z - this.balance);
      torqueRoll += force * p.x;
      wet += p.weight;
      if (p.stern) stern += 0.5;
      if (rise > 3.2 && under < 1.6 && rise * (p.bow ? 1.1 : 1) > slam) {
        slam = rise;
        this.slamInfo.x = wx;
        this.slamInfo.y = surface;
        this.slamInfo.z = wz;
      }
    }
    this.wet = wet;
    this.propWet = stern > 0.4;
    this.airborne = wet > 0 ? 0 : this.airborne + h;
    this.slamWait = Math.max(0, this.slamWait - h);
    this.slam = null;
    if (slam > 0 && this.slamWait === 0) {
      this.slamInfo.speed = slam;
      this.slam = this.slamInfo;
      this.slamWait = 0.35;
    }

    // ---- Along and across the keel
    let fwd = this.velocity.x * sy + this.velocity.z * cy;
    let side = this.velocity.x * cy - this.velocity.z * sy;
    const run = THREE.MathUtils.clamp(Math.abs(fwd) / s.topSpeed, 0, 1.4);
    const top = (input.boost ? s.boostSpeed : s.topSpeed) * (0.45 + 0.55 * THREE.MathUtils.clamp(this.health, 0, 1));
    const bite = this.propWet ? 1 : 0.06;
    const accel = top / s.spoolUp;
    const push = this.power >= 0 ? this.power : this.power * 0.42;
    // Drag that meets the thrust exactly at top speed: linear for small way, square for the rest.
    const drag = (accel / top) * (0.35 * fwd + (0.65 * fwd * Math.abs(fwd)) / top);
    fwd += (accel * push * bite - drag * Math.max(0.12, wet)) * h;
    side *= Math.exp(-h * (0.9 + 1.7 * Math.min(1, run)) * Math.max(0.08, wet));
    // Downhill on the face of a wave.
    const slopeZ = (ahead / aheadW - astern / asternW) / (s.length * 0.55), slopeX = tiltSide / (s.beam * 0.42);
    fwd -= G * 0.32 * THREE.MathUtils.clamp(slopeZ, -0.6, 0.6) * wet * h;
    side -= G * 0.2 * THREE.MathUtils.clamp(slopeX, -0.6, 0.6) * wet * h;
    this.velocity.x = fwd * sy + side * cy;
    this.velocity.z = fwd * cy - side * sy;
    if (wind) {
      const wx = wind.x - this.velocity.x, wz = wind.z - this.velocity.z;
      const push = WINDAGE * Math.hypot(wx, wz) * h;
      this.velocity.x += wx * push;
      this.velocity.z += wz * push;
    }

    // ---- Heave
    // A little heavier in the air than it is: hops read as weight, not as a float.
    this.velocity.y += (up - G * (1.45 - 0.45 * Math.min(1, wet * 2))) * h;
    this.velocity.y *= Math.exp(-h * (0.25 + 0.55 * wet));
    this.position.addScaledVector(this.velocity, h);

    // ---- Turning. The rudder needs water moving past it; the wash gives a little at a standstill.
    const hold = THREE.MathUtils.clamp(Math.abs(fwd) / 5, 0, 1) * Math.sign(fwd || 1);
    const wash = Math.max(0, this.power) * 0.5;
    const wanted = -steer * s.turnRate * THREE.MathUtils.clamp(hold + (hold >= 0 ? wash * (1 - Math.abs(hold)) : 0), -1, 1);
    this.yawRate += (wanted - this.yawRate) * Math.min(1, h * (1.2 + 3 * wet));
    this.yaw = wrap(this.yaw + this.yawRate * h);

    // ---- Pitch and roll
    const stab = s.stability ?? 0.5;
    const inertiaP = (s.length * s.length) / 11, inertiaR = (s.beam * s.beam) / (4.2 - stab * 1.6);
    // Running trim: the bow comes up over the hump and settles on the plane; a turn heels into it.
    const trim = -(0.05 + 0.085 * Math.sin(Math.min(1, run) * Math.PI * 0.82)) * Math.max(0, Math.min(1, run * 2.2)) - this.power * bite * 0.028;
    const heel = -this.yawRate * Math.min(1, run) * 0.3;
    const trimPull = 5.5 * wet, heelPull = (3 + 6 * stab) * wet;
    this.pitchRate += (torquePitch / inertiaP + (trim - this.pitch) * trimPull) * h;
    this.rollRate += (torqueRoll / inertiaR + (heel - this.roll) * heelPull) * h;
    this.pitchRate *= Math.exp(-h * (0.5 + 2.3 * wet));
    this.rollRate *= Math.exp(-h * (0.4 + (1.8 + 1.6 * stab) * wet));
    this.pitch = THREE.MathUtils.clamp(this.pitch + this.pitchRate * h, -0.75, 0.75);
    this.roll = THREE.MathUtils.clamp(this.roll + this.rollRate * h, -0.85, 0.85);
    this.commit();
  }

  /**
   * Resolve a contact: move the hull `depth` metres along the normal (nx, nz) and take out the speed into it, keeping
   * `bounce` of it the other way. Returns the speed it hit at, m/s (0 when already parting).
   */
  push(nx: number, nz: number, depth: number, bounce = 0.25): number {
    this.position.x += nx * depth;
    this.position.z += nz * depth;
    const into = this.velocity.x * nx + this.velocity.z * nz;
    if (into < 0) {
      this.velocity.x -= nx * into * (1 + bounce);
      this.velocity.z -= nz * into * (1 + bounce);
    }
    this.commit();
    return Math.max(0, -into);
  }

  /** Draw between the last two steps: fills `renderPosition`, `renderQuaternion` and `renderYaw`. */
  interpolate(alpha: number): void {
    this.pose.apply(this.holder, alpha);
    this.renderPosition.copy(this.holder.position);
    this.renderQuaternion.copy(this.holder.quaternion);
    this.renderYaw = this.pose.yawAt(alpha);
    this.holder.position.copy(this.position);
    this.holder.rotation.set(this.pitch, this.yaw, this.roll);
  }

  /** A point fixed to the hull (x to port, y up, z to the bow), in world space as drawn. */
  toWorld(local: THREE.Vector3, out = new THREE.Vector3()): THREE.Vector3 {
    return out.copy(local).applyQuaternion(this.renderQuaternion).add(this.renderPosition);
  }

  private commit(): void {
    this.holder.position.copy(this.position);
    this.holder.rotation.set(this.pitch, this.yaw, this.roll);
    this.pose.commit(this.holder.position, this.holder.quaternion, this.yaw);
  }
}
