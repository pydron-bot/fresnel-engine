/**
 * Authentic 1:1 Port of Original Curbside's Multi-Circle Vehicle Collisions, PIT Spin-Out Physics,
 * 4-Mode Police Pursuit Controller (`route | chase | ram | pit | box`), Scaling Police Force
 * (`UNITS_BY_STARS = [0,2,3,4,6,7]`) & Exact Multi-Circle `BustMeter`
 * (`examples/curbside-city/curbsidePhysics.ts`).
 */
import type { CollisionWorld, RoadEdge, RoadGraph } from '../../src/index';
import type { VehicleArchetype } from './economy';

export interface MultiCircleBody {
  radius: number;
  offsets: readonly number[];
  reach: number;
  mass: number;
}

/** Exact multi-circle vehicle footprints matching original Curbside (`VEHICLE_BODIES`). */
export const MULTI_CIRCLE_BODIES: Readonly<Record<string, MultiCircleBody>> = {
  default:       { radius: 0.98, offsets: [-1.38, 0, 1.38], reach: 2.36, mass: 1.0 },
  compact:       { radius: 0.88, offsets: [-1.12, 0, 1.12], reach: 2.0,  mass: 0.85 },
  sports:        { radius: 0.96, offsets: [-1.36, 0, 1.36], reach: 2.32, mass: 0.95 },
  muscle:        { radius: 1.0,  offsets: [-1.42, 0, 1.42], reach: 2.42, mass: 1.15 },
  police:        { radius: 0.98, offsets: [-1.38, 0, 1.38], reach: 2.36, mass: 1.15 },
  police_suv:    { radius: 1.02, offsets: [-1.48, 0, 1.55], reach: 2.57, mass: 1.45 },
  swat:          { radius: 1.18, offsets: [-1.86, 0, 2.07], reach: 3.25, mass: 2.2 },
  cop_bike:      { radius: 0.45, offsets: [-0.64, 0, 0.66], reach: 1.11, mass: 0.5 },
  scooter:       { radius: 0.42, offsets: [-0.58, 0, 0.60], reach: 1.02, mass: 0.4 },
  limo:          { radius: 1.02, offsets: [-2.1, -0.7, 0.7, 2.1], reach: 3.12, mass: 1.6 },
  bus:           { radius: 1.24, offsets: [-4.2, -1.4, 1.4, 4.2], reach: 5.44, mass: 3.0 },
  firetruck:     { radius: 1.22, offsets: [-3.4, -1.1, 1.1, 3.4], reach: 4.62, mass: 2.8 },
  garbage_truck: { radius: 1.2,  offsets: [-2.8, 0, 2.8], reach: 4.0, mass: 2.5 },
  ambulance:     { radius: 1.08, offsets: [-1.75, 0, 1.75], reach: 2.83, mass: 1.55 },
};

export function getMultiCircleBody(arch: string): MultiCircleBody {
  return MULTI_CIRCLE_BODIES[arch] ?? MULTI_CIRCLE_BODIES.default;
}

export interface PhysicsCarState {
  x: number;
  z: number;
  vx: number;
  vz: number;
  heading: number;
  yawRate: number;
  spin: number;
  /** 0..1 loose rear during handbrake power-slide (drift). */
  slide?: number;
  /** 0..1 burnout launch charge when holding handbrake + gas from standstill. */
  burnout?: number;
  /** Remaining burnout launch boost seconds. */
  launchTime?: number;
  archetype: VehicleArchetype;
  maxSpeed: number;
  accel: number;
  brakeDecel: number;
  steerRate: number;
  latAccel: number;
  health: number;
}

export interface PursuitInput {
  throttle: number;
  steer: number;
  handbrake: boolean;
  boost?: boolean;
}

/** Exact Curbside vehicle handling specs (`src/entities/vehicle.ts`) for authentic player driving feel! */
export interface CurbsideHandlingSpec {
  maxSpeed: number;
  maxReverseSpeed: number;
  accel: number;
  reverseAccel: number;
  brakeDecel: number;
  handbrakeDecel: number;
  drag: number;
  rollingResistance: number;
  steerRate: number;
  steerFullSpeed: number;
  steerFalloffSpeed: number;
  steerResponse: number;
  grip: number;
  handbrakeGrip: number;
  handbrakeYawBoost: number;
  latAccel: number;
  driftGrip: number;
  driftRecover: number;
  driftCarry: number;
}

const SEDAN_HANDLING: CurbsideHandlingSpec = {
  maxSpeed: 33, maxReverseSpeed: 9, accel: 14, reverseAccel: 7,
  brakeDecel: 26, handbrakeDecel: 6, drag: 0.04, rollingResistance: 1.2,
  steerRate: 2.6, steerFullSpeed: 6, steerFalloffSpeed: 30, steerResponse: 10,
  grip: 9, handbrakeGrip: 1.4, handbrakeYawBoost: 1.5, latAccel: 21,
  driftGrip: 2.5, driftRecover: 2.2, driftCarry: 0.35,
};

