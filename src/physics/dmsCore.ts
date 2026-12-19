/**
 * Shared Dynamic Motion Synthesis (DMS) building blocks (`src/physics/dmsCore.ts`): body-region masks, the
 * behavior contract the `DmsSupervisor` arbitrates, and small helpers (ground height under boxes, look/aim
 * targets) used by both the core and the extended behavior libraries.
 */
import * as THREE from 'three';
import {
  ARTICULATED_BODY,
  type ArticulatedEnvironment,
  type ArticulatedHumanoid,
  type ArticulatedSensors,
  type BoxCollider3D,
} from './articulatedBody';
import type { BalanceController, ControllerPerformance } from './balanceController';
import type { DmsTune } from './dmsTune';

const B = ARTICULATED_BODY;

/** Bitmask of anatomical regions a behavior can claim (allows simultaneous upper/lower composition). */
export const DMS_REGION = {
  NONE: 0,
  LOWER: 1 << 0,
  TORSO: 1 << 1,
  LEFT_ARM: 1 << 2,
  RIGHT_ARM: 1 << 3,
  UPPER: (1 << 1) | (1 << 2) | (1 << 3),
  ARMS: (1 << 2) | (1 << 3),
  FULL: (1 << 0) | (1 << 1) | (1 << 2) | (1 << 3),
} as const;

export type DmsBehaviorName =
  | 'balance'
  | 'shot'
  | 'catchFall'
  | 'grab'
  | 'writhe'
  | 'electrocute'
  | 'onFire'
  | 'getUp'
  | 'lean'
  | 'hipsLean'
  | 'forceLean'
  | 'headLook'
  | 'pointArm'
  | 'pointGun'
  | 'armsWindmillAdaptive'
  | 'teeter'
  | 'fallOverWall'
  | 'smartFall'
  | 'bodyRollUp'
  | 'bodyRelax'
  | 'balancerCollisionsReaction'
  | 'carried'
  | 'underwater'
  | 'recipe'
  | 'anticipate';

/**
 * How a behavior relates to the others, which is what the supervisor's transitions are derived from:
 *
 *  - `base`: what the whole body is doing — standing (`balance`), falling, getting up, lying, being carried,
 *    treading water, or a full-body status (`electrocute`, `writhe`). Exactly one runs at a time: starting a
 *    base ends the one running, and when none is left the supervisor picks balance or the falling reaction.
 *  - `overlay`: layered on top of whatever base runs (a shot, a grab, aiming, looking, flailing on fire).
 *  - `balanceModifier`: steers `balance` (teeter, collision reaction); ends whenever balance isn't running.
 *  - `request`: a standing request to balance (leans) that persists until stopped or it times out, and acts
 *    whenever balance runs.
 */
export type DmsBehaviorRole = 'base' | 'overlay' | 'balanceModifier' | 'request';

export interface DmsBehaviorRule {
  readonly role: DmsBehaviorRole;
  /** A falling reaction (`setFallingReaction`): settles into `getUp` when it succeeds. */
  readonly fallReaction?: boolean;
  /** Owns the arms over the handcuffed-behind-the-back pose while active. */
  readonly overridesRestraintPose?: boolean;
  /** Skipped (not stepped) while any of these behaviors is active. */
  readonly pausedBy?: readonly DmsBehaviorName[];
  /**
   * Seconds over which the joints this behavior takes over blend in from their previous targets
   * (`DmsSupervisorConfig.motorBlend`). Short for reflexes that must read as instant (a taser hit).
   */
  readonly blendIn: number;
  /** Seconds over which the joints this behavior lets go of blend to their next owner's targets. */
  readonly blendOut: number;
}

/**
 * The transition table: every rule the supervisor applies when behaviors start, stop or hand over is
 * derived from these entries, rather than from per-message lists of what to stop.
 */
