/**
 * Persistent damage and fatigue (`src/physics/dmsCondition.ts`, realism plan R5).
 *
 * Six body regions (`head`, `torso`, `leftArm`, `rightArm`, `leftLeg`, `rightLeg`) each carry `health` and `fatigue`
 * in [0..1]. The state belongs to the character, not to a behavior, so it survives behavior changes and get-ups:
 *
 * - **Damage** (`applyDamage`) lowers a region's health and stays until `heal` / `reset`.
 * - **Fatigue** builds while a region's motors run saturated (`rig.motorLoad > saturationThreshold`, the share of the
 *   torque cap in use) and recovers slowly once every joint of the region is below the threshold.
 * - **Torque scale** (`torqueScaleForJoint`) folds both into one multiplier in [0.25..1] per joint. `DmsSupervisor`
 *   applies it to motor strength next to its whole-body health tone.
 * - **Locomotion** (`toLocomotionModifiers`) reports leg damage as `injury` (+ which leg limps) and overall fatigue, the
 *   two inputs `DmsHybridTracker` already understands.
 *
 * Pure data and arithmetic: no allocation in `step`, no DOM, deterministic.
 */
import { ARTICULATED_BODY, ARTICULATED_JOINT, type ArticulatedHumanoid } from './articulatedBody';
import type { LocomotionModifiers } from './dmsHybridTracking';

export const CONDITION_REGIONS = ['head', 'torso', 'leftArm', 'rightArm', 'leftLeg', 'rightLeg'] as const;
export type ConditionRegion = (typeof CONDITION_REGIONS)[number];

const B = ARTICULATED_BODY;
const J = ARTICULATED_JOINT;

/** Map an `ARTICULATED_BODY` index (0..20) to its `ConditionRegion`. */
export function conditionRegionForBody(bodyIndex: number): ConditionRegion {
  switch (bodyIndex) {
    case B.HEAD:
    case B.NECK:
      return 'head';
    case B.CLAVICLE_L:
    case B.UPPER_ARM_L:
    case B.LOWER_ARM_L:
    case B.HAND_L:
      return 'leftArm';
    case B.CLAVICLE_R:
    case B.UPPER_ARM_R:
    case B.LOWER_ARM_R:
    case B.HAND_R:
      return 'rightArm';
    case B.THIGH_L:
    case B.SHIN_L:
    case B.FOOT_L:
    case B.TOE_L:
      return 'leftLeg';
    case B.THIGH_R:
    case B.SHIN_R:
    case B.FOOT_R:
    case B.TOE_R:
      return 'rightLeg';
    default:
      return 'torso';
  }
}

/** Region of each joint, indexed by `ARTICULATED_JOINT` (all 20 joints). */
export const CONDITION_JOINT_REGION: readonly ConditionRegion[] = (() => {
  const r: ConditionRegion[] = new Array<ConditionRegion>(J.COUNT);
  r[J.SPINE] = 'torso';
  r[J.CHEST] = 'torso';
  r[J.NECK] = 'head';
  r[J.HEAD] = 'head';
  for (const [name, region] of [
    ['SHOULDER_L', 'leftArm'], ['ELBOW_L', 'leftArm'], ['WRIST_L', 'leftArm'], ['CLAVICLE_L', 'leftArm'],
    ['SHOULDER_R', 'rightArm'], ['ELBOW_R', 'rightArm'], ['WRIST_R', 'rightArm'], ['CLAVICLE_R', 'rightArm'],
    ['HIP_L', 'leftLeg'], ['KNEE_L', 'leftLeg'], ['ANKLE_L', 'leftLeg'], ['TOE_L', 'leftLeg'],
    ['HIP_R', 'rightLeg'], ['KNEE_R', 'rightLeg'], ['ANKLE_R', 'rightLeg'], ['TOE_R', 'rightLeg'],
  ] as const) r[J[name]] = region;
  return r;
})();

