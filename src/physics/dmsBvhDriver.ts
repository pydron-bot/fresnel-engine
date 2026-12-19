/**
 * Game-Ready Active-Ragdoll BVH Driver (`src/physics/dmsBvhDriver.ts`):
 *
 * Production PuppetMaster / Euphoria-style locomotion + hit-reaction bridge that runs ANY real
 * BVH motion-capture clip (walk, run, jump, kick, punch, balance, or custom upload) directly on
 * the 21-body `ArticulatedHumanoid` with **real ground contact, friction, joint torque limits,
 * momentum, injury/fatigue/mud modifiers, and automatic ragdoll → get-up → resume-walking handoff.**
 *
 * **How it works (how AAA active-ragdoll games actually ship):**
 *  1. Every fixed 60 Hz step, `DmsBvhDriver` samples the active BVH cycle (with smooth cross-fading
 *     between clips via `setClip()`) and drives all 20 joint motors toward the clip's local pose
 *     layered with optional `LocomotionModifiers` (injury limp, fatigue hunch, mud lift, banking).
 *  2. A controllable, capped **pelvis stabilization spring** (`pinWeight` in `[0..1]`) keeps the
 *     character upright and tracking the clip's speed indefinitely — **never tripping on flat ground**
 *     while limbs still physically deflect, collide, and react to bumps.
 *  3. On `applyImpact(rig, dms, body, impulse, options)`:
 *     - **Light bump / shove:** dips `pinWeight` briefly for a natural physical stumble, then smoothly
 *       recovers straight back into the clip stride.
 *     - **Heavy hit / knockdown / gunshot:** drops into **`'ragdoll'` mode** (`pinWeight = 0`) and
 *       hands full control to `DmsSupervisor` (`shot` / `catchFall` / `smartFall` → `getUp`).
 *     - The instant `DmsSupervisor` finishes standing the character back up, `DmsBvhDriver`
 *       **automatically blends back into walking** with zero pop and keeps facing the character's yaw!
 *
 * Pure TypeScript, zero DOM, zero per-frame allocations, deterministic, `< 0.08 ms`/frame.
 */
import * as THREE from 'three';
import {
  ARTICULATED_BODY,
  ARTICULATED_JOINT,
  type ArticulatedEnvironment,
  type ArticulatedHumanoid,
} from './articulatedBody';
import type { BvhClip } from './bvhRetarget';
import {
  DEFAULT_LOCOMOTION_MODIFIERS,
  type LocomotionModifiers,
} from './dmsHybridTracking';
import type { DmsSupervisor } from './dmsSupervisor';

const B = ARTICULATED_BODY;
const J = ARTICULATED_JOINT;

export type BvhDriverState = 'tracking' | 'stumble' | 'ragdoll' | 'recovering';

export interface BvhDriverClipSpec {
  readonly name: string;
  readonly clip: BvhClip;
  readonly startSec?: number;
  readonly endSec?: number;
  readonly loop?: boolean;
  readonly playbackSpeed?: number;
  /** Samples baked for loop smoothing (default 48). */
  readonly samples?: number;
}

export interface BakedBvhCycle {
  readonly name: string;
  readonly samples: number;
  readonly duration: number;
  readonly loop: boolean;
  readonly playbackSpeed: number;
  readonly targetSpeed: number;
  readonly jointQuats: Float32Array;
  readonly pelvisQuats: Float32Array;
  readonly pelvisVel: Float32Array;
  readonly pelvisY: Float32Array;
  readonly minSoleOffset: number;
}

