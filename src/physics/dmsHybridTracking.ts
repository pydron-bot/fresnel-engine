/**
 * Phase 3 Dynamic Motion Synthesis — Hybrid Tracking, Feedback Error Learning & Modular Locomotion Modifiers
 * (`src/physics/dmsHybridTracking.ts`):
 *
 * Bridges everyday kinematic gameplay clips (`HUMANOID_BONES` / `AnimationMixer`) with live XPBD
 * articulated physics (`ArticulatedHumanoid` + `DmsSupervisor`):
 *  1. **Feedback Error Learning (`FeedbackErrorLearner`, SIMBICON §6):**
 *     Phase-binned low-pass anticipatory feed-forward offsets (`v_ff <- (1 - alpha) v_ff + alpha (v_ff + v_fb)`)
 *     so articulated characters track periodic clips smoothly at *low* motor gains and yield naturally on contact.
 *  2. **Partial-Body Active Physics (`DmsHybridTracker`):**
 *     Supports `'partialUpper'` (legs remain kinematically crisp while spine, chest, neck, head & arms run live
 *     XPBD physics for upper-body flinch, recoil & bumps) and `'fullActive'` (all 14 joints track the clip).
 *  3. **Modular Locomotion Modifiers (`LocomotionModifiers`):**
 *     Composable procedural offsets layered onto motor targets for **injury** (limp + reduced leg tone),
 *     **surface drag** (mud/sand higher knee lift & lean), **slope** (SIMBICON §7.2 `k * theta_s`),
 *     **fatigue** (hunch & softened arms), and **banking** into turns/accelerations.
 *  4. **Zero-Pop Pose Blending (`poseBlendedHumanoidRig`):**
 *     Per-region quaternion slerp between animated clip bones and XPBD rigid-body bones, zero per-frame allocations.
 */
import * as THREE from 'three';
import { HUMANOID_BONES, type HumanoidBone } from '../assets/humanoid/rig';
import {
  ARTICULATED_BODY,
  ARTICULATED_JOINT,
  type ArticulatedEnvironment,
  type ArticulatedHumanoid,
} from './articulatedBody';
import { FixedStepClock } from './dmsCore';
import { DMS_REGION } from './dmsSupervisor';

const B = ARTICULATED_BODY;
const J = ARTICULATED_JOINT;

/** Map from all 20 articulated joints to their child `HumanoidBone` name in `rig.ts` (`null` for physics-only joints). */
const JOINT_TO_CHILD_BONE: readonly (HumanoidBone | null)[] = [
  'spine',
  'chest',
  'neck',
  'head',
  'upperArmL',
  'lowerArmL',
  'upperArmR',
  'lowerArmR',
  'thighL',
  'shinL',
  'footL',
  'thighR',
  'shinR',
  'footR',
  'handL', // WRIST_L
  'handR', // WRIST_R
  null, // TOE_L
  null, // TOE_R
  null, // CLAVICLE_L
  null, // CLAVICLE_R
];

/** Map from all 20 articulated joints to their `DMS_REGION` bitmask. */
const JOINT_REGION: readonly number[] = [
  DMS_REGION.TORSO, // SPINE
  DMS_REGION.TORSO, // CHEST
  DMS_REGION.TORSO, // NECK
  DMS_REGION.TORSO, // HEAD
  DMS_REGION.LEFT_ARM, // SHOULDER_L
  DMS_REGION.LEFT_ARM, // ELBOW_L
  DMS_REGION.RIGHT_ARM, // SHOULDER_R
  DMS_REGION.RIGHT_ARM, // ELBOW_R
  DMS_REGION.LOWER, // HIP_L
  DMS_REGION.LOWER, // KNEE_L
  DMS_REGION.LOWER, // ANKLE_L
  DMS_REGION.LOWER, // HIP_R
  DMS_REGION.LOWER, // KNEE_R
  DMS_REGION.LOWER, // ANKLE_R
  DMS_REGION.LEFT_ARM, // WRIST_L
  DMS_REGION.RIGHT_ARM, // WRIST_R
  DMS_REGION.LOWER, // TOE_L
  DMS_REGION.LOWER, // TOE_R
  DMS_REGION.TORSO, // CLAVICLE_L (always active so shoulder girdles stay upright in partialUpper & fullActive)
  DMS_REGION.TORSO, // CLAVICLE_R
];

