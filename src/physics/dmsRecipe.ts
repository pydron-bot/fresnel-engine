/**
 * Poses and recipes: DMS reactions as data (`src/physics/dmsRecipe.ts`).
 *
 * Writing a behavior in code means hand-tuning Euler angles, tones and timings inside a `step()` and rebuilding
 * to see each change. Here a **pose** is a set of joint angles (any subset of the 14 joints) and a **recipe** is a
 * short timeline of poses — each phase blends to its pose, holds a muscle tone, and moves on after a time or when
 * the body is grounded / airborne / settled — optionally kicked off by an impulse. `send('playRecipe', …)` plays one
 * on the character as an overlay on whatever it is doing (balance keeps the legs unless the recipe claims them).
 * The active-ragdoll lab's Pose studio and Recipe builder author both and export them as JSON.
 */
import * as THREE from 'three';
import { ARTICULATED_BODY, ARTICULATED_JOINT, type ArticulatedHumanoid } from './articulatedBody';
import type { ControllerPerformance } from './balanceController';
import { DMS_REGION, type DmsBehavior, type DmsBehaviorName, type DmsContext } from './dmsCore';

export type DmsJointName = Exclude<keyof typeof ARTICULATED_JOINT, 'COUNT'>;
export type DmsBodyName = Exclude<keyof typeof ARTICULATED_BODY, 'COUNT'>;

/** Joint names in motor order. */
export const DMS_JOINT_NAMES: readonly DmsJointName[] = (Object.keys(ARTICULATED_JOINT) as (keyof typeof ARTICULATED_JOINT)[])
  .filter((k): k is DmsJointName => k !== 'COUNT')
  .sort((a, b) => ARTICULATED_JOINT[a] - ARTICULATED_JOINT[b]);

/** Region of each joint (for recipe masks). */
export const DMS_JOINT_REGION: Readonly<Record<DmsJointName, number>> = {
  SPINE: DMS_REGION.TORSO,
  CHEST: DMS_REGION.TORSO,
  NECK: DMS_REGION.TORSO,
  HEAD: DMS_REGION.TORSO,
  SHOULDER_L: DMS_REGION.LEFT_ARM,
  ELBOW_L: DMS_REGION.LEFT_ARM,
  SHOULDER_R: DMS_REGION.RIGHT_ARM,
  ELBOW_R: DMS_REGION.RIGHT_ARM,
  HIP_L: DMS_REGION.LOWER,
  KNEE_L: DMS_REGION.LOWER,
  ANKLE_L: DMS_REGION.LOWER,
  HIP_R: DMS_REGION.LOWER,
  KNEE_R: DMS_REGION.LOWER,
  ANKLE_R: DMS_REGION.LOWER,
  WRIST_L: DMS_REGION.LEFT_ARM,
  WRIST_R: DMS_REGION.RIGHT_ARM,
  TOE_L: DMS_REGION.LOWER,
  TOE_R: DMS_REGION.LOWER,
  CLAVICLE_L: DMS_REGION.LEFT_ARM,
  CLAVICLE_R: DMS_REGION.RIGHT_ARM,
};

/**
 * A pose: joint targets as parent-relative Euler angles (radians, order YXZ: `[pitch, yaw, roll]`, the convention
 * every DMS behavior uses). Joints left out keep whatever they had. Signs: spine / neck pitch + curls forward;
 * shoulder pitch − raises the arm forward, roll + (left) / − (right) lifts it out sideways; elbow pitch − bends;
 * hip pitch − lifts the thigh forward; knee pitch + bends.
 */
export interface DmsPose {
  readonly name: string;
  readonly joints: Readonly<Partial<Record<DmsJointName, readonly [number, number, number]>>>;
}

/** Recipe region: which joints it drives (the rest stay with balance / other behaviors). */
export type DmsRecipeRegion = 'upper' | 'torso' | 'arms' | 'leftArm' | 'rightArm' | 'lower' | 'full';