export const DMS_BEHAVIOR_RULES: Readonly<Record<DmsBehaviorName, DmsBehaviorRule>> = {
  // Balance takes joints back fast: it needs its arms and legs to recover, so only the one-frame pop is smoothed.
  balance: { role: 'base', blendIn: 0.06, blendOut: 0.08 },
  getUp: { role: 'base', blendIn: 0.12, blendOut: 0.15 },
  catchFall: { role: 'base', fallReaction: true, blendIn: 0.06, blendOut: 0.15 },
  smartFall: { role: 'base', fallReaction: true, blendIn: 0.06, blendOut: 0.15 },
  bodyRollUp: { role: 'base', fallReaction: true, blendIn: 0.12, blendOut: 0.15 },
  bodyRelax: { role: 'base', fallReaction: true, overridesRestraintPose: true, blendIn: 0.2, blendOut: 0.15 },
  fallOverWall: { role: 'base', blendIn: 0.08, blendOut: 0.12 },
  carried: { role: 'base', overridesRestraintPose: true, blendIn: 0.15, blendOut: 0.12 },
  underwater: { role: 'base', blendIn: 0.2, blendOut: 0.15 },
  electrocute: { role: 'base', overridesRestraintPose: true, blendIn: 0.03, blendOut: 0.1 },
  writhe: { role: 'base', overridesRestraintPose: true, blendIn: 0.2, blendOut: 0.2 },
  shot: { role: 'overlay', overridesRestraintPose: true, blendIn: 0.05, blendOut: 0.2 },
  grab: { role: 'overlay', overridesRestraintPose: true, blendIn: 0.08, blendOut: 0.15 },
  onFire: { role: 'overlay', overridesRestraintPose: true, blendIn: 0.08, blendOut: 0.2 },
  pointGun: {
    role: 'overlay',
    pausedBy: ['catchFall', 'smartFall', 'bodyRollUp', 'bodyRelax', 'getUp', 'electrocute', 'writhe'],
    blendIn: 0.15,
    blendOut: 0.2,
  },
  pointArm: {
    role: 'overlay',
    pausedBy: ['catchFall', 'smartFall', 'bodyRollUp', 'bodyRelax', 'getUp', 'electrocute', 'writhe'],
    blendIn: 0.15,
    blendOut: 0.2,
  },
  // Windmill and collision reaction fade their own arm drive out, so they need little blend-out.
  armsWindmillAdaptive: { role: 'overlay', blendIn: 0.04, blendOut: 0.05 },
  headLook: { role: 'overlay', pausedBy: ['getUp'], blendIn: 0.15, blendOut: 0.2 },
  teeter: { role: 'balanceModifier', blendIn: 0.03, blendOut: 0.2 },
  balancerCollisionsReaction: { role: 'balanceModifier', blendIn: 0.04, blendOut: 0.05 },
  recipe: { role: 'overlay', overridesRestraintPose: true, blendIn: 0.08, blendOut: 0.2 },
  lean: { role: 'request', blendIn: 0.15, blendOut: 0.15 },
  hipsLean: { role: 'request', blendIn: 0.15, blendOut: 0.15 },
  forceLean: { role: 'request', blendIn: 0.15, blendOut: 0.15 },
  anticipate: { role: 'request', blendIn: 0.1, blendOut: 0.15 },
};

export interface DmsContext {
  readonly rig: ArticulatedHumanoid;
  readonly sensors: ArticulatedSensors;
  readonly env: ArticulatedEnvironment;
  readonly balance: BalanceController;
  /** This character's feel constants (`DmsSupervisor.tune`); read every step, so edits apply live. */
  readonly tune: DmsTune;
  readonly time: number;
  /**
   * Bitmask of regions owned this frame by active behaviors of higher priority than the one
   * currently stepping. Higher-priority behaviors run later and overwrite those joints anyway;
   * checking this lets a behavior skip (yield) them.
   */
  claimedRegions: number;
}

export interface DmsBehavior {
  readonly name: DmsBehaviorName;
  readonly priority: number;
  mask: number;
  active: boolean;
  elapsed: number;
  canHandle(ctx: DmsContext): number;
  expectedPerformance(ctx: DmsContext): ControllerPerformance;
  onEnter(ctx: DmsContext): void;
  step(ctx: DmsContext, dt: number): void;
  onExit(ctx: DmsContext): void;
  /** Why `expectedPerformance` last reported `'succeeded'` / `'failed'` (for the event log). Optional. */
  explain?(ctx: DmsContext): string;
}