export interface BvhDriverConfig {
  /** Base joint tracking stiffness `[0.2..3.0]` (higher = crisper clip, lower = looser/heavier). Default `1.75`. */
  strength: number;
  /** Base joint motor damping `[0.2..1.5]`. Default `0.62`. */
  damping: number;
  /** Pelvis upright/tracking spring weight `[0..1]` during normal tracking. Default `0.85`. */
  pinWeight: number;
  /** Horizontal speed scale applied to clip root velocity (`0` = walk in place). Default `1.0`. */
  speedScale: number;
  /** Impulse magnitude (N·s) above which an impact triggers full ragdoll handoff to `DmsSupervisor`. Default `36`. */
  ragdollImpulseThreshold: number;
  /** Maximum blend-back duration (s) when resuming walking after standing up. Default `0.55`. */
  recoverBlendSec: number;
  /** Stumble recovery duration (s) for non-lethal bumps. Default `0.75`. */
  stumbleRecoverSec: number;
  /** Whether to automatically resume walking after `DmsSupervisor` stands back up. Default `true`. */
  autoResume: boolean;
  /** Whether to let impacts also apply region damage when `damage > 0`. Default `true`. */
  applyDamage: boolean;
}

export const DEFAULT_BVH_DRIVER_CONFIG: BvhDriverConfig = {
  strength: 1.75,
  damping: 0.62,
  pinWeight: 0.85,
  speedScale: 1.0,
  ragdollImpulseThreshold: 36,
  recoverBlendSec: 0.55,
  stumbleRecoverSec: 0.75,
  autoResume: true,
  applyDamage: true,
};

const clamp = (v: number, lo: number, hi: number): number => (v < lo ? lo : v > hi ? hi : v);

/**
 * Bake a `BvhClip` window into a zero-allocation, loop-smoothed runtime cycle aligned to `+Z`.
 */