export const DMS_RECIPE_REGION_MASK: Readonly<Record<DmsRecipeRegion, number>> = {
  upper: DMS_REGION.UPPER,
  torso: DMS_REGION.TORSO,
  arms: DMS_REGION.ARMS,
  leftArm: DMS_REGION.LEFT_ARM,
  rightArm: DMS_REGION.RIGHT_ARM,
  lower: DMS_REGION.LOWER,
  full: DMS_REGION.FULL,
};

/** When a phase moves on: after `duration`, or when the condition holds (`duration` is then the timeout). */
export type DmsPhaseUntil = 'time' | 'grounded' | 'airborne' | 'settled';

export interface DmsRecipePhase {
  /** Pose name (looked up in the poses passed with the recipe). */
  readonly pose: string;
  /** Seconds (or the timeout for a condition). */
  readonly duration: number;
  /** Muscle tone [0..1] while in this phase. Default 0.8. */
  readonly tone?: number;
  /** Seconds to blend from the previous pose. Default 0.2. */
  readonly blend?: number;
  readonly until?: DmsPhaseUntil;
}

export interface DmsRecipe {
  readonly name: string;
  readonly region: DmsRecipeRegion;
  readonly phases: readonly DmsRecipePhase[];
  /**
   * Optional push at the start, in the character's frame: `dir` x = its left, y = up, z = forward. `amount` in N·s.
   */
  readonly impulse?: { readonly body: DmsBodyName; readonly dir: readonly [number, number, number]; readonly amount: number };
}

/** `send('playRecipe', …)`. */
export interface PlayRecipeMessage {
  readonly recipe: DmsRecipe;
  /** The poses the recipe refers to (built-ins are always available). */
  readonly poses?: readonly DmsPose[];
}

const r = (pitch: number, yaw = 0, roll = 0) => [pitch, yaw, roll] as const;

/** Starting poses that are always available to recipes. */
export const BUILTIN_DMS_POSES: readonly DmsPose[] = [
  {
    name: 'rest',
    joints: Object.fromEntries(
      (['SPINE', 'CHEST', 'NECK', 'HEAD', 'SHOULDER_L', 'ELBOW_L', 'SHOULDER_R', 'ELBOW_R', 'HIP_L', 'KNEE_L', 'ANKLE_L', 'HIP_R', 'KNEE_R', 'ANKLE_R'] as const).map((j) => [j, r(0)]),
    ) as DmsPose['joints'],
  },
  { name: 'guard', joints: { SPINE: r(0.15), NECK: r(0.2), SHOULDER_L: r(-1.2, 0, 0.25), ELBOW_L: r(-1.9), SHOULDER_R: r(-1.2, 0, -0.25), ELBOW_R: r(-1.9) } },
  { name: 'armsOut', joints: { SHOULDER_L: r(0, 0, 1.3), ELBOW_L: r(-0.1), SHOULDER_R: r(0, 0, -1.3), ELBOW_R: r(-0.1) } },
  { name: 'reachForward', joints: { SPINE: r(0.3), SHOULDER_L: r(-1.4, 0, 0.1), ELBOW_L: r(-0.2), SHOULDER_R: r(-1.4, 0, -0.1), ELBOW_R: r(-0.2) } },
  { name: 'flinchRight', joints: { SPINE: r(0.25, -0.3), NECK: r(0.3, -0.4), SHOULDER_R: r(-1.4, 0, -0.4), ELBOW_R: r(-2.0), SHOULDER_L: r(-0.6, 0, 0.3), ELBOW_L: r(-1.2) } },
  { name: 'flinchLeft', joints: { SPINE: r(0.25, 0.3), NECK: r(0.3, 0.4), SHOULDER_L: r(-1.4, 0, 0.4), ELBOW_L: r(-2.0), SHOULDER_R: r(-0.6, 0, -0.3), ELBOW_R: r(-1.2) } },
  { name: 'curl', joints: { SPINE: r(0.55), CHEST: r(0.45), NECK: r(0.4), HEAD: r(0.3) } },
  { name: 'archBack', joints: { SPINE: r(-0.3), CHEST: r(-0.25), NECK: r(-0.3), HEAD: r(-0.2) } },
  { name: 'crouch', joints: { HIP_L: r(-0.9), KNEE_L: r(1.5), HIP_R: r(-0.9), KNEE_R: r(1.5), SPINE: r(0.3) } },
];