/**
 * Fixed-timestep clock shared by the DMS controllers (`DmsSupervisor`, `DmsHybridTracker`, `DmsLearnedTracker`):
 * accumulates frame time and runs whole steps of `fixedStep`, so the same input plays out the same at any frame
 * rate. `fixedStep` 0 runs one step of each frame's `dt` instead.
 */
export class FixedStepClock {
  /** Frame time not yet simulated (s). */
  accumulator = 0;

  constructor(
    /** Step size (s); 0 = step by each frame's `dt`. */
    public fixedStep = 1 / 60,
    /** Most steps one `advance` may run; older backlog is dropped (no spiral after a hitch). */
    public maxStepsPerFrame = 4,
  ) {}

  /**
   * Add `dt` of frame time and call `step(h)` once per whole fixed step (or once with `dt` when `fixedStep` is
   * 0). `step` may return `true` to stop early (e.g. a maneuver finished). Returns the steps run.
   */
  advance(dt: number, step: (h: number) => boolean | void): number {
    const h = this.fixedStep;
    if (!(h > 0)) {
      this.accumulator = 0;
      step(dt);
      return 1;
    }
    this.accumulator += Number.isFinite(dt) ? Math.min(Math.max(dt, 0), 0.25) : 0;
    const max = Math.max(1, Math.floor(this.maxStepsPerFrame));
    // Tolerance so 1/60 + 1/60 + … (or 2 × 1/120) counts as whole steps despite rounding.
    const eps = h * 1e-6;
    let n = 0;
    while (this.accumulator >= h - eps && n < max) {
      this.accumulator = Math.max(0, this.accumulator - h);
      n++;
      if (step(h) === true) {
        this.accumulator = 0;
        return n;
      }
    }
    // Behind by more than `max` steps: drop the backlog rather than chase it.
    if (this.accumulator >= h - eps) this.accumulator %= h;
    return n;
  }

  /** How far (0..1) frame time has run past the last step: render with `rig.poseHumanoidRig(bones, alpha)`. */
  get alpha(): number {
    const h = this.fixedStep;
    return h > 0 ? Math.min(1, Math.max(0, this.accumulator / h)) : 1;
  }

  reset(): void {
    this.accumulator = 0;
  }
}

/**
 * Something a behavior can look at, aim at or lean toward: a fixed world point, anything with
 * `getWorldPosition` (e.g. a `THREE.Object3D`, which may move), or a function returning a world point.
 */
export type DmsTarget =
  | THREE.Vector3
  | { getWorldPosition(target: THREE.Vector3): THREE.Vector3 }
  | (() => THREE.Vector3);

/** Resolve a `DmsTarget` to a world position, written into `out`. */
export function resolveDmsTarget(target: DmsTarget, out: THREE.Vector3): THREE.Vector3 {
  if (target instanceof THREE.Vector3) return out.copy(target);
  if (typeof target === 'function') return out.copy(target());
  return target.getWorldPosition(out);
}

/**
 * Transform a world-space horizontal point `(x, z)` into a box's local XZ frame (matching Three.js `+yaw` about `+Y`).
 * Writes `{ x, z }` into `out` with zero allocation.
 */
export function worldToBoxLocalXZ(box: BoxCollider3D, x: number, z: number, out: { x: number; z: number }): { x: number; z: number } {
  const dx = x - box.cx;
  const dz = z - box.cz;
  const yaw = box.yaw ?? 0;
  if (yaw === 0) {
    out.x = dx;
    out.z = dz;
    return out;
  }
  const c = Math.cos(yaw);
  const s = Math.sin(yaw);
  out.x = dx * c - dz * s;
  out.z = dx * s + dz * c;
  return out;
}

/**
 * Transform a box-local horizontal vector `(lx, lz)` back into world XZ (matching Three.js `+yaw` about `+Y`).
 * Writes `{ x, z }` into `out` with zero allocation.
 */