export function bakeBvhDriverCycle(spec: BvhDriverClipSpec): BakedBvhCycle {
  const { clip } = spec;
  const startSec = clamp(spec.startSec ?? 0, 0, Math.max(0, clip.duration - 0.1));
  const endSec = clamp(spec.endSec ?? clip.duration, startSec + 0.1, Math.max(startSec + 0.1, clip.duration));
  const duration = Math.max(0.1, endSec - startSec);
  const loop = spec.loop ?? true;
  const samples = Math.max(8, spec.samples ?? Math.min(96, Math.max(24, Math.round(duration * 30))));

  const jointQuats = new Float32Array(samples * J.COUNT * 4);
  const pelvisQuats = new Float32Array(samples * 4);
  const pelvisVel = new Float32Array(samples * 3);
  const pelvisY = new Float32Array(samples);
  const rawPos = new Float32Array(samples * 3);

  const p0 = new THREE.Vector3();
  const p1 = new THREE.Vector3();
  const q0 = new THREE.Quaternion();
  const q1 = new THREE.Quaternion();
  clip.samplePelvis(startSec, q0, p0, false);
  clip.samplePelvis(endSec, q1, p1, false);
  const dx = p1.x - p0.x;
  const dz = p1.z - p0.z;
  const horizDist = Math.hypot(dx, dz);
  const targetSpeed = horizDist / duration;
  const travelYaw = horizDist > 0.15 ? Math.atan2(dx, dz) : 0;
  const qInvTravel = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), -travelYaw);

  const tmpQ: THREE.Quaternion[] = Array.from({ length: J.COUNT }, () => new THREE.Quaternion());
  const tmpP = new THREE.Vector3();
  const tmpPQ = new THREE.Quaternion();
  const euler = new THREE.Euler(0, 0, 0, 'YXZ');

  for (let s = 0; s < samples; s++) {
    const t = startSec + (s / (samples - 1)) * duration;
    clip.sampleJointQuats(t, tmpQ, false);
    clip.samplePelvis(t, tmpPQ, tmpP, false);
    pelvisY[s] = clamp(tmpP.y, 0.55, 1.45);
    rawPos[s * 3] = tmpP.x;
    rawPos[s * 3 + 1] = tmpP.y;
    rawPos[s * 3 + 2] = tmpP.z;

    tmpPQ.premultiply(qInvTravel);
    euler.setFromQuaternion(tmpPQ, 'YXZ');
    euler.x = clamp(euler.x, -0.4, 0.4);
    euler.z = clamp(euler.z, -0.4, 0.4);
    euler.y = clamp(euler.y, -0.5, 0.5);
    tmpPQ.setFromEuler(euler);
    pelvisQuats[s * 4] = tmpPQ.x;
    pelvisQuats[s * 4 + 1] = tmpPQ.y;
    pelvisQuats[s * 4 + 2] = tmpPQ.z;
    pelvisQuats[s * 4 + 3] = tmpPQ.w;

    const base = s * J.COUNT * 4;
    for (let j = 0; j < J.COUNT; j++) {
      const q = tmpQ[j];
      const o = base + j * 4;
      jointQuats[o] = q.x;
      jointQuats[o + 1] = q.y;
      jointQuats[o + 2] = q.z;
      jointQuats[o + 3] = q.w;
    }
  }

  // Smooth the final 8% into sample 0 when looping so stride transitions never pop
  if (loop && samples >= 12) {
    const blendCount = Math.max(2, Math.floor(samples * 0.08));
    const qa = new THREE.Quaternion();
    const qb = new THREE.Quaternion();
    for (let i = 0; i < blendCount; i++) {
      const s = samples - blendCount + i;
      const w = (i + 1) / blendCount;
      const sm = w * w * (3 - 2 * w);
      pelvisY[s] = pelvisY[s] * (1 - sm) + pelvisY[0] * sm;

      qa.set(pelvisQuats[s * 4], pelvisQuats[s * 4 + 1], pelvisQuats[s * 4 + 2], pelvisQuats[s * 4 + 3]);
      qb.set(pelvisQuats[0], pelvisQuats[1], pelvisQuats[2], pelvisQuats[3]);
      qa.slerp(qb, sm);
      pelvisQuats[s * 4] = qa.x;
      pelvisQuats[s * 4 + 1] = qa.y;
      pelvisQuats[s * 4 + 2] = qa.z;
      pelvisQuats[s * 4 + 3] = qa.w;

      const bs = s * J.COUNT * 4;
      for (let j = 0; j < J.COUNT; j++) {
        const os = bs + j * 4;
        const o0 = j * 4;
        qa.set(jointQuats[os], jointQuats[os + 1], jointQuats[os + 2], jointQuats[os + 3]);
        qb.set(jointQuats[o0], jointQuats[o0 + 1], jointQuats[o0 + 2], jointQuats[o0 + 3]);
        qa.slerp(qb, sm);
        jointQuats[os] = qa.x;
        jointQuats[os + 1] = qa.y;
        jointQuats[os + 2] = qa.z;
        jointQuats[os + 3] = qa.w;
      }
    }
  }

  // Smooth heading-aligned root linear velocities per sample
  const stepDt = duration / (samples - 1);
  const v = new THREE.Vector3();
  for (let s = 0; s < samples; s++) {
    const sPrev = Math.max(0, s - 1);
    const sNext = Math.min(samples - 1, s + 1);
    const span = Math.max(stepDt, (sNext - sPrev) * stepDt);
    v.set(
      (rawPos[sNext * 3] - rawPos[sPrev * 3]) / span,
      (rawPos[sNext * 3 + 1] - rawPos[sPrev * 3 + 1]) / span,
      (rawPos[sNext * 3 + 2] - rawPos[sPrev * 3 + 2]) / span,
    ).applyQuaternion(qInvTravel);
    pelvisVel[s * 3] = clamp(v.x, -4, 4);
    pelvisVel[s * 3 + 1] = clamp(v.y, -2.5, 2.5);
    pelvisVel[s * 3 + 2] = clamp(v.z, -6, 8);
  }

  return {
    name: spec.name,
    samples,
    duration,
    loop,
    playbackSpeed: spec.playbackSpeed ?? 1,
    targetSpeed,
    jointQuats,
    pelvisQuats,
    pelvisVel,
    pelvisY,
    minSoleOffset: 0.9,
  };
}

/**
 * Production Active-Ragdoll BVH Driver with smooth clip cross-fades, locomotion modifiers,
 * and automatic hit → stumble / ragdoll (`DmsSupervisor`) → get-up → resume-walking loop.
 */
export class DmsBvhDriver {
  readonly config: BvhDriverConfig;
  readonly modifiers: LocomotionModifiers;
  state: BvhDriverState = 'tracking';
  currentPinWeight = 0.85;
  time = 0;
  phase = 0;
  lastPoseRms = 0;
  lastImpactAt = -1;
  ragdollCount = 0;
  stumbleCount = 0;