export const CURBSIDE_HANDLING: Readonly<Record<string, CurbsideHandlingSpec>> = {
  sedan: SEDAN_HANDLING,
  compact: { ...SEDAN_HANDLING, maxSpeed: 30, accel: 13, steerRate: 2.9, steerResponse: 12, grip: 9.5, latAccel: 22 },
  sports: {
    ...SEDAN_HANDLING,
    maxSpeed: 42, accel: 20, brakeDecel: 30, steerRate: 3.0, steerResponse: 15,
    grip: 10.5, handbrakeGrip: 1.1, handbrakeYawBoost: 1.6, latAccel: 26,
    driftGrip: 2.4, driftRecover: 1.8, driftCarry: 0.42,
  },
  muscle: {
    ...SEDAN_HANDLING,
    maxSpeed: 39, accel: 22, brakeDecel: 26, steerRate: 2.75, steerResponse: 12,
    grip: 8.6, handbrakeGrip: 1.0, handbrakeYawBoost: 1.7, latAccel: 22,
    driftGrip: 2.0, driftRecover: 1.6, driftCarry: 0.45,
  },
  police: { ...SEDAN_HANDLING, maxSpeed: 36, accel: 18, brakeDecel: 28, steerRate: 2.75, steerResponse: 11.5, latAccel: 24 },
  police_suv: { ...SEDAN_HANDLING, maxSpeed: 34, accel: 16, brakeDecel: 24, steerRate: 2.4, steerResponse: 9, latAccel: 20 },
  swat: { ...SEDAN_HANDLING, maxSpeed: 28, accel: 11, brakeDecel: 20, steerRate: 1.9, steerResponse: 6.5, latAccel: 15 },
  cop_bike: {
    ...SEDAN_HANDLING,
    maxSpeed: 38, maxReverseSpeed: 3, accel: 26, reverseAccel: 3, brakeDecel: 28,
    steerRate: 3.4, steerFullSpeed: 3, steerFalloffSpeed: 30, steerResponse: 15,
    grip: 12, handbrakeGrip: 2.6, handbrakeYawBoost: 1.5, latAccel: 30, driftGrip: 4.5, driftCarry: 0.35,
  },
  van: { ...SEDAN_HANDLING, maxSpeed: 27, accel: 11, brakeDecel: 19, steerRate: 2.1, steerResponse: 6, grip: 7.5, latAccel: 16 },
  bus: { ...SEDAN_HANDLING, maxSpeed: 24, accel: 7.5, brakeDecel: 15, steerRate: 1.55, steerResponse: 4.5, grip: 7.0, latAccel: 12 },
  firetruck: { ...SEDAN_HANDLING, maxSpeed: 28, accel: 10, brakeDecel: 18, steerRate: 1.75, steerResponse: 5.5, grip: 7.5, latAccel: 14 },
};

export function getCurbsideHandling(arch: string): CurbsideHandlingSpec {
  return CURBSIDE_HANDLING[arch] ?? SEDAN_HANDLING;
}

/**
 * Exact 1:1 port of Original Curbside's player `stepVehicle` (`src/entities/vehicle.ts`):
 *  - True cornering grip limit (`latAccel / speed`) + understeer speed scrub
 *  - Handbrake drift (`slide ∈ [0,1]`), counter-steer stabilization & `driftCarry` forward transfer
 *  - Standstill burnout charge (`handbrake + gas`) -> burnout launch boost & donuts
 *  - Nitro (`BOOST_ACCEL = 1.7`, `BOOST_TOP_SPEED = 1.25`) + PIT spin-out tail-swap!
 */
export function stepCurbsidePlayerVehicle(s: PhysicsCarState, c: PursuitInput, dt: number): void {
  const safeDt = Math.min(0.04, Math.max(0.001, dt));
  const spec = getCurbsideHandling(s.archetype);
  const throttle = Math.max(-1, Math.min(1, c.throttle));
  const steer = Math.max(-1, Math.min(1, c.steer));
  const boost = c.boost === true && throttle > 0;
  const spin = Math.max(0, Math.min(1, s.spin));
  let slide = s.slide ?? 0;
  let burnout = s.burnout ?? 0;
  let launchTime = s.launchTime ?? 0;

  const fx = Math.sin(s.heading);
  const fz = Math.cos(s.heading);
  const lx = Math.cos(s.heading);
  const lz = -Math.sin(s.heading);

  let vF = s.vx * fx + s.vz * fz;
  let vL = s.vx * lx + s.vz * lz;

  const decay = (v: number, amt: number) => (Math.abs(v) <= amt ? 0 : v - Math.sign(v) * amt);

  // Burnout charge & launch
  const burning = c.handbrake && throttle > 0.5 && Math.abs(vF) < 2.5;
  if (burning) {
    burnout = Math.min(1, burnout + safeDt / 0.9);
  } else if (burnout > 0) {
    if (!c.handbrake && throttle > 0.3 && burnout > 0.25) launchTime = 1.4 * burnout;
    burnout = 0;
  }
  if (launchTime > 0) launchTime = throttle > 0 ? Math.max(0, launchTime - safeDt) : 0;

  // Longitudinal engine + drag + braking
  const top = spec.maxSpeed * (boost ? 1.25 : 1);
  const accel = spec.accel * (boost ? 1.7 : 1) * (launchTime > 0 ? 1.75 : 1) * (1 - 0.65 * spin);
  const brakeDecel = spec.brakeDecel * (1 - 0.65 * spin);
  const net = accel - spec.drag * top;
  const limit = net > 1e-6 ? (accel * top) / net : top * 4;

  if (burning) {
    vF = decay(vF, 14 * safeDt);
  } else if (throttle > 0) {
    if (vF < -0.5) vF = decay(vF, brakeDecel * throttle * safeDt);
    else vF += accel * throttle * Math.max(0, 1 - vF / limit) * safeDt;
  } else if (throttle < 0) {
    if (vF > 0.5) vF = decay(vF, brakeDecel * -throttle * safeDt);
    else vF += spec.reverseAccel * throttle * Math.max(0, 1 + vF / spec.maxReverseSpeed) * safeDt;
  }
  if (c.handbrake && !burning) vF = decay(vF, spec.handbrakeDecel * safeDt);
  vF -= vF * spec.drag * safeDt;
  if (throttle === 0) vF = decay(vF, spec.rollingResistance * safeDt);

  // Drift state (`slide`)
  const absF = Math.abs(vF);
  if (c.handbrake && absF > 4) slide = 1;
  else if (slide > 0) {
    const straight = Math.abs(vL) < 0.15 * Math.max(4, absF);
    const rate = spec.driftRecover * (throttle > 0.5 ? 0.3 : 1) * (straight ? 4 : 1);
    slide = Math.max(0, slide - rate * safeDt);
  }

  // Lateral grip & power-slide forward transfer
  let grip = c.handbrake ? spec.handbrakeGrip : spec.grip + (spec.driftGrip - spec.grip) * slide;
  if (spin > 0) grip += (Math.min(grip, 1.5) - grip) * spin;
  const vL0 = vL;
  vL *= Math.exp(-grip * safeDt);
  if (slide > 0 && throttle > 0 && vF > 0) {
    vF = Math.min(Math.max(vF, top), vF + Math.abs(vL0 - vL) * spec.driftCarry * slide * throttle);
  }

  // Speed-sensitive steering + latAccel cornering limit + donuts + PIT tail-swap
  let targetYaw: number;
  let response = spec.steerResponse;
  if (burning) {
    targetYaw = -steer * 2.3;
  } else {
    const lowSpeedFactor = Math.min(1, absF / spec.steerFullSpeed);
    const highSpeedFactor = 1 / (1 + Math.max(0, absF - spec.steerFullSpeed) / spec.steerFalloffSpeed);
    const dir = vF >= 0 ? 1 : -1;
    targetYaw = -steer * spec.steerRate * lowSpeedFactor * highSpeedFactor * dir;
    if (c.handbrake) targetYaw *= spec.handbrakeYawBoost;
    const cap = (spec.latAccel / Math.max(1, absF)) * (1 + 1.4 * slide);
    const want = Math.abs(targetYaw);
    if (want > cap) {
      targetYaw = Math.sign(targetYaw) * cap;
      if (slide < 0.5 && spin < 0.5) vF = decay(vF, 5 * Math.min(1, want / cap - 1) * safeDt);
    }
    response *= 1 + 0.4 * slide;
  }

  if (spin > 0) {
    const hold = 1 - spin;
    s.yawRate += (targetYaw - s.yawRate) * Math.min(1, response * hold * hold * safeDt);
    s.yawRate -= s.yawRate * 0.6 * spin * safeDt;
    if (vF > 0) {
      const sp = Math.max(1, Math.hypot(vF, vL0));
      s.yawRate -= 1.1 * spin * (vL0 / sp) * Math.max(sp, 18) * safeDt;
    }
    const rec = 0.7 * (absF < 3 && Math.abs(vL) < 3 ? 4 : 1);
    s.spin = Math.max(0, spin - rec * safeDt);
  } else {
    s.yawRate += (targetYaw - s.yawRate) * Math.min(1, response * safeDt);
  }
  s.heading = wrapAngle(s.heading + s.yawRate * safeDt);

  // Rebuild world velocity from PRE-rotation axes (creates natural tyre slip that grip resolves next frame!)
  s.vx = fx * vF + lx * vL;
  s.vz = fz * vF + lz * vL;
  s.x += s.vx * safeDt;
  s.z += s.vz * safeDt;
  s.slide = slide;
  s.burnout = burnout;
  s.launchTime = launchTime;
}