export type HybridTrackingMode = 'partialUpper' | 'fullActive';

export interface LocomotionModifiers {
  /** Injury intensity [0..1] (adds torso lean, limp asymmetry, and weakens injured leg). Default `0`. */
  injury: number;
  /** Which leg carries the injury limp. Default `'right'`. */
  injuredLeg: 'left' | 'right';
  /** Surface drag [0..1] (mud / deep sand / shallow water: lifts knees higher, adds forward lean). Default `0`. */
  surfaceDrag: number;
  /** Terrain slope pitch ahead (radians, + = uphill, - = downhill). Default `0`. */
  slopeRad: number;
  /** Fatigue / encumbrance [0..1] (hunched shoulders, forward torso pitch, softened arm swing). Default `0`. */
  fatigue: number;
  /** Current yaw turn rate (rad/s) for dynamic lateral banking. Default `0`. */
  turnRate: number;
  /** Current forward acceleration (m/s^2) for dynamic pitch lean. Default `0`. */
  accelFwd: number;
}

export const DEFAULT_LOCOMOTION_MODIFIERS: LocomotionModifiers = {
  injury: 0,
  injuredLeg: 'right',
  surfaceDrag: 0,
  slopeRad: 0,
  fatigue: 0,
  turnRate: 0,
  accelFwd: 0,
};

export interface HybridTrackerConfig {
  mode: HybridTrackingMode;
  /** Base motor strength [0..1] when tracking incoming clips (lower = softer/more compliant). Default `0.45`. */
  trackingStrength: number;
  /** Base motor damping [0..1]. Default `0.48`. */
  trackingDamping: number;
  /** Enable SIMBICON Feedback Error Learning (anticipatory phase-binned feed-forward offsets). Default `true`. */
  enableFel: boolean;
  /** Number of phase bins for FEL (`8..64`). Default `16`. */
  felBins: number;
  /** FEL learning rate `alpha` (`0.005..0.3`). Default `0.05`. */
  felLearningRate: number;
  /** Max learned feed-forward angle magnitude (rad; SIMBICON §7.2 uses ~0.2–0.25 rad). Default `0.22`. */
  felMaxRad: number;
}

export const DEFAULT_HYBRID_TRACKER_CONFIG: HybridTrackerConfig = {
  mode: 'partialUpper',
  trackingStrength: 0.45,
  trackingDamping: 0.48,
  enableFel: true,
  felBins: 16,
  felLearningRate: 0.05,
  felMaxRad: 0.22,
};

/**
 * Phase-binned Feedback Error Learner (SIMBICON §6, Eq. 2):
 * learns anticipatory feed-forward orientation offsets `v_ff(phi)` per joint with cyclic
 * linear interpolation, 1-bin phase lead (compensating 2nd-order motor lag), and an ILC
 * zero-phase Q-filter so low-gain motors track periodic clips smoothly without exciting
 * limb resonance. Zero per-frame allocations.
 */
export class FeedbackErrorLearner {
  readonly bins: number;
  readonly learningRate: number;
  readonly maxRad: number;
  /** Flat Float32Array: `[bin * 14 * 3 + joint * 3 + axis]`. */
  private readonly table: Float32Array;
  private updates = 0;

  constructor(bins = 16, learningRate = 0.05, maxRad = 0.22) {
    this.bins = Math.max(8, Math.round(bins));
    this.learningRate = THREE.MathUtils.clamp(learningRate, 0.005, 0.3);
    this.maxRad = Math.max(0.05, maxRad);
    this.table = new Float32Array(this.bins * J.COUNT * 3);
  }

  reset(): void {
    this.table.fill(0);
    this.updates = 0;
  }

  get updateCount(): number {
    return this.updates;
  }