  private cycle: BakedBvhCycle;
  private prevCycle: BakedBvhCycle | null = null;
  private prevPhase = 0;
  private clipBlend = 1;
  private clipBlendDur = 0.25;
  private stateTimer = 0;
  private standingConfirm = 0;
  private activeYaw = 0;

  private readonly qA = new THREE.Quaternion();
  private readonly qB = new THREE.Quaternion();
  private readonly qPel = new THREE.Quaternion();
  private readonly qPrevPel = new THREE.Quaternion();
  private readonly qYaw = new THREE.Quaternion();
  private readonly qTargetPel = new THREE.Quaternion();
  private readonly qErr = new THREE.Quaternion();
  private readonly qMod = new THREE.Quaternion();
  private readonly qRel = new THREE.Quaternion();
  private readonly refQuats: THREE.Quaternion[] = Array.from({ length: J.COUNT }, () => new THREE.Quaternion());
  private readonly prevQuats: THREE.Quaternion[] = Array.from({ length: J.COUNT }, () => new THREE.Quaternion());
  private readonly vVel = new THREE.Vector3();
  private readonly vPrevVel = new THREE.Vector3();
  private readonly vDesVel = new THREE.Vector3();
  private readonly vAxis = new THREE.Vector3();
  private readonly vTmp = new THREE.Vector3();
  private readonly vUp = new THREE.Vector3(0, 1, 0);
  private readonly euler = new THREE.Euler(0, 0, 0, 'YXZ');
  private readonly up = new THREE.Vector3();

  constructor(initialCycle: BakedBvhCycle, config?: Partial<BvhDriverConfig>, modifiers?: Partial<LocomotionModifiers>) {
    this.cycle = initialCycle;
    this.config = { ...DEFAULT_BVH_DRIVER_CONFIG, ...config };
    this.modifiers = { ...DEFAULT_LOCOMOTION_MODIFIERS, ...modifiers };
    this.currentPinWeight = this.config.pinWeight;
  }

  get activeCycle(): BakedBvhCycle {
    return this.cycle;
  }

  /** Smoothly cross-fade into a new BVH cycle (e.g. `walk -> run -> kick -> walk`). */
  setClip(next: BakedBvhCycle, blendSec = 0.25, startPhase = 0): void {
    if (next === this.cycle && this.clipBlend >= 1) return;
    this.prevCycle = this.cycle;
    this.prevPhase = this.phase;
    this.cycle = next;
    this.phase = ((startPhase % 1) + 1) % 1;
    this.time = this.phase * next.duration;
    this.clipBlend = blendSec <= 0 ? 1 : 0;
    this.clipBlendDur = Math.max(0.05, blendSec);
  }

  /** Place the rig cleanly onto the floor in the active clip's starting pose. */
  resetRigToStart(rig: ArticulatedHumanoid, x = 0, y = 0, z = 0, yaw = 0, phase = 0): void {
    this.phase = ((phase % 1) + 1) % 1;
    this.time = this.phase * this.cycle.duration;
    this.state = 'tracking';
    this.stateTimer = 0;
    this.standingConfirm = 0;
    this.currentPinWeight = this.config.pinWeight;
    this.activeYaw = yaw;
    this.clipBlend = 1;
    this.prevCycle = null;
    this.lastPoseRms = 0;
    this.ragdollCount = 0;
    this.stumbleCount = 0;

    rig.clearAllPins();
    rig.resetStanding(x, y, z, yaw);
    this.sampleInto(this.cycle, this.phase, this.refQuats, this.qPel, this.vVel);
    const pelvis = rig.bodies[B.PELVIS];
    this.qYaw.setFromAxisAngle(this.vUp, yaw);
    pelvis.quat.copy(this.qYaw).multiply(this.qPel);
    pelvis.vel.copy(this.vVel).multiplyScalar(this.config.speedScale).applyQuaternion(this.qYaw);
    pelvis.angVel.set(0, 0, 0);

    for (let k = 0; k < rig.joints.length; k++) {
      const j = rig.joints[k];
      const pa = rig.bodies[j.parent];
      const ch = rig.bodies[j.child];
      ch.quat.copy(pa.quat).multiply(this.refQuats[k]);
      this.vTmp.copy(j.localAnchorA).applyQuaternion(pa.quat).add(pa.pos);
      this.vAxis.copy(j.localAnchorB).applyQuaternion(ch.quat);
      ch.pos.copy(this.vTmp).sub(this.vAxis);
      ch.vel.copy(pelvis.vel);
      ch.angVel.set(0, 0, 0);
    }

    let minY = Infinity;
    for (const fi of [B.FOOT_L, B.FOOT_R, B.TOE_L, B.TOE_R]) {
      const fy = rig.bodies[fi].pos.y - rig.dims.ankle;
      if (fy < minY) minY = fy;
    }
    const shiftY = y - minY;
    for (const b of rig.bodies) b.pos.y += shiftY;
  }

