/**
 * Autonomous Context-Steering Vehicle Pilot (`AutopilotDriver`) for Fresnel Engine:
 *  - 11-ray forward Context Steering (clearance^2 × goal-alignment + side-commitment hysteresis)
 *    so vehicles proactively arc smoothly around wide buildings, trees & traffic without ping-ponging
 *  - Queries both static `CollisionWorld` AABBs/circles and dynamic actors
 *  - Built-in Stuck Detector & 3-Point Reverse-Turn Recovery FSM for tight dead-ends
 */
import type { CollisionWorld } from '../physics/collision';
import type { VehicleInput } from '../physics/vehicle';

export interface DynamicObstacle {
  x: number;
  z: number;
  radius: number;
}

export interface AutopilotOptions {
  rayRange?: number;
  cruiseThrottle?: number;
  allowBoost?: boolean;
  stuckWindowSec?: number;
  reverseSec?: number;
}

export interface AutopilotStepInput {
  dt: number;
  x: number;
  z: number;
  yaw: number;
  speed: number;
  targetX?: number;
  targetZ?: number;
  collision?: CollisionWorld;
  obstacles?: readonly DynamicObstacle[];
}

const RAY_ANGLES = [-1.45, -1.16, -0.87, -0.58, -0.29, 0, 0.29, 0.58, 0.87, 1.16, 1.45];

function wrapAngle(a: number): number {
  let r = a;
  while (r > Math.PI) r -= Math.PI * 2;
  while (r < -Math.PI) r += Math.PI * 2;
  return r;
}

function rayCircle(ox: number, oz: number, ux: number, uz: number, maxD: number, cx: number, cz: number, r: number): number {
  const fx = ox - cx;
  const fz = oz - cz;
  const b = fx * ux + fz * uz;
  const c = fx * fx + fz * fz - r * r;
  const disc = b * b - c;
  if (disc < 0) return Infinity;
  const t = -b - Math.sqrt(disc);
  return t >= 0 && t <= maxD ? t : Infinity;
}

export class AutopilotDriver {
  private readonly rayRange: number;
  private readonly cruiseThrottle: number;
  private readonly allowBoost: boolean;
  private readonly stuckWindow: number;
  private readonly reverseSec: number;

  private anchorX = NaN;
  private anchorZ = NaN;
  private stuckTimer = 0;
  private recoverTimer = 0;
  private recoverSteer = 1;
  private commitSide = 1; // +1 = prefer left (+angle), -1 = prefer right (-angle) for symmetry breaking
  private lastRelAngle = 0;
  private stuckCount = 0;

  constructor(opts: AutopilotOptions = {}) {
    this.rayRange = opts.rayRange ?? 18.0;
    this.cruiseThrottle = opts.cruiseThrottle ?? 0.88;
    this.allowBoost = opts.allowBoost ?? true;
    this.stuckWindow = opts.stuckWindowSec ?? 0.85;
    this.reverseSec = opts.reverseSec ?? 1.05;
  }

  get recovering(): boolean {
    return this.recoverTimer > 0;
  }

  reset(): void {
    this.anchorX = NaN;
    this.anchorZ = NaN;
    this.stuckTimer = 0;
    this.recoverTimer = 0;
    this.lastRelAngle = 0;
    this.stuckCount = 0;
  }

  private readonly rawRays = new Float32Array(RAY_ANGLES.length);
  private readonly paddedRays = new Float32Array(RAY_ANGLES.length);

  private sampleRay(
    ox: number,
    oz: number,
    ang: number,
    collision?: CollisionWorld,
    obstacles?: readonly DynamicObstacle[],
  ): number {
    const ux = Math.sin(ang);
    const uz = Math.cos(ang);
    let best = this.rayRange;
    if (collision) {
      const hit = collision.raycast(ox, oz, ux, uz, best);
      if (hit && hit.dist < best) best = hit.dist;
    }
    if (obstacles) {
      for (let i = 0; i < obstacles.length; i++) {
        const o = obstacles[i];
        const d = rayCircle(ox, oz, ux, uz, best, o.x, o.z, o.radius + 1.1);
        if (d < best) best = d;
      }
    }
    return best;
  }