/**
 * Directional screen-stick driving helper (exact Original Curbside mobile driving feel):
 * Push the virtual thumbstick in ANY direction on the overhead screen to steer & drive smoothly there!
 */
export function screenStickToCarControls(
  heading: number,
  stickX: number,
  stickY: number,
  forwardSpeed: number,
): { throttle: number; steer: number } {
  const mag = Math.hypot(stickX, stickY);
  if (mag < 0.14) return { throttle: 0, steer: 0 };
  // Screen-right = +X, Screen-up (`stickY > 0`) = world -Z
  const desiredHeading = Math.atan2(stickX, -stickY);
  const diff = wrapAngle(desiredHeading - heading);
  // If pointing almost directly behind us while slow, reverse cleanly instead of spinning in circles
  if (Math.abs(diff) > 2.45 && forwardSpeed < 3.5) {
    const revDiff = wrapAngle(desiredHeading - wrapAngle(heading + Math.PI));
    return {
      throttle: -Math.min(1, mag),
      steer: Math.max(-1, Math.min(1, revDiff * 1.4)),
    };
  }
  const steer = Math.max(-1, Math.min(1, -diff * 1.65));
  const align = Math.max(0.25, Math.cos(diff * 0.75));
  return { throttle: Math.min(1, mag) * align, steer };
}

/** Exact Original Curbside snappy screen-relative on-foot movement (`entities/pedestrian.ts`). */
export function stepCurbsidePedestrian(
  s: { x: number; z: number; vx: number; vz: number; heading: number },
  moveX: number,
  moveY: number,
  sprint: boolean,
  dt: number,
): number {
  const safeDt = Math.min(0.05, Math.max(0.001, dt));
  let mag = Math.hypot(moveX, moveY);
  let dx = 0, dz = 0;
  if (mag > 0.06) {
    dx = moveX / mag;
    dz = -moveY / mag; // screen-up is world -Z
    mag = Math.min(1, mag);
  } else {
    mag = 0;
  }
  // Full-deflection stick sprints smoothly just like Curbside touch controls
  const speedTarget = mag * (sprint || mag > 0.72 ? 6.4 : 2.8);
  const tx = dx * speedTarget;
  const tz = dz * speedTarget;
  const ex = tx - s.vx, ez = tz - s.vz;
  const err = Math.hypot(ex, ez);
  const maxDelta = 32 * safeDt; // crisp instant starts & stops (`accel = 30+`)
  if (err <= maxDelta) {
    s.vx = tx; s.vz = tz;
  } else {
    s.vx += (ex / err) * maxDelta;
    s.vz += (ez / err) * maxDelta;
  }
  if (mag > 0) {
    const target = Math.atan2(dx, dz);
    const diff = wrapAngle(target - s.heading);
    const maxTurn = 14 * safeDt;
    s.heading = wrapAngle(s.heading + Math.max(-maxTurn, Math.min(maxTurn, diff)));
  }
  s.x += s.vx * safeDt;
  s.z += s.vz * safeDt;
  return Math.hypot(s.vx, s.vz);
}

export type PursuitMode = 'route' | 'chase' | 'ram' | 'pit' | 'box';

export function wrapAngle(a: number): number {
  let r = a;
  while (r > Math.PI) r -= Math.PI * 2;
  while (r < -Math.PI) r += Math.PI * 2;
  return r;
}