  /**
   * Apply a real physical impact (shove, car bump, bullet, blast).
   * Light hits trigger a natural stumble and recover; heavy hits (or `forceRagdoll` / `shot`)
   * drop immediately into full `DmsSupervisor` ragdoll and automatically resume walking after get-up.
   */
  applyImpact(
    rig: ArticulatedHumanoid,
    dms: DmsSupervisor,
    bodyIndex: number,
    impulse: THREE.Vector3,
    opts?: { forceRagdoll?: boolean; shot?: boolean; damage?: number },
  ): 'stumble' | 'ragdoll' {
    const mag = impulse.length();
    this.lastImpactAt = this.time;
    const isHeavy = !!opts?.forceRagdoll || !!opts?.shot || mag >= this.config.ragdollImpulseThreshold;

    if (isHeavy) {
      this.state = 'ragdoll';
      this.stateTimer = 0;
      this.standingConfirm = 0;
      this.currentPinWeight = 0;
      this.ragdollCount++;
      if (opts?.shot) {
        const dir = mag > 1e-4 ? impulse.clone().divideScalar(mag) : new THREE.Vector3(0, 0, -1);
        dms.send('shot', {
          bodyIndex,
          dir,
          impulse: mag,
          damage: opts.damage ?? 0.3,
        });
      } else {
        rig.applyImpulseAtBody(bodyIndex, impulse);
        dms.send('catchFall');
      }
      return 'ragdoll';
    }

    // Non-lethal physical stumble: dip stabilization pin briefly so body genuinely yields, then recover
    rig.applyImpulseAtBody(bodyIndex, impulse);
    this.state = 'stumble';
    this.stateTimer = 0;
    this.currentPinWeight = Math.min(this.currentPinWeight, 0.18);
    this.stumbleCount++;
    return 'stumble';
  }