  /** Read the smoothly interpolated feed-forward axis-angle offset for `(phase, jointIndex)` into `out`. */
  sample(phase: number, jointIndex: number, out: THREE.Vector3): THREE.Vector3 {
    const p = (((phase % 1) + 1) % 1) * this.bins;
    const b0 = Math.floor(p) % this.bins;
    const b1 = (b0 + 1) % this.bins;
    const frac = p - Math.floor(p);
    const w0 = 1 - frac;
    const i0 = (b0 * J.COUNT + jointIndex) * 3;
    const i1 = (b1 * J.COUNT + jointIndex) * 3;
    return out.set(
      this.table[i0] * w0 + this.table[i1] * frac,
      this.table[i0 + 1] * w0 + this.table[i1 + 1] * frac,
      this.table[i0 + 2] * w0 + this.table[i1 + 2] * frac,
    );
  }

  /** Scratch vectors for simultaneous two-bin Q-filter updates (no in-place bias). */
  private readonly tmp0 = new THREE.Vector3();
  private readonly tmp1 = new THREE.Vector3();

  /**
   * Update the cyclic phase bins with the observed tracking error `fbErr` (desired - actual rotation vector),
   * using a zero-phase ILC Q-filter and leak:
   * `v_ff <- Q(v_ff) * (1 - leak) + alpha * w * fbErr`, clamped to `maxRad`.
   */
  learn(phase: number, jointIndex: number, fbErr: THREE.Vector3): void {
    const p = (((phase % 1) + 1) % 1) * this.bins;
    const b0 = Math.floor(p) % this.bins;
    const b1 = (b0 + 1) % this.bins;
    const frac = p - Math.floor(p);
    const w0 = 1 - frac;
    const w1 = frac;
    // Compute both bin updates from the pre-update table so updating b0 doesn't bias b1's prevBin read.
    const has0 = this.computeBinUpdate(b0, jointIndex, fbErr, w0, this.tmp0);
    const has1 = this.computeBinUpdate(b1, jointIndex, fbErr, w1, this.tmp1);
    if (has0) {
      const i0 = (b0 * J.COUNT + jointIndex) * 3;
      this.table[i0] = this.tmp0.x;
      this.table[i0 + 1] = this.tmp0.y;
      this.table[i0 + 2] = this.tmp0.z;
    }
    if (has1) {
      const i1 = (b1 * J.COUNT + jointIndex) * 3;
      this.table[i1] = this.tmp1.x;
      this.table[i1 + 1] = this.tmp1.y;
      this.table[i1 + 2] = this.tmp1.z;
    }
    this.updates++;
  }

  private computeBinUpdate(
    bin: number,
    jointIndex: number,
    fbErr: THREE.Vector3,
    weight: number,
    out: THREE.Vector3,
  ): boolean {
    if (weight < 1e-4) return false;
    const prevBin = (bin + this.bins - 1) % this.bins;
    const nextBin = (bin + 1) % this.bins;
    const idx = (bin * J.COUNT + jointIndex) * 3;
    const iPrev = (prevBin * J.COUNT + jointIndex) * 3;
    const iNext = (nextBin * J.COUNT + jointIndex) * 3;
    const a = this.learningRate * weight;
    // ILC zero-phase Q-filter suppresses high-frequency bin-to-bin resonance while preserving
    // smooth periodic gravity/inertia feed-forward profiles (SIMBICON §6).
    const qSmooth = 0.2;
    const qSelf = 1 - 2 * qSmooth;
    const decay = 1 - 0.12 * a;
    let x = (this.table[idx] * qSelf + (this.table[iPrev] + this.table[iNext]) * qSmooth) * decay + a * fbErr.x;
    let y = (this.table[idx + 1] * qSelf + (this.table[iPrev + 1] + this.table[iNext + 1]) * qSmooth) * decay + a * fbErr.y;
    let z = (this.table[idx + 2] * qSelf + (this.table[iPrev + 2] + this.table[iNext + 2]) * qSmooth) * decay + a * fbErr.z;
    const lenSq = x * x + y * y + z * z;
    const maxSq = this.maxRad * this.maxRad;
    if (lenSq > maxSq) {
      const s = this.maxRad / Math.sqrt(lenSq);
      x *= s;
      y *= s;
      z *= s;
    }
    out.set(x, y, z);
    return true;
  }

