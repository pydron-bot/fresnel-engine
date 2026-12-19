/**
 * Composable Dynamic Motion Synthesis (DMS) Supervisor & Reflex Library (`src/physics/dmsSupervisor.ts`):
 *
 * Phase 2 of Dynamic Motion Synthesis in `fresnel-engine/characters`:
 *  - Faloutsos-style `DmsSupervisor` (SIGGRAPH 2001): black-box specialist behaviors with
 *    pre-conditions (`canHandle`), `expectedPerformance` (`'ok' | 'succeeded' | 'failed'`),
 *    priority arbitration, and per-region body masks so orthogonal behaviors compose
 *    simultaneously (e.g., upper-body `shot` reach-for-wound while lower-body `balance` stumbles).
 *  - Typed Behavior Message Bus (`dms.send(type, params)`) modeled after the 6 orthogonal
 *    behavior families:
 *      1. `balance`    — SIMBICON 3D balance & protective stepping (`BalanceController`).
 *      2. `shot`       — Anatomical hit impulse, wound-reach arm drive, gut curl & leg buckle.
 *      3. `catchFall`  — Airborne `armsWindmill` + `pedalLegs`, near-ground `braceForImpact` & head tuck.
 *      4. `grab`       — 3D ledge/railing/car-hood edge detection + force-limited XPBD hand pins (`dangle`/`yanked`).
 *      5. `status`     — `electrocute` (taser tetanic spasm), `onFire` (frantic flail), `writhe` (downed curl).
 *      6. `getUp`      — Physical `rollOver` → `pushUp` → `rise` recovery back into `balance`.
 *
 * Composition: every step, active behaviors run from lowest to highest priority and write motor
 * targets directly, so for any joint the highest-priority behavior that writes it wins. Each
 * behavior's `mask` declares the regions it drives; `DmsContext.claimedRegions` tells a behavior
 * which regions higher-priority active behaviors own this frame, so it can yield them. When a joint
 * changes hands, its target blends over (`motorBlend`) instead of snapping.
 *
 * Transitions: `DMS_BEHAVIOR_RULES` (`dmsCore.ts`) gives every behavior a role. Exactly one `base`
 * behavior (balance, a falling reaction, getUp, …) runs at a time; starting one ends the other.
 * A new behavior needs its table entry, not edits to the supervisor's message handling.
 *
 * Stepping: `step(frameDt)` runs fixed `config.fixedStep` steps (default 1/60 s), so outcomes don't
 * depend on frame rate. Render with `rig.poseHumanoidRig(bones, dms.interpolationAlpha)`.
 */
import * as THREE from 'three';
import {
  ARTICULATED_BODY,
  ARTICULATED_JOINT,
  type ArticulatedEnvironment,
  type ArticulatedHumanoid,
  type ArticulatedSensors,
  type ArticulatedWater,
} from './articulatedBody';
import {
  boxLocalToWorldDirXZ,
  DMS_BEHAVIOR_RULES,
  DMS_REGION,
  FixedStepClock,
  dmsGroundHeightAt,
  dmsPelvisHeightAboveSupport,
  resolveDmsTarget,
  worldToBoxLocalXZ,
  type DmsBehavior,
  type DmsBehaviorName,
  type DmsBehaviorRule,
  type DmsContext,
  type DmsTarget,
} from './dmsCore';
import { DmsMotorBlender, NO_OWNER } from './dmsMotorBlend';
import { AnticipationBehavior, DEFAULT_ANTICIPATION_CONFIG, type ThreatMessage } from './dmsAnticipation';
import { DmsCondition, conditionRegionForBody, type ConditionRegion } from './dmsCondition';
import { DmsLearnedBalanceController } from './dmsBalancePolicy';
import { DmsLearnedGetUpController } from './dmsGetUpPolicy';
import { DmsEventLog } from './dmsEvents';
import { RecipeBehavior, type PlayRecipeMessage } from './dmsRecipe';
import {
  createDmsTune,
  DEFAULT_DMS_TUNE,
  DMS_TUNE_SPECS,
  DmsTunables,
  type DmsTunableSpec,
  type DmsTune,
  type DmsTuneGroup,
} from './dmsTune';
import {
  adaptiveWindmill,
  ArmsWindmillAdaptiveBehavior,
  BalancerCollisionsReactionBehavior,
  BodyRelaxBehavior,
  BodyRollUpBehavior,
  CarriedBehavior,
  FallOverWallBehavior,
  HeadLookBehavior,
  LeanBehavior,
  PointArmBehavior,
  PointGunBehavior,
  reachArm,
  resetWindmillState,
  SmartFallBehavior,
  TeeterBehavior,
  UnderwaterBehavior,
  WeaponState,
  DEFAULT_COLLISION_HOLD,
  DEFAULT_FALL_OVER_WALL,
  DEFAULT_POINT_GUN_EXTRA,
  type CarriedMessage,
  type FallOverWallConfig,
  type HeadLookMessage,
  type LeanMessage,
  type PointArmMessage,
  type PointGunExtraConfig,
  type PointGunMessage,
  type RelaxMessage,
  type TimedMessage,
  type WeaponDef,
  type WeaponHand,
  type WeaponMode,
  type WindmillMessage,
  type WindmillState,
} from './dmsExtendedBehaviors';
import {
  BALANCE_SENSE_MAX_DELAY,
  BalanceController,
  type BalanceConfig,
  type BalanceSenseConfig,
  type BalanceState,
  type ControllerPerformance,
} from './balanceController';

export { DMS_REGION, type DmsBehavior, type DmsBehaviorName, type DmsContext } from './dmsCore';

const B = ARTICULATED_BODY;
const J = ARTICULATED_JOINT;

// Joint index groups hoisted to module scope so per-frame motor loops allocate nothing.
const SPINE_CHEST = [J.SPINE, J.CHEST] as const;
const ARM_L_JOINTS = [J.CLAVICLE_L, J.SHOULDER_L, J.ELBOW_L, J.WRIST_L] as const;
const ARM_R_JOINTS = [J.CLAVICLE_R, J.SHOULDER_R, J.ELBOW_R, J.WRIST_R] as const;
const SPINE_TO_HEAD = [J.SPINE, J.CHEST, J.NECK, J.HEAD] as const;
const ELBOWS = [J.ELBOW_L, J.ELBOW_R] as const;
const HIPS = [J.HIP_L, J.HIP_R] as const;
const KNEES = [J.KNEE_L, J.KNEE_R] as const;
const ANKLES = [J.ANKLE_L, J.ANKLE_R] as const;


export interface ShotMessage {
  bodyIndex: number;
  dir: THREE.Vector3;
  /** Impulse magnitude in N·s (e.g. 18 = pistol graze, 42 = rifle/shotgun stagger). */
  impulse: number;
  /** Optional world-space hit point for exact torque whip. */
  worldPoint?: THREE.Vector3;
  /** Drive the free hand toward the struck body part (RDR2 / GTA IV wound-reach). Default `true`. */
  reachForWound?: boolean;
  /** Duration of reaction before recovering (s). Default `1.3`. */
  duration?: number;
  /** Optional persistent R5 damage [0..1] applied to the struck body's region in `DmsSupervisor.condition`. */
  damage?: number;
}

export interface GrabMessage {
  /** Optional explicit world-space target point to grab; if omitted, scans nearby 3D box top edges. */
  targetPoint?: THREE.Vector3;
  /** Maximum grip force (N) before pin breaks (`yanked`). Default `650`. */
  maxForce?: number;
  /** Max grab hold duration (s). Default `2.2`. */
  duration?: number;
}

export interface StatusMessage {
  /** Duration (s). Default `1.6` for electrocute, `2.5` for onFire/writhe. */
  duration?: number;
  /** Intensity [0..1]. Default `1.0`. */
  intensity?: number;
}

/** Which behavior takes over when balance is lost (`setFallingReaction`). */
export type FallingReaction = 'catchFall' | 'smartFall' | 'rollUp' | 'relax';

export interface DmsSupervisorConfig {
  /** Automatically attempt physical `getUp` after settling from a fall. Default `true`. */
  autoGetUp: boolean;
  /** Automatically attempt `grab` when falling near a 3D box/railing edge. Default `true`. */
  autoGrab: boolean;
  /** Optional `BalanceController` config overrides (including `assist`). */
  balance?: Partial<BalanceConfig>;
  /** Optional sensorimotor delay / noise overrides (`BalanceSenseConfig`, tunables `sense.*`). */
  sense?: Partial<BalanceSenseConfig>;
  /**
   * Failed `getUp` attempts allowed before the character gives up and stays down
   * until `reset()`, `send('getUp')` or `send('balance')`. Default `3`.
   */
  maxGetUpAttempts: number;
  /**
   * Scale [0..1] on the external forces `getUp` uses (pelvis/chest lift, roll torque, orientation
   * drive). At `0` getting up relies on joint motors alone and will usually fail. Default `1`.
   */
  getUpAssist: number;
  /** Behavior that takes over when balance is lost. Default `'catchFall'`. */
  fallingReaction: FallingReaction;
  /** Teeter (lean back, windmill, don't step off) when balance carries the character toward a ledge. Default `true`. */
  autoTeeter: boolean;
  /** Tip over a waist-high wall/railing when driven into it. Default `true`. */
  autoFallOverWall: boolean;
  /** React to bumping into obstacles while balancing (`balancerCollisionsReaction`). Default `true`. */
  autoCollisionReaction: boolean;
  /**
   * Scale on the joint hand-over blend times ({@link DMS_BEHAVIOR_RULES} `blendIn` / `blendOut`). When a
   * different behavior starts driving a joint, its target eases over from the previous one instead of
   * snapping. `0` turns blending off. Default `1`.
   */
  motorBlend: number;
  /**
   * Fixed simulation step (s). `step(dt)` accumulates the frame time and runs whole steps of this size, so
   * a reaction plays out the same at 30, 60 or 144 fps (and the same run replays exactly); render between
   * steps with {@link DmsSupervisor.interpolationAlpha}. `0` steps by each frame's `dt` instead (the
   * old behavior). Default `1/60`.
   */
  fixedStep: number;
  /**
   * Most fixed steps one `step(dt)` call may run; time beyond that is dropped (the character slows down
   * instead of the frame spiralling after a hitch). Default `4`.
   */
  maxStepsPerFrame: number;
  /**
   * Use the zero-assist learned neural balance controller (`DmsLearnedBalanceController`, R3) instead of
   * the procedural SIMBICON `BalanceController` as the base `balance` behavior. Procedural overlays (`shot`,
   * `pointGun`, `headLook`, `grab`, `onFire`, `playRecipe`) still compose on top via body-region masks.
   * Default `false`.
   */
  useLearnedBalance: boolean;
  /**
   * Use the learned neural get-up controller (`DmsLearnedGetUpController`, R3.2) inside `getUp`:
   * strictly zero external assist from squat/kneel (`pelvisHeight >= 0.42 m`) and at most a small
   * capped residual assist (`<= 0.25`) while un-pinning off the flat floor. Default `false`.
   */
  useLearnedGetUp: boolean;
}

export const DEFAULT_DMS_CONFIG: DmsSupervisorConfig = {
  autoGetUp: true,
  autoGrab: true,
  maxGetUpAttempts: 3,
  getUpAssist: 1,
  fallingReaction: 'catchFall',
  autoTeeter: true,
  autoFallOverWall: true,
  autoCollisionReaction: true,
  motorBlend: 1,
  fixedStep: 1 / 60,
  maxStepsPerFrame: 4,
  useLearnedBalance: false,
  useLearnedGetUp: false,
};

/** `shotRelax`: muscles give out after being shot (lower body faster), until reset. */
export interface ShotRelaxMessage {
  /** Seconds for the upper body to relax. Default `2`. */
  relaxPeriodUpper?: number;
  /** Seconds for the legs to relax. Default `1.2`. */
  relaxPeriodLower?: number;
  /** Tone left at the end [0..1]. Default `0.04`. */
  finalStrength?: number;
}

/** `configureConstraints`: restraints applied every frame through force-limited pins. */
export interface ConstraintsConfig {
  /** Wrists tied together (with `slack`). */
  handCuffs: boolean;
  /** …and posed behind the back. */
  handCuffsBehindBack: boolean;
  /** Ankles tied together (with `slack * 2`). */
  legCuffs: boolean;
  /** Free play (m) before a restraint pulls. Default `0.12`. */
  slack: number;
  /** Hold both hands at a point or object (e.g. tied to a post); overrides `handCuffs`. */
  handsToPoint: DmsTarget | null;
}

export const DEFAULT_CONSTRAINTS: ConstraintsConfig = {
  handCuffs: false,
  handCuffsBehindBack: false,
  legCuffs: false,
  slack: 0.12,
  handsToPoint: null,
};

/** Message payloads for `DmsSupervisor.send(type, params)`, keyed by message type. */
export interface DmsMessageMap {
  shot: ShotMessage;
  shotNewBullet: ShotMessage;
  grab: GrabMessage;
  electrocute: StatusMessage | undefined;
  onFire: StatusMessage | undefined;
  writhe: StatusMessage | undefined;
  balance: undefined;
  catchFall: undefined;
  getUp: undefined;
  stopAll: undefined;
  // Leaning
  leanInDirection: LeanMessage;
  leanToPosition: LeanMessage;
  leanTowardsObject: LeanMessage;
  leanRandom: LeanMessage | undefined;
  hipsLeanInDirection: LeanMessage;
  hipsLeanToPosition: LeanMessage;
  hipsLeanTowardsObject: LeanMessage;
  hipsLeanRandom: LeanMessage | undefined;
  forceLeanInDirection: LeanMessage;
  forceLeanToPosition: LeanMessage;
  forceLeanTowardsObject: LeanMessage;
  forceLeanRandom: LeanMessage | undefined;
  stopLean: undefined;
  // Looking & aiming
  headLook: HeadLookMessage;
  // Anticipation (R6)
  threat: ThreatMessage;
  pointArm: PointArmMessage;
  pointGun: PointGunMessage;
  pointGunExtra: Partial<PointGunExtraConfig>;
  registerWeapon: WeaponDef & { id: string };
  setWeaponMode: { mode: WeaponMode; weaponId?: string };
  fireWeapon: { hand?: WeaponHand } | undefined;
  // Shot configuration
  configureBullets: Partial<BulletConfig>;
  configureBulletsExtra: Partial<BulletExtraConfig>;
  shotRelax: ShotRelaxMessage | undefined;
  shotConfigureArms: Partial<ShotArmsConfig>;
  configureShotInjuredArm: Partial<InjuredArmConfig>;
  // Falls & surroundings
  armsWindmillAdaptive: WindmillMessage | undefined;
  teeter: { enabled?: boolean } | undefined;
  fallOverWall: Partial<FallOverWallConfig> | undefined;
  smartFall: undefined;
  bodyRollUp: TimedMessage | undefined;
  bodyRelax: RelaxMessage | undefined;
  balancerCollisionsReaction: { enabled?: boolean; holdTime?: number } | undefined;
  // Character state
  setCharacterHealth: { health: number };
  setFallingReaction: { reaction: FallingReaction };
  setCharacterUnderwater: { underwater: boolean; water?: ArticulatedWater };
  buoyancy: ArticulatedWater | { enabled: false };
  carried: CarriedMessage;
  defineAttachedObject: { bodyIndex: number; mass: number; offset?: THREE.Vector3 } | { clear: true };
  configureConstraints: Partial<ConstraintsConfig>;
  // Data-driven reactions (dmsRecipe.ts)
  playRecipe: PlayRecipeMessage;
  stopRecipe: undefined;
}

export type DmsMessageType = keyof DmsMessageMap;




export interface DmsTelemetry {
  activeBehaviors: DmsBehaviorName[];
  balanceState: BalanceState;
  stepCount: number;
  icpOffset: number;
  grabbing: boolean;
  leftPinForce: number;
  rightPinForce: number;
  getUpStage: 'none' | 'rollOver' | 'pushUp' | 'rise';
  /** Consecutive failed `getUp` attempts since the character last stood or was reset. */
  getUpAttempts: number;
  /** `true` once `maxGetUpAttempts` failed in a row; the character stays down until told otherwise. */
  gaveUpGettingUp: boolean;
  /** `setCharacterHealth` value [0..1]. */
  health: number;
  /** Current `setWeaponMode`. */
  weaponMode: WeaponMode;
  /** `pointGun` is active and the target is inside its aiming arc. */
  aiming: boolean;
  /** Weapon shots fired since construction. */
  shotsFired: number;
  /** Fraction of the body under water [0..1]. */
  submersion: number;
  /** `setCharacterUnderwater(true)` is in effect. */
  underwater: boolean;
  /** `shotRelax` progress [0..1] (0 = not relaxing, 1 = fully relaxed). */
  relax: number;
  /** A restraint (`configureConstraints`) is pulling this frame. */
  restrained: boolean;
  /** Joints whose target is still blending over from a previous behavior (`motorBlend`). */
  blendingJoints: number;
  /** `true` when the zero-assist learned neural balance policy (R3) is driving `balance`. */
  learnedBalance: boolean;
  /** `true` when the learned neural get-up policy (R3.2) is driving `getUp`. */
  learnedGetUp: boolean;
}

// ---- Individual Composable Behaviors -----------------------------------------------------------

const LEARNED_STUMBLE_ENTER_UP = 0.90;
const LEARNED_STUMBLE_ENTER_SPEED_SQ = 0.25;
const LEARNED_STUMBLE_EXIT_UP = 0.92;
const LEARNED_STUMBLE_EXIT_SPEED_SQ = 0.16;
const LEARNED_STUMBLE_RECOVER_DWELL = 0.15;

class BalanceBehavior implements DmsBehavior {
  readonly name: DmsBehaviorName = 'balance';
  readonly priority = 10;
  mask: number = DMS_REGION.FULL;
  active = true;
  elapsed = 0;
  private learnedRecoverTime = 0;
  private readonly vUp = new THREE.Vector3();

  constructor(
    private readonly config: DmsSupervisorConfig,
    private readonly learned: DmsLearnedBalanceController,
  ) {}

  resetLabelHistory(): void {
    this.learnedRecoverTime = 0;
  }

  canHandle(ctx: DmsContext): number {
    if (ctx.balance.state === 'fallen') return 0;
    return ctx.sensors.pelvisHeight > 0.58 ? 12 : 0;
  }

  expectedPerformance(ctx: DmsContext): ControllerPerformance {
    return ctx.balance.performance;
  }

  explain(ctx: DmsContext): string {
    return ctx.balance.lastReason;
  }

