/**
 * SIMBICON + Capture-Point 3D Balance & Stumble Controller (`src/physics/balanceController.ts`):
 *
 * Phase 1 of Dynamic Motion Synthesis (DMS) on `ArticulatedHumanoid` (XPBD 15-body rig):
 *  - Quiet standing balance via ankle + stance-hip COM sway feedback (inverted-pendulum).
 *  - Automatic 3D protective stepping & stumbling (4-state SIMBICON gait FSM:
 *    `liftLeft → plantLeft → liftRight → plantRight`) triggered whenever the Instantaneous
 *    Capture Point (ICP) leaves the support polygon.
 *  - World-frame torso stabilization via internal stance-hip reaction (`driveParentWorld`,
 *    SIMBICON §3.2: tau_stance = -tau_torso) and decoupled world-frame swing-hip placement
 *    with continuous COM (d, v) feedback (SIMBICON §3.3: theta_d = theta_d0 + c_d*d + c_v*v).
 *  - Passive lower-leg swing (EP 1 392 556 B1) with soft knee extension & arm counter-momentum
 *    windmilling (Liu & Popović 2002).
 *  - Faloutsos-style Expected Performance monitoring (`'ok' | 'succeeded' | 'failed'`) with
 *    clean transition into `'fallen'` when balance is unrecoverable.
 *
 * Root assist: besides joint motors, the controller applies external "hand of god" forces to the
 * pelvis while a foot is grounded (an uprighting torque, anti-sag height support and a horizontal
 * COM restoring/braking force). These are not produced by the feet and do not respect friction.
 * `BalanceConfig.assist` scales all of them: `1` (default) is the tuned game feel, `0` leaves
 * balance to the joint motors alone (more honest physics, much easier to knock over).
 */
import * as THREE from 'three';
import {
  ARTICULATED_BODY,
  ARTICULATED_JOINT,
  type ArticulatedHumanoid,
  type ArticulatedSensors,
} from './articulatedBody';

export type BalanceState = 'standing' | 'stepping' | 'stumbling' | 'fallen';
export type ControllerPerformance = 'ok' | 'succeeded' | 'failed';

export interface BalanceConfig {
  /**
   * Desired facing yaw (radians, 0 = +Z). Default `0`. Setting a new value (or `reset(yaw)`) turns the
   * controller's facing to it. While standing quietly on both feet the facing then follows the
   * planted feet instead of twisting the pelvis against them (see `facingYaw`).
   */
  desiredYaw: number;
  /** Desired torso forward lean (radians, + = lean forward). Default `0.03`. */
  leanPitch: number;
  /** Desired torso lateral lean (radians, + = lean right). Default `0`. */
  leanRoll: number;
  /**
   * Capture-point offset from support center (m) that triggers a protective step. Default `0.15` (was 0.13 before
   * 7.14: at 0.13, slow drift after a get-up started steps that escalated into stumbles and re-falls).
   */
  stepTriggerDist: number;
  /** Capture-point offset (m) below which a stepping character settles back to `'standing'`. Default `0.12` (was 0.09). */
  recoverDist: number;
  /** SIMBICON sagittal COM position feedback gain `c_d` (rad/m). Default `0.68`. */
  cdSagittal: number;
  /** SIMBICON sagittal COM velocity feedback gain `c_v` (rad/(m/s)). Default `0.30`. */
  cvSagittal: number;
  /** SIMBICON coronal (lateral) COM position feedback gain `c_d` (rad/m). Default `0.54`. */
  cdCoronal: number;
  /** SIMBICON coronal (lateral) COM velocity feedback gain `c_v` (rad/(m/s)). Default `0.25`. */
  cvCoronal: number;
  /** Swing-leg lift dwell duration (s) before extending to plant. Default `0.13`. */
  liftDuration: number;
  /** Max plant dwell duration (s) before forcing step switch if foot hasn't hit. Default `0.28`. */
  maxPlantDuration: number;
  /** Pelvis height (m) below which balance declares failure (`'fallen'`). Default `0.48`. */
  fallPelvisHeight: number;
  /** Minimum torso upright dot (`torsoUp.y`) before declaring failure (`'fallen'`). Default `0.35`. */
  fallUprightDot: number;
  /** Max consecutive stumble steps before yielding to `'fallen'` if speed isn't dropping. Default `8`. */
  maxStumbleSteps: number;
  /** Enable arm counter-momentum windmilling during stumbles. Default `true`. */
  armWindmill: boolean;
  /**
   * Scale [0..1] on the external pelvis forces (uprighting torque, height support, horizontal
   * COM restoring/braking). `1` = tuned game feel, `0` = joint motors only. Default `1`.
   */
  assist: number;
  /**
   * Seconds of continuous stepping/stumbling without settling after which balance gives up and falls
   * (rather than shuffling indefinitely, e.g. when too weak to recover). Default `6`.
   */
  maxUnsettledTime: number;
  /**
   * Pelvis uprighting assist torque cap (N·m). The orientation gains were re-tuned against it by running every
   * DMS preset for 25–35 s at several facings until all of them settle standing. Default `520`.
   */
  assistMaxTorque: number;
  /** Seconds of quiet double support (capture point inside the trigger) after which stepping counts as standing. Default `0.3`. */
  quietSettleTime: number;
  /** Largest hips shift (m) `addHipsOffset` allows. Default `0.12`. */
  hipsOffsetMax: number;
  /** Seconds the COM must stay captured over planted feet before a stepping character counts as standing. Default `0.12`. */
  recoverHoldTime: number;
  /**
   * Anticipatory Postural Adjustment (APA) weight-shift unloading time (s) before lifting the swing foot on a
   * protective step. Real humans shift weight onto the stance leg (~0.15–0.25 s) before swing-foot liftoff;
   * shortened automatically for high-speed emergency shoves. `0` disables APA. Default `0.21`.
   */
  apaDuration: number;
}

export const DEFAULT_BALANCE_CONFIG: BalanceConfig = {
  desiredYaw: 0,
  leanPitch: 0.03,
  leanRoll: 0,
  stepTriggerDist: 0.15,
  recoverDist: 0.12,
  cdSagittal: 0.68,
  cvSagittal: 0.30,
  cdCoronal: 0.54,
  cvCoronal: 0.25,
  liftDuration: 0.13,
  maxPlantDuration: 0.28,
  fallPelvisHeight: 0.48,
  fallUprightDot: 0.35,
  maxStumbleSteps: 8,
  armWindmill: true,
  assist: 1,
  maxUnsettledTime: 6,
  assistMaxTorque: 520,
  quietSettleTime: 0.3,
  hipsOffsetMax: 0.12,
  recoverHoldTime: 0.12,
  apaDuration: 0.21,
};

export interface BalanceTelemetry {
  state: BalanceState;
  performance: ControllerPerformance;
  /** Current SIMBICON phase (`-1` when standing/fallen, `0..3` when stepping/stumbling). */
  gaitPhase: number;
  /** Total protective steps taken since last reset/standing. */
  stepCount: number;
  /** Horizontal distance from support center to Instantaneous Capture Point (m). */
  icpOffset: number;
  /** Current torso upright dot product (`[−1..1]`, 1 = perfectly upright). */
  uprightDot: number;
  /** Current pelvis height above ground (m). */
  pelvisHeight: number;
}

const B = ARTICULATED_BODY;
const J = ARTICULATED_JOINT;

// Joint index groups hoisted to module scope so per-frame motor loops allocate nothing.
const SPINE_CHEST = [J.SPINE, J.CHEST] as const;
const NECK_HEAD = [J.NECK, J.HEAD] as const;
const ELBOWS = [J.ELBOW_L, J.ELBOW_R] as const;
const HIPS = [J.HIP_L, J.HIP_R] as const;
const KNEES = [J.KNEE_L, J.KNEE_R] as const;
const ANKLES = [J.ANKLE_L, J.ANKLE_R] as const;
const FEET = [B.FOOT_L, B.FOOT_R] as const;