/** Starting recipes. */
export const BUILTIN_DMS_RECIPES: readonly DmsRecipe[] = [
  {
    name: 'flinch & guard',
    region: 'upper',
    phases: [
      { pose: 'flinchRight', duration: 0.35, tone: 0.95, blend: 0.08 },
      { pose: 'guard', duration: 0.9, tone: 0.8, blend: 0.25 },
      { pose: 'rest', duration: 0.5, tone: 0.6, blend: 0.4 },
    ],
  },
  {
    name: 'stagger back',
    region: 'upper',
    impulse: { body: 'CHEST', dir: [0, 0.1, -1], amount: 22 },
    phases: [
      { pose: 'archBack', duration: 0.3, tone: 0.8, blend: 0.06 },
      { pose: 'armsOut', duration: 1.2, tone: 0.7, blend: 0.2, until: 'settled' },
      { pose: 'rest', duration: 0.5, tone: 0.6, blend: 0.4 },
    ],
  },
];

const _e = new THREE.Euler(0, 0, 0, 'YXZ');
const _q = new THREE.Quaternion();
const _v = new THREE.Vector3();

/** A pose of every joint as it is right now on the rig (parent-relative orientations). */
export function captureDmsPose(rig: ArticulatedHumanoid, name: string): DmsPose {
  const joints: Partial<Record<DmsJointName, readonly [number, number, number]>> = {};
  DMS_JOINT_NAMES.forEach((jn, i) => {
    const j = rig.joints[i];
    _q.copy(rig.bodies[j.parent].quat).invert().multiply(rig.bodies[j.child].quat);
    _e.setFromQuaternion(_q, 'YXZ');
    const round = (x: number) => Math.round(x * 1000) / 1000;
    joints[jn] = [round(_e.x), round(_e.y), round(_e.z)];
  });
  return { name, joints };
}

/** The pose with left and right swapped (yaw and roll mirrored). */
export function mirrorDmsPose(pose: DmsPose, name = `${pose.name} (mirrored)`): DmsPose {
  const joints: Partial<Record<DmsJointName, readonly [number, number, number]>> = {};
  for (const [jn, v] of Object.entries(pose.joints) as [DmsJointName, readonly [number, number, number]][]) {
    const other = (jn.endsWith('_L') ? jn.replace(/_L$/, '_R') : jn.endsWith('_R') ? jn.replace(/_R$/, '_L') : jn) as DmsJointName;
    joints[other] = [v[0], 0 - v[1], 0 - v[2]]; // (0 − x keeps 0 as +0)
  }
  return { name, joints };
}

/** Drive the rig's motors toward `pose` (joints in `regionMask` only) with muscle tone `tone` and `damping`. */
export function driveDmsPose(
  rig: ArticulatedHumanoid,
  pose: DmsPose,
  tone: number,
  regionMask: number = DMS_REGION.FULL,
  damping = 0.35,
): void {
  const damp = THREE.MathUtils.clamp(damping, 0, 1);
  for (const [jn, v] of Object.entries(pose.joints) as [DmsJointName, readonly [number, number, number]][]) {
    if (!(DMS_JOINT_REGION[jn] & regionMask)) continue;
    const m = rig.motors[ARTICULATED_JOINT[jn]];
    m.worldSpace = false;
    m.driveParentWorld = false;
    m.targetQuat.setFromEuler(_e.set(v[0], v[1], v[2], 'YXZ'));
    m.strength = tone;
    m.damping = damp;
  }
}