  onEnter(ctx: DmsContext): void {
    this.active = true;
    this.elapsed = 0;
    this.learnedRecoverTime = 0;
    this.learned.reset();
    // Clear any stale balance requests accumulated while another base behavior ran.
    if (ctx.balance.state === 'fallen') ctx.balance.reset();
    else ctx.balance.clearRequests();
  }

  step(ctx: DmsContext, dt: number): void {
    this.elapsed += dt;
    if (this.config.useLearnedBalance) {
      // Zero-assist learned motor core (R3.3): strictly internal joint torques, no external wrench.
      const env = ctx.env;
      const pelvisY = ctx.rig.bodies[B.PELVIS].pos.y;
      const groundAt = env.boxes?.length ? (x: number, z: number) => dmsGroundHeightAt(env, x, z, pelvisY + 0.3) : env.heightAt;
      this.learned.update(ctx.rig, ctx.balance.config.desiredYaw, groundAt);
      const pelvis = ctx.rig.bodies[B.PELVIS];
      const chest = ctx.rig.bodies[B.CHEST];
      const pelvisUp = this.vUp.set(0, 1, 0).applyQuaternion(pelvis.quat).y;
      const chestUp = this.vUp.set(0, 1, 0).applyQuaternion(chest.quat).y;
      const pelvisH = dmsPelvisHeightAboveSupport(ctx);
      const speedSq = pelvis.frameVel.lengthSq();
      const s = ctx.sensors;
      const icpOffset = s.leftFootContact || s.rightFootContact
        ? Math.hypot(s.capturePoint.x - s.supportCenter.x, s.capturePoint.z - s.supportCenter.z)
        : Number.NaN;
      ctx.balance.syncExternalTelemetry(icpOffset, chestUp, pelvisH);
      if (pelvisH < 0.50 || pelvisUp < 0.35 || chestUp < 0.25 || !Number.isFinite(pelvis.pos.y)) {
        this.learnedRecoverTime = 0;
        ctx.balance.state = 'fallen';
        ctx.balance.performance = 'failed';
        ctx.balance.lastReason =
          pelvisH < 0.50
            ? `learned balance fell: pelvis height ${pelvisH.toFixed(2)} m < 0.50 m`
            : `learned balance fell: upright ${Math.min(pelvisUp, chestUp).toFixed(2)}`;
        ctx.balance.reasonStamp++;
      } else if (pelvisUp < LEARNED_STUMBLE_ENTER_UP || speedSq > LEARNED_STUMBLE_ENTER_SPEED_SQ) {
        this.learnedRecoverTime = 0;
        ctx.balance.state = 'stumbling';
        ctx.balance.performance = 'ok';
      } else if (ctx.balance.state === 'stumbling') {
        // Hysteresis + fixed-step dwell prevents single-frame chatter near the stumble boundary.
        if (pelvisUp >= LEARNED_STUMBLE_EXIT_UP && speedSq <= LEARNED_STUMBLE_EXIT_SPEED_SQ) {
          this.learnedRecoverTime += dt;
          if (this.learnedRecoverTime >= LEARNED_STUMBLE_RECOVER_DWELL - 1e-6) {
            ctx.balance.state = 'standing';
            this.learnedRecoverTime = 0;
          }
        } else {
          this.learnedRecoverTime = 0;
        }
        ctx.balance.performance = 'ok';
      } else {
        this.learnedRecoverTime = 0;
        ctx.balance.state = 'standing';
        ctx.balance.performance = 'ok';
      }
      return;
    }
    ctx.balance.update(ctx.rig, dt, ctx.env.heightAt);
  }

  onExit(): void {
    this.active = false;
    this.learnedRecoverTime = 0;
    this.learned.reset();
  }
}

/** `configureBullets`: how a bullet's impulse is delivered. */
export interface BulletConfig {
  /** Multiplier on every shot's impulse. Default `1`. */
  impulseScale: number;
  /** Spread the impulse over this many seconds instead of one instant (0 = instant). Default `0`. */
  impulsePeriod: number;
  /** Fraction [0..1] of the impulse passed to the struck body's parent (softens limb whip). Default `0`. */
  spreadToParent: number;
  /** Scale on the hit point's lever arm about the body's centre (twist from off-centre hits). Default `1`. */
  torqueScale: number;
  /** Scale on the vertical part of the impulse. Default `1`. */
  liftScale: number;
}

export const DEFAULT_BULLET_CONFIG: BulletConfig = {
  impulseScale: 1,
  impulsePeriod: 0,
  spreadToParent: 0,
  torqueScale: 1,
  liftScale: 1,
};

/** `configureBulletsExtra`: per-region multipliers and a safety cap. */
export interface BulletExtraConfig {
  headMultiplier: number;
  torsoMultiplier: number;
  limbMultiplier: number;
  /** Largest impulse (N·s) a single bullet may deliver. Default `140`. */
  maxImpulse: number;
}

export const DEFAULT_BULLET_EXTRA: BulletExtraConfig = {
  headMultiplier: 1,
  torsoMultiplier: 1,
  limbMultiplier: 1,
  maxImpulse: 140,
};

/** `shotConfigureArms`: what the arms do while hit. */
export interface ShotArmsConfig {
  /** Default for `ShotMessage.reachForWound`. Default `true`. */
  reachForWound: boolean;
  /** Which hand reaches: 'auto' (the one opposite the wound), 'left' or 'right'. Default 'auto'. */
  woundArm: 'auto' | 'left' | 'right';
  /** Seconds after the hit before the hand reaches (protective reach latency ≈ 0.15–0.3 s). Default `0.2`. */
  reachDelay: number;
  /** Windmill the free arm(s) while the hit makes the character step or stumble. Default `false`. */
  armsWindmill: boolean;
}

export const DEFAULT_SHOT_ARMS: ShotArmsConfig = {
  reachForWound: true,
  woundArm: 'auto',
  reachDelay: 0.2,
  armsWindmill: false,
};

/** `configureShotInjuredArm`: a hit arm goes limp. */
export interface InjuredArmConfig {
  enabled: boolean;
  /** Seconds the hit arm stays limp. Default `1.0`. */
  duration: number;
  /** Tone left in the injured arm [0..1]. Default `0.08`. */
  limpness: number;
}

export const DEFAULT_INJURED_ARM: InjuredArmConfig = {
  enabled: true,
  duration: 1.0,
  limpness: 0.08,
};

/** Most `impulsePeriod` bullet ramps delivered at once (`shotBurst`). */
const MAX_SHOT_RAMPS = 4;

interface ShotRamp {
  /** N·s per second. */
  readonly rate: THREE.Vector3;
  /** Hit point relative to the body centre. */
  readonly lever: THREE.Vector3;
  /** Seconds left. */
  left: number;
  body: number;
}

const isArmBody = (b: number) =>
  b === B.UPPER_ARM_L || b === B.LOWER_ARM_L || b === B.UPPER_ARM_R || b === B.LOWER_ARM_R;
const isLegBody = (b: number) => b === B.THIGH_L || b === B.SHIN_L || b === B.THIGH_R || b === B.SHIN_R;

class ShotReactionBehavior implements DmsBehavior {
  readonly name: DmsBehaviorName = 'shot';
  readonly priority = 30;
  mask: number = DMS_REGION.UPPER;
  active = false;
  elapsed = 0;

  readonly bullets: BulletConfig = { ...DEFAULT_BULLET_CONFIG };
  readonly bulletsExtra: BulletExtraConfig = { ...DEFAULT_BULLET_EXTRA };
  readonly arms: ShotArmsConfig = { ...DEFAULT_SHOT_ARMS };
  readonly injuredArm: InjuredArmConfig = { ...DEFAULT_INJURED_ARM };

  private duration = 1.3;
  private hitBody: number = B.CHEST;
  /** Feel constants (set by the supervisor to its own `tune`). */
  tune: DmsTune = DEFAULT_DMS_TUNE;

  private reachForWound = true;
  private isLegHit = false;
  private hitOnLeft = false;
  /**
   * Bullets delivered over time (`impulsePeriod`): up to {@link MAX_SHOT_RAMPS} ramps run at once, so a burst
   * (`shotNewBullet` inside the period) adds its impulse instead of overwriting the undelivered rest.
   */
  private readonly ramps: ShotRamp[] = Array.from({ length: MAX_SHOT_RAMPS }, () => ({
    rate: new THREE.Vector3(),
    lever: new THREE.Vector3(),
    left: 0,
    body: B.CHEST as number,
  }));
  /** Limp-arm timer and side (0 = left, 1 = right). */
  private injuredTime = 0;
  private injuredSide = 0;
  private readonly windmill: WindmillState = { phase: 0 };
  private readonly euler = new THREE.Euler(0, 0, 0, 'YXZ');
  private readonly vImp = new THREE.Vector3();
  private readonly vLever = new THREE.Vector3();
  private readonly vHit = new THREE.Vector3();
  private readonly vTmp = new THREE.Vector3();

  /** Start a new shot reaction (`shot`). */
  trigger(rig: ArticulatedHumanoid, msg: ShotMessage): void {
    if (!this.active) resetWindmillState(this.windmill);
    this.active = true;
    this.elapsed = 0;
    this.duration = msg.duration ?? this.tune.shot.duration;
    this.reachForWound = msg.reachForWound ?? this.arms.reachForWound;
    this.setHit(msg.bodyIndex);
    this.deliver(rig, msg);
  }

  /** Another bullet during a reaction (`shotNewBullet`): adds its impulse and prolongs, without restarting. */
  addBullet(rig: ArticulatedHumanoid, msg: ShotMessage): void {
    if (!this.active) {
      this.trigger(rig, msg);
      return;
    }
    this.elapsed = Math.min(this.elapsed, this.duration * 0.35);
    if (msg.duration !== undefined) this.duration = Math.max(this.duration, msg.duration);
    if (msg.reachForWound !== undefined) this.reachForWound = msg.reachForWound;
    this.setHit(msg.bodyIndex);
    this.deliver(rig, msg);
  }

  private setHit(bodyIndex: number): void {
    this.hitBody = THREE.MathUtils.clamp(Math.round(bodyIndex), 0, B.COUNT - 1);
    this.isLegHit = isLegBody(this.hitBody);
    this.hitOnLeft =
      this.hitBody === B.UPPER_ARM_L || this.hitBody === B.LOWER_ARM_L ||
      this.hitBody === B.THIGH_L || this.hitBody === B.SHIN_L;
    this.mask = this.isLegHit ? DMS_REGION.FULL : DMS_REGION.UPPER;
    if (this.injuredArm.enabled && isArmBody(this.hitBody)) {
      this.injuredSide = this.hitOnLeft ? 0 : 1;
      this.injuredTime = this.injuredArm.duration;
    }
  }

  /** Apply a bullet's impulse per `configureBullets` / `configureBulletsExtra`. */
  private deliver(rig: ArticulatedHumanoid, msg: ShotMessage): void {
    const hb = this.hitBody;
    const bc = this.bullets;
    const ex = this.bulletsExtra;
    const regionMul =
      hb === B.HEAD || hb === B.NECK ? ex.headMultiplier
        : isArmBody(hb) || isLegBody(hb) ? ex.limbMultiplier
          : ex.torsoMultiplier;
    const imp = this.vImp.copy(msg.dir);
    if (imp.lengthSq() < 1e-12) return;
    imp.normalize().multiplyScalar(msg.impulse * bc.impulseScale * regionMul);
    imp.y *= bc.liftScale;
    const len = imp.length();
    if (len > ex.maxImpulse) imp.multiplyScalar(ex.maxImpulse / len);

    const body = rig.bodies[hb];
    const hit = msg.worldPoint
      ? this.vHit.copy(msg.worldPoint)
      : this.vHit.copy(body.pos).add(this.vTmp.set(this.hitOnLeft ? 0.08 : -0.08, 0.04, 0));
    // Scale the lever arm about the body's centre.
    hit.sub(body.pos).multiplyScalar(bc.torqueScale).add(body.pos);

    const share = THREE.MathUtils.clamp(bc.spreadToParent, 0, 1);
    const parent = body.parent;
    if (share > 0 && parent >= 0) {
      rig.applyImpulseAtBody(parent, this.vTmp.copy(imp).multiplyScalar(share));
      imp.multiplyScalar(1 - share);
    }
    if (bc.impulsePeriod > 1e-3) {
      // Deliver over time: a constant force (not velocity-dependent), so per-frame kicks are exact.
      let ramp = this.ramps.find((r) => r.left <= 0);
      if (!ramp) {
        // All ramps busy: finish the one closest to done right now so no impulse is lost, and reuse it.
        ramp = this.ramps.reduce((a, b) => (b.left < a.left ? b : a));
        this.flushRamp(rig, ramp);
      }
      ramp.rate.copy(imp).multiplyScalar(1 / bc.impulsePeriod);
      ramp.left = bc.impulsePeriod;
      ramp.body = hb;
      ramp.lever.copy(hit).sub(body.pos);
    } else {
      rig.applyImpulseAtBody(hb, imp, hit);
    }
  }

  canHandle(): number {
    return this.active ? 18 : 0;
  }

  /** Deliver the rest of a ramp's impulse at once and free it. */
  private flushRamp(rig: ArticulatedHumanoid, r: ShotRamp): void {
    if (r.left <= 0) return;
    const body = rig.bodies[r.body];
    rig.applyImpulseAtBody(r.body, this.vImp.copy(r.rate).multiplyScalar(r.left), this.vLever.copy(body.pos).add(r.lever));
    r.left = 0;
  }

  /** Impulse (N·s) still to be delivered by `impulsePeriod` ramps, for tests / telemetry. */
  get pendingImpulse(): number {
    let sum = 0;
    for (const r of this.ramps) if (r.left > 0) sum += r.rate.length() * r.left;
    return sum;
  }

  private rampsPending(): boolean {
    for (const r of this.ramps) if (r.left > 0) return true;
    return false;
  }

  expectedPerformance(): ControllerPerformance {
    return this.elapsed >= this.duration && !this.rampsPending() ? 'succeeded' : 'ok';
  }

  onEnter(): void {
    this.active = true;
    this.elapsed = 0;
    resetWindmillState(this.windmill);
  }

  /** Forget the smoothed windmill direction (`resetCharacterState`). */
  resetWindmill(): void {
    resetWindmillState(this.windmill);
  }

  step(ctx: DmsContext, dt: number): void {
    this.elapsed += dt;
    const rig = ctx.rig;
    for (const r of this.ramps) {
      if (r.left <= 0) continue;
      const d = Math.min(dt, r.left);
      r.left -= d;
      const body = rig.bodies[r.body];
      rig.applyImpulseAtBody(r.body, this.vImp.copy(r.rate).multiplyScalar(d), this.vHit.copy(body.pos).add(r.lever));
    }
    const t = THREE.MathUtils.clamp(1 - this.elapsed / Math.max(0.1, this.duration), 0, 1);
    const motors = rig.motors;

    // Torso recoil / gut curl (`shotInGuts` / `shotShockSpin`)
    const st = ctx.tune.shot;
    const gutCurl = this.hitBody === B.PELVIS || this.hitBody === B.SPINE ? st.gutCurl : st.torsoCurl;
    const twist = this.hitOnLeft ? -st.twist : st.twist;
    for (const idx of SPINE_CHEST) {
      const m = motors[idx];
      m.worldSpace = false;
      m.driveParentWorld = false;
      m.targetQuat.setFromEuler(this.euler.set(gutCurl * t, twist * t, 0, 'YXZ'));
      m.strength = st.torsoTone;
      m.damping = 0.35;
    }

    // Head looks down/toward wound (`shotHeadLook`)
    const mHead = motors[J.HEAD];
    mHead.worldSpace = false;
    mHead.targetQuat.setFromEuler(this.euler.set(st.headDrop * t, -twist * 0.6 * t, 0, 'YXZ'));
    mHead.strength = 0.65;

    // Reach-for-wound: drive the chosen free arm across chest/shoulder toward the struck zone
    let reachSide = -1;
    if (this.reachForWound && this.elapsed >= this.arms.reachDelay) {
      const auto = this.hitOnLeft || this.hitBody === B.CHEST || this.hitBody === B.SPINE;
      let useRightArm = this.arms.woundArm === 'auto' ? auto : this.arms.woundArm === 'right';
      // Never reach with the injured (limp) arm.
      if (this.injuredTime > 0 && (useRightArm ? 1 : 0) === this.injuredSide) useRightArm = !useRightArm;
      reachSide = useRightArm ? 1 : 0;
      const shIdx = useRightArm ? J.SHOULDER_R : J.SHOULDER_L;
      const elIdx = useRightArm ? J.ELBOW_R : J.ELBOW_L;
      const sign = useRightArm ? 1 : -1;

      const mSh = motors[shIdx];
      mSh.worldSpace = false;
      mSh.driveParentWorld = false;
      // Lift arm forward (-X) and inward across chest (sign * Z)
      mSh.targetQuat.setFromEuler(this.euler.set(-1.05 * t, 0.35 * sign * t, 0.42 * sign * t, 'YXZ'));
      mSh.strength = st.reachTone;
      mSh.damping = 0.32;

      const mEl = motors[elIdx];
      mEl.worldSpace = false;
      mEl.driveParentWorld = false;
      mEl.targetQuat.setFromEuler(this.euler.set(-1.65 * t, 0, 0, 'YXZ'));
      mEl.strength = st.reachTone;
      mEl.damping = 0.3;
    }

    // Free arm(s) windmill while the hit has the character stepping or stumbling
    if (this.arms.armsWindmill && (ctx.balance.state === 'stepping' || ctx.balance.state === 'stumbling')) {
      const which = reachSide === 1 ? 1 : reachSide === 0 ? 2 : 0;
      adaptiveWindmill(ctx, this.windmill, dt, st.windmillIntensity, which);
    }

    // Injured arm hangs limp (`configureShotInjuredArm`)
    if (this.injuredTime > 0) {
      this.injuredTime -= dt;
      for (const idx of this.injuredSide === 0 ? ARM_L_JOINTS : ARM_R_JOINTS) {
        const m = motors[idx];
        m.worldSpace = false;
        m.driveParentWorld = false;
        m.targetQuat.identity();
        m.strength = this.injuredArm.limpness;
        m.damping = 0.2;
      }
    }

    // Leg buckle (`shotFallToKnees` / `configureShotInjuredLeg`): drop struck leg knee/hip tone
    if (this.isLegHit) {
      const kneeIdx = this.hitOnLeft ? J.KNEE_L : J.KNEE_R;
      const hipIdx = this.hitOnLeft ? J.HIP_L : J.HIP_R;
      motors[kneeIdx].strength = st.kneeBuckleTone;
      motors[kneeIdx].targetQuat.setFromEuler(this.euler.set(1.35 * t, 0, 0, 'YXZ'));
      motors[hipIdx].strength = st.hipBuckleTone;
    }
  }