/** Exact Curbside `stepVehicle` with realistic lateral grip & PIT spin-out loss of traction! */
export function stepCurbsideVehicle(s: PhysicsCarState, inp: PursuitInput, dt: number): void {
  const safeDt = Math.min(0.04, Math.max(0.001, dt));
  const fx = Math.sin(s.heading);
  const fz = Math.cos(s.heading);
  const rx = fz;
  const rz = -fx;

  let vF = s.vx * fx + s.vz * fz;
  let vL = s.vx * rx + s.vz * rz;

  const spin = Math.max(0, Math.min(1, s.spin));
  const powerScale = 1 - (1 - 0.35) * spin;

  // Longitudinal acceleration / braking
  if (inp.throttle > 0.02) {
    if (vF < -0.5) vF += s.brakeDecel * safeDt;
    else vF += inp.throttle * s.accel * powerScale * safeDt;
  } else if (inp.throttle < -0.02) {
    if (vF > 0.5) vF -= s.brakeDecel * safeDt;
    else vF += inp.throttle * (s.accel * 0.65) * powerScale * safeDt;
  } else {
    vF *= Math.exp(-safeDt * 1.45);
  }
  if (inp.handbrake) {
    vF *= Math.exp(-safeDt * 3.8);
  }
  vF = Math.max(-9.5, Math.min(s.maxSpeed, vF));

  // Lateral grip drops drastically during handbrake or PIT spin-out (`SPIN_GRIP = 1.5`)
  const baseGrip = inp.handbrake ? Math.min(s.latAccel, 6.5) : s.latAccel;
  const grip = baseGrip + (Math.min(baseGrip, 1.5) - baseGrip) * spin;
  const latDrop = Math.min(Math.abs(vL), grip * safeDt);
  vL -= Math.sign(vL) * latDrop;

  // Steering & yaw dynamics (authority fades quadratically during spin-out!)
  const speedFrac = Math.min(1, Math.abs(vF) / 4.2);
  const targetYaw = -inp.steer * s.steerRate * speedFrac * (vF >= -0.1 ? 1 : -1) * (inp.handbrake ? 1.35 : 1);
  const hold = 1 - spin;
  s.yawRate += (targetYaw - s.yawRate) * Math.min(1, 11 * hold * hold * safeDt);
  s.yawRate -= s.yawRate * 0.6 * spin * safeDt;

  // Tail-swap torque during PIT spin-out while rolling forward
  const sp = Math.hypot(vF, vL);
  if (spin > 0.01 && vF > 0.5 && sp > 0.5) {
    s.yawRate -= 1.1 * spin * (vL / sp) * Math.max(sp, 18) * safeDt;
  }

  s.heading = wrapAngle(s.heading + s.yawRate * safeDt);
  const nfx = Math.sin(s.heading);
  const nfz = Math.cos(s.heading);
  const nrx = nfz;
  const nrz = -nfx;
  s.vx = nfx * vF + nrx * vL;
  s.vz = nfz * vF + nrz * vL;
  s.x += s.vx * safeDt;
  s.z += s.vz * safeDt;

  // Spin recovery (4× faster once nearly stopped)
  if (s.spin > 0) {
    const recMult = Math.abs(vF) < 3 && Math.abs(vL) < 3 ? 4 : 1;
    s.spin = Math.max(0, s.spin - 0.7 * recMult * safeDt);
  }
}

/** Exact Curbside multi-circle static wall collision with bounce, scrub & glancing wall alignment! */
export function resolveVehicleStaticWalls(s: PhysicsCarState, collision: CollisionWorld): { hit: boolean; impact: number } {
  const body = getMultiCircleBody(s.archetype);
  const fx = Math.sin(s.heading);
  const fz = Math.cos(s.heading);
  let anyHit = false;
  let maxImpact = 0;

  for (let pass = 0; pass < 2; pass++) {
    for (let i = 0; i < body.offsets.length; i++) {
      const off = body.offsets[i];
      const cx = s.x + fx * off;
      const cz = s.z + fz * off;
      const res = collision.resolveCircle(cx, cz, body.radius);
      if (!res.hit) continue;
      anyHit = true;
      s.x += res.x - cx;
      s.z += res.z - cz;

      const vn = s.vx * res.normalX + s.vz * res.normalZ;
      if (vn < 0) {
        const impact = -vn;
        if (impact > maxImpact) maxImpact = impact;
        const hard = Math.min(1, impact / 10);
        const keep = 1 - 0.45 * hard * hard;
        // Separate normal & tangential components
        const tx = s.vx - vn * res.normalX;
        const tz = s.vz - vn * res.normalZ;
        const bounce = -0.25 * vn;
        s.vx = tx * keep + res.normalX * bounce;
        s.vz = tz * keep + res.normalZ * bounce;

        // Glancing wall alignment (`noseIn ∈ (0, 0.64)` ~40°)
        const noseIn = -(fx * res.normalX + fz * res.normalZ);
        if (noseIn > 0 && noseIn < 0.64) {
          const left = fx * res.normalZ - fz * res.normalX;
          s.yawRate = s.yawRate * (1 - 0.5 * hard) + Math.sign(left || 1) * Math.asin(noseIn) * 7 * 0.25;
        }
      }
    }
  }
  return { hit: anyHit, impact: maxImpact };
}

/** Apply Curbside angular `twist` & PIT spin-out trigger on rear-quarter lateral impact! */
function applyImpactTwist(
  s: PhysicsCarState,
  body: MultiCircleBody,
  contactX: number,
  contactZ: number,
  dvx: number,
  dvz: number,
): boolean {
  const rx = contactX - s.x;
  const rz = contactZ - s.z;
  const fx = Math.sin(s.heading);
  const fz = Math.cos(s.heading);
  const k2 = (body.reach * body.reach) / 3;
  const kick = Math.max(-6, Math.min(6, (0.5 * (dvx * rz - dvz * rx)) / Math.max(0.5, k2)));
  s.yawRate = Math.max(-6, Math.min(6, s.yawRate + kick));

  // PIT spin trigger: rear quarter behind -0.35 * reach + strong lateral dv while rolling forward!
  const along = rx * fx + rz * fz;
  if (along <= -0.35 * body.reach) {
    const dvMag = Math.hypot(dvx, dvz);
    const side = Math.abs(dvx * fz - dvz * fx);
    const vF = s.vx * fx + s.vz * fz;
    const rolling = (vF - 4) / (9 - 4);
    if (side >= 1.2 && side >= 0.85 * dvMag && rolling > 0) {
      const prevSpin = s.spin;
      s.spin = Math.max(s.spin, Math.min(1, s.spin + side / 2.4, rolling));
      return s.spin >= 0.5 && prevSpin < 0.5;
    }
  }
  return false;
}