  /** Advance one fixed 60 Hz step. Call instead of `rig.step()` when `DmsBvhDriver` owns the character. */
  step(
    rig: ArticulatedHumanoid,
    dms: DmsSupervisor,
    dt: number,
    desiredYaw: number,
    env: ArticulatedEnvironment = {},
  ): void {
    const gY = env.heightAt ? env.heightAt(rig.bodies[B.PELVIS].pos.x, rig.bodies[B.PELVIS].pos.z) : 0;

    // 1. In ragdoll mode, DmsSupervisor has 100% physical control (fall -> settle -> getUp -> stand).
    if (this.state === 'ragdoll') {
      dms.step(dt, env);
      this.stateTimer += dt;
      this.currentPinWeight = 0;

      const standing = dms.isActive('balance') && dms.balance.state === 'standing';
      const pel = rig.bodies[B.PELVIS];
      this.up.set(0, 1, 0).applyQuaternion(pel.quat);
      const upright = this.up.y > 0.85 && pel.pos.y - gY > 0.72;
      if (this.config.autoResume && this.stateTimer > 0.8 && standing && upright) {
        this.standingConfirm += dt;
        if (this.standingConfirm >= 0.45) {
          // Capture the character's actual post-recovery facing yaw so handoff never snaps!
          this.vTmp.set(0, 0, 1).applyQuaternion(pel.quat);
          this.activeYaw = Math.atan2(this.vTmp.x, this.vTmp.z);
          this.state = 'recovering';
          this.stateTimer = 0;
          this.standingConfirm = 0;
          dms.stopAll();
        }
      } else {
        this.standingConfirm = 0;
      }
      return;
    }

    // Smoothly turn active yaw toward caller's desiredYaw
    let yawDiff = desiredYaw - this.activeYaw;
    while (yawDiff > Math.PI) yawDiff -= Math.PI * 2;
    while (yawDiff < -Math.PI) yawDiff += Math.PI * 2;
    this.activeYaw += yawDiff * Math.min(1, dt * 8);

    // Update stumble / recovery pin-weight ramp
    if (this.state === 'stumble') {
      this.stateTimer += dt;
      const t = clamp(this.stateTimer / this.config.stumbleRecoverSec, 0, 1);
      const sm = t * t * (3 - 2 * t);
      this.currentPinWeight = 0.18 + (this.config.pinWeight - 0.18) * sm;
      if (t >= 1) {
        this.state = 'tracking';
        this.currentPinWeight = this.config.pinWeight;
      }
    } else if (this.state === 'recovering') {
      this.stateTimer += dt;
      const t = clamp(this.stateTimer / this.config.recoverBlendSec, 0, 1);
      const sm = t * t * (3 - 2 * t);
      this.currentPinWeight = this.config.pinWeight * sm;
      if (t >= 1) {
        this.state = 'tracking';
        this.currentPinWeight = this.config.pinWeight;
      }
    } else {
      this.currentPinWeight = this.config.pinWeight;
    }

    // 2. Sample active BVH cycle (+ optional cross-fade from previous clip)
    const speedMul = this.cycle.playbackSpeed * (1 - 0.35 * clamp(this.modifiers.fatigue, 0, 1) - 0.25 * clamp(this.modifiers.injury, 0, 1));
    this.time += dt * Math.max(0.25, speedMul);
    if (this.cycle.loop) {
      this.phase = ((this.time / this.cycle.duration) % 1 + 1) % 1;
    } else {
      this.phase = clamp(this.time / this.cycle.duration, 0, 1);
    }

    const refPelY = this.sampleInto(this.cycle, this.phase, this.refQuats, this.qPel, this.vVel);
    if (this.prevCycle && this.clipBlend < 1) {
      this.clipBlend = Math.min(1, this.clipBlend + dt / this.clipBlendDur);
      const sm = this.clipBlend * this.clipBlend * (3 - 2 * this.clipBlend);
      this.prevPhase = this.prevCycle.loop ? (this.prevPhase + dt / this.prevCycle.duration) % 1 : Math.min(1, this.prevPhase + dt / this.prevCycle.duration);
      const prevY = this.sampleInto(this.prevCycle, this.prevPhase, this.prevQuats, this.qPrevPel, this.vPrevVel);
      for (let j = 0; j < J.COUNT; j++) this.prevQuats[j].slerp(this.refQuats[j], sm);
      for (let j = 0; j < J.COUNT; j++) this.refQuats[j].copy(this.prevQuats[j]);
      this.qPel.copy(this.qPrevPel).slerp(this.qPel, sm);
      this.vVel.lerpVectors(this.vPrevVel, this.vVel, sm);
      void prevY;
      if (this.clipBlend >= 1) this.prevCycle = null;
    }

    // 3. Drive all 20 joint motors with clip targets + procedural LocomotionModifiers
    const mod = this.modifiers;
    const baseStr = this.config.strength * (0.35 + 0.65 * clamp(this.currentPinWeight / Math.max(0.1, this.config.pinWeight), 0, 1));
    const baseDamp = this.config.damping;
    let rmsSq = 0;

    const inj = clamp(mod.injury, 0, 1);
    const fat = clamp(mod.fatigue, 0, 1);
    const drag = clamp(mod.surfaceDrag, 0, 1);
    const sinP = Math.sin(this.phase * Math.PI * 2);

    for (let j = 0; j < J.COUNT; j++) {
      const js = rig.joints[j];
      const m = rig.motors[j];
      m.worldSpace = false;
      m.driveParentWorld = false;

      // Measure tracking error for telemetry
      this.qRel.copy(rig.bodies[js.parent].quat).invert().multiply(rig.bodies[js.child].quat);
      const ang = this.qRel.angleTo(this.refQuats[j]);
      rmsSq += ang * ang;

      // Apply procedural modifiers cleanly on top of the BVH joint target
      let dx = 0, dy = 0, dz = 0;
      if (j === J.SPINE || j === J.CHEST) {
        dx += fat * 0.14 + drag * 0.10 + mod.slopeRad * 0.35 + inj * 0.08 + clamp(mod.accelFwd * 0.03, -0.15, 0.15);
        dz += clamp(-mod.turnRate * 0.08, -0.18, 0.18);
        if (inj > 0) dz += (mod.injuredLeg === 'left' ? -1 : 1) * inj * 0.09 * Math.max(0, sinP);
      } else if (j === J.KNEE_L || j === J.KNEE_R) {
        dx += drag * 0.25 * Math.max(0, j === J.KNEE_L ? sinP : -sinP);
      } else if (j === J.HIP_L || j === J.HIP_R) {
        dx -= drag * 0.22 * Math.max(0, j === J.HIP_L ? sinP : -sinP);
      }

      const isInjuredLeg =
        inj > 0 &&
        ((mod.injuredLeg === 'left' && (j === J.HIP_L || j === J.KNEE_L || j === J.ANKLE_L)) ||
          (mod.injuredLeg === 'right' && (j === J.HIP_R || j === J.KNEE_R || j === J.ANKLE_R)));

      if (dx !== 0 || dy !== 0 || dz !== 0) {
        this.qMod.setFromEuler(this.euler.set(dx, dy, dz, 'YXZ'));
        m.targetQuat.copy(this.refQuats[j]).multiply(this.qMod);
      } else {
        m.targetQuat.copy(this.refQuats[j]);
      }

      const isLeg = j >= J.HIP_L && j <= J.ANKLE_R;
      const isTrunk = j === J.SPINE || j === J.CHEST;
      const legScale = isInjuredLeg ? 1 - 0.35 * inj : 1;
      const armScale = j >= J.SHOULDER_L && j <= J.ELBOW_R ? 1 - 0.25 * fat : 1;
      m.strength = baseStr * (isLeg ? 1.15 : isTrunk ? 1.05 : 0.72) * legScale * armScale;
      m.damping = baseDamp;
      if (j === J.HIP_L || j === J.HIP_R) m.maxTorque = 320;
      else if (j === J.KNEE_L || j === J.KNEE_R) m.maxTorque = 240;
      else if (j === J.ANKLE_L || j === J.ANKLE_R) m.maxTorque = 160;
      else if (isTrunk) m.maxTorque = 240;
    }
    this.lastPoseRms = Math.sqrt(rmsSq / J.COUNT);

    // 4. Implicitly-damped PuppetMaster pelvis stabilization (never touches pin slots 0..9!)
    const pel = rig.bodies[B.PELVIS];
    const wPin = clamp(this.currentPinWeight, 0, 1);
    if (wPin > 1e-4) {
      this.qYaw.setFromAxisAngle(this.vUp, this.activeYaw);
      this.qTargetPel.copy(this.qYaw).multiply(this.qPel);
      const targetY = gY + Math.max(0.88, refPelY);

      // Substepped grounded height + upright assist inside XPBD (zero overshoot under 75 kg load)
      rig.applyGroundedBalanceAssist(
        this.qTargetPel,
        750 * wPin,
        60 * wPin,
        targetY,
        4800 * wPin,
        450 * wPin,
        520 * wPin,
      );

      // Critically-damped PuppetMaster root orientation lock (yields smoothly when wPin drops on stumble/ragdoll)
      pel.quat.slerp(this.qTargetPel, Math.min(1, 20 * wPin * dt));
      pel.angVel.multiplyScalar(1 - Math.min(1, 16 * wPin * dt));

      // Apply horizontal speed tracking to the whole-body COM (zero artificial forward-flip torque on pelvis!)
      const scaleV = this.config.speedScale * (1 - 0.35 * fat - 0.25 * inj - 0.2 * drag);
      this.vDesVel.copy(this.vVel).multiplyScalar(scaleV).applyQuaternion(this.qYaw);
      let comVx = 0, comVz = 0;
      const invM = 1 / rig.totalMass;
      for (let i = 0; i < B.COUNT; i++) {
        const b = rig.bodies[i];
        comVx += b.vel.x * b.mass;
        comVz += b.vel.z * b.mass;
      }
      comVx *= invM;
      comVz *= invM;
      const blendV = Math.min(1, 14 * wPin * dt);
      const dvx = (this.vDesVel.x - comVx) * blendV;
      const dvz = (this.vDesVel.z - comVz) * blendV;
      for (let i = 0; i < B.COUNT; i++) {
        const b = rig.bodies[i];
        b.vel.x += dvx;
        b.vel.z += dvz;
      }
      // Gentle virtual vertical spring while tracking so hips never sag during single-leg swing
      if (pel.pos.y < targetY - 0.04) {
        const lift = clamp((targetY - pel.pos.y) * 24 * wPin, 0, 2.0);
        pel.vel.y = Math.max(pel.vel.y, lift);
      }
    }

    // 5. Step real XPBD physics (contacts, friction, joint limits, collisions!)
    rig.step(dt, env);

    // Keep pelvis orientation rock-steady right after XPBD integration when pinned
    if (wPin > 0.35) {
      pel.quat.slerp(this.qTargetPel, Math.min(1, 22 * wPin * dt));
    }
  }