/** Check a recipe against the poses it can use; returns problems (empty when it is playable). */
export function validateDmsRecipe(recipe: DmsRecipe, poses: readonly DmsPose[] = []): string[] {
  const names = new Set([...BUILTIN_DMS_POSES, ...poses].map((p) => p.name));
  const out: string[] = [];
  if (!recipe.phases.length) out.push('no phases');
  if (!(recipe.region in DMS_RECIPE_REGION_MASK)) out.push(`unknown region "${recipe.region}"`);
  recipe.phases.forEach((ph, i) => {
    if (!names.has(ph.pose)) out.push(`phase ${i + 1}: unknown pose "${ph.pose}"`);
    if (!(ph.duration > 0)) out.push(`phase ${i + 1}: duration must be > 0`);
  });
  if (recipe.impulse && !(recipe.impulse.body in ARTICULATED_BODY)) out.push(`unknown impulse body "${recipe.impulse.body}"`);
  return out;
}

const JOINT_COUNT = ARTICULATED_JOINT.COUNT;
const _up = new THREE.Vector3(0, 1, 0);

/**
 * Plays a {@link DmsRecipe} (`send('playRecipe', …)`): per phase, blends the recipe's joints from where they were
 * to the phase's pose and holds its tone; ends after the last phase. An overlay: higher-priority owners of a
 * region (a taser hit, a grab) still win.
 */
export class RecipeBehavior implements DmsBehavior {
  readonly name: DmsBehaviorName = 'recipe';
  readonly priority = 37;
  mask: number = DMS_REGION.NONE;
  active = false;
  elapsed = 0;
  private recipe: DmsRecipe | null = null;
  private readonly poses = new Map<string, DmsPose>();
  /** Current phase (index), and seconds into it. */
  phase = 0;
  phaseTime = 0;
  private readonly from = Array.from({ length: JOINT_COUNT }, () => new THREE.Quaternion());
  private readonly to = Array.from({ length: JOINT_COUNT }, () => new THREE.Quaternion());
  private readonly cur = Array.from({ length: JOINT_COUNT }, () => new THREE.Quaternion());
  private readonly drives = new Uint8Array(JOINT_COUNT);
  private pendingImpulse = false;

  /** Name of the recipe playing (or last played). */
  get recipeName(): string {
    return this.recipe?.name ?? '';
  }

  /** Start `msg.recipe`. Returns the problems if it can't be played (and then doesn't start). */
  trigger(rig: ArticulatedHumanoid, msg: PlayRecipeMessage): string[] {
    const problems = validateDmsRecipe(msg.recipe, msg.poses ?? []);
    if (problems.length) return problems;
    this.poses.clear();
    for (const p of BUILTIN_DMS_POSES) this.poses.set(p.name, p);
    for (const p of msg.poses ?? []) this.poses.set(p.name, p);
    this.recipe = msg.recipe;
    const allowedMask = DMS_RECIPE_REGION_MASK[msg.recipe.region];
    // Only claim regions for joints actually keyed by the recipe's phases, so untouched regions stay free for
    // headLook, anticipation, shot, etc.
    let usedMask = 0;
    for (let p = 0; p < msg.recipe.phases.length; p++) {
      const pose = this.poses.get(msg.recipe.phases[p].pose)!;
      for (const jn of DMS_JOINT_NAMES) {
        if (pose.joints[jn]) usedMask |= DMS_JOINT_REGION[jn] & allowedMask;
      }
    }
    this.mask = usedMask;
    this.active = true;
    this.elapsed = 0;
    this.phase = 0;
    this.phaseTime = 0;
    // Start blending from where each joint physically is.
    for (let i = 0; i < JOINT_COUNT; i++) {
      const j = rig.joints[i];
      this.cur[i].copy(rig.bodies[j.parent].quat).invert().multiply(rig.bodies[j.child].quat);
      const jn = DMS_JOINT_NAMES[i];
      const keyed = msg.recipe.phases.some((ph) => !!this.poses.get(ph.pose)?.joints[jn]);
      this.drives[i] = keyed && (DMS_JOINT_REGION[jn] & allowedMask) ? 1 : 0;
    }
    this.enterPhase(0);
    this.pendingImpulse = !!msg.recipe.impulse;
    return [];
  }