/** Exact Curbside multi-circle car-vs-car impulse collision + PIT spin-out! */
export function collideMultiCircleVehicles(
  a: PhysicsCarState,
  b: PhysicsCarState,
  slop = 0,
): { collided: boolean; impact: number; pitTriggeredOnA: boolean; pitTriggeredOnB: boolean } {
  const ba = getMultiCircleBody(a.archetype);
  const bb = getMultiCircleBody(b.archetype);
  const quickR = ba.reach + bb.reach + slop;
  if (Math.hypot(a.x - b.x, a.z - b.z) > quickR) {
    return { collided: false, impact: 0, pitTriggeredOnA: false, pitTriggeredOnB: false };
  }

  const afx = Math.sin(a.heading), afz = Math.cos(a.heading);
  const bfx = Math.sin(b.heading), bfz = Math.cos(b.heading);
  const minDist = ba.radius + bb.radius + slop;

  let bestPen = 0;
  let bestNx = 1, bestNz = 0;
  let bestCx = 0, bestCz = 0;

  for (let i = 0; i < ba.offsets.length; i++) {
    const ax = a.x + afx * ba.offsets[i];
    const az = a.z + afz * ba.offsets[i];
    for (let j = 0; j < bb.offsets.length; j++) {
      const bx = b.x + bfx * bb.offsets[j];
      const bz = b.z + bfz * bb.offsets[j];
      const dx = ax - bx;
      const dz = az - bz;
      const d2 = dx * dx + dz * dz;
      if (d2 < minDist * minDist) {
        const d = Math.sqrt(Math.max(1e-6, d2));
        const pen = minDist - d;
        if (pen > bestPen) {
          bestPen = pen;
          bestNx = dx / d;
          bestNz = dz / d;
          bestCx = (ax + bx) * 0.5;
          bestCz = (az + bz) * 0.5;
        }
      }
    }
  }

  if (bestPen <= 0) {
    return { collided: false, impact: 0, pitTriggeredOnA: false, pitTriggeredOnB: false };
  }

  // Pure touch query (slop > 0 for BustMeter check without impulse)
  if (slop > 0) {
    return { collided: true, impact: 0, pitTriggeredOnA: false, pitTriggeredOnB: false };
  }

  const ia = 1 / ba.mass;
  const ib = 1 / bb.mass;
  const invSum = ia + ib;
  const shareA = ia / invSum;
  const shareB = ib / invSum;

  // Separate penetration cleanly
  a.x += bestNx * bestPen * shareA;
  a.z += bestNz * bestPen * shareA;
  b.x -= bestNx * bestPen * shareB;
  b.z -= bestNz * bestPen * shareB;

  const rvx = a.vx - b.vx;
  const rvz = a.vz - b.vz;
  const vRel = rvx * bestNx + rvz * bestNz;
  if (vRel >= 0) {
    return { collided: true, impact: 0, pitTriggeredOnA: false, pitTriggeredOnB: false };
  }

  // Restitution = 0.35 (exact Curbside CAR_RESTITUTION)
  const j = (-(1 + 0.35) * vRel) / invSum;
  const dvAx = bestNx * j * ia;
  const dvAz = bestNz * j * ia;
  const dvBx = -bestNx * j * ib;
  const dvBz = -bestNz * j * ib;

  a.vx += dvAx; a.vz += dvAz;
  b.vx += dvBx; b.vz += dvBz;

  if (a.spin === 0) a.yawRate *= 0.7;
  if (b.spin === 0) b.yawRate *= 0.7;
  const pitA = applyImpactTwist(a, ba, bestCx, bestCz, dvAx, dvAz);
  const pitB = applyImpactTwist(b, bb, bestCx, bestCz, dvBx, dvBz);

  return { collided: true, impact: -vRel, pitTriggeredOnA: pitA, pitTriggeredOnB: pitB };
}

/** Exact Curbside 4-Mode Pursuit AI Controller (`route | chase | ram | pit | box`)! */
export interface PursuitQuarry {
  x: number;
  z: number;
  vx: number;
  vz: number;
  heading: number;
  inCar: boolean;
  /** Unobstructed direct line-of-sight from THIS unit (`u.direct && police.seen`). */
  seen: boolean;
  /** Whether dispatch/radio currently knows the target's position (`police.seen || tracked`). */
  known?: boolean;
}

export type CruiserDazeKind = 'none' | 'crawl' | 'stop' | 'wrongTurn';

export interface CruiserDazeState {
  kind: CruiserDazeKind;
  timer: number;
  turnBias: number;
}

const BOX_SLOTS: ReadonlyArray<readonly [across: number, along: number]> = [
  [0, 10],
  [-3.5, 0],
  [3.5, 0],
  [-4, 6],
  [4, 6],
];

export const CRUISE_BY_STARS = [0, 20, 22, 25, 26, 27] as const;

export class CurbsidePursuitAI {
  mode: PursuitMode = 'chase';
  ramCooldown = 0;
  stuckTimer = 0;
  reverseTimer = 0;
  reverseSign = 1;
  reverseAttempts = 0;
  routePts: { x: number; z: number }[] = [];
  routeNodes: number[] = [];
  curEdge: RoadEdge | null = null;
  nextEdge: RoadEdge | null = null;
  routeGoalNode = -1;
  routeRefresh = 0;
  daze: CruiserDazeState = { kind: 'none', timer: 0, turnBias: 0 };

  reset(edge: RoadEdge | null = null): void {
    this.mode = 'route';
    this.ramCooldown = 0;
    this.stuckTimer = 0;
    this.reverseTimer = 0;
    this.reverseAttempts = 0;
    this.routePts = [];
    this.routeNodes = [];
    this.curEdge = edge;
    this.nextEdge = null;
    this.routeGoalNode = -1;
    this.routeRefresh = 0;
    this.daze = { kind: 'none', timer: 0, turnBias: 0 };
  }

  get isHopeless(): boolean {
    return this.reverseAttempts >= 6;
  }