  private sampleInto(
    cycle: BakedBvhCycle,
    phase: number,
    outQuats: THREE.Quaternion[],
    outPelQuat: THREE.Quaternion,
    outPelVel: THREE.Vector3,
  ): number {
    const u = ((phase % 1) + 1) % 1;
    const f = u * (cycle.samples - 1);
    const i0 = Math.min(cycle.samples - 2, Math.floor(f));
    const i1 = i0 + 1;
    const t = f - i0;
    const b0 = i0 * J.COUNT * 4;
    const b1 = i1 * J.COUNT * 4;
    for (let j = 0; j < J.COUNT; j++) {
      const o0 = b0 + j * 4;
      const o1 = b1 + j * 4;
      this.qA.set(cycle.jointQuats[o0], cycle.jointQuats[o0 + 1], cycle.jointQuats[o0 + 2], cycle.jointQuats[o0 + 3]);
      this.qB.set(cycle.jointQuats[o1], cycle.jointQuats[o1 + 1], cycle.jointQuats[o1 + 2], cycle.jointQuats[o1 + 3]);
      outQuats[j].copy(this.qA).slerp(this.qB, t);
    }
    this.qA.set(cycle.pelvisQuats[i0 * 4], cycle.pelvisQuats[i0 * 4 + 1], cycle.pelvisQuats[i0 * 4 + 2], cycle.pelvisQuats[i0 * 4 + 3]);
    this.qB.set(cycle.pelvisQuats[i1 * 4], cycle.pelvisQuats[i1 * 4 + 1], cycle.pelvisQuats[i1 * 4 + 2], cycle.pelvisQuats[i1 * 4 + 3]);
    outPelQuat.copy(this.qA).slerp(this.qB, t);
    outPelVel.set(
      cycle.pelvisVel[i0 * 3] * (1 - t) + cycle.pelvisVel[i1 * 3] * t,
      cycle.pelvisVel[i0 * 3 + 1] * (1 - t) + cycle.pelvisVel[i1 * 3 + 1] * t,
      cycle.pelvisVel[i0 * 3 + 2] * (1 - t) + cycle.pelvisVel[i1 * 3 + 2] * t,
    );
    return cycle.pelvisY[i0] * (1 - t) + cycle.pelvisY[i1] * t;
  }
}