  onExit(): void {
    this.active = false;
    for (const r of this.ramps) r.left = 0;
    this.injuredTime = 0;
  }
}

class CatchFallBehavior implements DmsBehavior {
  readonly name: DmsBehaviorName = 'catchFall';
  readonly priority = 25;
  mask: number = DMS_REGION.FULL;
  active = false;
  elapsed = 0;

  private quietTime = 0;
  private readonly euler = new THREE.Euler(0, 0, 0, 'YXZ');
  private readonly vUp = new THREE.Vector3();

  canHandle(ctx: DmsContext): number {
    this.vUp.set(0, 1, 0).applyQuaternion(ctx.rig.bodies[B.CHEST].quat);
    const falling = ctx.sensors.comVel.y < -1.35 || ctx.sensors.pelvisHeight > 1.35;
    const downed = ctx.balance.state === 'fallen' || this.vUp.y < 0.42 || ctx.sensors.pelvisHeight < 0.52;
    return falling || downed ? 16 : 0;
  }

  expectedPerformance(ctx: DmsContext): ControllerPerformance {
    const speed = ctx.sensors.comVel.length();
    const ct = ctx.tune.catchFall;
    const relPelvisH = dmsPelvisHeightAboveSupport(ctx);
    if (this.elapsed > 0.55 && speed < ct.settleSpeed && relPelvisH < 0.65) {
      return this.quietTime >= ct.settleTime ? 'succeeded' : 'ok';
    }
    return 'ok';
  }

  onEnter(): void {
    this.active = true;
    this.elapsed = 0;
    this.quietTime = 0;
  }

  step(ctx: DmsContext, dt: number): void {
    this.elapsed += dt;
    const speed = ctx.sensors.comVel.length();
    const ct = ctx.tune.catchFall;
    const relPelvisH = dmsPelvisHeightAboveSupport(ctx);
    if (speed < ct.settleSpeed && relPelvisH < 0.65) this.quietTime += dt;
    else this.quietTime = 0;

    const motors = ctx.rig.motors;
    const airborne = relPelvisH > 1.05 && !ctx.sensors.leftFootContact && !ctx.sensors.rightFootContact;
    const t = ctx.time;

    // Head/torso and legs yield to higher-priority owners (e.g. a `shot` reaction owns the torso).
    if (!(ctx.claimedRegions & DMS_REGION.TORSO)) {
      // 1. Head tuck (`headTuck` / `braceForImpact`)
      const mNeck = motors[J.NECK];
      const mHead = motors[J.HEAD];
      mNeck.worldSpace = false;
      mHead.worldSpace = false;
      mNeck.targetQuat.setFromEuler(this.euler.set(0.40, 0, 0, 'YXZ'));
      mHead.targetQuat.setFromEuler(this.euler.set(ct.headTuck, 0, 0, 'YXZ'));
      mNeck.strength = 0.85;
      mHead.strength = 0.88;

      // 2. Torso slight protective curl (`bodyFoetal` / `braceForImpact`)
      for (const idx of SPINE_CHEST) {
        const m = motors[idx];
        m.worldSpace = false;
        m.driveParentWorld = false;
        m.targetQuat.setFromEuler(this.euler.set(airborne ? ct.curlAir : ct.curlGround, 0, 0, 'YXZ'));
        m.strength = ct.torsoTone;
        m.damping = 0.32;
      }
    }

    // 3. Arms: `armsWindmill` when high in the air, directional `braceForImpact` near ground
    if (!(ctx.claimedRegions & DMS_REGION.ARMS)) {
      const wmL = airborne ? Math.sin(t * ct.windmillRate) * ct.windmillAmp : -1.15;
      const wmR = airborne ? Math.cos(t * ct.windmillRate) * ct.windmillAmp : -1.15;
      const spread = airborne ? 0.65 : 0.35;

      const mShL = motors[J.SHOULDER_L];
      mShL.worldSpace = false;
      mShL.driveParentWorld = false;
      mShL.targetQuat.setFromEuler(this.euler.set(wmL, 0, spread, 'YXZ'));
      mShL.strength = ct.armTone;
      mShL.damping = 0.25;

      const mShR = motors[J.SHOULDER_R];
      mShR.worldSpace = false;
      mShR.driveParentWorld = false;
      mShR.targetQuat.setFromEuler(this.euler.set(wmR, 0, -spread, 'YXZ'));
      mShR.strength = ct.armTone;
      mShR.damping = 0.25;

      const elAngle = airborne ? -0.55 : -0.85;
      for (const eIdx of ELBOWS) {
        motors[eIdx].worldSpace = false;
        motors[eIdx].targetQuat.setFromEuler(this.euler.set(elAngle, 0, 0, 'YXZ'));
        motors[eIdx].strength = 0.48;
      }
    }

    if (!(ctx.claimedRegions & DMS_REGION.LOWER)) {
      // 4. Legs: `pedalLegs` in mid-air, relaxed bent knees on ground impact
      const pedL = airborne ? -0.45 + Math.sin(t * ct.pedalRate) * 0.55 : -0.22;
      const pedR = airborne ? -0.45 - Math.sin(t * ct.pedalRate) * 0.55 : -0.22;
      for (let side = 0; side < 2; side++) {
        const hIdx = HIPS[side];
        const kIdx = KNEES[side];
        const hipA = side === 0 ? pedL : pedR;
        const mH = motors[hIdx];
        mH.worldSpace = false;
        mH.driveParentWorld = false;
        mH.targetQuat.setFromEuler(this.euler.set(hipA, 0, 0, 'YXZ'));
        mH.strength = ct.legTone;
        mH.damping = 0.28;

        const mK = motors[kIdx];
        mK.worldSpace = false;
        mK.driveParentWorld = false;
        mK.targetQuat.setFromEuler(this.euler.set(airborne ? 0.85 : 0.45, 0, 0, 'YXZ'));
        mK.strength = 0.30;
        mK.damping = 0.28;
      }

      for (const aIdx of ANKLES) {
        motors[aIdx].worldSpace = false;
        motors[aIdx].targetQuat.identity();
        motors[aIdx].strength = 0.22;
      }
    }
  }

  onExit(): void {
    this.active = false;
  }
}

class GrabBehavior implements DmsBehavior {
  readonly name: DmsBehaviorName = 'grab';
  readonly priority = 35;
  mask: number = DMS_REGION.ARMS;
  active = false;
  elapsed = 0;

  /** Feel constants (set by the supervisor to its own `tune`). */
  tune: DmsTune = DEFAULT_DMS_TUNE;

  private duration = 2.2;
  private maxForce = 650;
  private hasTarget = false;
  /** Per-hand latch history (slot 0 = left, slot 1 = right): a hand whose grip broke never re-latches. */
  private readonly latched: [boolean, boolean] = [false, false];
  private readonly targets: readonly [THREE.Vector3, THREE.Vector3] = [new THREE.Vector3(), new THREE.Vector3()];
  private readonly handBodies: readonly [number, number] = [B.HAND_L, B.HAND_R];
  private readonly handAnchor = new THREE.Vector3();
  private readonly v1 = new THREE.Vector3();
  private readonly v2 = new THREE.Vector3();

  /** Started by `autoGrab` while falling (rather than by a `grab` message): lets go when the fall ends. */
  auto = false;

  trigger(rig: ArticulatedHumanoid, msg: GrabMessage, env: ArticulatedEnvironment): boolean {
    this.auto = false;
    this.duration = msg.duration ?? this.tune.grab.duration;
    this.maxForce = msg.maxForce ?? this.tune.grab.maxForce;
    this.handAnchor.set(0, 0, 0);

    if (msg.targetPoint) {
      // Spread the hands along the character's horizontal left axis (pelvis local +X) around the point.
      const left = this.v2.set(1, 0, 0).applyQuaternion(rig.bodies[B.PELVIS].quat);
      left.y = 0;
      if (left.lengthSq() < 1e-6) left.set(1, 0, 0);
      left.normalize();
      this.setHandTargets(msg.targetPoint, left);
      this.hasTarget = true;
    } else {
      this.hasTarget = this.findNearestBoxEdge(rig, env);
    }

    if (!this.hasTarget) return false;
    this.active = true;
    this.elapsed = 0;
    this.latched[0] = false;
    this.latched[1] = false;
    return true;
  }

  /**
   * Place the left/right hand targets `HAND_HALF_SPACING` either side of `center` along `leftDir`,
   * a horizontal unit vector pointing to the character's left.
   */
  private setHandTargets(center: THREE.Vector3, leftDir: THREE.Vector3): void {
    const s = this.tune.grab.handSpacing;
    this.targets[0].copy(center).addScaledVector(leftDir, s);
    this.targets[1].copy(center).addScaledVector(leftDir, -s);
  }

  /**
   * Scan 3D BoxCollider3D top-face edges within 0.95 m of the chest for an automatic ledge/railing grab.
   * The grab point is the nearest point on the perimeter of each box's top face, and the hands spread
   * along that edge.
   */
  findNearestBoxEdge(rig: ArticulatedHumanoid, env: ArticulatedEnvironment, write = true): boolean {
    const boxes = env.boxes;
    if (!boxes || boxes.length === 0) return false;
    const chestPos = rig.bodies[B.CHEST].pos;
    // Pelvis local +X is the character's left in this rig.
    const left = this.v2.set(1, 0, 0).applyQuaternion(rig.bodies[B.PELVIS].quat);
    let bestDistSq = 0.95 * 0.95;
    let found = false;

    const loc = { x: 0, z: 0 };
    const wDir = { x: 0, z: 0 };
    const wPt = { x: 0, z: 0 };
    for (let i = 0; i < boxes.length; i++) {
      const box = boxes[i];
      const topY = box.cy + box.hy;
      if (topY < 0.35) continue; // ignore low curb
      // Test in the box's rotated local XZ frame (matches `dmsGroundHeightAt` and box contacts).
      worldToBoxLocalXZ(box, chestPos.x, chestPos.z, loc);
      const insideX = Math.abs(loc.x) < box.hx - 0.05;
      const insideZ = Math.abs(loc.z) < box.hz - 0.05;
      if (insideX && insideZ && chestPos.y > topY) continue;
      let lx = THREE.MathUtils.clamp(loc.x, -box.hx, box.hx);
      let lz = THREE.MathUtils.clamp(loc.z, -box.hz, box.hz);
      // If the chest projects inside the top face, snap to the nearest perimeter edge.
      const toMinX = lx + box.hx;
      const toMaxX = box.hx - lx;
      const toMinZ = lz + box.hz;
      const toMaxZ = box.hz - lz;
      const edgeGap = Math.min(toMinX, toMaxX, toMinZ, toMaxZ);
      // Edge runs along local Z when the nearest perimeter side is an X face, and along local X otherwise.
      let edgeAlongZ: boolean;
      if (edgeGap === toMinX) { lx = -box.hx; edgeAlongZ = true; }
      else if (edgeGap === toMaxX) { lx = box.hx; edgeAlongZ = true; }
      else if (edgeGap === toMinZ) { lz = -box.hz; edgeAlongZ = false; }
      else { lz = box.hz; edgeAlongZ = false; }

      boxLocalToWorldDirXZ(box, lx, lz, wPt);
      const ex = box.cx + wPt.x;
      const ez = box.cz + wPt.z;
      const dx = ex - chestPos.x;
      const dy = topY - chestPos.y;
      const dz = ez - chestPos.z;
      const dSq = dx * dx + dy * dy + dz * dz;
      if (dSq < bestDistSq) {
        bestDistSq = dSq;
        found = true;
        if (!write) continue;
        // Orient the edge direction so the left hand (slot 0) ends up on the character's left.
        boxLocalToWorldDirXZ(box, edgeAlongZ ? 0 : 1, edgeAlongZ ? 1 : 0, wDir);
        const sign = wDir.x * left.x + wDir.z * left.z >= 0 ? 1 : -1;
        const halfLen = edgeAlongZ ? box.hz : box.hx;
        const spread = Math.min(this.tune.grab.handSpacing, halfLen);
        this.targets[0].set(ex + wDir.x * sign * spread, topY, ez + wDir.z * sign * spread);
        this.targets[1].set(ex - wDir.x * sign * spread, topY, ez - wDir.z * sign * spread);
      }
    }
    return found;
  }

  /** Side-effect free: is there a ledge to grab automatically while falling? (`autoGrab` then calls {@link beginAuto}.) */
  canHandle(ctx: DmsContext): number {
    if (this.active) return 19;
    return ctx.sensors.comVel.y < -1.1 && this.findNearestBoxEdge(ctx.rig, ctx.env, false) ? 17 : 0;
  }

  /**
   * Opportunistic grab while falling (`autoGrab`): target the nearest ledge with the default grip, since a
   * previous explicit `grab`'s duration / force must not carry over. Returns false if there is no ledge.
   */
  beginAuto(ctx: DmsContext): boolean {
    this.duration = this.tune.grab.duration;
    this.maxForce = this.tune.grab.maxForce;
    this.hasTarget = this.findNearestBoxEdge(ctx.rig, ctx.env);
    if (!this.hasTarget) return false;
    this.onEnter(ctx);
    this.auto = true;
    return true;
  }

  expectedPerformance(ctx: DmsContext): ControllerPerformance {
    if (!this.hasTarget || this.elapsed >= this.duration) return 'succeeded';
    // If a grip latched and every latched grip has since broken from overload (`yanked`), report failure
    if ((this.latched[0] || this.latched[1]) && !ctx.rig.pins[0].active && !ctx.rig.pins[1].active) {
      return 'failed';
    }
    return 'ok';
  }

  explain(): string {
    if (!this.hasTarget) return 'nothing to grab';
    return this.elapsed >= this.duration ? `held for ${this.duration.toFixed(1)} s` : 'grip broke (yanked)';
  }

  onEnter(ctx: DmsContext): void {
    this.active = true;
    this.elapsed = 0;
    this.latched[0] = false;
    this.latched[1] = false;
    this.handAnchor.set(0, -ctx.rig.dims.lowerArm * 0.55, 0);
  }

  step(ctx: DmsContext, dt: number): void {
    this.elapsed += dt;
    const rig = ctx.rig;

    // Reach each hand for its grab point on the edge (slot 0 = left hand). A latched hand keeps reaching
    // toward its pin so the arm doesn't fight the grip.
    for (let side = 0; side < 2; side++) {
      reachArm(rig, side, this.targets[side], 0.85, false, 0.12);
    }

    // Latch each hand's force-limited pin independently when it comes within reach.
    // A hand that has latched once is never re-latched, so a grip broken by overload stays broken.
    for (let slot = 0; slot < 2; slot++) {
      if (this.latched[slot] || rig.pins[slot].active) continue;
      const b = rig.bodies[this.handBodies[slot]];
      const handPos = this.v1.copy(this.handAnchor).applyQuaternion(b.quat).add(b.pos);
      const target = this.targets[slot];
      if (handPos.distanceTo(target) < ctx.tune.grab.latchReach) {
        rig.setPin(slot, this.handBodies[slot], this.handAnchor, target, this.maxForce, 0.0004, true);
        this.latched[slot] = true;
      }
    }
  }

  onExit(ctx: DmsContext): void {
    this.active = false;
    this.hasTarget = false;
    ctx.rig.clearPin(0);
    ctx.rig.clearPin(1);
  }
}

class StatusBehavior implements DmsBehavior {
  readonly priority = 40;
  mask: number = DMS_REGION.FULL;
  active = false;
  elapsed = 0;

  private duration = 1.8;
  private intensity = 1.0;
  private readonly euler = new THREE.Euler(0, 0, 0, 'YXZ');
  /** Feel constants (set by the supervisor to its own `tune`). */
  tune: DmsTune = DEFAULT_DMS_TUNE;

  constructor(readonly name: 'writhe' | 'electrocute' | 'onFire') {
    this.mask = name === 'onFire' ? DMS_REGION.UPPER : DMS_REGION.FULL;
  }

  trigger(msg?: StatusMessage): void {
    this.active = true;
    this.elapsed = 0;
    this.duration = msg?.duration ?? this.tune[this.name].duration;
    this.intensity = THREE.MathUtils.clamp(msg?.intensity ?? 1.0, 0.1, 1.0);
  }

  canHandle(): number {
    return this.active ? 20 : 0;
  }

  expectedPerformance(): ControllerPerformance {
    return this.elapsed >= this.duration ? 'succeeded' : 'ok';
  }

  onEnter(): void {
    this.active = true;
    this.elapsed = 0;
  }

