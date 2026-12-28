/**
 * Fresnel Engine: `RoadVehicle` (`src/physics/roadVehicle.ts`): a road vehicle in real units, for games where the
 * numbers on the dials should be the ones in the brochure. {@link stepVehicle} (`arcadeVehicle.ts`) is made for the
 * feel of a city chase; this one is made for a long road: an engine with a torque curve and automatic gears, drag,
 * rolling resistance, grade, brakes with ABS, load that shifts to the front and back axle, tires that give up
 * smoothly, a trailer that swings and pushes (two bodies joined at the hitch, solved exactly), and a motorcycle that
 * has to lean before it turns.
 *
 * It knows no world and no three.js. The caller tells it the ground under it ({@link RoadGround}) and moves it with
 * the velocities it gives back: {@link moveInPlane} on a parking lot, {@link moveAlongRoad} along a road.
 *
 * Signs: forward is +, right is +. A positive `steer`, `yawRate` and `lateral` all go to the right. Meters, seconds,
 * kilograms, newtons, radians. Step it at a fixed rate ({@link ROAD_VEHICLE_STEP}); nothing is allocated in a step.
 */

export const ROAD_VEHICLE_STEP = 1 / 120;
const G = 9.81;
/** Below this forward speed the tires' slip angle is worked out as if at this speed: no division by zero at rest. */
const SLIP_FLOOR = 2.5;
const RPM = 60 / (2 * Math.PI);

export interface RoadTrailerSpec {
  readonly mass: number;
  /** Yaw inertia about its own middle of mass, kg m². */
  readonly inertia: number;
  /** How far the hitch is behind the tractor's middle of mass, m. */
  readonly hitch: number;
  /** From the hitch back to the trailer's middle of mass and to its axles, m. */
  readonly toMass: number;
  readonly toAxle: number;
  /** Cornering stiffness per newton of load, 1/rad. */
  readonly corner: number;
  /** The hitch angle where the trailer meets the cab, rad. */
  readonly maxAngle: number;
}

export interface RoadVehicleSpec {
  readonly mass: number;
  /** Yaw inertia, kg m². */
  readonly inertia: number;
  /** From the middle of mass to the front and to the rear axle, m. */
  readonly front: number;
  readonly rear: number;
  /** Height of the middle of mass, m. */
  readonly massHeight: number;
  /** Cornering stiffness per newton of load, 1/rad (a car tire 11 to 18, a truck tire 6 to 7). */
  readonly cornerFront: number;
  readonly cornerRear: number;
  /** Grip of its tires on dry asphalt; the ground's `grip` is multiplied onto it. */
  readonly grip: number;
  readonly wheelRadius: number;
  /** Largest road wheel angle, rad. */
  readonly lock: number;
  /** Which axle drives. */
  readonly drive: 'front' | 'rear' | 'all';
  /** Engine torque at full throttle: pairs of rpm and Nm, rpm rising. */
  readonly torque: readonly number[];
  readonly idle: number;
  readonly redline: number;
  /** Turning parts of the engine, kg m². */
  readonly engineInertia: number;
  /** Torque the engine takes when it is dragged along at the redline, Nm (a truck's engine brake included). */
  readonly engineBrake: number;
  /** Gear ratios with the final drive multiplied in, first gear first; and reverse. */
  readonly gears: readonly number[];
  readonly reverse: number;
  readonly shiftTime: number;
  /** Torque a converter adds at a standstill (0.9: 1.9 times); 0 for a clutch. */
  readonly converter: number;
  readonly driveline: number;
  /** Half the air's density times drag coefficient times frontal area, kg/m. */
  readonly air: number;
  readonly rolling: number;
  /** Hardest braking the brakes themselves can do, as a share of gravity (the tires may give less). */
  readonly brakes: number;
  /** Seconds until the brakes bite (compressed air is slow). */
  readonly brakeLag: number;
  /** The engine is held back at this speed, m/s. */
  readonly topSpeed: number;
  /** Radians of body roll and pitch for one g. */
  readonly roll: number;
  readonly pitch: number;
  /** Leans instead of steering: the furthest lean, rad. */
  readonly lean?: number;
  readonly trailer?: RoadTrailerSpec;
}