export function boxLocalToWorldDirXZ(box: BoxCollider3D, lx: number, lz: number, out: { x: number; z: number }): { x: number; z: number } {
  const yaw = box.yaw ?? 0;
  if (yaw === 0) {
    out.x = lx;
    out.z = lz;
    return out;
  }
  const c = Math.cos(yaw);
  const s = Math.sin(yaw);
  out.x = lx * c + lz * s;
  out.z = -lx * s + lz * c;
  return out;
}

export type DmsSupportSourceKind = 'terrain' | 'box' | 'none';

/** Non-allocating support surface query result (M3). */
export interface DmsSupportHit {
  valid: boolean;
  height: number;
  normalX: number;
  normalY: number;
  normalZ: number;
  sourceKind: DmsSupportSourceKind;
  /** `-1` for terrain or none; index into `env.boxes` for box colliders. */
  sourceIndex: number;
  /** Support surface linear velocity (0 for static terrain/boxes). */
  velocityX: number;
  velocityY: number;
  velocityZ: number;
}

export function createDmsSupportHit(): DmsSupportHit {
  return {
    valid: false,
    height: 0,
    normalX: 0,
    normalY: 1,
    normalZ: 0,
    sourceKind: 'none',
    sourceIndex: -1,
    velocityX: 0,
    velocityY: 0,
    velocityZ: 0,
  };
}

const _boxLocalTmp = { x: 0, z: 0 };
const _supportTmp = createDmsSupportHit();
const _footLTmp = createDmsSupportHit();
const _footRTmp = createDmsSupportHit();
const _pelvisSupportTmp = createDmsSupportHit();

/**
 * Query the highest walkable support surface at `(x, z)` at or below `maxY` (excluding overhead geometry
 * for both terrain and boxes). Currently returns constant up normal `(0, 1, 0)` and zero surface velocity
 * for static terrain/box colliders. Writes into `out` with zero heap allocations.
 */
export function dmsSupportAt(
  env: ArticulatedEnvironment,
  x: number,
  z: number,
  maxY = Infinity,
  out: DmsSupportHit = createDmsSupportHit(),
): DmsSupportHit {
  const terrainY = env.heightAt ? env.heightAt(x, z) : 0;
  let valid = Number.isFinite(terrainY) && terrainY <= maxY;
  let g = valid ? terrainY : -Infinity;
  let sourceKind: DmsSupportSourceKind = valid ? 'terrain' : 'none';
  let sourceIndex = -1;

  const boxes = env.boxes;
  if (boxes) {
    for (let i = 0; i < boxes.length; i++) {
      const b = boxes[i];
      const top = b.cy + b.hy;
      if (top <= g || top > maxY) continue;
      worldToBoxLocalXZ(b, x, z, _boxLocalTmp);
      if (Math.abs(_boxLocalTmp.x) <= b.hx && Math.abs(_boxLocalTmp.z) <= b.hz) {
        g = top;
        valid = true;
        sourceKind = 'box';
        sourceIndex = i;
      }
    }
  }

  out.valid = valid;
  out.height = valid ? g : 0;
  out.normalX = 0;
  out.normalY = 1;
  out.normalZ = 0;
  out.sourceKind = sourceKind;
  out.sourceIndex = sourceIndex;
  out.velocityX = 0;
  out.velocityY = 0;
  out.velocityZ = 0;
  return out;
}

/**
 * Query the surface actually supporting `rig` (checking contacted foot or toe points first so a pelvis
 * overhanging an edge — or toe-only edge contact — still reports the platform supporting the contact,
 * then falling back to the surface below the pelvis). Zero heap allocations when `out` is supplied.
 */