  private enterPhase(index: number): void {
    const ph = this.recipe!.phases[index];
    const pose = this.poses.get(ph.pose)!;
    for (let i = 0; i < JOINT_COUNT; i++) {
      this.from[i].copy(this.cur[i]);
      const v = pose.joints[DMS_JOINT_NAMES[i]];
      if (v) this.to[i].setFromEuler(_e.set(v[0], v[1], v[2], 'YXZ'));
      else this.to[i].copy(this.cur[i]);
    }
    this.phase = index;
    this.phaseTime = 0;
  }

  canHandle(): number {
    return this.active ? 37 : 0;
  }

  expectedPerformance(): ControllerPerformance {
    return this.recipe && this.phase >= this.recipe.phases.length ? 'succeeded' : 'ok';
  }

  explain(): string {
    return `recipe "${this.recipeName}" finished`;
  }

  onEnter(): void {
    this.active = true;
  }

  step(ctx: DmsContext, dt: number): void {
    const rec = this.recipe;
    if (!rec || this.phase >= rec.phases.length) return;
    this.elapsed += dt;
    const rig = ctx.rig;
    if (this.pendingImpulse && rec.impulse) {
      this.pendingImpulse = false;
      const pelvis = rig.bodies[ARTICULATED_BODY.PELVIS].quat;
      const fwd = _v.set(0, 0, 1).applyQuaternion(pelvis);
      const yaw = Math.atan2(fwd.x, fwd.z);
      const d = rec.impulse.dir;
      _v.set(d[0], d[1], d[2]);
      if (_v.lengthSq() > 1e-9) {
        _v.normalize().applyAxisAngle(_up, yaw).multiplyScalar(rec.impulse.amount);
        rig.applyImpulseAtBody(ARTICULATED_BODY[rec.impulse.body], _v);
      }
    }
    this.phaseTime += dt;
    const ph = rec.phases[this.phase];
    const blend = Math.max(1e-3, ph.blend ?? 0.2);
    const x = Math.min(1, this.phaseTime / blend);
    const w = x * x * (3 - 2 * x);
    const tone = THREE.MathUtils.clamp(ph.tone ?? 0.8, 0, 1);
    for (let i = 0; i < JOINT_COUNT; i++) {
      if (!this.drives[i]) continue;
      this.cur[i].slerpQuaternions(this.from[i], this.to[i], w);
      if (ctx.claimedRegions & DMS_JOINT_REGION[DMS_JOINT_NAMES[i]]) continue;
      const m = rig.motors[i];
      m.worldSpace = false;
      m.driveParentWorld = false;
      m.targetQuat.copy(this.cur[i]);
      m.strength = tone;
      m.damping = 0.35;
    }
    // Move on?
    const s = ctx.sensors;
    const until = ph.until ?? 'time';
    const met =
      until === 'grounded' ? s.leftFootContact || s.rightFootContact
        : until === 'airborne' ? !s.leftFootContact && !s.rightFootContact
          : until === 'settled' ? s.comVel.length() < 0.3 && this.phaseTime > blend
            : false;
    if (this.phaseTime >= ph.duration || (until !== 'time' && met)) {
      if (this.phase + 1 < rec.phases.length) this.enterPhase(this.phase + 1);
      else this.phase = rec.phases.length;
    }
  }

  onExit(): void {
    this.active = false;
  }
}