export interface ConditionConfig {
  /** `motorLoad` above this counts as saturated and tires the region. Default 0.7. */
  saturationThreshold: number;
  /** Fatigue gained per second at full saturation (load 1). Default 0.05 (about 20 s of all-out effort). */
  fatigueRate: number;
  /** Fatigue lost per second while the region is below the threshold. Default 0.02 (about 50 s to recover). */
  recoveryRate: number;
  /** Lowest torque multiplier, reached at zero health. Default 0.25. */
  minTorqueScale: number;
  /** Torque lost to full fatigue (at health 1). Default 0.4. */
  fatigueTorqueLoss: number;
}

export const DEFAULT_CONDITION_CONFIG: Readonly<ConditionConfig> = {
  saturationThreshold: 0.7,
  fatigueRate: 0.05,
  recoveryRate: 0.02,
  minTorqueScale: 0.25,
  fatigueTorqueLoss: 0.4,
};

/** Precomputed region index (0..5) per joint (`ARTICULATED_JOINT`) to avoid `indexOf` in hot loops. */
const CONDITION_JOINT_REGION_INDEX = new Uint8Array(J.COUNT);
for (let i = 0; i < J.COUNT; i++) {
  CONDITION_JOINT_REGION_INDEX[i] = CONDITION_REGIONS.indexOf(CONDITION_JOINT_REGION[i]);
}

const clamp01 = (x: number) => (Number.isFinite(x) ? (x < 0 ? 0 : x > 1 ? 1 : x) : 0);

/** Subset of `LocomotionModifiers` this module drives. */
export type ConditionLocomotion = Pick<LocomotionModifiers, 'injury' | 'injuredLeg' | 'fatigue'>;

export class DmsCondition {
  readonly config: ConditionConfig;
  /** Per region (`CONDITION_REGIONS` order), 1 = intact. */
  readonly health = new Float32Array(CONDITION_REGIONS.length).fill(1);
  /** Per region, 0 = fresh. */
  readonly fatigue = new Float32Array(CONDITION_REGIONS.length);
  private readonly regionLoad = new Float32Array(CONDITION_REGIONS.length);

  constructor(config: Partial<ConditionConfig> = {}) {
    this.config = { ...DEFAULT_CONDITION_CONFIG, ...config };
  }

  static regionIndex(region: ConditionRegion): number {
    return CONDITION_REGIONS.indexOf(region);
  }

  healthOf(region: ConditionRegion): number {
    return this.health[CONDITION_REGIONS.indexOf(region)];
  }

  fatigueOf(region: ConditionRegion): number {
    return this.fatigue[CONDITION_REGIONS.indexOf(region)];
  }

  /** Lower `region`'s health by `amount` (0..1 of full health; negative amounts are ignored). Damage persists. */
  applyDamage(region: ConditionRegion, amount: number): void {
    if (!(amount > 0)) return;
    const i = CONDITION_REGIONS.indexOf(region);
    this.health[i] = clamp01(this.health[i] - amount);
  }

  /** Restore health (medkit, rest). `region` omitted heals every region. */
  heal(amount: number, region?: ConditionRegion): void {
    if (!(amount > 0)) return;
    for (let i = 0; i < CONDITION_REGIONS.length; i++) {
      if (region === undefined || CONDITION_REGIONS[i] === region) this.health[i] = clamp01(this.health[i] + amount);
    }
  }

  /** Add fatigue by hand (a sprint, a carried load). */
  applyFatigue(region: ConditionRegion, amount: number): void {
    if (!Number.isFinite(amount)) return;
    const i = CONDITION_REGIONS.indexOf(region);
    this.fatigue[i] = clamp01(this.fatigue[i] + amount);
  }

  /** Fresh and undamaged. */
  reset(): void {
    this.health.fill(1);
    this.fatigue.fill(0);
  }