/** What is under the vehicle right now. */
export interface RoadGround {
  /** 1 on dry asphalt, about 0.7 wet, 0.5 on grass. */
  grip: number;
  /** Rolling resistance added to the vehicle's own (grass about 0.06). */
  rolling: number;
  /** Uphill in the direction of travel, rad. */
  grade: number;
  /** Right side lower, rad. */
  bank: number;
}

export interface RoadVehicleInput {
  /** 0..1 */
  throttle: number;
  brake: number;
  /** Road wheel angle, rad, + right. {@link steerFor} works one out from a wish. */
  steer: number;
  reverse: boolean;
}

export function dryRoad(): RoadGround {
  return { grip: 1, rolling: 0, grade: 0, bank: 0 };
}

export function torqueAt(curve: readonly number[], rpm: number): number {
  if (rpm <= curve[0]) return curve[1];
  for (let i = 2; i < curve.length; i += 2) {
    if (rpm <= curve[i]) {
      const t = (rpm - curve[i - 2]) / (curve[i] - curve[i - 2]);
      return curve[i - 1] + (curve[i + 1] - curve[i - 1]) * t;
    }
  }
  return 0;
}

/** Side force for a slip angle: straight at first, then bending over to the most the tire can give. */
function tire(stiffness: number, slip: number, most: number): number {
  if (most <= 0) return 0;
  const x = (stiffness * slip) / most;
  return (most * x) / Math.sqrt(1 + x * x);
}

/**
 * The road wheel angle that turns the vehicle with `lateral` m/s² at its present speed (+ right). This is what makes
 * steering calm at 75 mph and light in a parking lot: the player asks for so much of a turn, not for so much wheel.
 * With the road's `bank` it also holds against the slope.
 */
export function steerFor(spec: RoadVehicleSpec, speed: number, lateral: number, bank = 0): number {
  const v2 = Math.max(speed * speed, 0.25);
  const bend = (spec.front + spec.rear) / v2;
  const under = spec.lean ? 0 : (1 / spec.cornerFront - 1 / spec.cornerRear) / G;
  const angle = lateral * bend + (lateral - G * Math.sin(bank)) * under;
  return Math.max(-spec.lock, Math.min(spec.lock, angle));
}

export class RoadVehicle {
  readonly spec: RoadVehicleSpec;
  /** Speed along its own nose and to its own right, m/s. */
  forward = 0;
  sideways = 0;
  /** rad/s, + right. */
  yawRate = 0;
  /** 0 neutral is never used: -1 reverse, 1.. forward gears. */
  gear = 1;
  rpm: number;
  /** Acceleration felt, m/s²: along the nose and to the right. */
  ax = 0;
  ay = 0;
  /** Body roll (+ leans to the right side) and pitch (+ nose up), rad. On a motorcycle `roll` is the lean. */
  roll = 0;
  pitch = 0;
  /** How far the tractor points to the right of its trailer, rad, and the trailer's own turning. */
  hitch = 0;
  trailerYawRate = 0;
  /** 0..1: how much of its grip each end uses. */
  slipFront = 0;
  slipRear = 0;
  /** The road wheels' angle and spin, rad. */
  steer = 0;
  spin = 0;
  /** Brake pressure after its lag, 0..1, and throttle as the engine sees it. */
  brake = 0;
  throttle = 0;
  /** Seconds left of a gear change. */
  shifting = 0;
  private sinceShift = 9;
  private rollRate = 0;
  private pitchRate = 0;

  constructor(spec: RoadVehicleSpec) {
    this.spec = spec;
    this.rpm = spec.idle;
  }

  /** Put it down rolling straight at `speed`, in the gear that suits. */
  reset(speed = 0): void {
    this.forward = speed;
    this.sideways = this.yawRate = this.ax = this.ay = this.roll = this.pitch = 0;
    this.hitch = this.trailerYawRate = this.slipFront = this.slipRear = 0;
    this.steer = this.brake = this.throttle = this.shifting = this.rollRate = this.pitchRate = 0;
    this.sinceShift = 9;
    this.gear = 1;
    const s = this.spec;
    const want = s.idle + (s.redline - s.idle) * 0.3;
    while (this.gear < s.gears.length && this.rpmIn(this.gear) > want) this.gear++;
    this.rpm = Math.max(s.idle, this.rpmIn(this.gear));
  }

