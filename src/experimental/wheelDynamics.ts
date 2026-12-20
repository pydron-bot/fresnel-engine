import { computeWheelLoads, slipForces, type WheelKey } from './roadConditions';

/** Metres, seconds, +Y up. Heading zero points down +Z. Positive yaw turns the nose left. */
export interface WheelChassis {
  x: number;
  z: number;
  heading: number;
  vx: number;
  vz: number;
  yawRate: number;
}
export interface WheelRoad {
  /** Local coefficient including any wetness. Use zero for a wheel without traction. */
  grip: number;
  /** Height above the flat road, in metres. Used by the visual suspension. */
  height: number;
}
export type WheelSampler = (x: number, z: number, wheel: WheelKey, surface: WheelRoad) => void;
const layout = { mass: 1270, wheelbase: 2.66, track: 1.726, cgHeight: 0.46, frontBias: 1.32 / 2.66 };
const corners = ['fl', 'fr', 'rl', 'rr'] as const;
const clamp = (x: number, min: number, max: number) => Math.max(min, Math.min(x, max));
const zero = () => ({ fl: 0, fr: 0, rl: 0, rr: 0 });
const staticLoads = computeWheelLoads(0, 0, layout);

/**
 * Fixed-step, four-contact sport coupé. Steering is positive right, throttle positive forward.
 * Drive torque requests tread slip. Each contact has its own stick/slip limit and yaw lever arm.
 * Collisions and scene placement belong to the caller.
 */
export class WheelDynamics {
  static readonly dt = 1 / 120;
  loads = { ...staticLoads };
  readonly grip = zero();
  readonly road = zero();
  readonly travel = zero();
  private readonly rate = zero();
  private readonly sample: WheelRoad = { grip: 1, height: 0 };
  private longitudinal = 0;
  private lateral = 0;
  steering = 0;
  pitch = 0;
  roll = 0;
  lift = 0;

  tick(s: WheelChassis, throttle: number, steer: number, park: boolean, sample?: WheelSampler) {
    if (!Number.isFinite(throttle) || !Number.isFinite(steer)) throw RangeError('Invalid driver input');
    if (![s.x, s.z, s.heading, s.vx, s.vz, s.yawRate].every(Number.isFinite))
      throw RangeError('Invalid wheel chassis');
    const dt = WheelDynamics.dt;
    const sin = Math.sin(s.heading),
      cos = Math.cos(s.heading);
    const forward = s.vx * sin + s.vz * cos,
      left = s.vx * cos - s.vz * sin;
    const speed = Math.abs(forward);
    const target = park ? 0 : (-clamp(steer, -1, 1) * 0.57) / (1 + 0.004 * speed * speed);
    this.steering += (target - this.steering) * (1 - Math.exp(-13 * dt));
    const cs = Math.cos(this.steering),
      sn = Math.sin(this.steering);
    this.loads = computeWheelLoads(this.longitudinal, this.lateral, layout);
    const pedal = park ? 0 : clamp(throttle, -1, 1);
    const braking = park || (pedal * forward < 0 && speed > 0.24);
    const drive = pedal * (pedal < 0 ? 0.58 : 1.05) * Math.max(0, 1 - speed / (pedal < 0 ? 11 : 41));
    let force = 0,
      side = 0,
      moment = 0;
    for (const k of corners) {
      const a = k === 'fl' || k === 'fr' ? 1.34 : -1.32;
      const b = k === 'fl' || k === 'rl' ? layout.track / 2 : -layout.track / 2;
      const point = this.sample;
      point.grip = 1.12;
      point.height = 0;
      sample?.(s.x + sin * a + cos * b, s.z + cos * a - sin * b, k, point);
      if (!Number.isFinite(point.grip) || point.grip < 0 || !Number.isFinite(point.height))
        throw RangeError('Invalid wheel contact');
      this.grip[k] = point.grip;
      this.road[k] = point.height;
      const c = a > 0 ? cs : 1,
        t = a > 0 ? sn : 0;
      const vf = forward - b * s.yawRate,
        vl = left + a * s.yawRate;
      const u = c * vf + t * vl,
        v = c * vl - t * vf;
      // Approximate traction control and ABS by limiting commanded tread slip.
      const demand = braking ? -Math.sign(u) * (park ? 1.2 : Math.abs(pedal) * 1.3) : drive;
      const slip = demand / 8;
      const tread = braking
        ? u + Math.sign(slip) * Math.min(Math.abs(u), Math.abs(slip) * Math.max(1, Math.abs(u)))
        : u + (slip * Math.max(1, Math.abs(u))) / (1 - Math.abs(slip));
      const [long, lat] = slipForces(u, v, tread, this.loads[k], point.grip);
      // Resolve wheel-frame forces back to chassis axes before accumulating torque.
      const fx = c * long - t * lat,
        fy = t * long + c * lat;
      force += fx;
      side += fy;
      moment += a * fy - b * fx;
      // One damped spring per corner. Increased load lowers the chassis relative to its wheel.
      const goal = point.height - clamp((this.loads[k] - staticLoads[k]) / 56000, -0.044, 0.034);
      this.rate[k] += ((goal - this.travel[k]) * 225 - 22 * this.rate[k]) * dt;
      this.travel[k] += this.rate[k] * dt;
    }
    const { fl, fr, rl, rr } = this.travel;
    this.pitch = (rl + rr - fl - fr) / (2 * layout.wheelbase);
    this.roll = (fl + rl - fr - rr) / (2 * layout.track);
    this.lift = (fl + fr + rl + rr) * 0.25;

    const drag = 0.00084 * forward * speed + Math.sign(forward) * Math.min(speed / dt, pedal === 0 ? 0.57 : 0.14);
    const ax = force / layout.mass - drag,
      ay = side / layout.mass;
    this.longitudinal += (ax - this.longitudinal) * dt * 14;
    this.lateral += (ay - this.lateral) * dt * 14;
    s.vx += (ax * sin + ay * cos) * dt;
    s.vz += (ax * cos - ay * sin) * dt;
    s.yawRate += (moment / 1960 - s.yawRate * 0.32) * dt;
    if (!pedal && Math.hypot(s.vx, s.vz) < 0.025 && Math.abs(s.yawRate) < 0.02) s.vx = s.vz = s.yawRate = 0;
    s.x += s.vx * dt;
    s.z += s.vz * dt;
    s.heading += s.yawRate * dt;
    if (Math.abs(s.heading) > Math.PI) s.heading = Math.atan2(Math.sin(s.heading), Math.cos(s.heading));
  }
}
