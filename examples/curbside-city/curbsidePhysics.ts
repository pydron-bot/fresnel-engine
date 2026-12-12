/**
 * Authentic 1:1 Port of Original Curbside's Multi-Circle Vehicle Collisions, PIT Spin-Out Physics,
 * 4-Mode Police Pursuit Controller (`route | chase | ram | pit | box`), Scaling Police Force
 * (`UNITS_BY_STARS = [0,2,3,4,6,7]`) & Exact Multi-Circle `BustMeter`
 * (`examples/curbside-city/curbsidePhysics.ts`).
 */
import type { CollisionWorld, RoadGraph } from '../../src/index';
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
  seen: boolean;
}

export class CurbsidePursuitAI {
  mode: PursuitMode = 'chase';
  ramCooldown = 0;
  stuckTimer = 0;
  reverseTimer = 0;
  reverseSign = 1;
  routePts: { x: number; z: number }[] = [];
  routeRefresh = 0;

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

    const dx = quarry.x - car.x;
    const dz = quarry.z - car.z;
    const dist = Math.hypot(dx, dz);
    const qSpeed = Math.hypot(quarry.vx, quarry.vz);
    const cSpeed = Math.hypot(car.vx, car.vz);
    const qfx = Math.sin(quarry.heading), qfz = Math.cos(quarry.heading);
    const cfx = Math.sin(car.heading), cfz = Math.cos(car.heading);
    const vF = car.vx * cfx + car.vz * cfz;

    // 1. Choose exact Curbside Pursuit Mode (`choosePursuitMode`)
    const sameWay = Math.abs(wrapAngle(car.heading - quarry.heading)) < 0.6;
    const relX = car.x - quarry.x, relZ = car.z - quarry.z;
    const along = relX * qfx + relZ * qfz;
    const lateral = Math.abs(relX * qfz - relZ * qfx);
    const alongside = sameWay && along > -5.5 && along < 1.5 && lateral > 1.4 && lateral < 5.0;
    const headOn = quarry.inCar && qSpeed > 5 && Math.cos(car.heading - quarry.heading) < -0.3;

    if (!quarry.seen || dist > 70) {
      this.mode = 'route';
    } else if (dist < 32 && (!quarry.inCar || qSpeed < 3.0)) {
      this.mode = 'box';
    } else if (stars >= 3 && this.ramCooldown <= 0 && dist < 14 && !headOn) {
      this.mode = quarry.inCar && qSpeed > 8 && alongside ? 'pit' : 'ram';
    } else {
      this.mode = 'chase';
    }

    // 2. Compute mode aim point & desired speed (`want`)
    let aimX = quarry.x;
    let aimZ = quarry.z;
    let want = car.maxSpeed * 0.85;

    if (this.mode === 'route') {
      if (this.routeRefresh <= 0 || this.routePts.length === 0) {
        this.routeRefresh = 0.75;
        this.routePts = graph.findRoutePoints(car.x, car.z, quarry.x, quarry.z);
      }
      const pt = this.routePts.length > 1 ? this.routePts[1] : this.routePts[0];
      if (pt) { aimX = pt.x; aimZ = pt.z; }
      want = Math.min(car.maxSpeed, 22 + stars * 3);
    } else if (this.mode === 'box') {
      if (!quarry.inCar) {
        const stopX = quarry.x - (dx / Math.max(1, dist)) * 7.0;
        const stopZ = quarry.z - (dz / Math.max(1, dist)) * 7.0;
        aimX = stopX; aimZ = stopZ;
      } else {
        const slot = slotIndex & 3;
        if (slot === 0) { aimX = quarry.x + qfx * 5.6; aimZ = quarry.z + qfz * 5.6; }
        else if (slot === 1) { aimX = quarry.x - qfx * 5.6; aimZ = quarry.z - qfz * 5.6; }
        else if (slot === 2) { aimX = quarry.x + qfz * 2.6; aimZ = quarry.z - qfx * 2.6; }
        else { aimX = quarry.x - qfz * 2.6; aimZ = quarry.z + qfx * 2.6; }
      }
      const gap = Math.hypot(aimX - car.x, aimZ - car.z);
      want = gap < 2.0 ? 0 : Math.min(14, gap * 0.9);
    } else if (this.mode === 'pit') {
      // Aim right at quarry's rear quarter (`t - fwd_t * 1.4 + v_t * 0.15`) to spin them out!
      aimX = quarry.x - qfx * 1.4 + quarry.vx * 0.15;
      aimZ = quarry.z - qfz * 1.4 + quarry.vz * 0.15;
      want = Math.min(car.maxSpeed, qSpeed + 3.5);
      if (dist < 3.6) this.ramCooldown = 2.6;
    } else if (this.mode === 'ram') {
      aimX = quarry.x + quarry.vx * 0.25;
      aimZ = quarry.z + quarry.vz * 0.25;
      want = Math.min(car.maxSpeed, quarry.inCar ? qSpeed + 5.0 : 10);
      if (dist < 5.0) this.ramCooldown = 2.6;
    } else {
      // `chase`: velocity-lead intercept
      const away = (quarry.vx * dx + quarry.vz * dz) / Math.max(1, dist);
      const lead = Math.max(0, Math.min(1.2, dist / Math.max(Math.max(cSpeed, 10) - away, 1)));
      aimX = quarry.x + quarry.vx * lead;
      aimZ = quarry.z + quarry.vz * lead;
      if (headOn && dist < 45) {
        aimX += cfz * 5.0;
        aimZ -= cfx * 5.0;
        want = Math.min(qSpeed, 12);
      } else {
        want = Math.min(car.maxSpeed, qSpeed + Math.max(-6, Math.min(16, (dist - 10) * 0.7)));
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

    // 4. Stuck unstick FSM (`STUCK_SECONDS = 1.2`, `REVERSE_SECONDS = 1.0`)
    if (this.reverseTimer > 0) {
      this.reverseTimer -= dt;
      return { throttle: -0.8, steer: 0.8 * this.reverseSign, handbrake: false };
    }
    if (want >= 2 && cSpeed <= 1.0) {
      this.stuckTimer += dt;
      if (this.stuckTimer >= 1.2) {
        this.stuckTimer = 0;
        this.reverseTimer = 1.0;
        this.reverseSign *= -1;
        return { throttle: -0.8, steer: 0.8 * this.reverseSign, handbrake: false };
      }
    } else {
      this.stuckTimer = 0;
    }

    const diff = wrapAngle(Math.atan2(aimX - car.x, aimZ - car.z) - car.heading);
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