  triggerSmokeDaze(roll: number): void {
    if (this.daze.timer > 1.2) return;
    const kind: CruiserDazeKind = roll < 0.34 ? 'crawl' : roll < 0.67 ? 'stop' : 'wrongTurn';
    this.daze = {
      kind,
      timer: 3.5,
      turnBias: roll < 0.83 ? -0.65 : 0.65,
    };
  }

  /** Find the closest directed `RoadEdge` aligned with or near `(x, z, heading)`. */
  private snapToBestEdge(x: number, z: number, heading: number, graph: RoadGraph): RoadEdge | null {
    if (graph.edges.length === 0) return null;
    const fx = Math.sin(heading), fz = Math.cos(heading);
    let best: RoadEdge | null = null;
    let bestScore = Infinity;
    for (let i = 0; i < graph.edges.length; i++) {
      const e = graph.edges[i];
      const a = graph.nodes[e.from];
      const relX = x - a.x, relZ = z - a.z;
      const along = Math.max(0, Math.min(e.length, relX * e.dx + relZ * e.dz));
      // Measure distance to right-hand lane (`rx = -e.dz, rz = e.dx`, offset 2.6m)
      const lx = a.x + e.dx * along - e.dz * 2.6;
      const lz = a.z + e.dz * along + e.dx * 2.6;
      const d = Math.hypot(x - lx, z - lz);
      const align = fx * e.dx + fz * e.dz; // +1 same direction, -1 oncoming
      const penalty = align < -0.2 ? 18 : (1 - align) * 4.5;
      const score = d + penalty;
      if (score < bestScore) {
        bestScore = score;
        best = e;
      }
    }
    return best;
  }

  /** Compute right-hand lane lookahead aim point & corner-safe speed along `RoadGraph` lanes! */
  private computeLaneRouteAim(
    car: PhysicsCarState,
    goalX: number,
    goalZ: number,
    baseCruise: number,
    graph: RoadGraph,
  ): { aimX: number; aimZ: number; want: number } {
    if (graph.edges.length === 0) {
      return { aimX: goalX, aimZ: goalZ, want: baseCruise };
    }
    if (!this.curEdge) {
      this.curEdge = this.snapToBestEdge(car.x, car.z, car.heading, graph);
    }
    const edge = this.curEdge;
    if (!edge) {
      return { aimX: goalX, aimZ: goalZ, want: baseCruise };
    }

    const a = graph.nodes[edge.from];
    const relX = car.x - a.x;
    const relZ = car.z - a.z;
    const along = relX * edge.dx + relZ * edge.dz;
    const crossDist = Math.abs(relX * (-edge.dz) + relZ * edge.dx - 2.6);

    // Re-snap if knocked far off our current road edge (> 22m laterally or behind/past)
    if (crossDist > 22 || along < -14 || along > edge.length + 18) {
      const snapped = this.snapToBestEdge(car.x, car.z, car.heading, graph);
      if (snapped && snapped !== this.curEdge) {
        this.curEdge = snapped;
        this.nextEdge = null;
        this.routeRefresh = 0;
      }
    }

    const cur = this.curEdge!;
    const ca = graph.nodes[cur.from];
    const curAlong = Math.max(0, (car.x - ca.x) * cur.dx + (car.z - ca.z) * cur.dz);
    const rem = cur.length - curAlong;

    // Refresh A* node path from `cur.to` to `nearestNode(goalX, goalZ)`
    const goalNode = graph.nearestNode(goalX, goalZ);
    if (goalNode && (this.routeRefresh <= 0 || this.routeGoalNode !== goalNode.id || !this.nextEdge)) {
      this.routeRefresh = 0.6;
      this.routeGoalNode = goalNode.id;
      this.routeNodes = graph.findPath(cur.to, goalNode.id);
      this.routePts = this.routeNodes.map((id) => ({ x: graph.nodes[id].x, z: graph.nodes[id].z }));
      const outs = graph.outgoing.get(cur.to) ?? [];
      if (this.routeNodes.length >= 2) {
        const nextNodeId = this.routeNodes[1];
        this.nextEdge = outs.find((e) => e.to === nextNodeId) ?? null;
      } else {
        // Already arriving at `cur.to` -> pick outgoing edge pointing closest toward `(goalX, goalZ)`
        const nonU = outs.filter((e) => e.to !== cur.from);
        const pool = nonU.length > 0 ? nonU : outs;
        let bestOut: RoadEdge | null = null;
        let bestD = Infinity;
        for (const cand of pool) {
          const lp = graph.lanePosition(cand, Math.min(1, 14 / Math.max(1, cand.length)), 2.6);
          const d = Math.hypot(goalX - lp.x, goalZ - lp.z);
          if (d < bestD) { bestD = d; bestOut = cand; }
        }
        this.nextEdge = bestOut;
      }
    }

    // Advance cleanly onto `nextEdge` once entering the intersection throat (`rem < 5.5m`)
    if (rem < 5.5 && this.nextEdge) {
      this.curEdge = this.nextEdge;
      this.nextEdge = null;
      this.routeRefresh = 0;
    }

    const activeEdge = this.curEdge!;
    const aa = graph.nodes[activeEdge.from];
    const activeAlong = Math.max(0, (car.x - aa.x) * activeEdge.dx + (car.z - aa.z) * activeEdge.dz);
    const lookahead = Math.max(11, Math.min(20, Math.hypot(car.vx, car.vz) * 0.75 + 8));
    const targetAlong = activeAlong + lookahead;

    let aimPos: { x: number; z: number };
    if (targetAlong <= activeEdge.length || !this.nextEdge) {
      const t = Math.max(0, Math.min(1, targetAlong / Math.max(1, activeEdge.length)));
      aimPos = graph.lanePosition(activeEdge, t, 2.6);
    } else {
      const over = targetAlong - activeEdge.length;
      const tNext = Math.max(0, Math.min(1, over / Math.max(1, this.nextEdge.length)));
      aimPos = graph.lanePosition(this.nextEdge, tNext, 2.6);
    }

    // Slow smoothly to `PURSUIT_TURN_SPEED = 12 m/s` before sharp corners (`dot < 0.78`)
    let want = baseCruise;
    if (this.nextEdge && activeEdge.length - activeAlong < 24) {
      const dot = activeEdge.dx * this.nextEdge.dx + activeEdge.dz * this.nextEdge.dz;
      if (dot < 0.78) {
        const turnSpeed = 12 + Math.max(0, dot) * 6;
        want = Math.min(want, turnSpeed);
      }
    }
    return { aimX: aimPos.x, aimZ: aimPos.z, want };
  }

