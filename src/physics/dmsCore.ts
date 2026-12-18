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
  | 'underwater';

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
  pointGun: { role: 'overlay', blendIn: 0.15, blendOut: 0.2 },
  pointArm: { role: 'overlay', blendIn: 0.15, blendOut: 0.2 },
  // Windmill and collision reaction fade their own arm drive out, so they need little blend-out.
  armsWindmillAdaptive: { role: 'overlay', blendIn: 0.04, blendOut: 0.05 },
  headLook: { role: 'overlay', pausedBy: ['getUp'], blendIn: 0.15, blendOut: 0.2 },
  teeter: { role: 'balanceModifier', blendIn: 0.03, blendOut: 0.2 },
  balancerCollisionsReaction: { role: 'balanceModifier', blendIn: 0.04, blendOut: 0.05 },
  lean: { role: 'request', blendIn: 0.15, blendOut: 0.15 },
  hipsLean: { role: 'request', blendIn: 0.15, blendOut: 0.15 },
  forceLean: { role: 'request', blendIn: 0.15, blendOut: 0.15 },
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
 * Walkable ground height at (x, z): the larger of the heightfield and the top of any box whose footprint
 * contains the point and whose top is at most `maxY` (so a box overhead doesn't count as ground).
 * Boxes with a `yaw` are tested in their own rotated footprint (same convention as the rig's box contacts).
 */
export function dmsGroundHeightAt(env: ArticulatedEnvironment, x: number, z: number, maxY = Infinity): number {
  let g = env.heightAt ? env.heightAt(x, z) : 0;
  const boxes = env.boxes;
  if (boxes) {
    for (let i = 0; i < boxes.length; i++) {
      const b = boxes[i];
      const top = b.cy + b.hy;
      if (top <= g || top > maxY) continue;
      let lx = x - b.cx;
      let lz = z - b.cz;
      const yaw = b.yaw ?? 0;
      if (yaw !== 0) {
        // World → box-local for a Three.js +yaw rotation about +Y.
        const c = Math.cos(yaw);
        const s = Math.sin(yaw);
        const rx = lx * c - lz * s;
        const rz = lx * s + lz * c;
        lx = rx;
        lz = rz;
      }
      if (Math.abs(lx) <= b.hx && Math.abs(lz) <= b.hz) g = top;
    }
  }
  return g;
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