  step(ctx: DmsContext, dt: number): void {
    this.elapsed += dt;
    const motors = ctx.rig.motors;
    const t = ctx.time;
    const k = this.intensity;

    if (this.name === 'electrocute') {
      // High-frequency rigid tetanic taser spasm (~18 Hz) across whole body
      const et = ctx.tune.electrocute;
      // (A second, slightly slower buzz on the other axes keeps the spasm from looking periodic.)
      const buzz = Math.sin(t * et.buzzRate) * et.buzzAmp * k;
      const buzz2 = Math.cos(t * 97) * 0.18 * k;
      for (const idx of SPINE_CHEST) {
        motors[idx].worldSpace = false;
        motors[idx].targetQuat.setFromEuler(this.euler.set(-0.22 * k + buzz, buzz2, buzz, 'YXZ'));
        motors[idx].strength = et.tone;
        motors[idx].damping = 0.2;
      }
      for (let side = 0; side < 2; side++) {
        const shIdx = side === 0 ? J.SHOULDER_L : J.SHOULDER_R;
        const elIdx = ELBOWS[side];
        const sign = side === 0 ? 1 : -1;
        motors[shIdx].worldSpace = false;
        motors[shIdx].targetQuat.setFromEuler(this.euler.set(-0.65 * k + buzz, 0, (0.55 * k + buzz2) * sign, 'YXZ'));
        motors[shIdx].strength = 0.92;
        motors[elIdx].worldSpace = false;
        motors[elIdx].targetQuat.setFromEuler(this.euler.set(-1.35 * k + buzz, 0, 0, 'YXZ'));
        motors[elIdx].strength = 0.92;
      }
      for (let side = 0; side < 2; side++) {
        const hIdx = HIPS[side];
        const kIdx = KNEES[side];
        motors[hIdx].worldSpace = false;
        motors[hIdx].driveParentWorld = false;
        motors[hIdx].targetQuat.setFromEuler(this.euler.set(0.15 + buzz, 0, buzz2, 'YXZ'));
        motors[hIdx].strength = 0.85;
        motors[kIdx].worldSpace = false;
        motors[kIdx].targetQuat.setFromEuler(this.euler.set(0.35 + Math.abs(buzz), 0, 0, 'YXZ'));
        motors[kIdx].strength = 0.85;
      }
    } else if (this.name === 'onFire') {
      // Frantic overhead arm flailing + arched spine while lower body stumbles
      const ft = ctx.tune.onFire;
      const flail = Math.sin(t * ft.flailRate) * ft.flailAmp * k;
      motors[J.SPINE].targetQuat.setFromEuler(this.euler.set(-0.18 * k, Math.sin(t * 7) * 0.3, 0, 'YXZ'));
      motors[J.SPINE].strength = 0.75;
      motors[J.SHOULDER_L].targetQuat.setFromEuler(this.euler.set(-1.6 + flail, 0, 0.75, 'YXZ'));
      motors[J.SHOULDER_R].targetQuat.setFromEuler(this.euler.set(-1.6 - flail, 0, -0.75, 'YXZ'));
      motors[J.SHOULDER_L].strength = ft.armTone;
      motors[J.SHOULDER_R].strength = ft.armTone;
      motors[J.ELBOW_L].targetQuat.setFromEuler(this.euler.set(-0.95, 0, 0, 'YXZ'));
      motors[J.ELBOW_R].targetQuat.setFromEuler(this.euler.set(-0.95, 0, 0, 'YXZ'));
      motors[J.ELBOW_L].strength = 0.7;
      motors[J.ELBOW_R].strength = 0.7;
    } else {
      // `writhe` (`bodyWrithe` / `injuredOnGround`): slow asymmetric curl & groan motion
      const wt = ctx.tune.writhe;
      const wave = Math.sin(t * wt.rate) * wt.amp * k;
      const wave2 = Math.cos(t * 2.6) * 0.28 * k;
      motors[J.SPINE].worldSpace = false;
      motors[J.SPINE].targetQuat.setFromEuler(this.euler.set(0.42 * k + wave * 0.4, wave2, wave * 0.3, 'YXZ'));
      motors[J.SPINE].strength = wt.tone;
      motors[J.CHEST].worldSpace = false;
      motors[J.CHEST].targetQuat.setFromEuler(this.euler.set(0.35 * k, -wave2 * 0.6, 0, 'YXZ'));
      motors[J.CHEST].strength = wt.tone;
      motors[J.SHOULDER_L].targetQuat.setFromEuler(this.euler.set(-0.85 + wave, 0.3, 0.25, 'YXZ'));
      motors[J.SHOULDER_R].targetQuat.setFromEuler(this.euler.set(-0.85 - wave, -0.3, -0.25, 'YXZ'));
      motors[J.SHOULDER_L].strength = 0.4;
      motors[J.SHOULDER_R].strength = 0.4;
      motors[J.HIP_L].worldSpace = false;
      motors[J.HIP_L].driveParentWorld = false;
      motors[J.HIP_R].worldSpace = false;
      motors[J.HIP_R].driveParentWorld = false;
      motors[J.HIP_L].targetQuat.setFromEuler(this.euler.set(-0.55 + wave2, 0, 0.1, 'YXZ'));
      motors[J.HIP_R].targetQuat.setFromEuler(this.euler.set(-0.45 - wave2, 0, -0.1, 'YXZ'));
      motors[J.HIP_L].strength = 0.35;
      motors[J.HIP_R].strength = 0.35;
      motors[J.KNEE_L].targetQuat.setFromEuler(this.euler.set(1.1 + wave * 0.5, 0, 0, 'YXZ'));
      motors[J.KNEE_R].targetQuat.setFromEuler(this.euler.set(0.9 - wave * 0.5, 0, 0, 'YXZ'));
      motors[J.KNEE_L].strength = 0.35;
      motors[J.KNEE_R].strength = 0.35;
    }
  }

  onExit(ctx: DmsContext): void {
    const completed = this.elapsed >= this.duration;
    this.active = false;
    if (this.name === 'electrocute' && completed) {
      // After taser shock completes naturally, force a brief collapse into CatchFall.
      // (Forced exits like `stopAll()` must not knock a standing character down.)
      ctx.balance.state = 'fallen';
      ctx.balance.performance = 'failed';
    }
  }
}

class PhysicalGetUpBehavior implements DmsBehavior {
  readonly name: DmsBehaviorName = 'getUp';
  readonly priority = 22;
  mask: number = DMS_REGION.FULL;
  active = false;
  elapsed = 0;

  stage: 'none' | 'rollOver' | 'pushUp' | 'rise' = 'none';
  /** Feel constants (set by the supervisor to its own `tune`). */
  tune: DmsTune = DEFAULT_DMS_TUNE;

  /** Scale [0..1] on the external lift force, roll torque and orientation drive. */
  assist = 1;
  /** Rise centring is on (the supervisor turns it off with `motorBlend` 0, see its constructor). */
  centerEnabled = true;
  /** How the last attempt ended (for the event log). */
  private outcome = '';

  explain(): string {
    return this.outcome;
  }
  private stageTime = 0;
  private targetYaw = 0;
  private stoodUp = false;
  private readonly euler = new THREE.Euler(0, 0, 0, 'YXZ');
  private readonly qTarget = new THREE.Quaternion();
  private readonly qErr = new THREE.Quaternion();
  private readonly vFwd = new THREE.Vector3();
  private readonly vUp = new THREE.Vector3();
  private readonly vAxis = new THREE.Vector3();

  constructor(
    private readonly config: DmsSupervisorConfig,
    private readonly learnedGetUp: DmsLearnedGetUpController,
  ) {}

  canHandle(ctx: DmsContext): number {
    if (this.active) return 15;
    const settled = ctx.sensors.comVel.length() < 0.35 && dmsPelvisHeightAboveSupport(ctx) < 0.62;
    return settled && ctx.balance.state === 'fallen' ? 14 : 0;
  }

  expectedPerformance(ctx: DmsContext): ControllerPerformance {
    const relPelvisH = dmsPelvisHeightAboveSupport(ctx);
    if (this.config.useLearnedGetUp) {
      const pelvisY = ctx.rig.bodies[B.PELVIS].pos.y;
      const groundAt = ctx.env.boxes?.length
        ? (x: number, z: number) => dmsGroundHeightAt(ctx.env, x, z, pelvisY + 0.3)
        : ctx.env.heightAt;
      if (this.learnedGetUp.isReadyForBalance(ctx.rig, groundAt)) {
        this.stoodUp = true;
        this.outcome = `learned get-up ready after ${this.elapsed.toFixed(2)} s`;
        return 'succeeded';
      }
      if (this.elapsed > ctx.tune.getUp.timeout) {
        this.outcome = `learned get-up timed out after ${ctx.tune.getUp.timeout} s`;
        return 'failed';
      }
      return 'ok';
    }
    this.vUp.set(0, 1, 0).applyQuaternion(ctx.rig.bodies[B.CHEST].quat);
    // Hand back to balance only once the body has actually come to rest upright: handing over while the
    // lift is still carrying it up at 1–1.5 m/s left balance unable to catch it (fall → get up → fall loop).
    if (
      this.stage === 'rise' && relPelvisH > 0.76 && this.vUp.y > 0.78 &&
      ctx.rig.bodies[B.PELVIS].frameVel.length() < ctx.tune.getUp.handoverSpeed &&
      ctx.sensors.leftFootContact && ctx.sensors.rightFootContact &&
      // ...and with the capture point near the stance (within the margin balance tolerates just after
      // settling), so balance doesn't have to step straight away.
      Math.hypot(
        ctx.sensors.capturePoint.x - ctx.sensors.supportCenter.x,
        ctx.sensors.capturePoint.z - ctx.sensors.supportCenter.z,
      ) < ctx.balance.config.stepTriggerDist * ctx.tune.getUp.handoverCapture
    ) {
      this.stoodUp = true;
      this.outcome = `settled upright after ${this.elapsed.toFixed(2)} s`;
      return 'succeeded';
    }
    if (this.elapsed > ctx.tune.getUp.timeout) {
      // Upright but not perfectly settled: hand over anyway, balance can step to catch it.
      if (relPelvisH > 0.76 && this.vUp.y > 0.78) {
        this.stoodUp = true;
        const s = ctx.sensors;
        const cp = Math.hypot(s.capturePoint.x - s.supportCenter.x, s.capturePoint.z - s.supportCenter.z);
        const feet = (s.leftFootContact ? 1 : 0) + (s.rightFootContact ? 1 : 0);
        this.outcome = `timed out upright after ${ctx.tune.getUp.timeout} s, handed over unsettled ` +
          `(capture point ${cp.toFixed(2)} m, ${feet} foot/feet down)`;
        return 'succeeded';
      }
      // Still on the floor: report failure so the supervisor can retry or give up.
      this.outcome = `timed out on the floor after ${ctx.tune.getUp.timeout} s (stage ${this.stage})`;
      return 'failed';
    }
    return 'ok';
  }

  onEnter(ctx: DmsContext): void {
    this.active = true;
    this.elapsed = 0;
    this.stageTime = 0;
    this.stoodUp = false;
    this.learnedGetUp.reset();
    const pelvis = ctx.rig.bodies[B.PELVIS];
    this.vFwd.set(0, 0, 1).applyQuaternion(pelvis.quat);
    this.targetYaw = Math.atan2(this.vFwd.x, this.vFwd.z);
    if (this.config.useLearnedGetUp) {
      this.stage = dmsPelvisHeightAboveSupport(ctx) >= 0.42 ? 'rise' : 'pushUp';
      return;
    }
    // Supine (chest facing +Y sky) → roll over first; prone → go straight to pushUp
    this.stage = this.vFwd.y > 0.25 ? 'rollOver' : 'pushUp';
  }

  step(ctx: DmsContext, dt: number): void {
    this.elapsed += dt;
    this.stageTime += dt;
    const rig = ctx.rig;
    const motors = rig.motors;
    const pelvis = rig.bodies[B.PELVIS];
    // Ground under the body, boxes included (a platform, a stair step), but not a box overhead: with the
    // heightfield alone, getting up on a box drove the lift toward the floor below it, into the box.
    const gY = dmsGroundHeightAt(ctx.env, pelvis.pos.x, pelvis.pos.z, pelvis.pos.y + 0.3);

    if (this.config.useLearnedGetUp) {
      const groundAt = ctx.env.boxes?.length
        ? (x: number, z: number) => dmsGroundHeightAt(ctx.env, x, z, pelvis.pos.y + 0.3)
        : ctx.env.heightAt;
      this.learnedGetUp.update(rig, dt, groundAt);
      const relY = pelvis.pos.y - gY;
      this.stage = relY >= 0.32 ? 'rise' : 'pushUp';
      // Strictly zero assist from squat/kneel (relY >= 0.32 m); small capped residual assist (<= 0.25)
      // only while un-pinning from a flat-floor prone/supine posture.
      if (relY < 0.32 && this.assist > 0) {
        const savedAssist = this.assist;
        this.assist = Math.min(0.25, savedAssist);
        this.qTarget.setFromEuler(this.euler.set(0.25, this.targetYaw, 0, 'YXZ'));
        this.applyGetUpLift(rig, this.qTarget, gY + 0.50, dt, 0.85);
        this.assist = savedAssist;
      }
      return;
    }

    if (this.stage === 'rollOver') {
      // Roll supine → prone about the body's long axis (pelvis local +Y, horizontal while lying),
      // whichever way the character lies. The roll torque is an external assist.
      const axis = this.vAxis.set(0, 1, 0).applyQuaternion(pelvis.quat);
      const gt = ctx.tune.getUp;
      if (pelvis.angVel.dot(axis) < gt.rollMaxSpin) {
        const wx0 = pelvis.angVel.x, wy0 = pelvis.angVel.y, wz0 = pelvis.angVel.z;
        pelvis.angVel.addScaledVector(axis, gt.rollTorque * this.assist * dt);
        rig.recordAssistVelocityChange(B.PELVIS, pelvis.vel.x, pelvis.vel.y, pelvis.vel.z, wx0, wy0, wz0);
      }
      for (const idx of SPINE_CHEST) {
        motors[idx].worldSpace = false;
        motors[idx].targetQuat.setFromEuler(this.euler.set(0.15, 0.35, 0.25, 'YXZ'));
        motors[idx].strength = 0.65;
      }
      this.vFwd.set(0, 0, 1).applyQuaternion(pelvis.quat);
      if (this.vFwd.y < -0.1 || this.stageTime > gt.rollMaxTime) {
        this.stage = 'pushUp';
        this.stageTime = 0;
      }
      return;
    }

    if (this.stage === 'pushUp') {
      // Tuck knees + plant arms + lift torso off ground
      const targetY = gY + ctx.tune.getUp.pushUpHeight;
      this.qTarget.setFromEuler(this.euler.set(0.35, this.targetYaw, 0, 'YXZ'));
      this.applyGetUpLift(rig, this.qTarget, targetY, dt, 0.75);

      for (const idx of SPINE_CHEST) {
        motors[idx].worldSpace = false;
        motors[idx].targetQuat.setFromEuler(this.euler.set(0.25, 0, 0, 'YXZ'));
        motors[idx].strength = 0.85;
      }
      for (let side = 0; side < 2; side++) {
        const hIdx = HIPS[side];
        const kIdx = KNEES[side];
        motors[hIdx].worldSpace = false;
        motors[hIdx].driveParentWorld = false;
        motors[hIdx].targetQuat.setFromEuler(this.euler.set(-1.1, 0, 0, 'YXZ'));
        motors[hIdx].strength = 0.8;
        motors[kIdx].worldSpace = false;
        motors[kIdx].targetQuat.setFromEuler(this.euler.set(1.45, 0, 0, 'YXZ'));
        motors[kIdx].strength = 0.8;
      }
      if (this.stageTime > ctx.tune.getUp.pushUpTime || pelvis.pos.y - gY > 0.52) {
        this.stage = 'rise';
        this.stageTime = 0;
      }
      return;
    }

    // Stage `'rise'`: extend legs & drive pelvis smoothly to standing height and upright orientation
    // Aim a little below the rest pelvis height so the feet are loaded: at the full rest height the lift
    // hovered the body with the feet just off the ground, and it dropped into a stumble on hand-over.
    const gt = ctx.tune.getUp;
    const standY = gY + rig.dims.hipY + rig.dims.offsets.spine.y * 0.45 - gt.standDrop;
    this.qTarget.setFromEuler(this.euler.set(0.04, this.targetYaw, 0, 'YXZ'));
    this.applyGetUpLift(rig, this.qTarget, standY, dt, 1.0);
    this.centerOverFeet(rig, dt);

    for (const idx of SPINE_TO_HEAD) {
      motors[idx].worldSpace = false;
      motors[idx].targetQuat.identity();
      motors[idx].strength = gt.riseTone;
    }
    for (let side = 0; side < 2; side++) {
      const hIdx = HIPS[side];
      const kIdx = KNEES[side];
      const aIdx = ANKLES[side];
      motors[hIdx].worldSpace = false;
      motors[hIdx].driveParentWorld = false;
      motors[hIdx].targetQuat.setFromEuler(this.euler.set(-0.05, 0, 0, 'YXZ'));
      motors[hIdx].strength = gt.riseTone;
      motors[kIdx].worldSpace = false;
      motors[kIdx].targetQuat.setFromEuler(this.euler.set(0.10, 0, 0, 'YXZ'));
      motors[kIdx].strength = gt.riseTone;
      motors[aIdx].worldSpace = false;
      motors[aIdx].targetQuat.identity();
      motors[aIdx].strength = 0.6;
    }
  }

  private applyGetUpLift(
    rig: ArticulatedHumanoid,
    targetQuat: THREE.Quaternion,
    targetY: number,
    dt: number,
    scale: number,
  ): void {
    // External "invisible crane" assist: a gravity-compensated lift on the pelvis & chest plus a
    // direct orientation drive. Scaled by `assist`; at `0` only the joint motors act.
    const assist = THREE.MathUtils.clamp(this.assist, 0, 1);
    if (assist <= 0) return;
    scale *= assist;
    const pelvis = rig.bodies[B.PELVIS];
    const chest = rig.bodies[B.CHEST];
    const pvx0 = pelvis.vel.x, pvy0 = pelvis.vel.y, pvz0 = pelvis.vel.z;
    const pwx0 = pelvis.angVel.x, pwy0 = pelvis.angVel.y, pwz0 = pelvis.angVel.z;
    const cvx0 = chest.vel.x, cvy0 = chest.vel.y, cvz0 = chest.vel.z;
    const cwx0 = chest.angVel.x, cwy0 = chest.angVel.y, cwz0 = chest.angVel.z;
    // Gravity-compensated push-off lift across pelvis & chest (75 kg body weight ≈ 736 N)
    const weight = rig.totalMass * Math.abs(rig.config.gravity);
    const hErr = targetY - pelvis.pos.y;
    // PD on pelvis height, close to critically damped for a ~75 kg body (zeta ≈ 1: 2·sqrt(950·75) ≈ 530).
    // The old 140 N·s/m gave zeta ≈ 0.27, so the rise overshot standing height and threw the feet off
    // the ground, and the character fell again as soon as balance took over.
    const kLift = this.tune.getUp.liftStiffness;
    const kdLift = 2 * Math.sqrt(kLift * rig.totalMass);
    const totalFy = THREE.MathUtils.clamp((weight + hErr * kLift - pelvis.vel.y * kdLift) * scale, -120, 2100 * scale);
    pelvis.vel.y += (totalFy * 0.65) * pelvis.invMass * dt;
    chest.vel.y += (totalFy * 0.35) * chest.invMass * dt;
    pelvis.vel.x *= Math.max(0, 1 - 5 * dt);
    pelvis.vel.z *= Math.max(0, 1 - 5 * dt);

    // Orient pelvis and chest upright
    const qErr = this.qErr.copy(pelvis.quat).invert().premultiply(targetQuat);
    if (qErr.w < 0) qErr.set(-qErr.x, -qErr.y, -qErr.z, -qErr.w);
    const s = Math.hypot(qErr.x, qErr.y, qErr.z);
    if (s > 1e-5) {
      const ang = 2 * Math.atan2(s, qErr.w);
      const rate = Math.min(12, ang * 16 * scale);
      pelvis.angVel.set((qErr.x / s) * rate, (qErr.y / s) * rate, (qErr.z / s) * rate);
      chest.angVel.lerp(pelvis.angVel, 0.55);
    }
    rig.recordAssistVelocityChange(B.PELVIS, pvx0, pvy0, pvz0, pwx0, pwy0, pwz0);
    rig.recordAssistVelocityChange(B.CHEST, cvx0, cvy0, cvz0, cwx0, cwy0, cwz0);
  }