  /** RMS magnitude (rad) of all learned feed-forward entries (diagnostic metric). */
  getRmsMagnitude(): number {
    let sum = 0;
    for (let i = 0; i < this.table.length; i += 3) {
      sum += this.table[i] * this.table[i] + this.table[i + 1] * this.table[i + 1] + this.table[i + 2] * this.table[i + 2];
    }
    return Math.sqrt(sum / (this.bins * J.COUNT));
  }
}

export interface HybridTrackingTelemetry {
  mode: HybridTrackingMode;
  /** Mean angular tracking error across active physics joints (rad). */
  meanTrackingErrorRad: number;
  /** RMS learned FEL feed-forward magnitude (rad). */
  felRmsRad: number;
  /** Active physics region bitmask. */
  physicsMask: number;
}

/**
 * Bridges kinematic animation clips (`HumanoidRig`) and `ArticulatedHumanoid` XPBD physics
 * with Feedback Error Learning, partial-body upper-physics masking, and modular locomotion modifiers.
 */
export class DmsHybridTracker {
  readonly config: HybridTrackerConfig;
  /**
   * Fixed-step clock: `step(dt)` runs whole 1/60 s steps so tracking plays out the same at any frame rate
   * (`clock.fixedStep = 0` steps by `dt`). Pose with `poseBlendedHumanoidRig(…, clock.alpha)` between steps.
   */
  readonly clock = new FixedStepClock();
  readonly modifiers: LocomotionModifiers;
  readonly fel: FeedbackErrorLearner;

  private meanErrRad = 0;
  private hasSyncedLower = false;
  private readonly targetQuats: THREE.Quaternion[] = Array.from({ length: J.COUNT }, () => new THREE.Quaternion());
  private readonly euler = new THREE.Euler(0, 0, 0, 'YXZ');
  private readonly qTmp = new THREE.Quaternion();
  private readonly qErr = new THREE.Quaternion();
  private readonly qMod = new THREE.Quaternion();
  private readonly qPhys = new THREE.Quaternion();
  private readonly v1 = new THREE.Vector3();
  private readonly v2 = new THREE.Vector3();
  private readonly v3 = new THREE.Vector3();
  private readonly worldQuats: THREE.Quaternion[] = Array.from({ length: B.COUNT }, () => new THREE.Quaternion());

  constructor(config?: Partial<HybridTrackerConfig>, modifiers?: Partial<LocomotionModifiers>) {
    this.config = { ...DEFAULT_HYBRID_TRACKER_CONFIG, ...config };
    this.modifiers = { ...DEFAULT_LOCOMOTION_MODIFIERS, ...modifiers };
    this.fel = new FeedbackErrorLearner(this.config.felBins, this.config.felLearningRate, this.config.felMaxRad);
  }

  /**
   * Copy persistent R5 damage & fatigue (`DmsCondition`) into `this.modifiers` (`injury`, `injuredLeg`, `fatigue`)
   * without overwriting `surfaceDrag` or `slopeRad`. Zero allocations.
   */
  syncCondition(condition: {
    toLocomotionModifiers(out?: Pick<LocomotionModifiers, 'injury' | 'injuredLeg' | 'fatigue'>): unknown;
  }): void {
    condition.toLocomotionModifiers(this.modifiers);
  }

  /** Trigger a brief upper-body physical flinch (`upperBodyFlinch`) without knocking legs off their clip. */
  triggerUpperBodyFlinch(rig: ArticulatedHumanoid, dir: THREE.Vector3, impulse = 18): void {
    const imp = this.v1.copy(dir);
    if (imp.lengthSq() < 1e-8) imp.set(0, 0, -1);
    else imp.normalize();
    imp.multiplyScalar(impulse);
    const chest = rig.bodies[B.CHEST];
    const hitPt = this.v2.copy(chest.pos).add(this.v3.set(0.06, 0.08, 0));
    rig.applyImpulseAtBody(B.CHEST, imp, hitPt);
  }