  /** Mass of everything, kg. */
  get mass(): number {
    return this.spec.mass + (this.spec.trailer?.mass ?? 0);
  }

  rpmIn(gear: number): number {
    const ratio = gear < 0 ? this.spec.reverse : this.spec.gears[gear - 1];
    return (Math.abs(this.forward) / this.spec.wheelRadius) * ratio * RPM;
  }

  /** The largest force the engine could put on the road in this gear, N. */
  private pullIn(gear: number): number {
    const s = this.spec;
    return (torqueAt(s.torque, Math.max(s.idle, this.rpmIn(gear))) * s.gears[gear - 1] * s.driveline) / s.wheelRadius;
  }

  private shift(resist: number, reverse: boolean, dt: number): void {
    const s = this.spec;
    this.sinceShift += dt;
    if (this.shifting > 0) {
      this.shifting = Math.max(0, this.shifting - dt);
      return;
    }
    if (reverse) {
      if (this.forward < 0.5) this.gear = -1;
      return;
    }
    if (this.gear < 0) {
      if (this.forward > -0.5) this.gear = 1;
      return;
    }
    const span = s.redline - s.idle;
    const rpm = this.rpmIn(this.gear);
    const t = this.throttle;
    const up = s.idle + span * (0.26 + 0.68 * t * t);
    const down = s.idle + span * (0.05 + 0.42 * t * t);
    if (this.gear < s.gears.length && rpm > up && this.sinceShift > 0.5) {
      // Not into a gear that could not hold the speed: no hunting on a hill.
      if (rpm > s.redline * 0.985 || this.pullIn(this.gear + 1) > resist * 1.04) this.change(1);
    } else if (this.gear > 1 && this.sinceShift > 0.7) {
      const below = this.rpmIn(this.gear - 1);
      if (rpm < down && below < s.redline * 0.94 && below < up) this.change(-1);
      else if (below < s.redline * 0.9 && t > 0.6 && this.pullIn(this.gear) < resist) this.change(-1);
    }
  }

  private change(by: number): void {
    this.gear += by;
    this.shifting = this.spec.shiftTime;
    this.sinceShift = 0;
  }