export function dmsSupportUnderBody(
  rig: ArticulatedHumanoid,
  env: ArticulatedEnvironment,
  out: DmsSupportHit = createDmsSupportHit(),
): DmsSupportHit {
  const fl = rig.bodies[B.FOOT_L];
  const fr = rig.bodies[B.FOOT_R];
  const tl = rig.bodies[B.TOE_L];
  const tr = rig.bodies[B.TOE_R];
  const pelvis = rig.bodies[B.PELVIS];
  const lIn = fl.inContact || tl.inContact;
  const rIn = fr.inContact || tr.inContact;
  const lPt = fl.inContact ? fl.pos : tl.inContact ? tl.pos : fl.pos;
  const rPt = fr.inContact ? fr.pos : tr.inContact ? tr.pos : fr.pos;
  const lHit = dmsSupportAt(env, lPt.x, lPt.z, lPt.y + 0.25, _footLTmp);
  const rHit = dmsSupportAt(env, rPt.x, rPt.z, rPt.y + 0.25, _footRTmp);
  const lValid = lIn && lHit.valid && Math.abs(lPt.y - lHit.height) <= 0.28;
  const rValid = rIn && rHit.valid && Math.abs(rPt.y - rHit.height) <= 0.28;

  let chosen: DmsSupportHit | null = null;
  if (lValid && rValid) chosen = lHit.height >= rHit.height ? lHit : rHit;
  else if (lValid) chosen = lHit;
  else if (rValid) chosen = rHit;
  else {
    const pHit = dmsSupportAt(env, pelvis.pos.x, pelvis.pos.z, pelvis.pos.y + 0.3, _pelvisSupportTmp);
    if (pHit.valid) chosen = pHit;
  }

  if (!chosen) {
    out.valid = false;
    out.height = 0;
    out.normalX = 0;
    out.normalY = 1;
    out.normalZ = 0;
    out.sourceKind = 'none';
    out.sourceIndex = -1;
    out.velocityX = 0;
    out.velocityY = 0;
    out.velocityZ = 0;
    return out;
  }
  out.valid = chosen.valid;
  out.height = chosen.height;
  out.normalX = chosen.normalX;
  out.normalY = chosen.normalY;
  out.normalZ = chosen.normalZ;
  out.sourceKind = chosen.sourceKind;
  out.sourceIndex = chosen.sourceIndex;
  out.velocityX = chosen.velocityX;
  out.velocityY = chosen.velocityY;
  out.velocityZ = chosen.velocityZ;
  return out;
}

/**
 * Pelvis height relative to the surface actually supporting the body (boxes/stairs/platforms included,
 * overhead geometry excluded). Keeps terrain-relative `ctx.sensors.pelvisHeight` intact for callers that need it.
 */
export function dmsPelvisHeightAboveSupport(ctx: DmsContext): number {
  const hit = dmsSupportUnderBody(ctx.rig, ctx.env, _supportTmp);
  if (!hit.valid) return ctx.sensors.pelvisHeight;
  return Math.max(0, ctx.rig.bodies[B.PELVIS].pos.y - hit.height);
}

/**
 * Walkable ground height at (x, z): the larger of the heightfield and the top of any box whose footprint
 * contains the point and whose top is at most `maxY` (so a box overhead doesn't count as ground).
 * Preserves legacy terrain-height fallback when terrain itself sits above `maxY` and no box matches.
 */
export function dmsGroundHeightAt(env: ArticulatedEnvironment, x: number, z: number, maxY = Infinity): number {
  const hit = dmsSupportAt(env, x, z, maxY, _supportTmp);
  if (hit.valid) return hit.height;
  const terrainY = env.heightAt ? env.heightAt(x, z) : 0;
  return Number.isFinite(terrainY) ? terrainY : 0;
}

/**
 * Height of the ground under the character's feet (mean of both feet, boxes included). Each foot is
 * sampled with its own reach (`foot.y + 0.15`), so a foot up on a stair tread still finds that tread.
 */
export function dmsGroundUnderFeet(ctx: DmsContext): number {
  const fl = ctx.rig.bodies[B.FOOT_L].pos;
  const fr = ctx.rig.bodies[B.FOOT_R].pos;
  return 0.5 * (dmsGroundHeightAt(ctx.env, fl.x, fl.z, fl.y + 0.15) + dmsGroundHeightAt(ctx.env, fr.x, fr.z, fr.y + 0.15));
}
