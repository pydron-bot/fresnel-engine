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

export interface DmsContext {
  readonly rig: ArticulatedHumanoid;
  readonly sensors: ArticulatedSensors;
  readonly env: ArticulatedEnvironment;
  readonly balance: BalanceController;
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