  /**
   * One hybrid frame:
   *  1. Reads incoming clip local rotations from `animBones` (optional; defaults to identity if omitted).
   *  2. Applies modular locomotion modifiers (injury, mud/sand drag, slope, fatigue, banking).
   *  3. Applies FEL feed-forward offsets + low-gain motor targets.
   *  4. In `'partialUpper'` mode, pins the lower-body rigid links (`PELVIS`, `THIGH_*`, `SHIN_*`, `FOOT_*`)
   *     to the animated rig's world transforms so the upper body dynamically rides on top of crisp locomotion.
   *  5. Steps XPBD and updates FEL from observed tracking error.
   */
  step(
    rig: ArticulatedHumanoid,
    dt: number,
    phase: number,
    animBones?: Readonly<Record<HumanoidBone, THREE.Object3D>>,
    env: ArticulatedEnvironment = {},
  ): number {
    return this.clock.advance(dt, (h) => this.simulate(rig, h, phase, animBones, env));
  }

  /** One fixed step of tracking + XPBD. */
  private simulate(
    rig: ArticulatedHumanoid,
    dt: number,
    phase: number,
    animBones: Readonly<Record<HumanoidBone, THREE.Object3D>> | undefined,
    env: ArticulatedEnvironment,
  ): void {
    const safeDt = THREE.MathUtils.clamp(dt, 1e-4, 0.04);
    // Only use partialUpper masking when animBones are actually provided; otherwise fall back to fullActive
    // so legs aren't left unpinned with zero motor strength.
    const isPartialUpper = this.config.mode === 'partialUpper' && !!animBones;
    const physicsMask = isPartialUpper ? DMS_REGION.UPPER : DMS_REGION.FULL;

    // 1. Capture incoming clip local quaternions (or identity rest)
    for (let i = 0; i < J.COUNT; i++) {
      const boneName = JOINT_TO_CHILD_BONE[i];
      if (boneName && animBones && animBones[boneName]) {
        this.targetQuats[i].copy(animBones[boneName].quaternion);
      } else {
        this.targetQuats[i].identity();
      }
    }

    // 2. Layer modular locomotion modifiers onto target quaternions & motor strengths
    this.applyLocomotionModifiers(rig, phase);

    // 3. If `'partialUpper'`, lock lower-body links as kinematic anchors to the animated skeleton
    if (isPartialUpper && animBones) {
      this.syncLowerBodyFromAnim(rig, animBones, safeDt, true);
    } else {
      this.hasSyncedLower = false;
    }

    // 4. Write FEL-augmented low-gain motor targets for all joints in `physicsMask`
    for (let i = 0; i < J.COUNT; i++) {
      const m = rig.motors[i];
      if (!(JOINT_REGION[i] & physicsMask)) {
        m.strength = 0;
        continue;
      }
      m.worldSpace = false;
      m.driveParentWorld = false;
      m.targetQuat.copy(this.targetQuats[i]);

      if (this.config.enableFel) {
        this.fel.sample(phase, i, this.v1);
        const len = this.v1.length();
        if (len > 1e-5) {
          this.qTmp.setFromAxisAngle(this.v2.copy(this.v1).multiplyScalar(1 / len), len);
          m.targetQuat.multiply(this.qTmp);
        }
      }

      // Apply injury leg tone reduction if in fullActive mode
      let strength = this.config.trackingStrength;
      if (this.modifiers.injury > 0.01) {
        const isInjL = this.modifiers.injuredLeg === 'left' && (i === J.HIP_L || i === J.KNEE_L);
        const isInjR = this.modifiers.injuredLeg === 'right' && (i === J.HIP_R || i === J.KNEE_R);
        if (isInjL || isInjR) strength *= Math.max(0.25, 1 - this.modifiers.injury * 0.65);
      }
      if (this.modifiers.fatigue > 0.01 && (i === J.SHOULDER_L || i === J.SHOULDER_R || i === J.ELBOW_L || i === J.ELBOW_R)) {
        strength *= Math.max(0.4, 1 - this.modifiers.fatigue * 0.45);
      }

      m.strength = strength;
      m.damping = this.config.trackingDamping;
    }

    // 5. Step XPBD physics, then release kinematic flags so full-body handoffs stay dynamic
    rig.step(safeDt, env);
    if (isPartialUpper) {
      rig.bodies[B.PELVIS].kinematic = false;
      rig.bodies[B.THIGH_L].kinematic = false;
      rig.bodies[B.SHIN_L].kinematic = false;
      rig.bodies[B.FOOT_L].kinematic = false;
      rig.bodies[B.THIGH_R].kinematic = false;
      rig.bodies[B.SHIN_R].kinematic = false;
      rig.bodies[B.FOOT_R].kinematic = false;
    }

    // 6. Measure tracking error & update FEL phase bin
    let errSum = 0;
    let errCount = 0;
    for (let i = 0; i < J.COUNT; i++) {
      if (!(JOINT_REGION[i] & physicsMask)) continue;
      const j = rig.joints[i];
      const a = rig.bodies[j.parent];
      const b = rig.bodies[j.child];
      // Actual relative orientation: qActual = inv(a.quat) * b.quat
      this.qTmp.copy(a.quat).invert().multiply(b.quat);
      // Error from desired targetQuats[i] in the child frame (matches right-multiply `target * qFel`):
      // qErr = inv(qActual) * target
      this.qErr.copy(this.qTmp).invert().multiply(this.targetQuats[i]);
      if (this.qErr.w < 0) this.qErr.set(-this.qErr.x, -this.qErr.y, -this.qErr.z, -this.qErr.w);
      const s = Math.hypot(this.qErr.x, this.qErr.y, this.qErr.z);
      const ang = 2 * Math.atan2(s, this.qErr.w);
      errSum += ang;
      errCount++;

      if (this.config.enableFel && s > 1e-6 && ang < 0.85) {
        // Only learn from normal periodic tracking error (ignore huge shock impacts > 0.85 rad);
        // attribute error at `phase` with 1-bin anticipatory lead to compensate 2nd-order motor lag.
        this.v1.set(this.qErr.x / s, this.qErr.y / s, this.qErr.z / s).multiplyScalar(ang);
        this.fel.learn(phase - 1 / this.fel.bins, i, this.v1);
      }
    }
    this.meanErrRad = errCount > 0 ? errSum / errCount : 0;
  }