// (The assist torque cap, quiet-settle and recover-hold times and hips-offset limit are `BalanceConfig` fields:
// `assistMaxTorque`, `quietSettleTime`, `recoverHoldTime`, `hipsOffsetMax`.)
/** Seconds after settling during which a step needs a 1.6× larger capture-point offset to trigger. */
const STANDING_SETTLE_TIME = 0.35;
/**
 * Seconds a newly commanded `desiredYaw` is held before quiet standing may ease the facing back toward the
 * planted feet (released early once the feet point within `COMMAND_YAW_ALIGNED` of it, or by a step).
 */
const COMMAND_YAW_HOLD = 1.5;
/** Feet heading error (rad) at which a commanded yaw counts as reached. */
const COMMAND_YAW_ALIGNED = 0.15;

/**
 * Sensorimotor delay and noise (realism plan Phase 1). People act on what their senses reported a moment ago:
 * a push and the response to it never start on the same frame. `0` everywhere restores the old instant, exact
 * sensing (pre-7.15 behaviour).
 */
export interface BalanceSenseConfig {
  /** Delay (s) of the state the protective-step decision reads (human step initiation ≈ 0.2–0.3 s incl. lift). */
  stepDelay: number;
  /** Delay (s) of the state corrective balance (stepping decisions, foot placement, standing correction) reads. */
  voluntaryDelay: number;
  /** Sensory noise: standard deviation (m) added to the sensed COM; COM velocity gets 4× it per second. */
  noise: number;
  /**
   * Postural sway (m, RMS): the standing COM target wanders by a seeded, slowly varying random offset, like the
   * motor noise that keeps a person swaying a few millimetres even when "standing still". `0` = perfectly still.
   */
  sway: number;
  /** Correlation time (s) of the postural sway (human COM sway is dominated by ≈ 0.1–0.5 Hz). */
  swayTime: number;
}

export const DEFAULT_BALANCE_SENSE: BalanceSenseConfig = {
  // Tuned with dms:batch + --realism (seeds 1, 1001, 2001): step onset 0.05 → 0.21 s. Correction delays past
  // ~0.05 s cost too many shoves while the pelvis assist and SIMBICON foot placement need fresh state (Phase 3).
  stepDelay: 0.15,
  voluntaryDelay: 0.05,
  noise: 0.001,
  sway: 0.003,
  swayTime: 2,
};

interface IcpMeasure {
  fwd: number;
  left: number;
  offset: number;
  speed: number;
  relX: number;
  relZ: number;
}

/** Longest delay the history holds (s); longer settings are clamped. */
export const BALANCE_SENSE_MAX_DELAY = 0.5;
const SENSE_SLOTS = 128; // holds >0.5 s at up to 240 Hz

/**
 * Ring buffer of sensed whole-body state (COM, COM velocity, capture point, support centre, pelvis height), read
 * back delayed and with seeded noise. Foot contacts are never delayed (touch is fast). Zero allocations per frame.
 */
class SensorHistory {
  private readonly com = new Float64Array(SENSE_SLOTS * 3);
  private readonly vel = new Float64Array(SENSE_SLOTS * 3);
  private readonly cp = new Float64Array(SENSE_SLOTS * 3);
  private readonly support = new Float64Array(SENSE_SLOTS * 3);
  private readonly pelvisH = new Float64Array(SENSE_SLOTS);
  private head = -1;
  private count = 0;
  private rng = 0;

  reset(): void {
    this.head = -1;
    this.count = 0;
    this.rng = 0x9e3779b9;
  }

  constructor() {
    this.reset();
  }

  push(s: ArticulatedSensors): void {
    this.head = (this.head + 1) % SENSE_SLOTS;
    if (this.count < SENSE_SLOTS) this.count++;
    const i = this.head * 3;
    this.com[i] = s.com.x; this.com[i + 1] = s.com.y; this.com[i + 2] = s.com.z;
    this.vel[i] = s.comVel.x; this.vel[i + 1] = s.comVel.y; this.vel[i + 2] = s.comVel.z;
    this.cp[i] = s.capturePoint.x; this.cp[i + 1] = s.capturePoint.y; this.cp[i + 2] = s.capturePoint.z;
    this.support[i] = s.supportCenter.x; this.support[i + 1] = s.supportCenter.y; this.support[i + 2] = s.supportCenter.z;
    this.pelvisH[this.head] = s.pelvisHeight;
  }

  /** Standard normal sample (seeded mulberry32 + Box-Muller). */
  private gauss(): number {
    const u = Math.max(1e-12, this.uniform());
    const v = this.uniform();
    return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
  }

  private uniform(): number {
    this.rng = (this.rng + 0x6d2b79f5) >>> 0;
    let t = this.rng;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }

  /**
   * Write the state from `frames` updates ago (clamped to what is recorded) into `out`, plus noise of standard
   * deviation `noise` (m) on the COM and `4 * noise` (m/s) on its velocity, carried into the capture point.
   * Contacts and the rest of `out` are left as they are (the caller copies the current frame in first).
   */
  read(frames: number, noise: number, gravityAbs: number, out: ArticulatedSensors): void {
    const back = Math.min(Math.max(0, frames), this.count - 1);
    const i = ((this.head - back + SENSE_SLOTS) % SENSE_SLOTS) * 3;
    out.com.set(this.com[i], this.com[i + 1], this.com[i + 2]);
    out.comVel.set(this.vel[i], this.vel[i + 1], this.vel[i + 2]);
    out.capturePoint.set(this.cp[i], this.cp[i + 1], this.cp[i + 2]);
    out.supportCenter.set(this.support[i], this.support[i + 1], this.support[i + 2]);
    out.pelvisHeight = this.pelvisH[i / 3];
    if (noise > 0) {
      const dx = this.gauss() * noise;
      const dz = this.gauss() * noise;
      const dvx = this.gauss() * noise * 4;
      const dvz = this.gauss() * noise * 4;
      // Capture point = com + vel·√(h/g); move it with the noisy COM and velocity.
      const k = Math.sqrt(Math.max(0.1, out.com.y - out.supportCenter.y) / Math.max(1, gravityAbs));
      out.com.x += dx;
      out.com.z += dz;
      out.comVel.x += dvx;
      out.comVel.z += dvz;
      out.capturePoint.x += dx + dvx * k;
      out.capturePoint.z += dz + dvz * k;
    }
  }
}

/**
 * Stateful 3D SIMBICON + Capture-Point balance & stumble controller operating on an
 * `ArticulatedHumanoid` XPBD rig. Zero per-frame heap allocations.
 */
export class BalanceController {
  readonly config: BalanceConfig;
  /** Sensorimotor delay and noise (tunables `sense.*`). */
  readonly sense: BalanceSenseConfig;
  /** Why the state last changed (for the DMS event log), e.g. `capture point 0.18 m > step trigger 0.13 m`. */
  lastReason = 'reset';
  /** Incremented whenever {@link lastReason} is set, so a reader can tell a new reason from a stale one. */
  reasonStamp = 0;

  state: BalanceState = 'standing';
  performance: ControllerPerformance = 'ok';

  /** 0 = lift L (stance R), 1 = plant L (stance R), 2 = lift R (stance L), 3 = plant R (stance L). */
  private gaitPhase = -1;
  private phaseTime = 0;
  private stepCount = 0;
  private stableTime = 0;
  /** Seconds since balance last stood quietly (for `maxUnsettledTime`). */
  private unsettledTime = 0;
  /** Seconds stepping has been quiet on both feet (see `config.quietSettleTime`). */
  private quietTime = 0;
  /** Seconds since entering `'standing'` (step-trigger hysteresis). */
  private standingTime = 0;
  private lastIcpOffset = 0;
  private lastUprightDot = 1;
  private lastPelvisHeight = 0.92;
  /** Seconds the swing foot has been down in the current plant phase. */
  private plantContactTime = 0;

  /** Capture-point distance from the support centre (m) at the last update. */
  get icpOffset(): number {
    return this.lastIcpOffset;
  }

  /** Torso uprightness (chest up · world up) at the last update. */
  get uprightDot(): number {
    return this.lastUprightDot;
  }