  /**
   * Rise assist: steer the pelvis over the midpoint of the feet. The lift alone only damps horizontal motion,
   * so a body that came up leaning (common after being dropped) hovered with the pelvis ~0.25 m past its
   * feet, the feet a few centimetres off the floor and the capture point outside the stance; the attempt
   * then timed out into balance, which stumbled and fell again about a second later.
   */
  private centerOverFeet(rig: ArticulatedHumanoid, dt: number): void {
    if (!this.centerEnabled || this.tune.getUp.centerGain <= 0) return;
    const assist = THREE.MathUtils.clamp(this.assist, 0, 1);
    if (assist <= 0) return;
    const pelvis = rig.bodies[B.PELVIS];
    const fl = rig.bodies[B.FOOT_L].pos;
    const fr = rig.bodies[B.FOOT_R].pos;
    const ex = 0.5 * (fl.x + fr.x) - pelvis.pos.x;
    const ez = 0.5 * (fl.z + fr.z) - pelvis.pos.z;
    // Critically damped (c = 2·√k); acceleration capped.
    const k = this.tune.getUp.centerGain;
    const c = 2 * Math.sqrt(k);
    let ax = (k * ex - c * pelvis.vel.x) * assist;
    let az = (k * ez - c * pelvis.vel.z) * assist;
    const cap = 0.2 * k;
    const a = Math.hypot(ax, az);
    if (a > cap) {
      ax *= cap / a;
      az *= cap / a;
    }
    const vx0 = pelvis.vel.x, vy0 = pelvis.vel.y, vz0 = pelvis.vel.z;
    pelvis.vel.x += ax * dt;
    pelvis.vel.z += az * dt;
    rig.recordAssistVelocityChange(B.PELVIS, vx0, vy0, vz0, pelvis.angVel.x, pelvis.angVel.y, pelvis.angVel.z);
  }

  /** `true` if the last attempt ended standing (as opposed to timing out or being interrupted). */
  get lastAttemptStoodUp(): boolean {
    return this.stoodUp;
  }

  onExit(ctx: DmsContext): void {
    this.active = false;
    this.stage = 'none';
    // Only hand back to quiet-standing balance if we actually stood up; a failed attempt stays `'fallen'`.
    if (this.stoodUp) ctx.balance.reset(this.targetYaw);
  }
}

// ---- Composable Supervisor ---------------------------------------------------------------------

/** Joint mask: 1 for upper-body joints (spine…elbows, wrists, clavicles), 0 for legs (hips…ankles, toes). */
const IS_UPPER_JOINT = (() => {
  const m = new Uint8Array(J.COUNT);
  for (const name of [
    'SPINE', 'CHEST', 'NECK', 'HEAD',
    'SHOULDER_L', 'ELBOW_L', 'WRIST_L', 'CLAVICLE_L',
    'SHOULDER_R', 'ELBOW_R', 'WRIST_R', 'CLAVICLE_R',
  ] as const) m[J[name]] = 1;
  return m;
})();
/**
 * Pin slots the supervisor's behaviors own: 0/1 grab hands, 4/5 hand restraints, 6/7 carried, 8/9 ankle
 * restraints. Slot 2 (learned-policy vault hand) and slot 3 (Fine Motor Inspector drag) belong to other code.
 */
export const DMS_SUPERVISOR_PIN_SLOTS: readonly number[] = [0, 1, 4, 5, 6, 7, 8, 9];
/** Pin slots for restraints (see `ArticulatedHumanoid.pins`). */
const PIN_HAND_L = 4;
const PIN_HAND_R = 5;
const PIN_ANKLE_L = 8;
const PIN_ANKLE_R = 9;
/** Blend time (s) for joints the restraint pose takes over or lets go. */
const CONSTRAINTS_BLEND = 0.15;

const spec = (label: string, min: number, max: number, unit: string, description: string, step?: number): DmsTunableSpec => ({
  label,
  min,
  max,
  unit,
  description,
  step: step ?? (max - min) / 100,
});

const SUPERVISOR_SPECS: { readonly [K in keyof DmsSupervisorConfig]?: DmsTunableSpec } = {
  maxGetUpAttempts: spec('Get-up attempts', 1, 10, '', 'Failed get-ups allowed before the character stays down.', 1),
  getUpAssist: spec('Get-up assist', 0, 1, '', 'Scale on the get-up\'s external lift, roll and orientation forces.'),
  motorBlend: spec('Joint blend scale', 0, 3, '×', 'Scale on every joint hand-over blend time (0 = snap).'),
};

const SENSE_SPECS: { readonly [K in keyof BalanceSenseConfig]?: DmsTunableSpec } = {
  stepDelay: spec('Step delay', 0, BALANCE_SENSE_MAX_DELAY, 's', 'How late the protective-step decision sees the body (human step initiation ≈ 0.2–0.3 s).', 1 / 60),
  voluntaryDelay: spec('Correction delay', 0, BALANCE_SENSE_MAX_DELAY, 's', 'How late corrective balance (stepping decisions, foot placement, standing correction) sees the body (human ≈ 0.1–0.15 s).', 1 / 60),
  noise: spec('Sensory noise', 0, 0.01, 'm', 'Standard deviation of the noise on the sensed centre of mass (its velocity gets 4× per second).', 0.0005),
  sway: spec('Postural sway', 0, 0.01, 'm', 'Random wander (RMS) of the standing centre-of-mass target, so quiet standing sways a few millimetres like a person (0 = perfectly still).', 0.0005),
  swayTime: spec('Sway correlation time', 0.1, 5, 's', 'How slowly the postural sway wanders (human COM sway is mostly 0.1-0.5 Hz).', 0.1),
};

const BALANCE_SPECS: { readonly [K in keyof BalanceConfig]?: DmsTunableSpec } = {
  leanPitch: spec('Lean forward', -0.3, 0.3, 'rad', 'Standing torso forward lean.'),
  leanRoll: spec('Lean sideways', -0.3, 0.3, 'rad', 'Standing torso sideways lean.'),
  stepTriggerDist: spec('Step trigger', 0.03, 0.4, 'm', 'Capture-point offset from the feet that triggers a protective step.'),
  recoverDist: spec('Recover distance', 0.02, 0.3, 'm', 'Capture-point offset below which stepping settles back to standing.'),
  cdSagittal: spec('Step gain fwd (pos)', 0, 2, 'rad/m', 'SIMBICON forward/back foot placement per metre of COM offset.'),
  cvSagittal: spec('Step gain fwd (vel)', 0, 1, 'rad/(m/s)', 'SIMBICON forward/back foot placement per m/s of COM velocity.'),
  cdCoronal: spec('Step gain side (pos)', 0, 2, 'rad/m', 'SIMBICON sideways foot placement per metre of COM offset.'),
  cvCoronal: spec('Step gain side (vel)', 0, 1, 'rad/(m/s)', 'SIMBICON sideways foot placement per m/s of COM velocity.'),
  liftDuration: spec('Lift time', 0.03, 0.5, 's', 'Swing-foot lift before extending to plant.'),
  apaDuration: spec('APA unload time', 0, 0.35, 's', 'Anticipatory Postural Adjustment weight-shift onto stance leg before lifting swing foot.'),
  maxPlantDuration: spec('Max plant time', 0.05, 1, 's', 'Longest plant phase before forcing the step switch.'),
  fallPelvisHeight: spec('Fall pelvis height', 0.2, 0.8, 'm', 'Pelvis height below which balance gives up.'),
  fallUprightDot: spec('Fall upright', 0, 0.9, '', 'Torso uprightness (up·Y) below which balance gives up.'),
  maxStumbleSteps: spec('Max stumble steps', 1, 20, '', 'Stumble steps without slowing before falling.', 1),
  maxUnsettledTime: spec('Max unsettled time', 1, 20, 's', 'Seconds of stepping without settling before falling.'),
  assist: spec('Balance assist', 0, 1, '', 'Scale on the grounded pelvis uprighting, anti-sag and horizontal COM assist.'),
  assistMaxTorque: spec('Assist torque cap', 0, 1500, 'N·m', 'Cap on the pelvis uprighting assist.'),
  quietSettleTime: spec('Quiet settle time', 0.05, 2, 's', 'Quiet double support before stepping counts as standing.'),
  hipsOffsetMax: spec('Max hips shift', 0, 0.3, 'm', 'Largest hips shift a behavior may request.'),
  recoverHoldTime: spec('Recover hold', 0.02, 1, 's', 'Seconds captured over planted feet before stepping counts as standing.'),
};

const BULLET_SPECS: { readonly [K in keyof BulletConfig]?: DmsTunableSpec } = {
  impulseScale: spec('Impulse scale', 0, 4, '×', 'Multiplier on every shot\'s impulse.'),
  impulsePeriod: spec('Impulse period', 0, 0.5, 's', 'Deliver each bullet over this long instead of instantly.'),
  spreadToParent: spec('Spread to parent', 0, 1, '', 'Share of the impulse passed to the struck body\'s parent.'),
  torqueScale: spec('Torque scale', 0, 3, '×', 'Scale on the hit\'s lever arm (twist from off-centre hits).'),
  liftScale: spec('Lift scale', 0, 3, '×', 'Scale on the vertical part of the impulse.'),
};

const BULLET_EXTRA_SPECS: { readonly [K in keyof BulletExtraConfig]?: DmsTunableSpec } = {
  headMultiplier: spec('Head ×', 0, 4, '×', 'Impulse multiplier for head / neck hits.'),
  torsoMultiplier: spec('Torso ×', 0, 4, '×', 'Impulse multiplier for torso hits.'),
  limbMultiplier: spec('Limb ×', 0, 4, '×', 'Impulse multiplier for arm / leg hits.'),
  maxImpulse: spec('Max impulse', 10, 500, 'N·s', 'Largest impulse a single bullet delivers.'),
};

/**
 * Faloutsos-style Composable Behavior Supervisor with typed Euphoria-like message bus.
 * Orchestrates multiple concurrent behaviors across disjoint or prioritized body-region masks.
 */
export class DmsSupervisor {
  readonly config: DmsSupervisorConfig;
  /** This character's feel constants (defaults: {@link DEFAULT_DMS_TUNE}); behaviors read them every step. */
  readonly tune: DmsTune = createDmsTune();
  /**
   * Every tunable number of this character, by key (`getUp.timeout`, `balance.stepTriggerDist`,
   * `blend.shot.in`, …) with range, unit and description: `tune`, balance, bullets, shot arms, blend times.
   */
  readonly tunables = new DmsTunables();
  /** This supervisor's copy of the blend times from {@link DMS_BEHAVIOR_RULES} (tunable as `blend.<name>.in/out`). */
  private readonly blendTimes = {} as Record<DmsBehaviorName, { in: number; out: number }>;
  /** Blend time for joints the restraint pose takes over or lets go (`blend.constraints.time`). */
  private readonly constraintBlend = { time: CONSTRAINTS_BLEND };
  /**
   * What happened and why: behaviors starting / ending with their reason, messages, balance state changes
   * (`formatDmsEvent` for one-line text). Keeps the last 512.
   */
  readonly events = new DmsEventLog(512);
  /** Fixed steps simulated since construction. */
  private stepIndex = 0;
  /** Behaviors active at the last event sync (index-aligned with `all`). */
  private wasActive!: Uint8Array;
  /** Reason noted for a behavior's next start / end (index-aligned with `all`; first note wins). */
  private reasons!: (string | null)[];
  private indexOf!: Map<DmsBehavior, number>;
  private lastBalanceState: BalanceState = 'standing';
  private lastBalanceStamp = 0;
  /** Called after every fixed step (`onStep`). */
  private readonly stepListeners = new Set<(dms: DmsSupervisor) => void>();
  /** Behavior names in arbitration order (highest priority first): bit `i` of {@link activeMask} is `behaviorNames[i]`. */
  behaviorNames: readonly DmsBehaviorName[];
  readonly balance: BalanceController;
  /** Zero-assist learned neural balance controller (R3), active when `config.useLearnedBalance` is `true`. */
  readonly learnedBalance: DmsLearnedBalanceController;
  /** Learned neural get-up controller (R3.2), active when `config.useLearnedGetUp` is `true`. */
  readonly learnedGetUp: DmsLearnedGetUpController;
  /** Registered weapons and carry mode (`registerWeapon` / `setWeaponMode`). */
  readonly weapons = new WeaponState();
  /** Current restraints (`configureConstraints`). */
  readonly constraints: ConstraintsConfig = { ...DEFAULT_CONSTRAINTS };

  private readonly bBalance: BalanceBehavior;
  private readonly bShot: ShotReactionBehavior;
  private readonly bCatchFall: CatchFallBehavior;
  private readonly bGrab: GrabBehavior;
  private readonly bWrithe: StatusBehavior;
  private readonly bElectrocute: StatusBehavior;
  private readonly bOnFire: StatusBehavior;
  private readonly bGetUp: PhysicalGetUpBehavior;
  private readonly bLean: LeanBehavior;
  private readonly bHipsLean: LeanBehavior;
  private readonly bForceLean: LeanBehavior;
  private readonly bHeadLook: HeadLookBehavior;
  private readonly bAnticipate: AnticipationBehavior;
  private readonly bPointArm: PointArmBehavior;
  private readonly bPointGun: PointGunBehavior;
  private readonly bWindmill: ArmsWindmillAdaptiveBehavior;
  private readonly bTeeter: TeeterBehavior;
  private readonly bFallOverWall: FallOverWallBehavior;
  private readonly bSmartFall: SmartFallBehavior;
  private readonly bRollUp: BodyRollUpBehavior;
  private readonly bRelax: BodyRelaxBehavior;
  private readonly bCollision: BalancerCollisionsReactionBehavior;
  private readonly bCarried: CarriedBehavior;
  private readonly bUnderwater: UnderwaterBehavior;
  private readonly bRecipe: RecipeBehavior;
  /** Why the last `playRecipe` was refused (empty when it started). */
  lastRecipeProblems: string[] = [];
  private readonly all: DmsBehavior[];
  /** Custom rules registered via {@link registerBehavior} (built-in behaviors use `DMS_BEHAVIOR_RULES`). */
  private readonly customRules = new Map<string, DmsBehaviorRule>();
  /** Behaviors with a balance pre-pass (`prepare`), run before the motor pass. */
  private readonly balanceModifiers: { readonly active: boolean; prepare(ctx: DmsContext, dt: number): void }[];
  /** Behaviors that take over when balance is lost; one of them is the configured `fallingReaction`. */
  private readonly fallReactions: DmsBehavior[];
  /** `base` behaviors ({@link DMS_BEHAVIOR_RULES}): exactly one runs at a time. */
  private readonly bases: DmsBehavior[];
  /** `balanceModifier` behaviors: end whenever balance isn't running. */
  private readonly modifiers: DmsBehavior[];
  /** Behaviors that own the arms over the handcuffed-behind-the-back pose. */
  private readonly restraintOverriders: DmsBehavior[];
  /** Per behavior (index-aligned with `all`): the behaviors that pause it while active (`pausedBy`). */
  private pausers: (readonly DmsBehavior[])[];
  /** Joint hand-over blending (`motorBlend`). Owner ids: index into `all`, or {@link CONSTRAINTS_OWNER}. */
  private readonly blend: DmsMotorBlender;
  private readonly blendTime = (from: number, to: number): number => this.handOverTime(from, to);

  private time = 0;
  /** Fixed-step clock (driven by `config.fixedStep` / `maxStepsPerFrame`). */
  private readonly clock = new FixedStepClock();
  private readonly simulateStep = (h: number): void => this.simulate(h, this.stepEnv);
  private stepEnv: ArticulatedEnvironment = {};
  private getUpAttempts = 0;
  private gaveUpGettingUp = false;
  private health = 1;
  /** Persistent per-region damage and fatigue (R5); scales motor strength every step. */
  readonly condition = new DmsCondition();
  /** Threat anticipation and bracing (R6): `level`, `shield`, `tti`, `config`. Driven by `send('threat', …)`. */
  get anticipation(): AnticipationBehavior {
    return this.bAnticipate;
  }
  private readonly baseAssist: number;
  /** Construction-time values of the config fields messages change, restored by `resetCharacterState`. */
  private readonly baseConfig: Pick<DmsSupervisorConfig, 'fallingReaction' | 'autoTeeter' | 'autoCollisionReaction'>;
  /** `shotRelax` envelope: elapsed seconds (−1 = off) and settings. */
  private relaxTime = -1;
  private relaxUpper = 2;
  private relaxLower = 1.2;
  private relaxFinal = 0.04;
  private restrained = false;
  /** Bitmask of pin slots currently set by restraints. */
  private restraintPins = 0;
  private underwaterMode = false;
  private water: ArticulatedWater | null = null;
  /** User-defined attached objects (`defineAttachedObject`). */
  private readonly attachments: { body: number; mass: number; offset: THREE.Vector3 }[] = [];
  /** Env passed to behaviors and the rig: the caller's, plus `water` from `buoyancy` if it has none. */
  private readonly mergedEnv: {
    heightAt?: (x: number, z: number) => number;
    boxes?: ArticulatedEnvironment['boxes'];
    cylinders?: ArticulatedEnvironment['cylinders'];
    gravity?: number;
    groundFriction?: number;
    water?: ArticulatedWater;
  } = {};
  private readonly sensors: ArticulatedSensors;
  private readonly ctx: DmsContext;
  /** Per-behavior scratch: union of masks of active higher-priority behaviors (index-aligned with `all`). */
  private higherClaims: Int32Array;
  private readonly v1 = new THREE.Vector3();
  private readonly v2 = new THREE.Vector3();
  private readonly v3 = new THREE.Vector3();
  private readonly euler = new THREE.Euler(0, 0, 0, 'YXZ');