  step(input: RoadVehicleInput, ground: RoadGround, dt = ROAD_VEHICLE_STEP): void {
    const s = this.spec;
    const tr = s.trailer;
    const u = this.forward;
    const speed = Math.abs(u);
    const total = this.mass;
    const weight = total * G * Math.cos(ground.grade);

    this.throttle += (Math.max(0, Math.min(1, input.throttle)) - this.throttle) * Math.min(1, dt * 12);
    this.brake += (Math.max(0, Math.min(1, input.brake)) - this.brake) * Math.min(1, dt / Math.max(dt, s.brakeLag * 0.4));
    this.steer = Math.max(-s.lock, Math.min(s.lock, input.steer));

    // What the road and the air take.
    const drag = s.air * u * speed;
    const roll = (s.rolling + ground.rolling) * weight;
    const climb = total * G * Math.sin(ground.grade);

    // Engine and gears.
    this.shift(Math.abs(drag) + roll + climb, input.reverse, dt);
    const ratio = this.gear < 0 ? s.reverse : s.gears[this.gear - 1];
    const wheelRpm = this.rpmIn(this.gear);
    const launch = s.idle + (s.redline - s.idle) * (s.converter > 0 ? 0.42 : s.lean ? 0.45 : 0.25) * this.throttle;
    const rpm = Math.max(launch, wheelRpm);
    this.rpm += (Math.min(s.redline, rpm) - this.rpm) * Math.min(1, dt * 14);
    const limit = this.gear < 0 ? 7 : s.topSpeed;
    const gas = this.throttle * Math.max(0, Math.min(1, (limit - speed) * 1.2)) * (wheelRpm > s.redline ? 0 : 1);
    let engine = 0;
    if (this.shifting <= 0) {
      const slip = rpm > 0 ? 1 - Math.min(1, wheelRpm / rpm) : 0;
      engine = torqueAt(s.torque, rpm) * gas * (1 + s.converter * slip);
      if (this.throttle < 0.05 && wheelRpm > s.idle) engine -= (s.engineBrake * wheelRpm) / s.redline;
    }
    let drive = (engine * ratio * s.driveline) / s.wheelRadius;
    if (this.gear < 0) drive = -drive;

    // Loads on the axles: standing, and what speeding up or braking moves between them.
    const base = s.front + s.rear;
    const pin = tr ? tr.mass * G * (1 - tr.toMass / tr.toAxle) : 0;
    const move = (s.mass * this.ax * s.massHeight) / base;
    const behind = s.rear - (tr ? tr.hitch : 0);
    const loadF = Math.max(0, (s.mass * G * s.rear + pin * behind) / base - move);
    const loadR = Math.max(0, (s.mass * G * s.front + pin * (base - behind)) / base + move);
    const loadT = tr ? tr.mass * G - pin : 0;
    const mu = s.grip * ground.grip;
    const mostF = mu * loadF;
    const mostR = mu * loadR;
    const mostT = mu * loadT;

    // Forces along the vehicle, each held to what its tires can give (traction control and ABS).
    const share = s.drive === 'front' ? 1 : s.drive === 'rear' ? 0 : 0.45;
    let xf = Math.max(-mostF, Math.min(mostF, drive * share)) * 0.97;
    let xr = Math.max(-mostR, Math.min(mostR, drive * (1 - share))) * 0.97;
    let xt = 0;
    const heading = u > 0.05 ? 1 : u < -0.05 ? -1 : 0;
    const wantBrake = this.brake * s.brakes * total * G;
    const loads = loadF + loadR + loadT || 1;
    const stopping = heading !== 0 ? heading : 1;
    xf -= stopping * Math.min((wantBrake * loadF) / loads, mostF * 0.96);
    // The back is braked a little less than it could be: a tail that still holds sideways stays behind.
    xr -= stopping * Math.min((wantBrake * loadR) / loads, mostR * 0.7);
    xt -= stopping * Math.min((wantBrake * loadT) / loads, mostT * 0.85);
    xf = Math.max(-mostF, Math.min(mostF, xf));
    xr = Math.max(-mostR, Math.min(mostR, xr));

    const resistF = heading * roll + drag;
    const held = (this.brake > 0.02 || this.throttle < 0.02) && speed < 0.35;
    const strength = Math.max(this.brake * s.brakes, 0.09) * total * G * Math.min(1, ground.grip * 1.4);
    if (held && Math.abs(climb) < strength && Math.sign(drive) * gas < 0.02) {
      // Standing: the brakes (or park) hold it.
      this.forward *= Math.max(0, 1 - dt * 14);
      this.sideways *= Math.max(0, 1 - dt * 20);
      this.yawRate *= Math.max(0, 1 - dt * 20);
      this.trailerYawRate *= Math.max(0, 1 - dt * 20);
      if (Math.abs(this.forward) < 0.02) this.forward = 0;
      this.settle(0, 0, dt);
      return;
    }

    const sideShare = (x: number, most: number): number => (most > 0 ? Math.sqrt(Math.max(0.1, 1 - (x / most) ** 2)) : 0);
    const rotating = s.engineInertia * (this.shifting > 0 ? 0 : (ratio / s.wheelRadius) ** 2);
    const along = s.mass * 1.03 + (speed > 0.5 ? rotating : rotating * 0.5);

    if (s.lean) {
      // Two wheels: the wish becomes a lean, and the lean becomes the turn.
      const most = Math.min(mu * G * 0.93, Math.tan(s.lean) * G) * Math.min(sideShare(xf, mostF), sideShare(xr, mostR));
      const want = Math.max(-most, Math.min(most, (u * speed * Math.tan(this.steer)) / base));
      const leanTo = Math.atan(want / G);
      const quick = 5.2;
      this.rollRate += ((leanTo - this.roll) * quick * quick - 2 * quick * this.rollRate) * dt;
      this.rollRate = Math.max(-1.7, Math.min(1.7, this.rollRate));
      this.roll += this.rollRate * dt;
      const turn = G * Math.tan(this.roll);
      const slow = Math.min(1, speed / 4);
      const kin = (u * Math.tan(this.steer)) / base;
      this.yawRate = kin * (1 - slow) + (speed > 0.1 ? (turn / Math.max(1, speed)) * Math.sign(u) : 0) * slow;
      const acc = (xf + xr - resistF - climb) / along;
      this.forward = this.cross(u, u + acc * dt, drive);
      this.sideways = 0;
      this.slipFront = this.slipRear = Math.min(1, Math.abs(turn) / (mu * G));
      this.settle(acc, turn, dt);
      return;
    }

    // Side forces.
    const v = this.sideways;
    const r = this.yawRate;
    const over = Math.max(SLIP_FLOOR, speed);
    const cs = Math.cos(this.steer);
    const sn = Math.sin(this.steer);
    const dir = u < 0 ? -1 : 1;
    const slipF = dir * this.steer - (v + s.front * r) / over;
    const slipR = -(v - s.rear * r) / over;
    const roomF = mostF * sideShare(xf, mostF);
    const roomR = mostR * sideShare(xr, mostR);
    // At a crawl the steered wheel's wish must fade with the speed, or a parked car would turn on the spot.
    const crawl = Math.min(1, speed / SLIP_FLOOR);
    const yf = tire(s.cornerFront * loadF, dir * this.steer * crawl - (v + s.front * r) / over, roomF);
    const yr = tire(s.cornerRear * loadR, slipR, roomR);
    this.slipFront = roomF > 0 ? Math.min(1, Math.abs((s.cornerFront * loadF * slipF * crawl) / roomF)) : 0;
    this.slipRear = roomR > 0 ? Math.min(1, Math.abs((s.cornerRear * loadR * slipR) / roomR)) : 0;

    const bankPull = G * Math.sin(ground.bank);
    const x1 = xf * cs - yf * sn + xr - resistF - (climb * s.mass) / total;
    const y1 = yf * cs + xf * sn + yr + s.mass * bankPull;
    let n1 = s.front * (yf * cs + xf * sn) - s.rear * yr;
    // Stability control: when the tail steps out, brake one side against it.
    const beta = speed > 6 ? v / speed : 0;
    if (Math.abs(beta) > 0.05 && Math.sign(beta) !== Math.sign(r)) {
      n1 -= r * s.inertia * 5 * Math.min(1, (Math.abs(beta) - 0.05) * 14);
    }

    let au: number;
    let av: number;
    let ar: number;
    if (tr) {
      const c = Math.cos(this.hitch);
      const k = Math.sin(this.hitch);
      const rt = this.trailerYawRate;
      const hv = v - tr.hitch * r;
      const side = u * k + hv * c - tr.toAxle * rt;
      const y2 = tire(tr.corner * loadT, -side / over, mostT * sideShare(xt, mostT));
      const m2 = tr.mass;
      const x2 = xt - (climb * m2) / total;
      const gap = tr.toAxle - tr.toMass;
      const side2 = y2 + m2 * bankPull;
      const p = 1 / along;
      const q = 1 / s.mass + (tr.hitch * tr.hitch) / s.inertia;
      const ax0 = x1 * p + tr.hitch * r * r;
      const ay0 = y1 / s.mass - (tr.hitch * n1) / s.inertia;
      // Both bodies must agree on how the hitch moves: two equations for the force in it.
      const a11 = p * c * c + q * k * k + 1 / m2;
      const a12 = (p - q) * c * k;
      const a22 = p * k * k + q * c * c + 1 / m2 + (tr.toMass * tr.toMass) / tr.inertia;
      const b1 = x2 / m2 - tr.toMass * rt * rt - (ax0 * c - ay0 * k);
      const b2 = side2 / m2 - (tr.toMass * gap * y2) / tr.inertia - (ax0 * k + ay0 * c);
      const det = a11 * a22 - a12 * a12;
      const ht = (b1 * a22 - b2 * a12) / det;
      const hn = (a11 * b2 - a12 * b1) / det;
      const hx = ht * c + hn * k;
      const hy = -ht * k + hn * c;
      au = (x1 + hx) * p;
      av = (y1 + hy) / s.mass;
      ar = (n1 - tr.hitch * hy) / s.inertia;
      this.trailerYawRate = rt + ((-tr.toMass * hn - gap * y2) / tr.inertia) * dt;
    } else {
      au = x1 / along;
      av = y1 / s.mass;
      ar = n1 / s.inertia;
    }

    this.forward = this.cross(u, u + (au + v * r) * dt, drive);
    this.sideways = v + (av - u * r) * dt;
    this.yawRate = r + ar * dt;
    if (tr) {
      this.hitch += (this.yawRate - this.trailerYawRate) * dt;
      if (Math.abs(this.hitch) > tr.maxAngle) {
        this.hitch = Math.sign(this.hitch) * tr.maxAngle;
        const mean = (this.yawRate * s.inertia + this.trailerYawRate * tr.inertia) / (s.inertia + tr.inertia);
        this.yawRate = this.trailerYawRate = mean;
      }
    }
    this.settle(au, av, dt);
  }