  /**
   * Blend `outBones` smoothly between `animBones` and the XPBD `rig` pose:
   * - `blendWeight` in `[0..1]` (`0` = pure clip, `1` = full physics on active `physicsMask`).
   * - In `'partialUpper'` mode, legs always stay at pure clip while upper body blends by `blendWeight`.
   */
  poseBlendedHumanoidRig(
    rig: ArticulatedHumanoid,
    animBones: Readonly<Record<HumanoidBone, THREE.Object3D>>,
    outBones: Readonly<Record<HumanoidBone, THREE.Object3D>>,
    blendWeight = 1.0,
    alpha = 1,
  ): void {
    const w = THREE.MathUtils.clamp(blendWeight, 0, 1);
    const physicsMask = this.config.mode === 'partialUpper' ? DMS_REGION.UPPER : DMS_REGION.FULL;

    // Copy animated pose first
    for (const name of HUMANOID_BONES) {
      outBones[name].position.copy(animBones[name].position);
      outBones[name].quaternion.copy(animBones[name].quaternion);
    }

    if (w <= 1e-4) {
      outBones.root.updateMatrixWorld(true);
      return;
    }

    // Cache rigid body world quaternions (`alpha` of the way through the last step, for fixed-step rendering)
    for (let i = 0; i < B.COUNT; i++) rig.getInterpolatedTransform(i, alpha, this.v2, this.worldQuats[i]);

    // If fullActive, blend hips in root-local space so non-identity `animBones.root` is not applied twice
    if (physicsMask & DMS_REGION.LOWER) {
      const pelvis = rig.bodies[B.PELVIS];
      const pelvisQuat = this.worldQuats[B.PELVIS];
      rig.getInterpolatedTransform(B.PELVIS, alpha, this.v2, this.qTmp);
      this.v1.copy(pelvis.boneOriginLocal).applyQuaternion(pelvisQuat).add(this.v2);
      this.qTmp.copy(outBones.root.quaternion).invert();
      this.v1.sub(outBones.root.position).applyQuaternion(this.qTmp);
      this.qPhys.copy(this.qTmp).multiply(pelvisQuat);
      outBones.hips.position.lerp(this.v1, w);
      outBones.hips.quaternion.slerp(this.qPhys, w);
    }

    // Slerp each joint's child bone in `physicsMask` from clip → XPBD local rotation
    for (let i = 0; i < J.COUNT; i++) {
      if (!(JOINT_REGION[i] & physicsMask)) continue;
      const boneName = JOINT_TO_CHILD_BONE[i];
      if (!boneName) continue;
      const j = rig.joints[i];
      // Visual rig attaches upper arms directly to chest (skipping physics-only clavicles).
      const parentIdx = i === J.SHOULDER_L || i === J.SHOULDER_R ? B.CHEST : j.parent;
      this.qPhys.copy(this.worldQuats[parentIdx]).invert().multiply(this.worldQuats[j.child]);
      outBones[boneName].quaternion.slerp(this.qPhys, w);
    }

    outBones.root.updateMatrixWorld(true);
  }