  /** Keep balance telemetry fresh when an external controller (e.g. learned balance) bypasses `update()`. */
  syncExternalTelemetry(icpOffset: number, uprightDot: number, pelvisHeight: number): void {
    this.lastIcpOffset = Number.isFinite(icpOffset) ? icpOffset : Number.NaN;
    this.lastUprightDot = Number.isFinite(uprightDot) ? uprightDot : Number.NaN;
    this.lastPelvisHeight = Number.isFinite(pelvisHeight) ? pelvisHeight : Number.NaN;
  }
  /**
   * Facing the controller actually balances toward. Starts at `config.desiredYaw`; while standing on
   * both feet it eases toward the feet's heading. Without this, a protective step that lands the feet
   * a little turned left the pelvis assist permanently twisting against the planted legs: the twist
   * kept the feet scraping, so a "standing" character slid across the floor and buzzed at 60 Hz.
   */
  private facingYaw = 0;
  /** `config.desiredYaw` as last seen, to detect a new command from the game. */
  private lastCommandedYaw = 0;
  /** Seconds left during which a new yaw command is not overridden by the planted feet's heading. */
  private commandYawHold = 0;
  private readonly vFoot = new THREE.Vector3();
  private hipsX = 0;
  private hipsZ = 0;
  private blockX = 0;
  private blockZ = 0;
  private extraPitch = 0;
  private extraRoll = 0;
  private crouch = 0;
  /** Per-leg injury [0..1] fed from R5 `DmsCondition` (0 = healthy); biases stepping to the healthy leg. */
  private leftLegDamage = 0;
  private rightLegDamage = 0;
  /** Biomechanical APA (Anticipatory Postural Adjustment) weight-shift unloading state before swing-foot lift. */
  private apaActive = false;
  private apaTimer = 0;
  private apaLiftLeft = true;
  private apaProgress = 0;
  /** Postural sway offset of the standing COM target (world x / z, m) and its random stream. */
  private swayX = 0;
  private swayZ = 0;
  private swayRng = 0x2545f491;
  private reqHipsX = 0;
  private reqHipsZ = 0;
  private reqBlockX = 0;
  private reqBlockZ = 0;
  private reqLeanPitch = 0;
  private reqLeanRoll = 0;
  private reqCrouch = 0;

  // Scratch objects (zero GC)
  private readonly euler = new THREE.Euler(0, 0, 0, 'YXZ');
  private readonly qYaw = new THREE.Quaternion();
  private readonly qTmp = new THREE.Quaternion();
  private readonly vFwd = new THREE.Vector3();
  private readonly vLeft = new THREE.Vector3();
  private readonly vUp = new THREE.Vector3();
  private readonly vRel = new THREE.Vector3();
  private readonly sensors: ArticulatedSensors;
  private readonly history = new SensorHistory();
  /** Delayed, noisy views of {@link sensors}: what the step decision and the corrective control perceive. */
  private readonly stepView: ArticulatedSensors;
  private readonly voluntaryView: ArticulatedSensors;
  /** Dt of the last update, to turn delays into frames. */
  private lastDt = 1 / 60;

  constructor(rig: ArticulatedHumanoid, config?: Partial<BalanceConfig>, sense?: Partial<BalanceSenseConfig>) {
    this.config = { ...DEFAULT_BALANCE_CONFIG, ...config };
    this.sense = { ...DEFAULT_BALANCE_SENSE, ...sense };
    this.facingYaw = this.lastCommandedYaw = this.config.desiredYaw;
    this.sensors = rig.computeSensors();
    this.stepView = rig.computeSensors();
    this.voluntaryView = rig.computeSensors();
  }

  /** `delay` seconds as a number of updates. */
  private delayFrames(delay: number): number {
    return Math.round(THREE.MathUtils.clamp(delay, 0, BALANCE_SENSE_MAX_DELAY) / this.lastDt);
  }

  /**
   * The sensed state as perceived `delay` seconds late with noise: `s` itself when both are off, otherwise `out`
   * filled from the history.
   */
  private perceive(s: ArticulatedSensors, delay: number, noise: number, gravityAbs: number, out: ArticulatedSensors): ArticulatedSensors {
    if (delay <= 0 && noise <= 0) return s;
    out.angularMomentum.copy(s.angularMomentum);
    out.leftFootContact = s.leftFootContact;
    out.rightFootContact = s.rightFootContact;
    out.totalMass = s.totalMass;
    this.history.read(this.delayFrames(delay), noise, gravityAbs, out);
    return out;
  }

  /** Discard any queued per-frame modifier requests (`addLean`, `addHipsOffset`, `addCrouch`, `blockStepsToward`). */
  clearRequests(): void {
    this.hipsX = this.hipsZ = this.blockX = this.blockZ = this.extraPitch = this.extraRoll = this.crouch = 0;
    this.reqHipsX = this.reqHipsZ = this.reqBlockX = this.reqBlockZ = this.reqLeanPitch = this.reqLeanRoll = this.reqCrouch = 0;
  }

  /** Reset controller state to quiet `'standing'` balance. */
  reset(desiredYaw?: number): void {
    if (desiredYaw !== undefined) this.config.desiredYaw = desiredYaw;
    this.facingYaw = this.lastCommandedYaw = this.config.desiredYaw;
    if (this.state !== 'standing') this.because('reset');
    this.state = 'standing';
    this.performance = 'ok';
    this.gaitPhase = -1;
    this.phaseTime = 0;
    this.stepCount = 0;
    this.stableTime = 0;
    this.standingTime = 0;
    this.unsettledTime = 0;
    this.quietTime = 0;
    this.commandYawHold = 0;
    // Drop modifiers in effect and requests queued since the last update (they belong to the old pose).
    this.hipsX = this.hipsZ = this.blockX = this.blockZ = this.extraPitch = this.extraRoll = this.crouch = 0;
    this.reqHipsX = this.reqHipsZ = this.reqBlockX = this.reqBlockZ = this.reqLeanPitch = this.reqLeanRoll = this.reqCrouch = 0;
    this.leftLegDamage = this.rightLegDamage = 0;
    this.apaActive = false;
    this.apaTimer = 0;
    this.apaProgress = 0;
    this.lastIcpOffset = 0;
    this.lastUprightDot = 1;
    this.lastPelvisHeight = 0.92;
    this.plantContactTime = 0;
    this.swayX = this.swayZ = 0;
    this.history.reset();
  }

  /** Reseed the postural-sway stream (batch probes pass the run seed so runs differ but replay identically). */
  seedSway(seed: number): void {
    this.swayRng = (Math.imul(seed | 0, 2654435761) ^ 0x2545f491) >>> 0;
    this.swayX = this.swayZ = 0;
  }