  step(
    car: PhysicsCarState,
    quarry: PursuitQuarry,
    stars: number,
    slotIndex: number,
    dt: number,
    graph: RoadGraph,
    otherCars: readonly { x: number; z: number }[],
  ): PursuitInput {
    this.ramCooldown = Math.max(0, this.ramCooldown - dt);
    this.routeRefresh = Math.max(0, this.routeRefresh - dt);

    // Smoke cloud `Daze` (`1/3` stop with hazards, `1/3` crawl, `1/3` confused wrong turn)
    if (this.daze.timer > 0) {
      this.daze.timer = Math.max(0, this.daze.timer - dt);
      if (this.daze.timer <= 0) this.daze.kind = 'none';
      if (this.daze.kind === 'stop') {
        return { throttle: 0, steer: 0, handbrake: true };
      }
      if (this.daze.kind === 'crawl') {
        const cfx0 = Math.sin(car.heading), cfz0 = Math.cos(car.heading);
        const vF0 = car.vx * cfx0 + car.vz * cfz0;
        return { throttle: vF0 < 4.5 ? 0.32 : -0.4, steer: 0, handbrake: false };
      }
      if (this.daze.kind === 'wrongTurn') {
        return { throttle: 0.45, steer: this.daze.turnBias, handbrake: false };
      }
    }

    const dx = quarry.x - car.x;
    const dz = quarry.z - car.z;
    const dist = Math.hypot(dx, dz);
    const qSpeed = Math.hypot(quarry.vx, quarry.vz);
    const cSpeed = Math.hypot(car.vx, car.vz);
    const qfx = Math.sin(quarry.heading), qfz = Math.cos(quarry.heading);
    const cfx = Math.sin(car.heading), cfz = Math.cos(car.heading);
    const vF = car.vx * cfx + car.vz * cfz;
    const known = quarry.known ?? true;
    const starTop = TOP_BY_STARS[Math.min(5, Math.max(1, stars))] ?? car.maxSpeed;
    const starCruise = CRUISE_BY_STARS[Math.min(5, Math.max(1, stars))] ?? 20;
    const top = Math.min(car.maxSpeed, starTop);

    // 1. Choose exact Curbside Pursuit Mode (`pursuit.ts` `chooseMode`)
    // CRITICAL: If `!quarry.seen` (a building blocks THIS car's `u.direct` LOS, or `dist > 70m`), stay in `route`!
    const sameWay = Math.abs(wrapAngle(car.heading - quarry.heading)) < 0.65;
    const relX = car.x - quarry.x, relZ = car.z - quarry.z;
    const along = relX * qfx + relZ * qfz;
    const acrossSigned = relX * qfz - relZ * qfx;
    const lateral = Math.abs(acrossSigned);
    const alongside = sameWay && along > -5.5 && along < 1.5 && lateral > 1.3 && lateral < 5.2;
    const headOn = quarry.inCar && qSpeed > 5 && Math.cos(car.heading - quarry.heading) < -0.3;

    if (!quarry.seen || dist > 70) {
      this.mode = 'route';
    } else if (dist < 32 && (!quarry.inCar || qSpeed < 3.0 || (stars <= 2 && qSpeed < 8.0 && slotIndex > 0))) {
      this.mode = 'box';
    } else if (stars >= 3 && this.ramCooldown <= 0 && dist < 16 && !headOn) {
      this.mode = quarry.inCar && qSpeed > 8 && alongside ? 'pit' : 'ram';
    } else {
      this.mode = 'chase';
    }

    // 2. Compute mode aim point & desired speed (`want`)
    let aimX = quarry.x;
    let aimZ = quarry.z;
    let want = top;

    if (this.mode === 'route') {
      const routeBase = known ? top : starCruise;
      const laneAim = this.computeLaneRouteAim(car, quarry.x, quarry.z, routeBase, graph);
      aimX = laneAim.aimX;
      aimZ = laneAim.aimZ;
      want = laneAim.want;
    } else if (this.mode === 'box') {
      if (!quarry.inCar) {
        const stopX = quarry.x - (dx / Math.max(1, dist)) * 7.0;
        const stopZ = quarry.z - (dz / Math.max(1, dist)) * 7.0;
        aimX = stopX; aimZ = stopZ;
        const gap = Math.hypot(aimX - car.x, aimZ - car.z);
        want = gap < 2.2 ? 0 : Math.min(14, gap * 0.9);
      } else {
        const [sAcross, sAlong] = BOX_SLOTS[slotIndex % BOX_SLOTS.length];
        aimX = quarry.x + qfx * sAlong + qfz * sAcross;
        aimZ = quarry.z + qfz * sAlong - qfx * sAcross;
        const gap = Math.hypot(aimX - car.x, aimZ - car.z);
        want = qSpeed < 1.8
          ? (gap < 2.0 ? 0 : Math.min(13, gap * 0.9))
          : Math.min(top, qSpeed + Math.max(-4, Math.min(10, gap * 0.55)));
      }
    } else if (this.mode === 'pit') {
      // Exact two-stage Curbside PIT (`pursuit.ts` lines 259-271):
      // Stage 1: pull alongside rear quarter (`±2.7m` across, `-2.2m` aft).
      // Stage 2: once in pocket (`|along + 1.5| < 2.2` & `lateral < 3.4`), cut across rear fender (`∓1.2m` across)!
      const side = acrossSigned >= 0 ? 1 : -1;
      const inPocket = Math.abs(along + 1.5) < 2.2 && lateral < 3.4;
      const targetAcross = inPocket ? -side * 1.2 : side * 2.7;
      const targetAlong = inPocket ? -1.4 : -2.2;
      aimX = quarry.x + qfx * targetAlong + qfz * targetAcross + quarry.vx * 0.14;
      aimZ = quarry.z + qfz * targetAlong - qfx * targetAcross + quarry.vz * 0.14;
      want = Math.min(car.maxSpeed, qSpeed + 6.0);
      if (dist < 3.4 && inPocket) this.ramCooldown = 2.6;
    } else if (this.mode === 'ram') {
      aimX = quarry.x + quarry.vx * 0.35;
      aimZ = quarry.z + quarry.vz * 0.35;
      want = Math.min(car.maxSpeed * 1.12, quarry.inCar ? Math.max(top, qSpeed + 6.0) : 11);
      if (dist < 4.6) this.ramCooldown = 2.6;
    } else {
      // `chase`: velocity-lead intercept (`LEAD_TIME = 0.6s`, `MAX_LEAD = 18m`)
      const leadSec = Math.max(0, Math.min(0.6, dist / Math.max(cSpeed, 8)));
      const lx = Math.max(-18, Math.min(18, quarry.vx * leadSec));
      const lz = Math.max(-18, Math.min(18, quarry.vz * leadSec));
      aimX = quarry.x + lx;
      aimZ = quarry.z + lz;
      if (headOn && dist < 45) {
        aimX += cfz * 4.5;
        aimZ -= cfx * 4.5;
        want = Math.min(qSpeed + 4, 15);
      } else {
        want = Math.min(top, Math.max(qSpeed + 8, top * 0.92));
      }
    }

    // 3. Obstacle swerve (non-box modes): shift aim 3.4 m around blocking vehicles
    if (this.mode !== 'box') {
      const reach = Math.max(6, Math.min(16, cSpeed * 0.9));
      for (let i = 0; i < otherCars.length; i++) {
        const o = otherCars[i];
        if (Math.abs(o.x - quarry.x) < 2.5 && Math.abs(o.z - quarry.z) < 2.5) continue;
        const odx = o.x - car.x, odz = o.z - car.z;
        const fwd = odx * cfx + odz * cfz;
        if (fwd <= 0.5 || fwd > reach) continue;
        const lat = odx * cfz - odz * cfx;
        if (Math.abs(lat) <= 2.3) {
          const dir = lat >= 0 ? -1 : 1;
          aimX += cfz * dir * 3.4;
          aimZ -= cfx * dir * 3.4;
          break;
        }
      }
    }

    // 4. Stuck unstick FSM (`STUCK_SECONDS = 0.9`, `REVERSE_SECONDS = 1.1`, `HOPELESS_ATTEMPTS = 6`)
    if (this.reverseTimer > 0) {
      this.reverseTimer -= dt;
      return { throttle: -0.85, steer: 0.9 * this.reverseSign, handbrake: false };
    }
    if (want >= 2 && cSpeed <= 1.2) {
      this.stuckTimer += dt;
      if (this.stuckTimer >= 0.9) {
        this.stuckTimer = 0;
        this.reverseTimer = 1.1;
        this.reverseSign *= -1;
        this.reverseAttempts++;
        return { throttle: -0.85, steer: 0.9 * this.reverseSign, handbrake: false };
      }
    } else {
      this.stuckTimer = 0;
      if (cSpeed > 5.0) this.reverseAttempts = 0;
    }

    const aimGap = Math.hypot(aimX - car.x, aimZ - car.z);
    const diff = wrapAngle(Math.atan2(aimX - car.x, aimZ - car.z) - car.heading);

    // Prevent Turning-Circle Orbit Trap: if aim point is inside turning radius (< 8.5m) & sharply sideways/behind (> 54°),
    // either park cleanly (box mode) or execute a crisp 3-point reverse pivot instead of orbiting in endless circles!
    if (aimGap < 8.5 && Math.abs(diff) > 0.95) {
      if (this.mode === 'box' && aimGap < 4.5) {
        return { throttle: vF > 0.4 ? -0.9 : 0, steer: 0, handbrake: true };
      }
      if (vF > 1.5) {
        // Brake hard first before pivoting
        return { throttle: -1.0, steer: Math.max(-1, Math.min(1, -diff * 2.3)), handbrake: true };
      }
      this.reverseTimer = 0.65;
      this.reverseSign = diff >= 0 ? 1 : -1;
      return { throttle: -0.8, steer: 0.85 * this.reverseSign, handbrake: false };
    }

    if (Math.abs(diff) > 1.0 && vF > 14) want = Math.min(want, 8);
    let throttle = Math.max(-1, Math.min(1, (want - vF) * 0.45));
    if (vF < 0.6 && want > 0.5) throttle = Math.max(0.25, throttle);
    const steer = Math.max(-1, Math.min(1, -diff * 2.3));
    const handbrake = Math.abs(diff) > 1.4 && vF > 9;
    return { throttle, steer, handbrake };
  }
}