  getTelemetry(): HybridTrackingTelemetry {
    return {
      mode: this.config.mode,
      meanTrackingErrorRad: this.meanErrRad,
      felRmsRad: this.fel.getRmsMagnitude(),
      physicsMask: this.config.mode === 'partialUpper' ? DMS_REGION.UPPER : DMS_REGION.FULL,
    };
  }

  private applyLocomotionModifiers(_rig: ArticulatedHumanoid, phase: number): void {
    const mod = this.modifiers;
    const gaitSin = Math.sin(phase * Math.PI * 2);

    // 1. Torso pitch & lateral lean from fatigue, surface drag, slope, acceleration, and banking
    const torsoPitch =
      mod.fatigue * 0.24 +
      mod.surfaceDrag * 0.16 +
      THREE.MathUtils.clamp(mod.slopeRad * 0.45, -0.25, 0.28) +
      THREE.MathUtils.clamp(mod.accelFwd * 0.035, -0.2, 0.2);

    const injSign = mod.injuredLeg === 'right' ? -1 : 1;
    const injLean = mod.injury * (0.14 + 0.08 * Math.max(0, gaitSin * injSign)) * injSign;
    const bankRoll = THREE.MathUtils.clamp(-mod.turnRate * 0.14, -0.26, 0.26);
    const torsoRoll = injLean + bankRoll;

    if (Math.abs(torsoPitch) > 1e-4 || Math.abs(torsoRoll) > 1e-4) {
      this.qMod.setFromEuler(this.euler.set(torsoPitch * 0.55, 0, torsoRoll * 0.55, 'YXZ'));
      this.targetQuats[J.SPINE].multiply(this.qMod);
      this.qMod.setFromEuler(this.euler.set(torsoPitch * 0.45, 0, torsoRoll * 0.45, 'YXZ'));
      this.targetQuats[J.CHEST].multiply(this.qMod);
      // Counter-pitch head slightly so eyes stay level on horizon
      this.qMod.setFromEuler(this.euler.set(-torsoPitch * 0.5, 0, -torsoRoll * 0.35, 'YXZ'));
      this.targetQuats[J.HEAD].multiply(this.qMod);
    }

    // 2. Shoulder slump & arm guard from fatigue / injury
    if (mod.fatigue > 0.01 || mod.injury > 0.01) {
      const slump = mod.fatigue * 0.22 + mod.injury * 0.12;
      this.qMod.setFromEuler(this.euler.set(-slump, 0, slump * 0.3, 'YXZ'));
      this.targetQuats[J.SHOULDER_L].multiply(this.qMod);
      this.qMod.setFromEuler(this.euler.set(-slump, 0, -slump * 0.3, 'YXZ'));
      this.targetQuats[J.SHOULDER_R].multiply(this.qMod);
    }

    // 3. Lower-body modifiers (mud/sand high knee lift + slope hip offset + injury limp)
    if (mod.surfaceDrag > 0.01 || Math.abs(mod.slopeRad) > 0.01 || mod.injury > 0.01) {
      const slopeHip = -mod.slopeRad * 0.45;
      const mudKnee = mod.surfaceDrag * 0.42;
      const injKneeL = mod.injuredLeg === 'left' ? mod.injury * 0.35 : 0;
      const injKneeR = mod.injuredLeg === 'right' ? mod.injury * 0.35 : 0;

      if (Math.abs(slopeHip) > 1e-4) {
        this.qMod.setFromEuler(this.euler.set(slopeHip, 0, 0, 'YXZ'));
        this.targetQuats[J.HIP_L].multiply(this.qMod);
        this.targetQuats[J.HIP_R].multiply(this.qMod);
      }
      if (mudKnee + injKneeL > 1e-4) {
        this.qMod.setFromEuler(this.euler.set(mudKnee + injKneeL, 0, 0, 'YXZ'));
        this.targetQuats[J.KNEE_L].multiply(this.qMod);
      }
      if (mudKnee + injKneeR > 1e-4) {
        this.qMod.setFromEuler(this.euler.set(mudKnee + injKneeR, 0, 0, 'YXZ'));
        this.targetQuats[J.KNEE_R].multiply(this.qMod);
      }
    }
  }