  private swayGauss(): number {
    const u = () => {
      this.swayRng = (this.swayRng + 0x6d2b79f5) >>> 0;
      let t = this.swayRng;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
    return Math.sqrt(-2 * Math.log(Math.max(1e-12, u()))) * Math.cos(2 * Math.PI * u());
  }

  /** Ornstein-Uhlenbeck step of the sway offset: stationary RMS `sense.sway`, correlation time `sense.swayTime`. */
  private advanceSway(dt: number): void {
    const sigma = Math.max(0, this.sense.sway);
    if (sigma <= 0) {
      this.swayX = this.swayZ = 0;
      return;
    }
    const a = Math.exp(-dt / Math.max(0.05, this.sense.swayTime));
    const k = Math.sqrt(1 - a * a) * sigma;
    this.swayX = a * this.swayX + k * this.swayGauss();
    this.swayZ = a * this.swayZ + k * this.swayGauss();
  }

  /** Apply a temporary directional lean bias (`leanInDirection` behavior primitive). */
  /**
   * Per-frame modifiers from other behaviors (lean, teeter, collision reactions). Each request is added to the
   * ones issued since the last `update()`, applied by that update, then cleared, so several behaviors compose
   * and nothing needs undoing when a behavior stops. Re-issue every frame for as long as it should hold.
   *
   * `addLean`: extra torso lean (radians; + pitch = forward, + roll = right), on top of `config.leanPitch/Roll`.
   */
  addLean(pitchRad: number, rollRad: number): void {
    this.reqLeanPitch += pitchRad;
    this.reqLeanRoll += rollRad;
  }

  /**
   * Per-frame request (see `addLean`): hold the hips shifted by a world-space horizontal offset (m) from the
   * centre of the feet. The total is clamped to 0.12 m. Quiet-standing balance treats the shifted point as
   * balanced, so the shift doesn't trigger protective steps.
   */
  addHipsOffset(x: number, z: number): void {
    this.reqHipsX += x;
    this.reqHipsZ += z;
  }

  /**
   * Per-frame request (see `addLean`): lower the pelvis target by `meters` (clamped to `[0, 0.22] m`)
   * and flex knees/hips/ankles to match, for defensive anticipation crouching (R6).
   */
  addCrouch(meters: number): void {
    if (meters > 0) this.reqCrouch += meters;
  }

  /** Crouch depth (m) in effect this frame. */
  get crouchDepth(): number {
    return this.crouch;
  }

  /** Set per-leg persistent damage `[0..1]` (R5): biases protective stepping onto the healthier leg and adds subtle knee buckle. */
  setLegDamage(left: number, right: number): void {
    this.leftLegDamage = THREE.MathUtils.clamp(left, 0, 1);
    this.rightLegDamage = THREE.MathUtils.clamp(right, 0, 1);
  }

  /**
   * Per-frame request (see `addLean`): suppress protective steps toward a world-space horizontal direction
   * (e.g. over a ledge while teetering). A capture-point excursion that way is left to leaning and arm
   * windmilling unless it exceeds 2.5× the step trigger, when the character steps anyway (or falls).
   */
  blockStepsToward(dirX: number, dirZ: number): void {
    const l = Math.hypot(dirX, dirZ);
    if (l < 1e-6) return;
    this.reqBlockX = dirX / l;
    this.reqBlockZ = dirZ / l;
  }

  /** Hips offset (world x, z) in effect this frame. */
  get hipsOffsetX(): number {
    return this.hipsX;
  }
  get hipsOffsetZ(): number {
    return this.hipsZ;
  }

  setLean(pitchRad: number, rollRad: number): void {
    this.config.leanPitch = THREE.MathUtils.clamp(pitchRad, -0.45, 0.45);
    this.config.leanRoll = THREE.MathUtils.clamp(rollRad, -0.45, 0.45);
  }

  /**
   * Evaluate sensors, update the SIMBICON balance/stumble FSM, and write force-limited
   * motor targets directly into `rig.motors` before `rig.step(dt, env)`.
   */
  update(rig: ArticulatedHumanoid, dt: number, heightAt?: (x: number, z: number) => number): BalanceState {
    const safeDt = THREE.MathUtils.clamp(dt, 1e-4, 0.04);
    const s = rig.computeSensors(this.sensors, heightAt);
    this.lastDt = safeDt;
    this.history.push(s);
    const noise = Math.max(0, this.sense.noise);
    const gAbs = Math.max(1, Math.abs(rig.config.gravity));
    const sStep = this.perceive(s, this.sense.stepDelay, noise, gAbs, this.stepView);
    const sVol = this.perceive(s, this.sense.voluntaryDelay, noise, gAbs, this.voluntaryView);
    this.consumeRequests();
    const chest = rig.bodies[B.CHEST];

    // Torso upright check
    this.vUp.set(0, 1, 0).applyQuaternion(chest.quat);
    const uprightDot = this.vUp.y;
    this.lastUprightDot = uprightDot;
    this.lastPelvisHeight = s.pelvisHeight;

    // Facing: adopt a newly commanded yaw; otherwise, while standing on both feet, follow the feet.
    // A new command is held for a while (the feet still point the old way on the next frames, and following
    // them at once would undo the command); a step, or the feet turning to it, releases the hold early.
    if (this.config.desiredYaw !== this.lastCommandedYaw) {
      this.facingYaw = this.lastCommandedYaw = this.config.desiredYaw;
      this.commandYawHold = COMMAND_YAW_HOLD;
    } else if (this.state !== 'standing') {
      this.commandYawHold = 0;
    } else if (s.leftFootContact && s.rightFootContact) {
      let fx = 0;
      let fz = 0;
      for (const fi of FEET) {
        this.vFoot.set(0, 0, 1).applyQuaternion(rig.bodies[fi].quat);
        fx += this.vFoot.x;
        fz += this.vFoot.z;
      }
      if (fx * fx + fz * fz > 1e-6) {
        let err = Math.atan2(fx, fz) - this.facingYaw;
        err = Math.atan2(Math.sin(err), Math.cos(err));
        if (this.commandYawHold > 0) {
          this.commandYawHold = Math.abs(err) < COMMAND_YAW_ALIGNED ? 0 : this.commandYawHold - safeDt;
        } else {
          this.facingYaw += err * Math.min(1, safeDt / 0.25);
        }
      }
    }

    // Facing frame on XZ plane
    const yaw = this.facingYaw;
    const sinY = Math.sin(yaw);
    const cosY = Math.cos(yaw);
    this.vFwd.set(sinY, 0, cosY); // +Z rotated by yaw
    this.vLeft.set(cosY, 0, -sinY); // +X rotated by yaw
    this.qYaw.setFromAxisAngle(this.vUp.set(0, 1, 0), yaw);

    // Measure COM & Capture Point relative to support center
    this.vRel.subVectors(s.capturePoint, s.supportCenter);
    this.vRel.x -= this.hipsX;
    this.vRel.z -= this.hipsZ;
    const icpFwd = this.vRel.x * this.vFwd.x + this.vRel.z * this.vFwd.z;
    const icpLeft = this.vRel.x * this.vLeft.x + this.vRel.z * this.vLeft.z;
    const icpOffset = Math.hypot(icpFwd, icpLeft);
    this.lastIcpOffset = icpOffset;

    const comSpeedXZ = Math.hypot(s.comVel.x, s.comVel.z);

    // What the controller perceives (delayed, noisy): the step decision and the corrective control. Identical
    // to the true values above when `sense` is all zero.
    const stepPerceived = this.measureIcp(sStep, this.icpStep);
    const volPerceived = this.measureIcp(sVol, this.icpVol);

    // Expected performance failure check (Faloutsos §3.4)
    if (this.state !== 'fallen') {
      const tooLow = s.pelvisHeight < this.config.fallPelvisHeight;
      const tipped = uprightDot < this.config.fallUprightDot;
      const runaway = this.stepCount >= this.config.maxStumbleSteps && comSpeedXZ > 2.4;
      this.unsettledTime = this.state === 'standing' ? 0 : this.unsettledTime + safeDt;
      const exhausted = this.unsettledTime > this.config.maxUnsettledTime;
      if (tooLow || tipped || runaway || exhausted) {
        this.because(
          tooLow ? `pelvis ${s.pelvisHeight.toFixed(2)} m < ${this.config.fallPelvisHeight} m`
            : tipped ? `torso tipped (up ${uprightDot.toFixed(2)} < ${this.config.fallUprightDot})`
              : runaway ? `${this.stepCount} stumble steps still at ${comSpeedXZ.toFixed(2)} m/s`
                : `still unsettled after ${this.config.maxUnsettledTime} s`,
        );
        this.enterFallen(rig);
        return this.state;
      }
    }

    if (this.state === 'fallen') {
      // Remain relaxed in fallen state (Phase 2 CatchFall / RollOver takes over here)
      return this.state;
    }

    // ---- FSM transitions between standing, stepping, and stumbling ----
    if (this.state === 'standing') {
      // Hysteresis in time: right after settling, only a clearly larger disturbance re-triggers a step,
      // so residual sway from the last step can't flip straight back into stepping (standing <-> stepping chatter).
      this.standingTime += safeDt;
      const settling = this.standingTime < STANDING_SETTLE_TIME;
      const trigger = settling ? this.config.stepTriggerDist * 1.6 : this.config.stepTriggerDist;
      const speedTrigger = settling ? 0.95 : 0.65;
      // A step toward a blocked direction (e.g. off a ledge) is held back unless the excursion is large.
      const { offset: pIcp, left: pIcpLeft, speed: pSpeed, relX, relZ } = stepPerceived;
      const blocked =
        (this.blockX !== 0 || this.blockZ !== 0) && pIcp > 1e-6 &&
        (relX * this.blockX + relZ * this.blockZ) / pIcp > 0.3 &&
        pIcp < this.config.stepTriggerDist * 2.5;
      const stepWanted = !blocked && (pIcp > trigger || pSpeed > speedTrigger);
      if (this.apaActive) {
        // Biomechanical APA weight-shift unloading: shift hips onto the stance leg before liftoff.
        // Shorten proportionally on urgent high-speed shoves so violent pushes catch cleanly.
        const urgency = THREE.MathUtils.clamp(1 - (pSpeed - 0.95) * 1.1, 0.15, 1.0);
        const effApa = Math.max(0, this.config.apaDuration) * urgency;
        this.apaTimer += safeDt;
        this.apaProgress = effApa > 1e-4 ? THREE.MathUtils.clamp(this.apaTimer / effApa, 0, 1) : 1;
        const stanceLost = !s.leftFootContact || !s.rightFootContact;
        if (!stepWanted && pIcp < trigger * 0.7 && pSpeed < speedTrigger * 0.7) {
          // Disturbance damped out during weight shift — abort step smoothly!
          this.apaActive = false;
          this.apaTimer = 0;
          this.apaProgress = 0;
        } else if (this.apaTimer >= effApa || stanceLost) {
          this.apaActive = false;
          this.apaTimer = 0;
          this.apaProgress = 0;
          this.gaitPhase = this.apaLiftLeft ? 0 : 2;
          this.phaseTime = 0;
          this.stepCount = 1;
          this.stableTime = 0;
          this.state = pIcp > this.config.stepTriggerDist * 2.1 || pSpeed > 1.5 ? 'stumbling' : 'stepping';
          this.because(
            pIcp > trigger ? `capture point ${pIcp.toFixed(2)} m > step trigger ${trigger.toFixed(2)} m`
              : `COM speed ${pSpeed.toFixed(2)} m/s > ${speedTrigger} m/s`,
          );
        }
      } else if (stepWanted) {
        // Choose swing foot: step with the foot on the side of the lean/push (or whichever foot is off ground).
        // R5: when one leg is injured, bias stepping so the healthy leg catches the stumble first.
        let liftLeft: boolean;
        if (!s.leftFootContact && s.rightFootContact) liftLeft = true;
        else if (!s.rightFootContact && s.leftFootContact) liftLeft = false;
        else {
          const legBias = (this.rightLegDamage - this.leftLegDamage) * 0.14;
          liftLeft = pIcpLeft + legBias >= 0;
        }

        if (this.config.apaDuration > 0 && s.leftFootContact && s.rightFootContact) {
          this.apaActive = true;
          this.apaTimer = 0;
          this.apaLiftLeft = liftLeft;
          this.apaProgress = 0;
        } else {
          this.gaitPhase = liftLeft ? 0 : 2;
          this.phaseTime = 0;
          this.stepCount = 1;
          this.stableTime = 0;
          this.state = pIcp > this.config.stepTriggerDist * 2.1 || pSpeed > 1.5 ? 'stumbling' : 'stepping';
          this.because(
            pIcp > trigger ? `capture point ${pIcp.toFixed(2)} m > step trigger ${trigger.toFixed(2)} m`
              : `COM speed ${pSpeed.toFixed(2)} m/s > ${speedTrigger} m/s`,
          );
        }
      }
    } else {
      const { offset: icpOffset, speed: comSpeedXZ } = volPerceived;
      this.phaseTime += safeDt;
      // The settle timer may be advanced by either recovery check below, but only once per frame.
      let stableCounted = false;
      const isLeftSwing = this.gaitPhase === 0 || this.gaitPhase === 1;
      const swingContact = isLeftSwing ? s.leftFootContact : s.rightFootContact;
      this.plantContactTime = swingContact && (this.gaitPhase === 1 || this.gaitPhase === 3) ? this.plantContactTime + safeDt : 0;
      // Judge a step only once the delayed perception includes its landing: deciding at touchdown on a view from
      // mid-swing (still fast, capture point far out) ordered a needless next step, and the steps snowballed.
      const landingSeen = this.sense.voluntaryDelay <= 0 || this.plantContactTime > this.sense.voluntaryDelay;

      if (this.gaitPhase === 0 || this.gaitPhase === 2) {
        // Lift phase → Plant phase after fixed dwell time
        if (this.phaseTime >= this.config.liftDuration) {
          this.gaitPhase = this.gaitPhase === 0 ? 1 : 3;
          this.phaseTime = 0;
        }
      } else {
        // Plant phase → switch legs on foot strike (or max plant timeout)
        if ((swingContact && this.phaseTime > 0.05 && landingSeen) || this.phaseTime >= this.config.maxPlantDuration + (swingContact ? this.sense.voluntaryDelay : 0)) {
          // Check if we can settle back into quiet standing
          if (icpOffset < this.config.recoverDist && comSpeedXZ < 0.42 && s.leftFootContact && s.rightFootContact) {
            this.stableTime += safeDt;
            stableCounted = true;
            if (this.stableTime >= this.config.recoverHoldTime) {
              this.because(`captured after ${this.stepCount} step(s) (capture point ${icpOffset.toFixed(2)} m)`);
              this.state = 'standing';
              this.standingTime = 0;
              this.performance = 'succeeded';
              this.gaitPhase = -1;
              this.phaseTime = 0;
              this.stepCount = 0;
            }
          } else {
            this.stableTime = 0;
            this.gaitPhase = this.gaitPhase === 1 ? 2 : 0;
            this.phaseTime = 0;
            this.stepCount++;
            const next = this.stepCount >= 2 || comSpeedXZ > 1.25 ? 'stumbling' : 'stepping';
            if (next !== this.state) {
              this.because(`step ${this.stepCount} not captured (capture point ${icpOffset.toFixed(2)} m, ${comSpeedXZ.toFixed(2)} m/s)`);
            }
            this.state = next;
          }
        }
      }

      // Also allow recovery if both feet are firmly down and velocity has settled
      if (this.state !== 'standing' && s.leftFootContact && s.rightFootContact && icpOffset < this.config.recoverDist * 0.85 && comSpeedXZ < 0.3) {
        if (!stableCounted) this.stableTime += safeDt;
        if (this.stableTime > 0.16) {
          this.because('both feet down and slow');
          this.state = 'standing';
          this.standingTime = 0;
          this.performance = 'succeeded';
          this.gaitPhase = -1;
          this.phaseTime = 0;
          this.stepCount = 0;
        }
      } else if (!stableCounted && this.state !== 'standing') {
        // Don't undo the plant-phase recovery check's progress from this same frame.
        this.stableTime = 0;
      }

      // ...or if the character is simply standing still on both feet with the capture point inside the step
      // trigger. A load held off-centre (arms out aiming, a carried weight) can park the capture point just
      // above `recoverDist`; without this it kept taking pointless steps instead of settling.
      if (this.state !== 'standing' && s.leftFootContact && s.rightFootContact &&
        icpOffset < this.config.stepTriggerDist * 0.9 && comSpeedXZ < 0.15) {
        this.quietTime += safeDt;
        if (this.quietTime > this.config.quietSettleTime) {
          this.because('standing still, capture point inside the step trigger');
          this.state = 'standing';
          this.standingTime = 0;
          this.performance = 'succeeded';
          this.gaitPhase = -1;
          this.phaseTime = 0;
          this.stepCount = 0;
        }
      } else {
        this.quietTime = 0;
      }
    }

    // ---- Apply motor targets based on current state ----
    if (this.state === 'standing') {
      this.applyStandingMotors(rig, sVol, safeDt, heightAt);
    } else {
      this.applySteppingMotors(rig, sVol, safeDt, heightAt);
    }

    return this.state;
  }

  private readonly icpStep: IcpMeasure = { fwd: 0, left: 0, offset: 0, speed: 0, relX: 0, relZ: 0 };
  private readonly icpVol: IcpMeasure = { fwd: 0, left: 0, offset: 0, speed: 0, relX: 0, relZ: 0 };

  /** Capture point relative to the (hips-offset) support centre in the facing frame, and COM speed, from `v`. */
  private measureIcp(v: ArticulatedSensors, o: IcpMeasure): IcpMeasure {
    o.relX = v.capturePoint.x - v.supportCenter.x - this.hipsX;
    o.relZ = v.capturePoint.z - v.supportCenter.z - this.hipsZ;
    o.fwd = o.relX * this.vFwd.x + o.relZ * this.vFwd.z;
    o.left = o.relX * this.vLeft.x + o.relZ * this.vLeft.z;
    o.offset = Math.hypot(o.fwd, o.left);
    o.speed = Math.hypot(v.comVel.x, v.comVel.z);
    return o;
  }

  private because(reason: string): void {
    this.lastReason = reason;
    this.reasonStamp++;
  }

  /** Move this frame's `addLean` / `addHipsOffset` / `blockStepsToward` requests into effect, then clear them. */
  private consumeRequests(): void {
    const l = Math.hypot(this.reqHipsX, this.reqHipsZ);
    const k = l > this.config.hipsOffsetMax ? this.config.hipsOffsetMax / l : 1;
    this.hipsX = this.reqHipsX * k;
    this.hipsZ = this.reqHipsZ * k;
    this.blockX = this.reqBlockX;
    this.blockZ = this.reqBlockZ;
    this.extraPitch = THREE.MathUtils.clamp(this.reqLeanPitch, -0.45, 0.45);
    this.extraRoll = THREE.MathUtils.clamp(this.reqLeanRoll, -0.45, 0.45);
    this.crouch = THREE.MathUtils.clamp(this.reqCrouch, 0, 0.22);
    this.reqHipsX = this.reqHipsZ = this.reqBlockX = this.reqBlockZ = this.reqLeanPitch = this.reqLeanRoll = this.reqCrouch = 0;
  }

  /** `config.assist` clamped to [0..1]. */
  private assistScale(): number {
    const a = this.config.assist;
    return Number.isFinite(a) ? THREE.MathUtils.clamp(a, 0, 1) : 1;
  }

  private enterFallen(rig: ArticulatedHumanoid): void {
    this.state = 'fallen';
    this.performance = 'failed';
    this.gaitPhase = -1;
    // Drop world-space holds and soften motors to relaxed natural tone
    for (const m of rig.motors) {
      m.worldSpace = false;
      m.driveParentWorld = false;
      m.targetQuat.identity();
      m.strength = 0.18;
      m.damping = 0.25;
    }
  }

  /** Quiet double-stance standing balance: ankle & hip inverted-pendulum sway control. */
  private applyStandingMotors(
    rig: ArticulatedHumanoid,
    s: ArticulatedSensors,
    dt: number,
    heightAt?: (x: number, z: number) => number,
  ): void {
    const motors = rig.motors;
    this.advanceSway(dt);
    const dRel = this.vRel.subVectors(s.com, s.supportCenter);
    dRel.x -= this.hipsX + this.swayX;
    dRel.z -= this.hipsZ + this.swayZ;
    const dFwd = dRel.x * this.vFwd.x + dRel.z * this.vFwd.z;
    const dLeft = dRel.x * this.vLeft.x + dRel.z * this.vLeft.z;
    const vFwd = s.comVel.x * this.vFwd.x + s.comVel.z * this.vFwd.z;
    const vLeft = s.comVel.x * this.vLeft.x + s.comVel.z * this.vLeft.z;

    // Grounded pelvis upright + height support (only active while feet touch the floor)
    const pelvisPitch = THREE.MathUtils.clamp(this.config.leanPitch - dFwd * 0.35 - vFwd * 0.14, -0.30, 0.30);
    const pelvisRoll = THREE.MathUtils.clamp(this.config.leanRoll + dLeft * 0.35 + vLeft * 0.14, -0.30, 0.30);
    const qPelvisWorld = this.qTmp.setFromEuler(this.euler.set(pelvisPitch, this.facingYaw, pelvisRoll, 'YXZ'));
    const gY = heightAt ? heightAt(s.com.x, s.com.z) : 0;
    const targetPelvisY = gY + rig.dims.hipY + rig.dims.offsets.spine.y * 0.45 - 0.015 - this.crouch;
    // Root assist (external, scaled by `config.assist`): pelvis uprighting torque + height support, and a
    // horizontal COM restoring force toward the support centre (clamped to 180 N, not routed through foot
    // friction). The rig applies both inside its substeps, so they act as forces, not once-per-frame kicks.
    const assist = this.assistScale();
    if (assist === 0) {
      // Zero-wrench mode: pure internal SIMBICON §3.2 hip torso control (`driveParentWorld = true`)
      // + closed-loop CoP ankle feedback (full 160 N·m plantarflexion cap; R2 asymmetry limits dorsiflexion).
      // Verified to stand quietly at 0.00 J assist across every yaw (`maxIcp ≈ 0.035 m`) and absorb forward shoves.
      const crouchHip = -this.crouch * 1.4;
      const crouchKnee = 0.08 + this.crouch * 2.8;
      const crouchAnkle = -this.crouch * 1.2;
      const iPitch = THREE.MathUtils.clamp(this.config.leanPitch - 0.8 * dFwd - 0.3 * vFwd + crouchHip, -0.35, 0.35);
      const iRoll = THREE.MathUtils.clamp(this.config.leanRoll - 0.8 * dLeft - 0.3 * vLeft, -0.35, 0.35);
      const qHipPelvis = this.qTmp.setFromEuler(this.euler.set(iPitch, this.facingYaw, iRoll, 'YXZ'));
      for (const hipIdx of HIPS) {
        const m = motors[hipIdx];
        m.worldSpace = true;
        m.driveParentWorld = true;
        m.targetQuat.copy(qHipPelvis);
        m.strength = 2.0;
        m.damping = 0.8;
        m.maxTorque = 300;
      }
      for (let si = 0; si < KNEES.length; si++) {
        const kneeIdx = KNEES[si];
        const dmg = si === 0 ? this.leftLegDamage : this.rightLegDamage;
        const m = motors[kneeIdx];
        m.worldSpace = false;
        m.driveParentWorld = false;
        m.targetQuat.setFromEuler(this.euler.set(crouchKnee + (dmg > 0.25 ? (dmg - 0.25) * 0.35 : 0), 0, 0, 'YXZ'));
        m.strength = 2.0;
        m.damping = 0.8;
        m.maxTorque = 220;
      }
      const ankPitch = THREE.MathUtils.clamp(crouchAnkle + (2.5 * dFwd + 1.0 * vFwd), -0.45, 0.45);
      const ankRoll = THREE.MathUtils.clamp(-(2.5 * dLeft + 1.0 * vLeft), -0.35, 0.35);
      for (const ankleIdx of ANKLES) {
        const m = motors[ankleIdx];
        m.worldSpace = false;
        m.driveParentWorld = false;
        m.targetQuat.setFromEuler(this.euler.set(ankPitch, 0, ankRoll, 'YXZ'));
        m.strength = 2.0;
        m.damping = 0.8;
        m.maxTorque = 160;
      }
      this.applyUpperBodyMotors(rig, s, 0.0);
      return;
    }
    // During APA unloading, shift horizontal target laterally toward the stance leg to unload the swing foot.
    const apaShiftLat = this.apaActive ? (this.apaLiftLeft ? -0.048 : 0.048) * this.apaProgress : 0;
    const apaShiftX = this.vLeft.x * apaShiftLat;
    const apaShiftZ = this.vLeft.z * apaShiftLat;
    if (assist > 0 && rig.applyGroundedBalanceAssist(qPelvisWorld, dt, 1600 * assist, 44 * assist, targetPelvisY, 260 * assist, 64 * assist, this.config.assistMaxTorque)) {
      rig.setGroundedHorizontalAssist(s.supportCenter.x + this.hipsX + this.swayX + apaShiftX, s.supportCenter.z + this.hipsZ + this.swayZ + apaShiftZ, 240 * assist, 65 * assist, 180 * assist);
    }

    // Hips hold neutral straight legs locally under the upright pelvis (plus crouch flexion when requested)
    const crouchHip = -0.04 - this.crouch * 1.4;
    const crouchKnee = 0.08 + this.crouch * 2.8;
    const crouchAnkle = -0.04 - this.crouch * 1.2;
    for (const hipIdx of HIPS) {
      const m = motors[hipIdx];
      m.worldSpace = false;
      m.driveParentWorld = false;
      m.targetQuat.setFromEuler(this.euler.set(crouchHip, 0, 0, 'YXZ'));
      m.strength = 0.85;
      m.damping = 0.45;
      m.maxTorque = 240;
    }

    // Slight natural knee flexion (plus R5 subtle knee buckle on an injured leg, and APA swing-knee unlock)
    for (let si = 0; si < KNEES.length; si++) {
      const kneeIdx = KNEES[si];
      const dmg = si === 0 ? this.leftLegDamage : this.rightLegDamage;
      const apaUnlock = this.apaActive && ((si === 0) === this.apaLiftLeft) ? 0.22 * this.apaProgress : 0;
      const m = motors[kneeIdx];
      m.worldSpace = false;
      m.driveParentWorld = false;
      m.targetQuat.setFromEuler(this.euler.set(crouchKnee + apaUnlock + (dmg > 0.25 ? (dmg - 0.25) * 0.35 : 0), 0, 0, 'YXZ'));
      m.strength = 0.85;
      m.damping = 0.42;
      m.maxTorque = 200;
    }

    // Ankles act as damped torsional springs (EP 1 392 556 B1) keeping feet flat on floor
    for (const ankleIdx of ANKLES) {
      const m = motors[ankleIdx];
      m.worldSpace = false;
      m.driveParentWorld = false;
      m.targetQuat.setFromEuler(this.euler.set(crouchAnkle, 0, 0, 'YXZ'));
      // Soft while standing quietly: with planted feet anchored by static friction, a stiffer ankle fought the
      // anchor and kept a faint foot tremor going. 0.45 was the best balance of calm standing and recovery in
      // preset sweeps (0.3 was calmer standing still but recovered worse).
      m.strength = 0.45;
      m.damping = 0.35;
      m.maxTorque = 65;
    }

    this.applyUpperBodyMotors(rig, s, 0.0);
  }

  /** 3D SIMBICON stepping & stumbling: stance leg holds torso upright, swing leg targets Capture Point. */
  private applySteppingMotors(
    rig: ArticulatedHumanoid,
    s: ArticulatedSensors,
    dt: number,
    heightAt?: (x: number, z: number) => number,
  ): void {
    const motors = rig.motors;
    const isLeftSwing = this.gaitPhase === 0 || this.gaitPhase === 1;
    const isLift = this.gaitPhase === 0 || this.gaitPhase === 2;

    const stanceFoot = rig.bodies[isLeftSwing ? B.FOOT_R : B.FOOT_L];
    const stanceHipIdx = isLeftSwing ? J.HIP_R : J.HIP_L;
    const stanceKneeIdx = isLeftSwing ? J.KNEE_R : J.KNEE_L;
    const stanceAnkleIdx = isLeftSwing ? J.ANKLE_R : J.ANKLE_L;

    const swingHipIdx = isLeftSwing ? J.HIP_L : J.HIP_R;
    const swingKneeIdx = isLeftSwing ? J.KNEE_L : J.KNEE_R;
    const swingAnkleIdx = isLeftSwing ? J.ANKLE_L : J.ANKLE_R;

    // COM offset (d) & velocity (v) relative to stance ankle in facing frame (SIMBICON Fig. 3b)
    this.vRel.subVectors(s.com, stanceFoot.pos);
    const dFwd = this.vRel.x * this.vFwd.x + this.vRel.z * this.vFwd.z;
    const dLeft = this.vRel.x * this.vLeft.x + this.vRel.z * this.vLeft.z;
    const vFwd = s.comVel.x * this.vFwd.x + s.comVel.z * this.vFwd.z;
    const vLeft = s.comVel.x * this.vLeft.x + s.comVel.z * this.vLeft.z;

    // 1. Grounded torso upright & stance-leg support (zero force when airborne)
    const torsoPitch = THREE.MathUtils.clamp(this.config.leanPitch + vFwd * 0.08, -0.35, 0.35);
    const torsoRoll = THREE.MathUtils.clamp(this.config.leanRoll - vLeft * 0.06, -0.3, 0.3);
    const qPelvisWorld = this.qTmp.setFromEuler(this.euler.set(torsoPitch, this.facingYaw, torsoRoll, 'YXZ'));
    const gY = heightAt ? heightAt(s.com.x, s.com.z) : 0;
    const targetPelvisY = gY + rig.dims.hipY + rig.dims.offsets.spine.y * 0.45 - 0.035;
    // Root assist (external, scaled by `config.assist`): uprighting torque + height support, plus horizontal
    // braking of COM velocity (clamped to 160 N) to capture momentum after a protective step.
    const assist = this.assistScale();
    if (assist > 0 && rig.applyGroundedBalanceAssist(qPelvisWorld, dt, 1500 * assist, 40 * assist, targetPelvisY, 240 * assist, 56 * assist, this.config.assistMaxTorque)) {
      rig.setGroundedHorizontalAssist(0, 0, 0, 52 * assist, 160 * assist);
    }

    if (assist === 0) {
      // Zero-wrench stance-hip torso control (`driveParentWorld = true`) + CoP ankle torque during stepping.
      const mStanceHip = motors[stanceHipIdx];
      mStanceHip.worldSpace = true;
      mStanceHip.driveParentWorld = true;
      mStanceHip.targetQuat.copy(qPelvisWorld);
      mStanceHip.strength = 2.0;
      mStanceHip.damping = 0.8;
      mStanceHip.maxTorque = 300;
      const mStanceKnee = motors[stanceKneeIdx];
      mStanceKnee.worldSpace = false;
      mStanceKnee.driveParentWorld = false;
      mStanceKnee.targetQuat.setFromEuler(this.euler.set(0.10, 0, 0, 'YXZ'));
      mStanceKnee.strength = 2.0;
      mStanceKnee.damping = 0.8;
      mStanceKnee.maxTorque = 220;
      const mStanceAnkle = motors[stanceAnkleIdx];
      mStanceAnkle.worldSpace = false;
      mStanceAnkle.driveParentWorld = false;
      mStanceAnkle.targetQuat.setFromEuler(this.euler.set(
        THREE.MathUtils.clamp(2.2 * dFwd + 0.9 * vFwd, -0.45, 0.45),
        0,
        THREE.MathUtils.clamp(-(2.2 * dLeft + 0.9 * vLeft), -0.35, 0.35),
        'YXZ',
      ));
      mStanceAnkle.strength = 2.0;
      mStanceAnkle.damping = 0.8;
      mStanceAnkle.maxTorque = 160;
    } else {
      // Stance hip & knee hold firm support leg
      const mStanceHip = motors[stanceHipIdx];
      mStanceHip.worldSpace = false;
      mStanceHip.driveParentWorld = false;
      mStanceHip.targetQuat.setFromEuler(this.euler.set(-0.05, 0, 0, 'YXZ'));
      mStanceHip.strength = 0.85;
      mStanceHip.damping = 0.42;
      mStanceHip.maxTorque = 240;

      const mStanceKnee = motors[stanceKneeIdx];
      mStanceKnee.worldSpace = false;
      mStanceKnee.driveParentWorld = false;
      mStanceKnee.targetQuat.setFromEuler(this.euler.set(0.10, 0, 0, 'YXZ'));
      mStanceKnee.strength = 0.90;
      mStanceKnee.damping = 0.40;
      mStanceKnee.maxTorque = 210;

      const mStanceAnkle = motors[stanceAnkleIdx];
      mStanceAnkle.worldSpace = false;
      mStanceAnkle.driveParentWorld = false;
      mStanceAnkle.targetQuat.identity();
      mStanceAnkle.strength = 0.50;
      mStanceAnkle.damping = 0.35;
      mStanceAnkle.maxTorque = 65;
    }

    // 2. Swing hip: SIMBICON Table 1 world-frame feedback law: theta_d = theta_d0 + c_d * d + c_v * v
    // Lift state swings thigh forward/up; plant state drives thigh down toward the ground for fast foot strike.
    const baseLiftPitch = isLift ? 0.42 : -0.06;
    const targetForwardAngle = THREE.MathUtils.clamp(
      baseLiftPitch + this.config.cdSagittal * dFwd + this.config.cvSagittal * vFwd,
      -0.65,
      0.78,
    );
    const lateralBias = isLeftSwing ? 0.08 : -0.08;
    const targetLeftAngle = THREE.MathUtils.clamp(
      lateralBias + this.config.cdCoronal * dLeft + this.config.cvCoronal * vLeft,
      -0.55,
      0.55,
    );

    const mSwingHip = motors[swingHipIdx];
    mSwingHip.worldSpace = true;
    mSwingHip.driveParentWorld = false;
    mSwingHip.targetQuat.setFromEuler(this.euler.set(-targetForwardAngle, this.facingYaw, targetLeftAngle, 'YXZ'));
    mSwingHip.strength = 0.92;
    mSwingHip.damping = 0.32;
    mSwingHip.maxTorque = 220;

    // 3. Swing knee: flex during lift for ground clearance, softer passive swing / extend during plant (EP 1 392 556 B1)
    const mSwingKnee = motors[swingKneeIdx];
    mSwingKnee.worldSpace = false;
    mSwingKnee.driveParentWorld = false;
    mSwingKnee.targetQuat.setFromEuler(this.euler.set(isLift ? 0.95 : 0.14, 0, 0, 'YXZ'));
    mSwingKnee.strength = isLift ? 0.78 : 0.45;
    mSwingKnee.damping = 0.28;
    mSwingKnee.maxTorque = 160;

    // 4. Swing ankle: keep foot roughly level with ground for clean heel/flat strike
    const mSwingAnkle = motors[swingAnkleIdx];
    mSwingAnkle.worldSpace = true;
    mSwingAnkle.driveParentWorld = false;
    mSwingAnkle.targetQuat.setFromEuler(this.euler.set(0, this.facingYaw, 0, 'YXZ'));
    mSwingAnkle.strength = 0.45;
    mSwingAnkle.damping = 0.30;
    mSwingAnkle.maxTorque = 55;

    const stumbleIntensity = THREE.MathUtils.clamp(this.lastIcpOffset / 0.45, 0.25, 1.0);
    this.applyUpperBodyMotors(rig, s, stumbleIntensity);
  }

  /** Keep spine/chest/head upright and windmill arms to oppose angular momentum during stumbles. */
  private applyUpperBodyMotors(rig: ArticulatedHumanoid, s: ArticulatedSensors, stumbleIntensity: number): void {
    const motors = rig.motors;

    // Spine & chest hold upright posture relative to pelvis
    for (const idx of SPINE_CHEST) {
      const m = motors[idx];
      m.worldSpace = false;
      m.driveParentWorld = false;
      // Extra (requested) lean bends at the waist, half at the spine and half at the chest. Tilting the pelvis
      // instead tips the legs with it (the hips hold them square to the pelvis) and walks the character off.
      m.targetQuat.setFromEuler(this.euler.set(this.config.leanPitch * 0.35 + this.extraPitch * 0.5, 0, this.config.leanRoll * 0.35 + this.extraRoll * 0.5, 'YXZ'));
      m.strength = 0.95;
      m.damping = 0.48;
      m.maxTorque = 240;
    }

    // Neck & head stay level looking forward
    for (const idx of NECK_HEAD) {
      const m = motors[idx];
      m.worldSpace = false;
      m.driveParentWorld = false;
      m.targetQuat.identity();
      m.strength = 0.65;
      m.damping = 0.35;
      m.maxTorque = 65;
    }

    // Arms: relaxed at sides when standing; counter-momentum raise/spread when stumbling
    const vFwd = s.comVel.x * this.vFwd.x + s.comVel.z * this.vFwd.z;
    const vLeft = s.comVel.x * this.vLeft.x + s.comVel.z * this.vLeft.z;
    const wm = this.config.armWindmill ? stumbleIntensity : 0;

    const armPitchL = THREE.MathUtils.clamp(-0.12 - wm * (0.45 + vFwd * 0.35), -1.35, 0.85);
    const armPitchR = THREE.MathUtils.clamp(-0.12 - wm * (0.45 - vFwd * 0.25), -1.35, 0.85);
    const armAbduct = 0.14 + wm * 0.55;
    const latShift = THREE.MathUtils.clamp(vLeft * 0.25 * wm, -0.4, 0.4);

    const mShL = motors[J.SHOULDER_L];
    mShL.worldSpace = false;
    mShL.driveParentWorld = false;
    mShL.targetQuat.setFromEuler(this.euler.set(armPitchL, 0, armAbduct - latShift, 'YXZ'));
    mShL.strength = 0.45 + wm * 0.35;
    mShL.damping = 0.3;
    // Restore the arm torque caps: behaviors (grab, point, carry, ...) may have left them changed.
    mShL.maxTorque = rig.joints[J.SHOULDER_L].defaultMaxTorque;

    const mShR = motors[J.SHOULDER_R];
    mShR.worldSpace = false;
    mShR.driveParentWorld = false;
    mShR.targetQuat.setFromEuler(this.euler.set(armPitchR, 0, -(armAbduct + latShift), 'YXZ'));
    mShR.strength = 0.45 + wm * 0.35;
    mShR.damping = 0.3;
    mShR.maxTorque = rig.joints[J.SHOULDER_R].defaultMaxTorque;

    // Slight natural elbow bend (NASA NBP-like relaxed bend, deeper during stumble)
    const elbowBend = -(0.28 + wm * 0.45);
    for (const eIdx of ELBOWS) {
      const m = motors[eIdx];
      m.worldSpace = false;
      m.driveParentWorld = false;
      m.targetQuat.setFromEuler(this.euler.set(elbowBend, 0, 0, 'YXZ'));
      m.strength = 0.4 + wm * 0.25;
      m.damping = 0.25;
      m.maxTorque = rig.joints[eIdx].defaultMaxTorque;
    }

    // R4: neutral clavicles (firm so shoulders don't droop), relaxed wrists, compliant toes
    for (const cIdx of [J.CLAVICLE_L, J.CLAVICLE_R] as const) {
      const m = motors[cIdx];
      m.worldSpace = false;
      m.driveParentWorld = false;
      m.targetQuat.identity();
      m.strength = 0.85;
      m.damping = 0.4;
      m.maxTorque = rig.joints[cIdx].defaultMaxTorque;
    }
    for (const wIdx of [J.WRIST_L, J.WRIST_R] as const) {
      const m = motors[wIdx];
      m.worldSpace = false;
      m.driveParentWorld = false;
      m.targetQuat.identity();
      m.strength = 0.5;
      m.damping = 0.3;
      m.maxTorque = rig.joints[wIdx].defaultMaxTorque;
    }
    for (const tIdx of [J.TOE_L, J.TOE_R] as const) {
      const m = motors[tIdx];
      m.worldSpace = false;
      m.driveParentWorld = false;
      m.targetQuat.identity();
      m.strength = 0.55;
      m.damping = 0.35;
      m.maxTorque = rig.joints[tIdx].defaultMaxTorque;
    }
  }

  /** The yaw (radians) the controller is currently balancing toward. */
  get currentFacingYaw(): number {
    return this.facingYaw;
  }

  getTelemetry(): BalanceTelemetry {
    return {
      state: this.state,
      performance: this.performance,
      gaitPhase: this.gaitPhase,
      stepCount: this.stepCount,
      icpOffset: this.lastIcpOffset,
      uprightDot: this.lastUprightDot,
      pelvisHeight: this.lastPelvisHeight,
    };
  }
}