  update(inp: AutopilotStepInput): VehicleInput {
    const dt = Math.min(Math.max(inp.dt, 0.001), 0.05);

    // 1. Sample 11-ray forward clearance fan and smooth neighbor clearance (zero-GC Float32Array!)
    const raw = this.rawRays;
    const padded = this.paddedRays;
    const nRays = RAY_ANGLES.length;
    for (let i = 0; i < nRays; i++) {
      raw[i] = this.sampleRay(inp.x, inp.z, inp.yaw + RAY_ANGLES[i], inp.collision, inp.obstacles);
    }
    for (let i = 0; i < nRays; i++) {
      const d = raw[i];
      const l = i > 0 ? raw[i - 1] : d;
      const r = i < nRays - 1 ? raw[i + 1] : d;
      padded[i] = Math.min(d, l * 1.12, r * 1.12);
    }

    const mid = 5;
    const centerFront = Math.min(raw[mid], raw[mid - 1] * 1.1, raw[mid + 1] * 1.1);
    let rightSpace = 0;
    let leftSpace = 0;
    for (let i = 0; i < mid; i++) rightSpace += raw[i];
    for (let i = mid + 1; i < raw.length; i++) leftSpace += raw[i];

    // 2. Stuck detector & 3-point Reverse-Turn Recovery FSM
    if (Number.isNaN(this.anchorX)) {
      this.anchorX = inp.x;
      this.anchorZ = inp.z;
    }

    if (this.recoverTimer > 0) {
      this.recoverTimer -= dt;
      if (this.recoverTimer <= 0) {
        this.anchorX = inp.x;
        this.anchorZ = inp.z;
        this.stuckTimer = 0;
      }
      const backing = this.recoverTimer > 0.25;
      // Wait until speed <= 0 before cranking reverse steer so we never steer forward into the wall
      const activeSteer = backing ? (inp.speed <= 0.1 ? this.recoverSteer : 0) : -this.recoverSteer * 0.85;
      return {
        throttle: backing ? -0.9 : 0.65,
        steer: activeSteer,
        handbrake: false,
        boost: false,
      };
    }

    this.stuckTimer += dt;
    const moved = Math.hypot(inp.x - this.anchorX, inp.z - this.anchorZ);
    const pinched = centerFront < 2.15 && Math.abs(inp.speed) < 2.2;
    if ((this.stuckTimer >= this.stuckWindow && moved < 0.85) || pinched) {
      this.stuckCount++;
      this.recoverTimer = this.reverseSec + Math.min(0.4, (this.stuckCount % 3) * 0.15);
      const preferLeft = Math.abs(leftSpace - rightSpace) > 3.0 ? leftSpace > rightSpace : this.commitSide > 0;
      this.commitSide = preferLeft ? 1 : -1;
      // In VehicleActor, reversing with steer > 0 turns nose LEFT (+yaw)
      this.recoverSteer = preferLeft ? 1.0 : -1.0;
      this.lastRelAngle = preferLeft ? 0.9 : -0.9;
      this.anchorX = inp.x;
      this.anchorZ = inp.z;
      this.stuckTimer = 0;
      return { throttle: -0.9, steer: inp.speed <= 0.1 ? this.recoverSteer : 0, handbrake: false, boost: false };
    }
    if (this.stuckTimer >= this.stuckWindow) {
      this.anchorX = inp.x;
      this.anchorZ = inp.z;
      this.stuckTimer = 0;
      if (moved > 3.5) this.stuckCount = 0;
    }

    // 3. Context Steering: pick the highest-scoring open direction!
    const hasTarget = inp.targetX !== undefined && inp.targetZ !== undefined;
    const goalYaw = hasTarget ? Math.atan2(inp.targetX! - inp.x, inp.targetZ! - inp.z) : inp.yaw;
    const goalRel = hasTarget ? wrapAngle(goalYaw - inp.yaw) : 0;

    let bestScore = -Infinity;
    let bestRel = 0;
    for (let i = 0; i < RAY_ANGLES.length; i++) {
      const rel = RAY_ANGLES[i];
      const d = padded[i];
      const clearN = Math.min(1, d / this.rayRange);
      const clearWeight = d < 3.0 ? 0.02 : clearN * clearN;

      let score: number;
      if (hasTarget) {
        const align = 0.5 + 0.5 * Math.cos(wrapAngle(rel - goalRel));
        const hyst = 0.18 * Math.cos(rel - this.lastRelAngle);
        const symBreak = 0.05 * Math.sign(rel || this.commitSide) * this.commitSide;
        score = clearWeight * (0.28 + 0.72 * align + hyst + symBreak);
      } else {
        const forwardBias = 1 - Math.abs(rel) * 0.24;
        const hyst = 0.16 * Math.cos(rel - this.lastRelAngle);
        const symBreak = 0.06 * Math.sign(rel || this.commitSide) * this.commitSide;
        score = clearWeight * (forwardBias + hyst + symBreak);
      }

      if (score > bestScore) {
        bestScore = score;
        bestRel = rel;
      }
    }

    // Smoothly track chosen heading and commit side when steering around an obstacle
    if (Math.abs(bestRel) > 0.35) this.commitSide = bestRel > 0 ? 1 : -1;
    this.lastRelAngle = bestRel;

    // If goal is directly behind us and center is open, make a crisp U-turn!
    let steerRel = bestRel;
    if (hasTarget && Math.abs(goalRel) > 2.0 && centerFront > 6.5) {
      steerRel = goalRel > 0 ? 1.35 : -1.35;
    }

    // VehicleActor: steer > 0 turns RIGHT (-yaw), steer < 0 turns LEFT (+yaw)
    const steerCmd = Math.max(-1, Math.min(1, -steerRel * 1.15));
    const turnSlow = Math.abs(steerCmd) > 0.7 ? 0.52 : Math.abs(steerCmd) > 0.35 ? 0.78 : 1.0;
    const clearSlow = centerFront < 4.8 ? 0.40 : centerFront < 9.5 ? 0.72 : 1.0;
    const throttle = Math.max(0.32, this.cruiseThrottle * turnSlow * clearSlow);
    const boost = this.allowBoost && centerFront > 15.0 && Math.abs(steerCmd) < 0.14;

    return {
      throttle,
      steer: steerCmd,
      handbrake: Math.abs(steerCmd) > 0.88 && inp.speed > 13.5,
      boost,
    };
  }
}