  constructor(readonly rig: ArticulatedHumanoid, config?: Partial<DmsSupervisorConfig>) {
    this.config = { ...DEFAULT_DMS_CONFIG, ...config };
    this.balance = new BalanceController(rig, this.config.balance, this.config.sense);
    this.learnedBalance = new DmsLearnedBalanceController();
    this.learnedGetUp = new DmsLearnedGetUpController();
    this.baseAssist = this.balance.config.assist;
    this.baseConfig = {
      fallingReaction: this.config.fallingReaction,
      autoTeeter: this.config.autoTeeter,
      autoCollisionReaction: this.config.autoCollisionReaction,
    };
    this.sensors = rig.computeSensors();

    this.bBalance = new BalanceBehavior(this.config, this.learnedBalance);
    this.bShot = new ShotReactionBehavior();
    this.bCatchFall = new CatchFallBehavior();
    this.bGrab = new GrabBehavior();
    this.bWrithe = new StatusBehavior('writhe');
    this.bElectrocute = new StatusBehavior('electrocute');
    this.bOnFire = new StatusBehavior('onFire');
    this.bGetUp = new PhysicalGetUpBehavior(this.config, this.learnedGetUp);
    this.bGetUp.assist = this.config.getUpAssist;
    this.bLean = new LeanBehavior('torso');
    this.bHipsLean = new LeanBehavior('hips');
    this.bForceLean = new LeanBehavior('force');
    this.bHeadLook = new HeadLookBehavior();
    this.bAnticipate = new AnticipationBehavior();
    this.bPointArm = new PointArmBehavior();
    this.bPointGun = new PointGunBehavior(this.weapons);
    this.bWindmill = new ArmsWindmillAdaptiveBehavior();
    this.bTeeter = new TeeterBehavior();
    this.bFallOverWall = new FallOverWallBehavior();
    this.bSmartFall = new SmartFallBehavior();
    this.bRollUp = new BodyRollUpBehavior();
    this.bRelax = new BodyRelaxBehavior();
    this.bCollision = new BalancerCollisionsReactionBehavior();
    this.bCarried = new CarriedBehavior();
    this.bUnderwater = new UnderwaterBehavior();
    this.bRecipe = new RecipeBehavior();

    // Sorted highest priority first for mask arbitration (stable sort keeps declaration order on ties)
    this.all = [
      this.bRecipe,
      this.bElectrocute,
      this.bOnFire,
      this.bWrithe,
      this.bGrab,
      this.bCarried,
      this.bFallOverWall,
      this.bShot,
      this.bPointGun,
      this.bPointArm,
      this.bWindmill,
      this.bCatchFall,
      this.bSmartFall,
      this.bRollUp,
      this.bRelax,
      this.bHeadLook,
      this.bAnticipate,
      this.bGetUp,
      this.bCollision,
      this.bTeeter,
      this.bLean,
      this.bHipsLean,
      this.bForceLean,
      this.bBalance,
      this.bUnderwater,
    ].sort((a, b) => b.priority - a.priority);
    // Everything below is derived from the rules table, so a new behavior only needs its table entry.
    const rule = (b: DmsBehavior) => DMS_BEHAVIOR_RULES[b.name];
    this.fallReactions = this.all.filter((b) => rule(b).fallReaction === true);
    this.bases = this.all.filter((b) => rule(b).role === 'base');
    this.modifiers = this.all.filter((b) => rule(b).role === 'balanceModifier');
    this.restraintOverriders = this.all.filter((b) => rule(b).overridesRestraintPose === true);
    this.pausers = this.all.map((b) => this.all.filter((o) => rule(b).pausedBy?.includes(o.name) ?? false));
    this.balanceModifiers = [
      this.bLean, this.bHipsLean, this.bForceLean, this.bTeeter, this.bCollision, this.bPointArm, this.bPointGun,
      this.bAnticipate,
    ];
    this.higherClaims = new Int32Array(this.all.length);
    this.blend = new DmsMotorBlender(rig);
    for (const b of this.all) {
      if ('tune' in b) (b as { tune: DmsTune }).tune = this.tune;
      const r = DMS_BEHAVIOR_RULES[b.name];
      this.blendTimes[b.name] = { in: r.blendIn, out: r.blendOut };
    }
    this.registerTunables();
    this.indexOf = new Map(this.all.map((b, i) => [b, i]));
    this.behaviorNames = this.all.map((b) => b.name);
    this.wasActive = Uint8Array.from(this.all, (b) => (b.active ? 1 : 0));
    this.reasons = this.all.map(() => null);
    this.lastBalanceState = this.balance.state;
    this.lastBalanceStamp = this.balance.reasonStamp;

    this.ctx = {
      rig,
      sensors: this.sensors,
      env: {},
      balance: this.balance,
      tune: this.tune,
      time: 0,
      claimedRegions: 0,
    };
  }

  /** Register every tunable number with {@link tunables} (current values become the defaults). */
  private registerTunables(): void {
    const t = this.tunables;
    for (const g of Object.keys(this.tune) as DmsTuneGroup[]) t.register(g, this.tune[g], DMS_TUNE_SPECS[g]);
    t.register('supervisor', this.config, SUPERVISOR_SPECS);
    t.register('balance', this.balance.config, BALANCE_SPECS);
    t.register('sense', this.balance.sense, SENSE_SPECS);
    t.register('bullets', this.bShot.bullets, BULLET_SPECS);
    t.register('bulletsExtra', this.bShot.bulletsExtra, BULLET_EXTRA_SPECS);
    t.register('shotArms', this.bShot.arms, { reachDelay: spec('Reach delay', 0, 1, 's', 'Seconds after a hit before the hand reaches for the wound.') });
    t.register('injuredArm', this.bShot.injuredArm, {
      duration: spec('Limp time', 0, 5, 's', 'Seconds a hit arm stays limp.'),
      limpness: spec('Limp tone', 0, 1, '', 'Tone left in the injured arm.'),
    });
    t.register('pointGun', this.bPointGun.extra, {
      stiffness: spec('Aim tone', 0.1, 1, '', 'Arm tone while aiming.'),
      clampAngle: spec('Aim arc', 0.2, 3, 'rad', 'Largest angle from chest-forward before the arms drop out of aim.'),
    });
    t.register('fallOverWallConfig', this.bFallOverWall.config, {
      minHeight: spec('Min wall height', 0.2, 1.5, 'm', 'Lowest wall top (above the feet) that counts as waist high.'),
      maxHeight: spec('Max wall height', 0.5, 2, 'm', 'Highest wall top that counts as waist high.'),
      reach: spec('Reach', 0.1, 1.2, 'm', 'Pelvis-to-wall distance that triggers it.'),
      minSpeed: spec('Min speed', 0, 4, 'm/s', 'COM speed toward the wall needed to trigger automatically.'),
      assist: spec('Assist', 0, 1, '', 'Scale on the roll-over assist.'),
      maxAbovePelvis: spec('Max above pelvis', 0, 1, 'm', 'Highest a wall top may be above the pelvis to tip over it.'),
    });
    t.register('collisionReaction', this.bCollision, { holdTime: spec('Hold time', 0.1, 4, 's', 'Seconds the reaction lasts after the last contact.') });
    t.register('anticipation', this.bAnticipate.config, {
      rampTime: spec('Ramp time', 0.2, 3, 's', 'TTI at which anticipation bracing begins.'),
      shieldTime: spec('Shield time', 0.1, 1.5, 's', 'TTI below which arms rise to guard the head.'),
      coTorso: spec('Torso stiff', 0, 1, '', 'Torso co-contraction at full anticipation.'),
      coNeck: spec('Neck stiff', 0, 1, '', 'Neck/head co-contraction at full anticipation.'),
      coLegs: spec('Legs stiff', 0, 1, '', 'Leg co-contraction at full anticipation.'),
      lean: spec('Lean away', 0, 0.35, 'rad', 'Defensive lean away from the threat.'),
      hipsShift: spec('Hips shift', 0, 0.12, 'm', 'Horizontal hip shift away from the threat.'),
      crouch: spec('Crouch', 0, 0.22, 'm', 'Defensive COM lowering at full anticipation.'),
      armStrength: spec('Guard tone', 0.2, 1, '', 'Arm motor tone while shielding the head.'),
      bodyHalfWidth: spec('Body half-width', 0.1, 1.0, 'm', 'Half-width added to a threat radius when testing for hits.'),
      riseRate: spec('Rise rate', 1, 30, '1/s', 'Smoothing rise rate when threat urgency increases.'),
      fallRate: spec('Fall rate', 0.5, 20, '1/s', 'Smoothing decay rate when threat passes.'),
    });
    t.register('condition', this.condition.config, {
      saturationThreshold: spec('Fatigue threshold', 0.2, 1, '', 'Motor load above which a region accumulates fatigue.'),
      fatigueRate: spec('Fatigue rate', 0, 0.3, '1/s', 'Fatigue gained per second at full motor saturation.'),
      recoveryRate: spec('Recovery rate', 0, 0.2, '1/s', 'Fatigue lost per second while a region rests.'),
      minTorqueScale: spec('Min torque scale', 0.05, 1, '', 'Lowest torque multiplier reached at zero region health.'),
      fatigueTorqueLoss: spec('Fatigue torque loss', 0, 0.9, '', 'Fraction of torque lost at full fatigue.'),
    });
    for (const b of this.all) {
      t.register(`blend.${b.name}`, this.blendTimes[b.name], {
        in: spec('Blend in', 0, 0.6, 's', `Seconds the joints ${b.name} takes over ease in from their previous targets.`),
        out: spec('Blend out', 0, 0.6, 's', `Seconds the joints ${b.name} lets go of ease over to the next owner.`),
      });
    }
    t.register('blend.constraints', this.constraintBlend, { time: spec('Blend', 0, 0.6, 's', 'Blend time for joints the restraint pose takes over or lets go.') });
  }

  /** Reset supervisor and all behaviors to quiet standing `balance` (keeps weapons, restraints, health). */
  reset(desiredYaw = 0): void {
    this.stopAll();
    this.restraintPins = 0;
    this.getUpAttempts = 0;
    this.gaveUpGettingUp = false;
    this.relaxTime = -1;
    this.balance.reset(desiredYaw);
    this.bBalance.resetLabelHistory();
    this.learnedBalance.reset();
    this.bBalance.onEnter(this.ctx);
    this.blend.reset();
    this.clock.reset();
    this.syncEvents('reset');
  }

  /**
   * Clear character state set by messages — health, water, restraints, weapons (registry and mode), attached
   * objects, falling reaction / auto-teeter / auto-collision switches (back to their construction values),
   * bullet / shot-arm / `pointGunExtra` / `fallOverWall` / collision-hold configuration, windmill memory —
   * back to defaults (`reset()` deliberately keeps them). Behaviors keep running, except `grab` and `carried`,
   * whose pins this clears; call `reset()` too for a fresh standing start.
   */
  resetCharacterState(): void {
    this.health = 1;
    this.condition.reset();
    this.balance.config.assist = this.baseAssist;
    this.relaxTime = -1;
    this.water = null;
    this.underwaterMode = false;
    Object.assign(this.constraints, DEFAULT_CONSTRAINTS);
    // Grab and carried hold the body with the pins about to be cleared: end them rather than leave them
    // running pinless.
    this.note(this.bGrab, 'resetCharacterState (pins cleared)');
    this.note(this.bCarried, 'resetCharacterState (pins cleared)');
    if (this.bGrab.active) this.bGrab.onExit(this.ctx);
    if (this.bCarried.active) this.bCarried.onExit(this.ctx);
    this.clearSupervisorPins();
    this.weapons.setMode('none');
    this.weapons.weapons.clear();
    this.attachments.length = 0;
    this.refreshAttachments();
    Object.assign(this.config, this.baseConfig);
    Object.assign(this.bShot.bullets, DEFAULT_BULLET_CONFIG);
    Object.assign(this.bShot.bulletsExtra, DEFAULT_BULLET_EXTRA);
    Object.assign(this.bShot.arms, DEFAULT_SHOT_ARMS);
    Object.assign(this.bShot.injuredArm, DEFAULT_INJURED_ARM);
    Object.assign(this.bPointGun.extra, DEFAULT_POINT_GUN_EXTRA);
    Object.assign(this.bFallOverWall.config, DEFAULT_FALL_OVER_WALL);
    this.bCollision.holdTime = DEFAULT_COLLISION_HOLD;
    Object.assign(this.bAnticipate.config, DEFAULT_ANTICIPATION_CONFIG);
    if (this.bAnticipate.active) this.bAnticipate.onExit(this.ctx);
    this.bShot.resetWindmill();
    this.bWindmill.resetWindmill();
    this.bTeeter.resetWindmill();
    this.bSmartFall.resetWindmill();
    // Settings changed in `tunables` survive: re-apply them over the defaults just restored.
    this.tunables.reapply();
    this.syncEvents('resetCharacterState');
  }

  /** Whether the zero-assist learned neural balance controller (R3) is driving `balance`. */
  get useLearnedBalance(): boolean {
    return this.config.useLearnedBalance;
  }

  /** Toggle the zero-assist learned neural balance core (`true`) vs procedural SIMBICON (`false`). */
  setLearnedBalance(enabled: boolean): void {
    if (this.config.useLearnedBalance === enabled) return;
    this.config.useLearnedBalance = enabled;
    this.bBalance.resetLabelHistory();
    this.learnedBalance.reset();
    if (!enabled && this.bBalance.active) {
      this.balance.reset(this.pelvisYaw());
    }
  }

  /** Whether the learned neural get-up controller (R3.2) is driving `getUp`. */
  get useLearnedGetUp(): boolean {
    return this.config.useLearnedGetUp;
  }

  /** Toggle the learned neural get-up controller (`true`) vs procedural `PhysicalGetUpBehavior` (`false`). */
  setLearnedGetUp(enabled: boolean): void {
    if (this.config.useLearnedGetUp === enabled) return;
    this.config.useLearnedGetUp = enabled;
    this.learnedGetUp.reset();
  }

  /** Fixed steps simulated since construction (the `step` of {@link events}). */
  get steps(): number {
    return this.stepIndex;
  }

  /** The sensors computed at the start of the last step (read-only view, no copy). */
  get sensorsView(): Readonly<ArticulatedSensors> {
    return this.sensors;
  }

  /** Simulated time (s). */
  get simTime(): number {
    return this.time;
  }

  /** Active behaviors as a bitmask over {@link behaviorNames} (no allocation). */
  get activeMask(): number {
    let m = 0;
    for (let i = 0; i < this.all.length; i++) if (this.all[i].active) m |= 1 << i;
    return m;
  }

  /** The recipe playing (`playRecipe`): name, phase index and seconds into it; null when none. */
  get recipeProgress(): { name: string; phase: number; phaseTime: number } | null {
    const r = this.bRecipe;
    return r.active ? { name: r.recipeName, phase: r.phase, phaseTime: r.phaseTime } : null;
  }

  /** Is behavior `name` running? (No allocation, unlike `getTelemetry().activeBehaviors`.) */
  isActive(name: DmsBehaviorName): boolean {
    for (const b of this.all) if (b.name === name) return b.active;
    return false;
  }

  /** Joints still blending over from a previous behavior (`motorBlend`). */
  get blendingJoints(): number {
    return this.blend.activeCount();
  }

  /** Call `listener` after every fixed step (recorders, graphs, batch metrics). Returns an unsubscribe function. */
  onStep(listener: (dms: DmsSupervisor) => void): () => void {
    this.stepListeners.add(listener);
    return () => this.stepListeners.delete(listener);
  }

  /** Stop all active behaviors (`stopAllBehaviours`). Also ends `shotRelax`. */
  stopAll(): void {
    for (const b of this.all) {
      if (b.active) b.onExit(this.ctx);
    }
    for (const b of this.all) this.note(b, 'stopAll');
    this.clearSupervisorPins();
    this.relaxTime = -1;
  }

  /**
   * Release every pin slot the supervisor's behaviors use ({@link DMS_SUPERVISOR_PIN_SLOTS}): grab hands,
   * restraints, carried. Other slots are left alone — the learned-policy vault hand (2) and the Fine Motor
   * Inspector's drag tether (3).
   */
  clearSupervisorPins(): void {
    for (const slot of DMS_SUPERVISOR_PIN_SLOTS) this.rig.clearPin(slot);
    this.restraintPins = 0;
  }

  /** Hands are restrained (cuffed or tied to a point), so they can't grab. */
  private handsRestrained(): boolean {
    const c = this.constraints;
    return c.handCuffs || c.handsToPoint !== null || (this.restraintPins & ((1 << PIN_HAND_L) | (1 << PIN_HAND_R))) !== 0;
  }

  /**
   * Make room for base behavior `next` (call before starting it, or right after a behavior that starts
   * itself): end every other active base, since the body does one whole-body thing at a time, then any
   * balance modifier left without balance. This is the one place base transitions are resolved.
   */
  private takeOver(next: DmsBehavior, why?: string): void {
    if (why) this.note(next, why);
    for (const b of this.bases) {
      if (b !== next && b.active) {
        this.note(b, `taken over by ${next.name}`);
        b.onExit(this.ctx);
      }
    }
    if (next !== this.bBalance) this.endOrphanModifiers();
  }

  /**
   * A grab `autoGrab` made while falling lets go once the fall is over: held through the get-up, it pinned the
   * hands to the ledge while the body tried to stand. (A `grab` message keeps its own duration.)
   */
  private releaseAutoGrab(): void {
    if (!this.bGrab.active || !this.bGrab.auto) return;
    this.note(this.bGrab, 'fall over, letting go of the ledge');
    this.bGrab.onExit(this.ctx);
  }

  /** Remember why `b` is about to start or end, for the event log (the first note before a sync wins). */
  private note(b: DmsBehavior, why: string): void {
    const i = this.indexOf?.get(b);
    if (i !== undefined && this.reasons[i] === null) this.reasons[i] = why;
  }

  /**
   * Log every behavior that started or ended since the last sync (with its noted reason, else `cause`) and
   * any balance state change.
   */
  private syncEvents(cause: string): void {
    if (!this.wasActive) return;
    // Ends first, then starts, so the log reads as a hand-over.
    for (let pass = 0; pass < 2; pass++) {
      for (let i = 0; i < this.all.length; i++) {
        const b = this.all[i];
        const now = b.active ? 1 : 0;
        if (now === this.wasActive[i] || (pass === 0) !== (now === 0)) continue;
        this.events.push({ step: this.stepIndex, time: this.time, kind: now ? 'start' : 'end', behavior: b.name, reason: this.reasons[i] ?? cause });
        this.wasActive[i] = now;
      }
    }
    this.reasons.fill(null);
    const st = this.balance.state;
    if (st !== this.lastBalanceState) {
      const fresh = this.balance.reasonStamp !== this.lastBalanceStamp;
      const reason = fresh ? this.balance.lastReason : `set directly (${cause})`;
      this.events.push({ step: this.stepIndex, time: this.time, kind: 'balance', behavior: 'balance', what: st, reason });
      this.lastBalanceState = st;
    }
    this.lastBalanceStamp = this.balance.reasonStamp;
  }