  /**
   * Advance fatigue by `dt` seconds from the rig's `motorLoad` (per joint, share of the torque cap used in the last
   * step). A region tires while its busiest joint is above the saturation threshold, scaled by how far above; it
   * recovers only when all its joints are below it.
   */
  step(rig: Pick<ArticulatedHumanoid, 'motorLoad'>, dt: number): void {
    if (!(dt > 0)) return;
    const load = this.regionLoad.fill(0);
    const n = Math.min(rig.motorLoad.length, CONDITION_JOINT_REGION.length);
    for (let j = 0; j < n; j++) {
      const r = CONDITION_JOINT_REGION_INDEX[j];
      if (rig.motorLoad[j] > load[r]) load[r] = rig.motorLoad[j];
    }
    const { saturationThreshold: th, fatigueRate, recoveryRate } = this.config;
    const span = Math.max(1e-6, 1 - th);
    for (let r = 0; r < load.length; r++) {
      const f = this.fatigue[r];
      if (load[r] > th) this.fatigue[r] = clamp01(f + fatigueRate * Math.min(1, (load[r] - th) / span) * dt);
      else this.fatigue[r] = clamp01(f - recoveryRate * dt);
    }
  }

  /**
   * Effective torque multiplier [minTorqueScale..1] for a joint (`ARTICULATED_JOINT` index): health lerps from the
   * minimum to 1, fatigue takes up to `fatigueTorqueLoss` of that, never going below the minimum.
   */
  torqueScaleForJoint(jointIndex: number): number {
    if (jointIndex < 0 || jointIndex >= CONDITION_JOINT_REGION_INDEX.length) return 1;
    const r = CONDITION_JOINT_REGION_INDEX[jointIndex];
    const { minTorqueScale: lo, fatigueTorqueLoss } = this.config;
    const s = (lo + (1 - lo) * this.health[r]) * (1 - fatigueTorqueLoss * this.fatigue[r]);
    return s < lo ? lo : s > 1 ? 1 : s;
  }

  /** True when every region is intact and fresh (lets callers skip the per-joint scaling). */
  get pristine(): boolean {
    for (let i = 0; i < this.health.length; i++) if (this.health[i] < 1 || this.fatigue[i] > 0) return false;
    return true;
  }

  /**
   * Locomotion inputs for `DmsHybridTracker`: `injury` is the worse leg's damage (that leg is `injuredLeg`; the right
   * leg on a tie), `fatigue` is a weighted mean of all regions' fatigue (legs 40 %, torso 30 %, arms 20 %, head 10 %).
   * Writes into `out` when given (no allocation).
   */
  toLocomotionModifiers(out: ConditionLocomotion = { injury: 0, injuredLeg: 'right', fatigue: 0 }): ConditionLocomotion {
    const hl = this.health[CONDITION_REGIONS.indexOf('leftLeg')];
    const hr = this.health[CONDITION_REGIONS.indexOf('rightLeg')];
    out.injuredLeg = hl < hr ? 'left' : 'right';
    out.injury = clamp01(1 - Math.min(hl, hr));
    const f = (n: ConditionRegion) => this.fatigue[CONDITION_REGIONS.indexOf(n)];
    out.fatigue = clamp01(
      0.4 * 0.5 * (f('leftLeg') + f('rightLeg')) + 0.3 * f('torso') + 0.2 * 0.5 * (f('leftArm') + f('rightArm')) + 0.1 * f('head'),
    );
    return out;
  }

  toJSON(): { health: number[]; fatigue: number[] } {
    return { health: Array.from(this.health), fatigue: Array.from(this.fatigue) };
  }

  load(data: { health?: readonly number[]; fatigue?: readonly number[] }): void {
    for (let i = 0; i < CONDITION_REGIONS.length; i++) {
      const h = data.health?.[i];
      if (h !== undefined && Number.isFinite(h)) this.health[i] = clamp01(h);
      const f = data.fatigue?.[i];
      if (f !== undefined && Number.isFinite(f)) this.fatigue[i] = clamp01(f);
    }
  }
}