/** Exact Curbside `BustMeter` (`src/systems/arrest.ts`). */
export class CurbsideBustMeter {
  progress = 0;

  step(opts: {
    dt: number;
    stars: number;
    inCar: boolean;
    playerSpeed: number;
    stunned: boolean;
    copCarTouching: boolean;
    nearestOfficerDist: number;
    slipperyRank: number;
  }): boolean {
    if (opts.stars <= 0) {
      this.progress = Math.max(0, this.progress - opts.dt * 1.6);
      return false;
    }
    const slowMult = 1 + opts.slipperyRank * 0.15;
    let fillSec = 0;
    if (!opts.inCar) {
      if (opts.nearestOfficerDist <= 1.3 && (opts.stunned || opts.playerSpeed < 2.8)) {
        fillSec = opts.stunned ? 0.5 : 1.0;
      }
    } else if (opts.playerSpeed < 1.0 && (opts.copCarTouching || opts.nearestOfficerDist <= 1.6)) {
      fillSec = 2.0;
    }

    if (fillSec > 0) {
      this.progress = Math.min(1, this.progress + opts.dt / (fillSec * slowMult));
      return this.progress >= 1;
    }
    this.progress = Math.max(0, this.progress - opts.dt * 1.2);
    return false;
  }

  reset(): void {
    this.progress = 0;
  }
}

export const UNITS_BY_STARS = [0, 2, 3, 4, 6, 7] as const;
export const TOP_BY_STARS = [0, 30, 32, 36, 38, 40] as const;