  /** End `balanceModifier` behaviors (teeter, collision reaction) when balance isn't running. */
  private endOrphanModifiers(): void {
    if (this.bBalance.active) return;
    for (const m of this.modifiers) {
      if (m.active) {
        this.note(m, 'balance stopped');
        m.onExit(this.ctx);
      }
    }
  }

  /** Is `all[i]` paused this frame by an active behavior from its `pausedBy` rule? */
  private isPaused(i: number): boolean {
    for (const p of this.pausers[i]) if (p.active) return true;
    return false;
  }

  private hasBase(): boolean {
    for (const b of this.bases) if (b.active) return true;
    return false;
  }

  /** The behavior for `config.fallingReaction`. */
  private fallReaction(): DmsBehavior {
    switch (this.config.fallingReaction) {
      case 'smartFall':
        return this.bSmartFall;
      case 'rollUp':
        return this.bRollUp;
      case 'relax':
        return this.bRelax;
      default:
        return this.bCatchFall;
    }
  }

  private fallReactionActive(): boolean {
    for (const b of this.fallReactions) if (b.active) return true;
    return false;
  }

  private ruleOf(b: DmsBehavior): DmsBehaviorRule {
    return this.customRules.get(b.name) ?? DMS_BEHAVIOR_RULES[b.name];
  }

  /**
   * Register a custom {@link DmsBehavior} at runtime into the supervisor's priority arbitration,
   * role transition rules, `motorBlend`, `activeMask`, and event log without editing `dmsSupervisor.ts`.
   */
  registerBehavior(
    behavior: DmsBehavior & { prepare?(ctx: DmsContext, dt: number): void },
    rule: DmsBehaviorRule = { role: 'overlay', blendIn: 0.1, blendOut: 0.15 },
  ): void {
    this.customRules.set(behavior.name, rule);
    if ('tune' in behavior) (behavior as { tune: DmsTune }).tune = this.tune;
    this.all.push(behavior);
    this.all.sort((a, b) => b.priority - a.priority);
    if (rule.fallReaction) this.fallReactions.push(behavior);
    if (rule.role === 'base') this.bases.push(behavior);
    if (rule.role === 'balanceModifier') this.modifiers.push(behavior);
    if (rule.overridesRestraintPose) this.restraintOverriders.push(behavior);
    if (typeof behavior.prepare === 'function') {
      this.balanceModifiers.push(behavior as { readonly active: boolean; prepare(ctx: DmsContext, dt: number): void });
    }
    this.blendTimes[behavior.name] = { in: rule.blendIn, out: rule.blendOut };
    this.pausers = this.all.map((b) => this.all.filter((o) => this.ruleOf(b).pausedBy?.includes(o.name) ?? false));
    this.higherClaims = new Int32Array(this.all.length);
    this.indexOf = new Map(this.all.map((b, i) => [b, i]));
    this.behaviorNames = this.all.map((b) => b.name);
    this.wasActive = Uint8Array.from(this.all, (b) => (b.active ? 1 : 0));
    this.reasons = this.all.map(() => null);
  }

  private isFallReaction(b: DmsBehavior): boolean {
    return this.ruleOf(b).fallReaction === true;
  }

  /**
   * Lose balance into the falling reaction: the one already running, else the configured one (dead or
   * relaxing characters just go limp).
   */
  private enterFall(why: string): void {
    this.balance.state = 'fallen';
    this.balance.performance = 'failed';
    let r: DmsBehavior | null = null;
    for (const f of this.fallReactions) if (f.active) r = f;
    r ??= this.health <= 0 || this.relaxTime >= 0 ? this.bRelax : this.fallReaction();
    this.takeOver(r, why);
    if (!r.active) r.onEnter(this.ctx);
  }

  /** May the character try to get up now? Defers while shot reaction or onFire is still playing. */
  private canGetUp(): boolean {
    return this.config.autoGetUp && !this.gaveUpGettingUp && this.health >= this.tune.general.minStandHealth && this.relaxTime < 0 &&
      !this.bCarried.active && !this.bUnderwater.active && !this.bShot.active && !this.bOnFire.active;
  }

  /**
   * Apply persistent region damage (`DmsCondition`) and proportionally lower whole-body `health`.
   * Repeated hits eventually push `health` below `minStandHealth`, causing limp collapse.
   */
  applyRegionDamage(region: ConditionRegion, amount: number): void {
    if (!(amount > 0) || !Number.isFinite(amount)) return;
    this.condition.applyDamage(region, amount);
    const weight = region === 'head' ? 0.7 : region === 'torso' ? 0.55 : 0.35;
    this.health = THREE.MathUtils.clamp(this.health - amount * weight, 0, 1);
    this.balance.config.assist = this.baseAssist * (0.4 + 0.6 * this.health);
    if (this.health < this.tune.general.minStandHealth && this.bBalance.active) {
      this.enterFall(`health ${this.health.toFixed(2)} < min stand health ${this.tune.general.minStandHealth}`);
    }
  }

  /** On its feet: pelvis at standing height, torso upright, a foot on the ground. */
  private standingUpright(): boolean {
    const s = this.sensors;
    const up = this.v1.set(0, 1, 0).applyQuaternion(this.rig.bodies[B.CHEST].quat);
    return s.pelvisHeight > 0.7 && up.y > 0.8 && (s.leftFootContact || s.rightFootContact);
  }

  /** Heading (rad) of the pelvis, in `resetStanding` / `balance.reset` convention (0 faces +Z). */
  private pelvisYaw(): number {
    const f = this.v1.set(0, 0, 1).applyQuaternion(this.rig.bodies[B.PELVIS].quat);
    return Math.hypot(f.x, f.z) > 1e-3 ? Math.atan2(f.x, f.z) : this.balance.config.desiredYaw;
  }

  private refreshAttachments(): void {
    this.rig.detachObjects();
    for (const a of this.attachments) this.rig.attachObject(a.body, a.mass, a.offset);
    const handOffset = this.v1.set(0, 0, 0);
    for (const hand of ['left', 'right'] as const) {
      const id = this.weapons.held[hand];
      if (!id) continue;
      const w = this.weapons.weapons.get(id);
      if (w && w.mass > 0) this.rig.attachObject(hand === 'left' ? B.HAND_L : B.HAND_R, w.mass, handOffset);
    }
  }

  /** Recoil for one shot from the held weapon(s). */
  private fireWeapon(hand?: WeaponHand): boolean {
    const w = this.weapons;
    if (w.mode === 'none') return false;
    const hands: WeaponHand[] = hand ? [hand] : w.mode === 'dual' ? ['left', 'right'] : [w.primaryHand ?? 'right'];
    let fired = false;
    for (const hd of hands) {
      const id = w.held[hd];
      const def = id ? w.weapons.get(id) : undefined;
      if (!def) continue;
      const handIdx = hd === 'left' ? B.HAND_L : B.HAND_R;
      const body = this.rig.bodies[handIdx];
      const handPt = this.v1.copy(body.pos);
      const aim = this.bPointGun.active && this.bPointGun.onTarget
        ? this.v2.copy(this.bPointGun.aimDir)
        : this.v2.set(0, 0, 1).applyQuaternion(this.rig.bodies[B.CHEST].quat);
      // Kick back along the aim and up (muzzle climb), applied at the hand.
      const imp = this.v3.copy(aim).multiplyScalar(-def.recoil).addScaledVector(this.v2.set(0, 1, 0), def.recoil * 0.35);
      this.rig.applyImpulseAtBody(handIdx, imp, handPt);
      w.shotsFired++;
      fired = true;
    }
    return fired;
  }

  private triggerLean(b: LeanBehavior, type: string, params: LeanMessage | undefined): boolean {
    const msg: LeanMessage = { ...(params ?? {}) };
    if (type.endsWith('Random')) msg.random = true;
    if (!msg.stop && !msg.random && !msg.dir && !msg.target) return false;
    b.trigger(msg);
    return true;
  }

  /**
   * Typed Behavior Message Bus, named after Euphoria's messages: `dms.send('shot', …)`,
   * `dms.send('leanTowardsObject', { target })`, `dms.send('setCharacterHealth', { health: 0.3 })`, etc.
   * Returns `false` when the message couldn't be applied (missing target, no weapon registered, …).
   */
  send(type: 'shot' | 'shotNewBullet', params: ShotMessage): boolean;
  send(type: 'grab', params?: GrabMessage, env?: ArticulatedEnvironment): boolean;
  send<K extends Exclude<DmsMessageType, 'shot' | 'shotNewBullet' | 'grab'>>(type: K, params?: DmsMessageMap[K]): boolean;
  send(type: DmsMessageType, params?: unknown, env?: ArticulatedEnvironment): boolean {
    const ok = this.handleMessage(type, params, env);
    this.events.push({ step: this.stepIndex, time: this.time, kind: 'message', what: type, reason: ok ? '' : 'ignored (could not apply)' });
    this.syncEvents(`message '${type}'`);
    return ok;
  }

  private handleMessage(type: DmsMessageType, params?: unknown, env?: ArticulatedEnvironment): boolean {
    const ctx = this.ctx;
    switch (type) {
      case 'stopAll':
        this.stopAll();
        return true;
      case 'shot': {
        const m = params as ShotMessage;
        if (m.damage && m.damage > 0 && m.bodyIndex >= 0 && m.bodyIndex < B.COUNT) {
          this.applyRegionDamage(conditionRegionForBody(m.bodyIndex), m.damage);
        }
        this.bShot.trigger(this.rig, m);
        return true;
      }
      case 'shotNewBullet': {
        const m = params as ShotMessage;
        if (m.damage && m.damage > 0 && m.bodyIndex >= 0 && m.bodyIndex < B.COUNT) {
          this.applyRegionDamage(conditionRegionForBody(m.bodyIndex), m.damage);
        }
        this.bShot.addBullet(this.rig, m);
        return true;
      }
      case 'grab':
        if (this.handsRestrained()) return false;
        return this.bGrab.trigger(this.rig, (params as GrabMessage) ?? {}, env ?? ctx.env);
      case 'electrocute':
      case 'writhe': {
        // Full-body status (a base): balance's upright assist or a get-up's lift would fight it.
        const b = type === 'electrocute' ? this.bElectrocute : this.bWrithe;
        this.takeOver(b);
        b.trigger(params as StatusMessage | undefined);
        return true;
      }
      case 'onFire':
        this.bOnFire.trigger(params as StatusMessage | undefined);
        return true;
      case 'catchFall':
        this.takeOver(this.bCatchFall);
        this.balance.state = 'fallen';
        this.balance.performance = 'failed';
        if (!this.bCatchFall.active) this.bCatchFall.onEnter();
        return true;
      case 'getUp':
        // An explicit request always gets a fresh set of attempts.
        this.getUpAttempts = 0;
        this.gaveUpGettingUp = false;
        this.takeOver(this.bGetUp);
        this.releaseAutoGrab();
        this.bGetUp.onEnter(ctx);
        return true;
      case 'balance':
        this.reset(this.balance.config.desiredYaw);
        return true;

      // ---- leaning
      case 'leanInDirection':
      case 'leanToPosition':
      case 'leanTowardsObject':
      case 'leanRandom':
        return this.triggerLean(this.bLean, type, params as LeanMessage | undefined);
      case 'hipsLeanInDirection':
      case 'hipsLeanToPosition':
      case 'hipsLeanTowardsObject':
      case 'hipsLeanRandom':
        return this.triggerLean(this.bHipsLean, type, params as LeanMessage | undefined);
      case 'forceLeanInDirection':
      case 'forceLeanToPosition':
      case 'forceLeanTowardsObject':
      case 'forceLeanRandom':
        return this.triggerLean(this.bForceLean, type, params as LeanMessage | undefined);
      case 'stopLean':
        for (const b of [this.bLean, this.bHipsLean, this.bForceLean]) if (b.active) b.onExit();
        return true;

      // ---- looking & aiming
      case 'threat': {
        const m = params as ThreatMessage | undefined;
        if (!m) return false;
        return this.bAnticipate.trigger(m);
      }
      case 'headLook': {
        const m = params as HeadLookMessage | undefined;
        if (!m || (!m.target && !m.stop)) return false;
        this.bHeadLook.trigger(m);
        return true;
      }
      case 'pointArm': {
        const m = params as PointArmMessage | undefined;
        if (!m) return false;
        this.bPointArm.trigger(m);
        return m.stop === true || this.bPointArm.active;
      }
      case 'pointGun': {
        const m = params as PointGunMessage | undefined;
        if (!m || (!m.target && !m.stop)) return false;
        return this.bPointGun.trigger(m);
      }
      case 'pointGunExtra':
        Object.assign(this.bPointGun.extra, params as Partial<PointGunExtraConfig>);
        return true;
      case 'registerWeapon': {
        const m = params as (WeaponDef & { id: string }) | undefined;
        if (!m?.id) return false;
        this.weapons.register(m.id, m);
        this.refreshAttachments();
        return true;
      }
      case 'setWeaponMode': {
        const m = params as { mode: WeaponMode; weaponId?: string } | undefined;
        if (!m) return false;
        const ok = this.weapons.setMode(m.mode, m.weaponId);
        this.refreshAttachments();
        return ok;
      }
      case 'fireWeapon':
        return this.fireWeapon((params as { hand?: WeaponHand } | undefined)?.hand);

      // ---- shot configuration
      case 'configureBullets':
        Object.assign(this.bShot.bullets, params as Partial<BulletConfig>);
        return true;
      case 'configureBulletsExtra':
        Object.assign(this.bShot.bulletsExtra, params as Partial<BulletExtraConfig>);
        return true;
      case 'shotConfigureArms':
        Object.assign(this.bShot.arms, params as Partial<ShotArmsConfig>);
        return true;
      case 'configureShotInjuredArm':
        Object.assign(this.bShot.injuredArm, params as Partial<InjuredArmConfig>);
        return true;
      case 'shotRelax': {
        const m = (params as ShotRelaxMessage | undefined) ?? {};
        this.relaxUpper = Math.max(0.05, m.relaxPeriodUpper ?? 2);
        this.relaxLower = Math.max(0.05, m.relaxPeriodLower ?? 1.2);
        this.relaxFinal = THREE.MathUtils.clamp(m.finalStrength ?? 0.04, 0, 1);
        this.relaxTime = 0;
        return true;
      }

      // ---- falls & surroundings
      case 'armsWindmillAdaptive':
        this.bWindmill.trigger(params as WindmillMessage | undefined);
        return true;
      case 'teeter':
        this.config.autoTeeter = (params as { enabled?: boolean } | undefined)?.enabled ?? true;
        if (!this.config.autoTeeter && this.bTeeter.active) this.bTeeter.onExit();
        return true;
      case 'fallOverWall': {
        const cfg = params as Partial<FallOverWallConfig> | undefined;
        if (cfg) Object.assign(this.bFallOverWall.config, cfg);
        if (this.bFallOverWall.active) return true;
        // `trigger` starts the behavior itself when it finds a wall; then the rest of the body hands over.
        if (!this.bFallOverWall.trigger(ctx)) return false;
        this.takeOver(this.bFallOverWall);
        return true;
      }
      case 'smartFall':
        this.takeOver(this.bSmartFall);
        this.balance.state = 'fallen';
        this.balance.performance = 'failed';
        if (!this.bSmartFall.active) this.bSmartFall.onEnter();
        return true;
      case 'bodyRollUp':
      case 'bodyRelax': {
        const b: DmsBehavior = type === 'bodyRollUp' ? this.bRollUp : this.bRelax;
        // Restart even if it was already running (a new duration / relaxation).
        if (b.active) b.onExit(ctx);
        this.takeOver(b);
        this.balance.state = 'fallen';
        this.balance.performance = 'failed';
        if (type === 'bodyRollUp') this.bRollUp.trigger(params as TimedMessage | undefined);
        else this.bRelax.trigger(params as RelaxMessage | undefined);
        return true;
      }
      case 'balancerCollisionsReaction': {
        const m = params as { enabled?: boolean; holdTime?: number } | undefined;
        this.config.autoCollisionReaction = m?.enabled ?? true;
        if (m?.holdTime !== undefined) this.bCollision.holdTime = Math.max(0.1, m.holdTime);
        return true;
      }

      // ---- character state
      case 'setCharacterHealth': {
        const h = (params as { health: number } | undefined)?.health;
        if (h === undefined || !Number.isFinite(h)) return false;
        this.health = THREE.MathUtils.clamp(h, 0, 1);
        this.balance.config.assist = this.baseAssist * (0.4 + 0.6 * this.health);
        // Too hurt to stay on their feet: collapse (and don't try to get up) rather than shuffle.
        if (this.health < this.tune.general.minStandHealth) {
          this.enterFall(`health ${this.health.toFixed(2)} < min stand health ${this.tune.general.minStandHealth}`);
        }
        return true;
      }
      case 'setFallingReaction': {
        const r = (params as { reaction: FallingReaction } | undefined)?.reaction;
        if (!r) return false;
        this.config.fallingReaction = r;
        return true;
      }
      case 'setCharacterUnderwater': {
        const m = params as { underwater: boolean; water?: ArticulatedWater } | undefined;
        if (!m) return false;
        if (m.water) this.water = m.water;
        this.underwaterMode = m.underwater;
        return true;
      }
      case 'buoyancy': {
        const m = params as ArticulatedWater | { enabled: false } | undefined;
        if (!m) return false;
        this.water = 'level' in m ? m : null;
        return true;
      }
      case 'carried': {
        const m = params as CarriedMessage | undefined;
        if (!m || (!m.pelvis && !m.stop)) return false;
        if (m.stop) {
          if (this.bCarried.active) this.bCarried.trigger(m);
          return true;
        }
        this.takeOver(this.bCarried);
        this.bCarried.trigger(m);
        this.bCarried.onEnter(ctx);
        return true;
      }
      case 'defineAttachedObject': {
        const m = params as { bodyIndex: number; mass: number; offset?: THREE.Vector3 } | { clear: true } | undefined;
        if (!m) return false;
        if ('clear' in m) this.attachments.length = 0;
        else if (m.mass > 0 && Number.isInteger(m.bodyIndex) && m.bodyIndex >= 0 && m.bodyIndex < B.COUNT) {
          this.attachments.push({ body: m.bodyIndex, mass: m.mass, offset: (m.offset ?? new THREE.Vector3()).clone() });
        } else return false;
        this.refreshAttachments();
        return true;
      }
      case 'configureConstraints':
        Object.assign(this.constraints, params as Partial<ConstraintsConfig>);
        return true;
      case 'playRecipe': {
        const m = params as PlayRecipeMessage | undefined;
        if (!m?.recipe) return false;
        this.lastRecipeProblems = this.bRecipe.trigger(this.rig, m);
        if (this.lastRecipeProblems.length) return false;
        this.note(this.bRecipe, `recipe "${m.recipe.name}"`);
        return true;
      }
      case 'stopRecipe':
        if (this.bRecipe.active) this.bRecipe.onExit();
        return true;
    }
    return false;
  }