  /** Brakes stop a vehicle; they never push it the other way. */
  private cross(was: number, now: number, drive: number): number {
    if (was !== 0 && Math.sign(now) !== Math.sign(was) && this.brake > 0.02 && Math.sign(drive) !== Math.sign(now)) return 0;
    return now;
  }

  private settle(ax: number, ay: number, dt: number): void {
    const s = this.spec;
    this.ax += (ax - this.ax) * Math.min(1, dt * 10);
    this.ay += (ay - this.ay) * Math.min(1, dt * 14);
    const w = 9;
    this.pitchRate += (((s.pitch * this.ax) / G - this.pitch) * w * w - 1.1 * w * this.pitchRate) * dt;
    this.pitch += this.pitchRate * dt;
    if (!s.lean) {
      this.rollRate += (((-s.roll * this.ay) / G - this.roll) * w * w - 1.1 * w * this.rollRate) * dt;
      this.roll += this.rollRate * dt;
    } else if (this.forward === 0) {
      this.roll *= Math.max(0, 1 - dt * 6);
      this.rollRate = 0;
    }
    this.spin = (this.spin + (this.forward / s.wheelRadius) * dt) % (Math.PI * 2);
  }
}

/** Where a vehicle is on a flat place. `heading` as three.js' `rotation.y` for a nose along +Z: the nose points along (sin, cos). */
export interface PlanePose {
  x: number;
  z: number;
  heading: number;
}

export function moveInPlane(pose: PlanePose, car: RoadVehicle, dt = ROAD_VEHICLE_STEP): void {
  const sn = Math.sin(pose.heading);
  const cs = Math.cos(pose.heading);
  // Facing (sin, cos), the right hand is (-cos, sin).
  pose.x += (sn * car.forward - cs * car.sideways) * dt;
  pose.z += (cs * car.forward + sn * car.sideways) * dt;
  pose.heading -= car.yawRate * dt;
}

/** Where a vehicle is on a road: meters along it in the direction of travel, meters right of its middle, and how far its nose points to the right of the road. */
export interface RoadPose {
  along: number;
  offset: number;
  angle: number;
}

/** `bend`: how sharply the road turns, 1/m, + to the right. */
export function moveAlongRoad(pose: RoadPose, car: RoadVehicle, bend: number, dt = ROAD_VEHICLE_STEP): void {
  const sn = Math.sin(pose.angle);
  const cs = Math.cos(pose.angle);
  const on = (car.forward * cs - car.sideways * sn) / Math.max(0.2, 1 - pose.offset * bend);
  pose.along += on * dt;
  pose.offset += (car.forward * sn + car.sideways * cs) * dt;
  pose.angle += (car.yawRate - bend * on) * dt;
}