  /** Lock lower-body rigid links (`PELVIS`, thighs, shins, feet) to animated rig world transforms. */
  private syncLowerBodyFromAnim(
    rig: ArticulatedHumanoid,
    animBones: Readonly<Record<HumanoidBone, THREE.Object3D>>,
    dt: number,
    setKinematic = false,
  ): void {
    animBones.root.updateMatrixWorld(true);
    const invDt = 1 / Math.max(1e-4, dt);
    const lowerBodies = [B.PELVIS, B.THIGH_L, B.SHIN_L, B.FOOT_L, B.THIGH_R, B.SHIN_R, B.FOOT_R] as const;

    for (const idx of lowerBodies) {
      const b = rig.bodies[idx];
      if (setKinematic) b.kinematic = true;
      if (!b.bone) continue;
      const bone = animBones[b.bone];
      if (!bone) continue;
      bone.getWorldPosition(this.v1);
      bone.getWorldQuaternion(this.qTmp);
      // COM world position = boneWorldPos - boneWorldQuat * boneOriginLocal
      this.v2.copy(b.boneOriginLocal).applyQuaternion(this.qTmp);
      this.v1.sub(this.v2);

      // Guard frame-0 / teleport jumps (> 0.5 m) so kinematic sync doesn't inject a huge velocity spike
      const jumpSq = this.v1.distanceToSquared(b.pos);
      if (!this.hasSyncedLower || jumpSq > 0.25) {
        b.vel.set(0, 0, 0);
        b.angVel.set(0, 0, 0);
      } else {
        b.vel.subVectors(this.v1, b.pos).multiplyScalar(invDt);
        // World-space finite-difference angular velocity: qDelta = qTmp * inv(b.quat)
        this.qErr.copy(b.quat).invert().premultiply(this.qTmp);
        if (this.qErr.w < 0) this.qErr.set(-this.qErr.x, -this.qErr.y, -this.qErr.z, -this.qErr.w);
        const s = Math.hypot(this.qErr.x, this.qErr.y, this.qErr.z);
        if (s > 1e-6) {
          const ang = 2 * Math.atan2(s, this.qErr.w) * invDt;
          b.angVel.set((this.qErr.x / s) * ang, (this.qErr.y / s) * ang, (this.qErr.z / s) * ang);
        } else {
          b.angVel.set(0, 0, 0);
        }
      }
      b.pos.copy(this.v1);
      b.prevPos.copy(this.v1);
      b.quat.copy(this.qTmp);
      b.prevQuat.copy(this.qTmp);
    }
    this.hasSyncedLower = true;
  }
}