  /**
   * Advance by `dt` seconds of frame time: run as many fixed `config.fixedStep` steps as have accumulated
   * (at most `maxStepsPerFrame`), or one step of `dt` when `fixedStep` is 0. Returns the steps run.
   */
  step(dt: number, envIn: ArticulatedEnvironment = {}): number {
    this.clock.fixedStep = this.config.fixedStep;
    this.clock.maxStepsPerFrame = this.config.maxStepsPerFrame;
    this.stepEnv = envIn;
    return this.clock.advance(dt, this.simulateStep);
  }

  /**
   * How far (0..1) the frame time has run past the last fixed step: pose with
   * `rig.poseHumanoidRig(bones, dms.interpolationAlpha)` (or `rig.getInterpolatedTransform`) for motion that
   * is smooth at any frame rate. `1` when `fixedStep` is 0.
   */
  get interpolationAlpha(): number {
    return this.config.fixedStep > 0 ? this.clock.alpha : 1;
  }

  /** One supervisor step: behavior arbitration, motor targets, then the XPBD rig. */
  private simulate(dt: number, envIn: ArticulatedEnvironment): void {
    const safeDt = THREE.MathUtils.clamp(dt, 1e-4, 0.04);
    this.time += safeDt;
    // Config the get-up reads (tunable at runtime). The rise's pull over the feet only helps together with
    // joint blending, which also smooths the get-up's own stage changes: measured over 96 knock-down / dropped
    // get-ups, failures went 15 → 7 with both, but 15 → 38 with the pull alone. So it follows `motorBlend`.
    this.bGetUp.assist = this.config.getUpAssist;
    this.bGetUp.centerEnabled = this.config.motorBlend > 0;
    const env = this.mergeEnv(envIn);
    // Update shared context in-place (zero allocation)
    (this.ctx as { env: ArticulatedEnvironment }).env = env;
    this.rig.computeSensors(this.sensors, env.heightAt);
    (this.ctx as { time: number }).time = this.time;
    this.ctx.claimedRegions = 0;
    if (this.relaxTime >= 0) this.relaxTime += safeDt;

    // 1. Check Expected Performance of active behaviors; deactivate succeeded/failed ones
    for (const b of this.all) {
      if (!b.active) continue;
      const perf = b.expectedPerformance(this.ctx);
      if (perf === 'failed') {
        const why = b.explain?.(this.ctx) || '';
        this.note(b, why ? `failed: ${why}` : 'failed');
        b.onExit(this.ctx);
        if (b === this.bGetUp) {
          // Couldn't stand: count the attempt, drop back to the floor, and retry or give up.
          this.getUpAttempts++;
          if (this.getUpAttempts >= Math.max(1, this.config.maxGetUpAttempts)) this.gaveUpGettingUp = true;
          this.enterFall(`get-up attempt ${this.getUpAttempts} failed${this.gaveUpGettingUp ? ', giving up' : ''}`);
        } else if (b === this.bBalance || b === this.bFallOverWall) {
          this.enterFall(`${b.name} failed${why ? `: ${why}` : ''}`);
        }
      } else if (perf === 'succeeded') {
        if (this.isFallReaction(b) && !this.canGetUp()) {
          // Lying still (gave up, dead, relaxed): keep the reaction as the base behavior rather than cycling it.
          continue;
        }
        const why = b.explain?.(this.ctx) || 'done';
        this.note(b, why);
        b.onExit(this.ctx);
        if (this.isFallReaction(b)) {
          this.takeOver(this.bGetUp, `${b.name} settled`);
          this.releaseAutoGrab();
          this.bGetUp.onEnter(this.ctx);
        } else if (b === this.bGetUp) {
          this.getUpAttempts = 0;
          if (this.config.useLearnedBalance) {
            this.balance.config.desiredYaw = this.pelvisYaw();
          }
          if (this.config.useLearnedGetUp) this.blend.reset();
          this.takeOver(this.bBalance, `stood up (${why})`);
          this.bBalance.onEnter(this.ctx);
        } else if (b === this.bFallOverWall || b === this.bCarried) {
          this.enterFall(b === this.bCarried ? 'carry ended' : `over the wall (${why})`);
        }
      }
    }

    // 2. Underwater: tread water while submerged, hand back once out of the water
    const sub = this.rig.submersion;
    if (this.underwaterMode && sub > 0.55 && !this.bUnderwater.active && !this.bCarried.active) {
      this.takeOver(this.bUnderwater, `submerged (${Math.round(sub * 100)}% under water)`);
      this.bUnderwater.onEnter(this.ctx);
    } else if (this.bUnderwater.active && (!this.underwaterMode || sub < 0.35)) {
      this.note(this.bUnderwater, this.underwaterMode ? 'out of the water' : 'underwater mode off');
      this.bUnderwater.onExit();
      // Out of the water already on its feet (waded out, water drained): carry on balancing. Otherwise the
      // base-behavior check below starts the falling reaction and the get-up from the floor.
      if (this.standingUpright()) {
        this.balance.reset(this.pelvisYaw());
        this.takeOver(this.bBalance, 'out of the water on its feet');
        this.bBalance.onEnter(this.ctx);
      }
    }

    // 3. Automatic reactions while balancing
    if (this.bBalance.active) {
      if (this.config.autoFallOverWall && !this.bFallOverWall.active && this.bFallOverWall.canHandle(this.ctx) > 0) {
        this.takeOver(this.bFallOverWall, 'driven into a waist-high wall');
        this.bFallOverWall.onEnter(this.ctx);
      } else {
        if (this.config.autoTeeter && !this.bTeeter.active && this.bTeeter.canHandle(this.ctx) > 0) {
          this.note(this.bTeeter, 'capture point heading for a ledge');
          this.bTeeter.onEnter();
        }
        if (this.config.autoCollisionReaction && !this.bCollision.active && this.bCollision.canHandle(this.ctx) > 0) {
          this.note(this.bCollision, 'bumped into something');
          this.bCollision.onEnter();
        }
      }
    }
    // Opportunistic auto-grab when falling near a 3D box/ledge
    // (Not with cuffed / tied hands.)
    if (
      this.config.autoGrab && this.fallReactionActive() && !this.bGrab.active && !this.handsRestrained() &&
      this.bGrab.canHandle(this.ctx) > 0
    ) {
      this.note(this.bGrab, 'falling near a ledge (autoGrab)');
      this.bGrab.beginAuto(this.ctx);
    }

    // 4. Ensure at least one base locomotion/fall behavior is running
    if (!this.hasBase()) {
      // (A get-up starts from the falling reaction once it settles, not from here.)
      if (this.health >= this.tune.general.minStandHealth && this.relaxTime < 0 && this.bBalance.canHandle(this.ctx) > 0) {
        this.note(this.bBalance, 'nothing else running and high enough to stand');
        this.bBalance.onEnter(this.ctx);
      } else {
        this.enterFall(
          this.health < this.tune.general.minStandHealth ? 'too hurt to stand'
            : this.relaxTime >= 0 ? 'relaxing (shotRelax)' : 'nothing else running and too low to stand',
        );
      }
    }
    // Balance can also have stopped through its own performance check above.
    this.endOrphanModifiers();
    this.syncEvents('supervisor');

    // 5. Fresh motor frames: every behavior that wants a world-space target (balance's swing hip / ankle)
    //    sets it each step, so nothing inherits a stale `worldSpace = true` from a behavior that stopped.
    const motors = this.rig.motors;
    for (let i = 0; i < motors.length; i++) {
      motors[i].worldSpace = false;
      motors[i].driveParentWorld = false;
    }

    // 6. Balance pre-pass: modifiers issue this frame's `addLean` / `addHipsOffset` / `addCrouch` / `blockStepsToward`
    //    (and pointGun settles which arms it claims) before balance steps, so they act this frame, not the next.
    if (!this.condition.pristine) {
      this.balance.setLegDamage(1 - this.condition.healthOf('leftLeg'), 1 - this.condition.healthOf('rightLeg'));
    } else {
      this.balance.setLegDamage(0, 0);
    }
    for (const b of this.balanceModifiers) {
      if (!b.active) continue;
      const idx = this.indexOf.get(b as unknown as DmsBehavior);
      if (idx !== undefined && this.isPaused(idx)) continue;
      b.prepare(this.ctx, safeDt);
    }

    // 7. Execute active behaviors from lowest to highest priority so higher-priority behaviors overwrite
    //    the joints they drive (e.g. `balance` drives legs + `shot` overlays upper body + `grab` overlays arms).
    //    Each behavior sees, in `claimedRegions`, the regions owned by active higher-priority behaviors.
    let claims = 0;
    for (let i = 0; i < this.all.length; i++) {
      this.higherClaims[i] = claims;
      if (this.all[i].active) claims |= this.all[i].mask;
    }
    for (let i = this.all.length - 1; i >= 0; i--) {
      const b = this.all[i];
      if (!b.active) continue;
      // `pausedBy` (e.g. head-look would turn the head against the get-up's whole-body drive).
      if (this.isPaused(i)) continue;
      this.ctx.claimedRegions = this.higherClaims[i];
      this.blend.capture();
      b.step(this.ctx, safeDt);
      this.blend.claimChanged(i);
    }
    this.ctx.claimedRegions = 0;

    // 8. Whole-body modifiers: restraints, then joint hand-over blending, then health / shotRelax tone
    this.blend.capture();
    this.applyConstraints();
    this.blend.claimChanged(this.all.length);
    if (this.config.motorBlend > 0) this.blend.apply(safeDt, this.blendTime);
    this.applyToneScale(safeDt);

    // 9. Advance XPBD rigid-body physics
    this.rig.step(safeDt, env);
    // Anything a behavior ended itself during its step, and balance state changes.
    this.syncEvents('ended itself');
    this.stepIndex++;
    for (const l of this.stepListeners) l(this);
  }

  /**
   * Seconds for joint ownership to pass from owner `from` to owner `to` (ids from the motor blender): the
   * shorter of the new owner's `blendIn` and the old owner's `blendOut`, so a reflex that must read as
   * instant (a taser hit) is never slowed by what it replaces. Scaled by `motorBlend`.
   */
  private handOverTime(from: number, to: number): number {
    if (from === NO_OWNER || to === NO_OWNER) return 0;
    const n = this.all.length;
    const blendOut = from < n ? this.blendTimes[this.all[from].name].out : this.constraintBlend.time;
    const blendIn = to < n ? this.blendTimes[this.all[to].name].in : this.constraintBlend.time;
    return Math.min(blendIn, blendOut) * this.config.motorBlend;
  }

  /** The caller's env, plus this supervisor's water (from `buoyancy` / `setCharacterUnderwater`) if it has none. */
  private mergeEnv(env: ArticulatedEnvironment): ArticulatedEnvironment {
    if (!this.water || env.water) return env;
    const m = this.mergedEnv;
    m.heightAt = env.heightAt;
    m.boxes = env.boxes;
    m.cylinders = env.cylinders;
    m.gravity = env.gravity;
    m.groundFriction = env.groundFriction;
    m.water = this.water;
    return m;
  }

  /** Scale every motor's strength for health and the `shotRelax` envelope (after behaviors set them). */
  private applyToneScale(dt: number): void {
    const healthScale = this.health <= 0 ? 0.03 : 0.3 + 0.7 * this.health;
    let upper = healthScale;
    let lower = healthScale;
    if (this.relaxTime >= 0) {
      const f = this.relaxFinal;
      upper *= THREE.MathUtils.lerp(1, f, Math.min(1, this.relaxTime / this.relaxUpper));
      lower *= THREE.MathUtils.lerp(1, f, Math.min(1, this.relaxTime / this.relaxLower));
    }
    // R5: persistent damage / fatigue. Fatigue reads the load of the previous rig step.
    const cond = this.condition;
    cond.step(this.rig, dt);
    const motors = this.rig.motors;
    if (upper === 1 && lower === 1 && cond.pristine) return;
    for (let i = 0; i < motors.length; i++) {
      motors[i].strength *= (IS_UPPER_JOINT[i] ? upper : lower) * cond.torqueScaleForJoint(i);
    }
  }

  /** Release a restraint pin, but only if this supervisor set it (other code may use the slot). */
  private releaseRestraintPin(slot: number): void {
    if (this.restraintPins & (1 << slot)) {
      this.rig.clearPin(slot);
      this.restraintPins &= ~(1 << slot);
    }
  }

  private setRestraintPin(slot: number, body: number, anchor: THREE.Vector3, target: THREE.Vector3): void {
    this.rig.setPin(slot, body, anchor, target, 2500, 0.0008, false);
    this.restraintPins |= 1 << slot;
  }

  /** Apply `configureConstraints` through the restraint pins (re-targeted every frame). */
  private applyConstraints(): void {
    const c = this.constraints;
    const rig = this.rig;
    this.restrained = false;
    const handAnchor = this.v3.set(0, 0, 0);
    if (c.handsToPoint) {
      const p = resolveDmsTarget(c.handsToPoint, this.v2);
      this.setRestraintPin(PIN_HAND_L, B.HAND_L, handAnchor, p);
      this.setRestraintPin(PIN_HAND_R, B.HAND_R, handAnchor, p);
      this.restrained = true;
    } else if (c.handCuffs) {
      this.restrained = this.tiePair(B.HAND_L, B.HAND_R, handAnchor, PIN_HAND_L, PIN_HAND_R, c.slack) || this.restrained;
    } else {
      this.releaseRestraintPin(PIN_HAND_L);
      this.releaseRestraintPin(PIN_HAND_R);
    }
    if (c.legCuffs) {
      this.restrained = this.tiePair(B.FOOT_L, B.FOOT_R, this.v3.set(0, 0, 0), PIN_ANKLE_L, PIN_ANKLE_R, c.slack * 2) || this.restrained;
    } else {
      this.releaseRestraintPin(PIN_ANKLE_L);
      this.releaseRestraintPin(PIN_ANKLE_R);
    }
    // Hands cuffed behind the back: pose the arms back (unless something more important owns them: a grab,
    // being carried, a full-body status reaction, a shot reaction or going limp).
    let armsTaken = false;
    for (const b of this.restraintOverriders) armsTaken ||= b.active;
    if (c.handCuffs && c.handCuffsBehindBack && !c.handsToPoint && !armsTaken) {
      for (let side = 0; side < 2; side++) {
        const sign = side === 0 ? 1 : -1;
        const sh = rig.motors[side === 0 ? J.SHOULDER_L : J.SHOULDER_R];
        sh.worldSpace = false;
        sh.driveParentWorld = false;
        sh.targetQuat.setFromEuler(this.euler.set(0.55, 0, -0.25 * sign, 'YXZ'));
        sh.strength = 0.6;
        const el = rig.motors[side === 0 ? J.ELBOW_L : J.ELBOW_R];
        el.worldSpace = false;
        el.targetQuat.setFromEuler(this.euler.set(-1.0, 0, 0, 'YXZ'));
        el.strength = 0.5;
      }
    }
  }

  /** Pull two bodies' anchors together once they are more than `slack` apart. Returns true if pulling. */
  private tiePair(a: number, b: number, anchor: THREE.Vector3, slotA: number, slotB: number, slack: number): boolean {
    const rig = this.rig;
    const ba = rig.bodies[a];
    const bb = rig.bodies[b];
    const pa = this.v1.copy(anchor).applyQuaternion(ba.quat).add(ba.pos);
    const pb = this.v2.copy(anchor).applyQuaternion(bb.quat).add(bb.pos);
    const d = pa.distanceTo(pb);
    if (d <= slack) {
      this.releaseRestraintPin(slotA);
      this.releaseRestraintPin(slotB);
      return false;
    }
    // Each end is pulled toward the point `slack / 2` from the midpoint on its own side.
    const mx = (pa.x + pb.x) / 2;
    const my = (pa.y + pb.y) / 2;
    const mz = (pa.z + pb.z) / 2;
    const ux = (pa.x - pb.x) / d;
    const uy = (pa.y - pb.y) / d;
    const uz = (pa.z - pb.z) / d;
    const h = slack / 2;
    pa.set(mx + ux * h, my + uy * h, mz + uz * h);
    pb.set(mx - ux * h, my - uy * h, mz - uz * h);
    this.setRestraintPin(slotA, a, anchor, pa);
    this.setRestraintPin(slotB, b, anchor, pb);
    return true;
  }

  getTelemetry(): DmsTelemetry {
    const activeBehaviors: DmsBehaviorName[] = [];
    for (const b of this.all) if (b.active) activeBehaviors.push(b.name);
    const bt = this.balance.getTelemetry();
    const relax = this.relaxTime < 0 ? 0 : Math.min(1, this.relaxTime / Math.max(this.relaxUpper, this.relaxLower));
    return {
      activeBehaviors,
      balanceState: bt.state,
      stepCount: bt.stepCount,
      icpOffset: bt.icpOffset,
      // Only the grab behavior's own hand pins (other code may use slots 0/1 when grab isn't running).
      grabbing: this.bGrab.active && (this.rig.pins[0].active || this.rig.pins[1].active),
      leftPinForce: this.rig.pins[0].lastForce,
      rightPinForce: this.rig.pins[1].lastForce,
      getUpStage: this.bGetUp.active ? this.bGetUp.stage : 'none',
      getUpAttempts: this.getUpAttempts,
      gaveUpGettingUp: this.gaveUpGettingUp,
      health: this.health,
      weaponMode: this.weapons.mode,
      aiming: this.bPointGun.active && this.bPointGun.onTarget,
      shotsFired: this.weapons.shotsFired,
      submersion: this.rig.submersion,
      underwater: this.underwaterMode,
      relax,
      restrained: this.restrained,
      blendingJoints: this.blend.activeCount(),
      learnedBalance: this.config.useLearnedBalance,
      learnedGetUp: this.config.useLearnedGetUp,
    };
  }
}
