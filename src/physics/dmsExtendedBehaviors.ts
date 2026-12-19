/**
 * Extended Dynamic Motion Synthesis behavior library (`src/physics/dmsExtendedBehaviors.ts`).
 *
 * Euphoria-style behaviors layered onto the core `DmsSupervisor` set (balance, shot, catchFall, grab, status,
 * getUp). Each implements `DmsBehavior` and is driven through `DmsSupervisor.send(...)`:
 *  - Leaning: `lean*`, `hipsLean*`, `forceLean*` × InDirection / ToPosition / TowardsObject / Random
 *  - Looking & aiming: `headLook`, `pointArm`, `pointGun` (+ `pointGunExtra`) with weapon state
 *  - Falls & surroundings: `armsWindmillAdaptive`, `teeter`, `fallOverWall`, `smartFall`, `bodyRollUp`,
 *    `bodyRelax`, `balancerCollisionsReaction`
 *  - Character state: `carried`, treading water while `underwater`
 *
 * Conventions: a joint's local Euler target is (pitch, yaw, roll) in 'YXZ' order relative to its parent body;
 * negative hip/shoulder pitch swings the limb forward, negative elbow pitch bends the elbow. Behaviors that
 * modify balance (lean, teeter, collision reaction, pointArm / pointGun counterbalance) issue per-frame requests
 * (`BalanceController.addLean` …) so they compose and need no clean-up when they stop. They issue them from
 * `prepare(ctx, dt)`, which the supervisor calls for every active behavior *before* `balance` steps, so a request
 * takes effect the same frame (balance runs first in the priority-ordered motor pass, which used to delay every
 * request by one frame); `step` then writes only motor targets.
 */
import * as THREE from 'three';
import {
  ARTICULATED_BODY,
  ARTICULATED_JOINT,
  type ArticulatedHumanoid,
  type ArticulatedJointMotor,
} from './articulatedBody';
import type { ControllerPerformance } from './balanceController';
import {
  boxLocalToWorldDirXZ,
  DMS_REGION,
  dmsGroundHeightAt,
  dmsGroundUnderFeet,
  dmsPelvisHeightAboveSupport,
  resolveDmsTarget,
  worldToBoxLocalXZ,
  type DmsBehavior,
  type DmsBehaviorName,
  type DmsContext,
  type DmsTarget,
} from './dmsCore';
import { DEFAULT_DMS_TUNE, type DmsTune } from './dmsTune';

const B = ARTICULATED_BODY;
const J = ARTICULATED_JOINT;

// Module scratch (behaviors step synchronously, one at a time)
const _e = new THREE.Euler(0, 0, 0, 'YXZ');
const _qInv = new THREE.Quaternion();
const _v1 = new THREE.Vector3();
const _v2 = new THREE.Vector3();
const _v3 = new THREE.Vector3();
const _v4 = new THREE.Vector3();
const _v4b = new THREE.Vector3();
const DOWN = new THREE.Vector3(0, -1, 0);
const UP = new THREE.Vector3(0, 1, 0);

const ARM_BODIES = [B.UPPER_ARM_L, B.LOWER_ARM_L, B.HAND_L, B.UPPER_ARM_R, B.LOWER_ARM_R, B.HAND_R] as const;
/** Torso lean back (rad) per metre of forward centre-of-mass shift from arms held out. */

/** Seconds over which pointing / aiming arms ease up to full tone. */

/** Set a joint motor to a local (parent-relative) Euler target. */
function driveLocal(m: ArticulatedJointMotor, pitch: number, yaw: number, roll: number, strength: number, damping = 0.35): void {
  m.worldSpace = false;
  m.driveParentWorld = false;
  m.targetQuat.setFromEuler(_e.set(pitch, yaw, roll, 'YXZ'));
  m.strength = strength;
  m.damping = damping;
}

/** Facing basis on the XZ plane from the balance controller's current facing. */
function facing(ctx: DmsContext, fwd: THREE.Vector3, right: THREE.Vector3): void {
  const yaw = ctx.balance.currentFacingYaw;
  fwd.set(Math.sin(yaw), 0, Math.cos(yaw));
  // Pelvis local +X is the character's left, so right = -(cos, 0, -sin).
  right.set(-Math.cos(yaw), 0, Math.sin(yaw));
}

/** World position of a shoulder joint (`side` 0 = left, 1 = right). */
function shoulderPos(rig: ArticulatedHumanoid, side: number, out: THREE.Vector3): THREE.Vector3 {
  const j = rig.joints[side === 0 ? J.SHOULDER_L : J.SHOULDER_R];
  const parent = rig.bodies[j.parent];
  return out.copy(j.localAnchorA).applyQuaternion(parent.quat).add(parent.pos);
}

/** World position of a hand (`side` 0 = left, 1 = right). */
function handPos(rig: ArticulatedHumanoid, side: number, out: THREE.Vector3): THREE.Vector3 {
  return out.copy(rig.bodies[side === 0 ? B.HAND_L : B.HAND_R].pos);
}

/**
 * Drive one arm (`side` 0 = left, 1 = right) so the hand reaches toward world point `target`: the elbow bends
 * (law of cosines) when the point is inside arm's reach and straightens when it's beyond. `straight` forces a
 * straight arm pointing along the shoulder→target line (pointing / aiming).
 */
export function reachArm(
  rig: ArticulatedHumanoid,
  side: number,
  target: THREE.Vector3,
  strength: number,
  straight = false,
  minBend = 0.08,
  ease = 1,
  frameBody: number = B.CHEST,
): void {
  const a = rig.dims.upperArm;
  const b = rig.dims.lowerArm * 1.05;
  const sh = shoulderPos(rig, side, _v1);
  const dir = _v2.subVectors(target, sh);
  const L = Math.max(1e-3, dir.length());
  dir.multiplyScalar(1 / L);
  let bend = minBend;
  if (!straight && L < a + b - 1e-3) {
    const cosInterior = THREE.MathUtils.clamp((a * a + b * b - L * L) / (2 * a * b), -1, 1);
    bend = Math.max(minBend, Math.PI - Math.acos(cosInterior));
    // Upper arm swings off the shoulder→hand line by alpha, elbow toward the ground.
    const cosAlpha = THREE.MathUtils.clamp((a * a + L * L - b * b) / (2 * a * L), -1, 1);
    const alpha = Math.acos(cosAlpha);
    const perp = _v3.copy(DOWN).addScaledVector(dir, -DOWN.dot(dir));
    if (perp.lengthSq() < 1e-6) perp.set(0, 0, 1);
    perp.normalize();
    dir.multiplyScalar(Math.cos(alpha)).addScaledVector(perp, Math.sin(alpha)).normalize();
  }
  // Raising an arm from hanging: swing the direction there progressively (`ease` 0 → 1) rather than snapping.
  if (ease < 1) dir.multiplyScalar(ease).addScaledVector(DOWN, 1 - ease).normalize();
  // Upper-arm direction in the reference frame → shoulder target (rest arm hangs along -Y). Aiming passes the
  // pelvis as `frameBody` to avoid feeding torso/clavicle wobble back into the arm.
  _qInv.copy(rig.bodies[frameBody].quat).invert();
  const dLocal = dir.applyQuaternion(_qInv);
  const ms = rig.motors[side === 0 ? J.SHOULDER_L : J.SHOULDER_R];
  ms.worldSpace = false;
  ms.driveParentWorld = false;
  ms.targetQuat.setFromUnitVectors(DOWN, dLocal);
  ms.strength = strength;
  ms.damping = 0.32;
  // Stabilize the clavicle so extended aiming arms don't droop at the sternoclavicular joint
  const mc = rig.motors[side === 0 ? J.CLAVICLE_L : J.CLAVICLE_R];
  mc.worldSpace = false;
  mc.driveParentWorld = false;
  mc.targetQuat.identity();
  mc.strength = Math.max(0.9, strength);
  mc.damping = 0.55;
  driveLocal(rig.motors[side === 0 ? J.ELBOW_L : J.ELBOW_R], -bend, 0, 0, strength * 0.9, 0.3);
  driveLocal(rig.motors[side === 0 ? J.WRIST_L : J.WRIST_R], 0, 0, 0, Math.max(0.8, strength), 0.4);
}

/**
 * Aim correction for straight pointing / aiming arms: a held-out arm sags a few degrees under gravity (about 6–7°
 * at shoulder height, whatever the tone), so the hand settles below the line to its target. Like a person
 * correcting their aim, this integrates the vertical direction error into an offset on the target until the hand
 * lines up, capped by `tune.arms.aimCorrectionMax` so it can't wind up against a joint limit.
 */
export class AimCorrector {
  private readonly bias: [THREE.Vector3, THREE.Vector3] = [new THREE.Vector3(), new THREE.Vector3()];
  private readonly want = new THREE.Vector3();
  private readonly got = new THREE.Vector3();

  reset(): void {
    this.bias[0].set(0, 0, 0);
    this.bias[1].set(0, 0, 0);
  }

  /** Current correction for an arm (radians, roughly), for tests / telemetry. */
  correction(side: number): number {
    return this.bias[side].length();
  }

  /**
   * Corrected aim point for arm `side` toward `target`, written into `out`. Integrates only while `settled`
   * (after the arm has risen), so the rise itself doesn't wind the correction up.
   */
  correct(ctx: DmsContext, side: number, target: THREE.Vector3, dt: number, settled: boolean, out: THREE.Vector3): THREE.Vector3 {
    const rig = ctx.rig;
    const sh = shoulderPos(rig, side, _v1);
    const want = this.want.subVectors(target, sh);
    const dist = want.length();
    if (dist < 1e-3) return out.copy(target);
    want.multiplyScalar(1 / dist);
    const bias = this.bias[side];
    const at = ctx.tune.arms;
    if (settled && at.aimCorrection > 0) {
      // Only the vertical part of the error (want − got) is integrated: the sag is gravity's. Chasing sideways
      // error too followed torso sway and recoil around and built up a wobble while aiming a gun.
      const err = this.got.subVectors(handPos(rig, side, _v2), sh).normalize().negate().add(want);
      const lift = _v3.copy(UP).addScaledVector(want, -want.y); // up, perpendicular to the aim line
      const ll = lift.lengthSq();
      if (ll > 1e-6) bias.addScaledVector(lift, (err.dot(lift) / ll) * Math.min(0.5, at.aimCorrection * dt * 0.3));
      const l = bias.length();
      if (l > at.aimCorrectionMax) bias.multiplyScalar(at.aimCorrectionMax / l);
    }
    return out.copy(want).add(bias).normalize().multiplyScalar(dist).add(sh);
  }
}

/**
 * Counterbalance arms held out in front: lean the torso back in proportion to how far the arms' mass sits ahead
 * of the pelvis. Without it, two arms raised to aim moved the centre of mass forward enough for balance to keep
 * stepping (walking off) instead of standing.
 */
function counterbalanceArms(ctx: DmsContext, weight: number): void {
  const rig = ctx.rig;
  const pel = rig.bodies[B.PELVIS].pos;
  const yaw = ctx.balance.currentFacingYaw;
  const fx = Math.sin(yaw);
  const fz = Math.cos(yaw);
  let moment = 0;
  for (const bi of ARM_BODIES) {
    const b = rig.bodies[bi];
    moment += b.mass * ((b.pos.x - pel.x) * fx + (b.pos.z - pel.z) * fz);
  }
  const shift = moment / rig.totalMass; // forward COM shift due to the arms (m)
  if (shift > 0) ctx.balance.addLean(-THREE.MathUtils.clamp(shift * ctx.tune.arms.counterbalance, 0, 0.2) * weight, 0);
}

// ---------------------------------------------------------------------------------------------------------------
// Adaptive arm windmilling (shared by armsWindmillAdaptive, teeter, smartFall, shot arms)
// ---------------------------------------------------------------------------------------------------------------

/** Phase state for `adaptiveWindmill`. */
export interface WindmillState {
  phase: number;
  /** Smoothed circling direction (horizontal, unit); 0,0 = not yet set. */
  fx?: number;
  fz?: number;
}

/** Forget a windmill's smoothed circling direction (on behavior entry, so it doesn't start from a stale fall). */
export function resetWindmillState(st: WindmillState): void {
  st.fx = 0;
  st.fz = 0;
}

/**
 * Windmill the arms (`which`: 0 = both, 1 = left, 2 = right) in circles that follow the body's tipping: the
 * circle's plane contains the direction the torso is falling (from whole-body angular momentum, or COM
 * velocity when that is small) and the arms turn the same way as the fall, which by conservation of angular
 * momentum slows the torso's rotation. Speed grows with the tipping rate; `intensity` scales speed & tone.
 */
export function adaptiveWindmill(
  ctx: DmsContext,
  st: WindmillState,
  dt: number,
  intensity: number,
  which = 0,
  scaleWithTipping = false,
): void {
  const rig = ctx.rig;
  const wt = ctx.tune.windmill;
  const L = ctx.sensors.angularMomentum;
  // Falling direction: (L_horizontal × up); fall back to COM velocity, then to facing.
  const f = _v4.set(L.x, 0, L.z).cross(UP);
  if (f.lengthSq() < 4) {
    f.set(ctx.sensors.comVel.x, 0, ctx.sensors.comVel.z);
    if (f.lengthSq() < 0.01) facing(ctx, f, _v3);
  }
  f.y = 0;
  f.normalize();
  // Smooth the direction (~0.3 s): when the body is nearly upright the measured tipping direction flips back
  // and forth, and reversing the arms each time pumped the sway instead of damping it.
  if (st.fx === undefined || st.fz === undefined || (st.fx === 0 && st.fz === 0)) {
    st.fx = f.x;
    st.fz = f.z;
  } else {
    const k = Math.min(1, dt / wt.dirSmoothing);
    st.fx += (f.x - st.fx) * k;
    st.fz += (f.z - st.fz) * k;
    const l = Math.hypot(st.fx, st.fz);
    if (l > 1e-4) f.set(st.fx / l, 0, st.fz / l);
  }
  const tipRate = Math.hypot(L.x, L.z) / Math.max(1, ctx.rig.totalMass);
  const omega = scaleWithTipping
    ? THREE.MathUtils.clamp(2.5 + tipRate * 40, 2.5, 13) * THREE.MathUtils.clamp(intensity, 0.2, 1.5)
    : THREE.MathUtils.clamp(wt.minSpeed + tipRate * wt.tipSpeedGain, wt.minSpeed, wt.maxSpeed) * THREE.MathUtils.clamp(intensity, 0.2, 1.5);
  st.phase = (st.phase + omega * dt) % (Math.PI * 2);
  // With `scaleWithTipping` (standalone windmilling) circles grow with how fast the body is actually tipping:
  // full circles while standing still are a large self-inflicted disturbance. Reflexive callers (teeter,
  // falls) need the full circles.
  const urgency = scaleWithTipping
    ? THREE.MathUtils.clamp(0.15 + tipRate * 12, 0.15, 1) * THREE.MathUtils.clamp(intensity, 0, 1)
    : 1;
  const strength = scaleWithTipping ? 0.3 + 0.45 * urgency : wt.baseTone + wt.toneGain * THREE.MathUtils.clamp(intensity, 0, 1);
  for (let side = 0; side < 2; side++) {
    if (which === 1 && side === 1) continue;
    if (which === 2 && side === 0) continue;
    const region = side === 0 ? DMS_REGION.LEFT_ARM : DMS_REGION.RIGHT_ARM;
    if (ctx.claimedRegions & region) continue;
    // d(φ) = cos φ·down − sin φ·f : down → back → up → forward, the same sense as the fall.
    // Arms circle together (in phase) to shed angular momentum when tipping. Standalone and calm, they circle
    // in opposite phase so their momentum and weight shift cancel instead of rocking the character.
    const together = scaleWithTipping ? THREE.MathUtils.clamp(tipRate * 12, 0, 1) : 1;
    const ph = st.phase + side * (0.35 + (1 - together) * (Math.PI - 0.35));
    const sh = shoulderPos(rig, side, _v1);
    // Elliptical sweep that stays inside the shoulder's range (~83° from hanging): a full overhead circle
    // drove the arm into its joint limit every cycle, and that torque rocked the torso. The arm swings
    // back/forward by up to ψ_max along the fall direction, out to the side on the upswing.
    const psi = wt.swing * Math.sin(ph) * urgency;
    facing(ctx, _v3, _v4b);
    const outward = side === 0 ? -1 : 1; // right vector points to the character's right
    const lift = 0.5 - 0.5 * Math.cos(ph);
    const tgt = _v2
      .copy(DOWN)
      .multiplyScalar(Math.cos(psi))
      .addScaledVector(f, -Math.sin(psi))
      .addScaledVector(_v4b, outward * 0.45 * lift * urgency)
      .normalize()
      .multiplyScalar(0.6)
      .add(sh);
    reachArm(rig, side, tgt, strength, true, 0.25);
  }
}

// ---------------------------------------------------------------------------------------------------------------
// Lean family: lean*, hipsLean*, forceLean* × InDirection / ToPosition / TowardsObject / Random
// ---------------------------------------------------------------------------------------------------------------

export type LeanKind = 'torso' | 'hips' | 'force';

/** Seconds over which a lean eases in (an instant full lean flings the upper body and trips a step). */

export interface LeanMessage {
  /** `InDirection`: world-space direction to lean in (horizontal part is used). */
  dir?: THREE.Vector3;
  /** `ToPosition` / `TowardsObject`: point or (moving) object to lean toward. */
  target?: DmsTarget;
  /** `Random`: wander in a slowly changing direction. */
  random?: boolean;
  /**
   * Strength: torso lean angle (rad, default 0.2, max 0.3), hips shift (m, default 0.08, max 0.12),
   * or force on the upper body (N, default 60). It is an external push: the character leans and staggers
   * with it, and strong pushes (~90 N+) knock it down.
   */
  amount?: number;
  /** Seconds to hold (default: until stopped with `stop: true`, `send('stopLean')` or `stopAll`). */
  duration?: number;
  /** Stop this kind of lean. */
  stop?: boolean;
}

/** One lean channel (torso, hips or force). The supervisor runs all three so they can combine. */
export class LeanBehavior implements DmsBehavior {
  readonly name: DmsBehaviorName;
  readonly priority = 12;
  mask: number = DMS_REGION.NONE;
  active = false;
  elapsed = 0;

  private mode: 'direction' | 'target' | 'random' = 'direction';
  private readonly dir = new THREE.Vector3(0, 0, 1);
  private target: DmsTarget | null = null;
  private amount = 0;
  private duration = Infinity;
  private seed = 0;
  private readonly fwd = new THREE.Vector3();
  private readonly right = new THREE.Vector3();
  private readonly u = new THREE.Vector3();

  /** Feel constants (set by the supervisor to its own `tune`). */
  tune: DmsTune = DEFAULT_DMS_TUNE;

  constructor(readonly kind: LeanKind) {
    this.name = kind === 'torso' ? 'lean' : kind === 'hips' ? 'hipsLean' : 'forceLean';
  }

  trigger(msg: LeanMessage): void {
    if (msg.stop) {
      this.active = false;
      return;
    }
    const lt = this.tune.lean;
    const def = this.kind === 'torso' ? lt.torsoAmount : this.kind === 'hips' ? lt.hipsAmount : lt.forceAmount;
    const max = this.kind === 'torso' ? 0.3 : this.kind === 'hips' ? 0.12 : 600;
    this.amount = THREE.MathUtils.clamp(msg.amount ?? def, -max, max);
    this.duration = msg.duration ?? Infinity;
    if (msg.random) {
      this.mode = 'random';
      this.seed = (this.seed + 1.618) % 100;
    } else if (msg.target) {
      this.mode = 'target';
      this.target = msg.target;
    } else {
      this.mode = 'direction';
      this.dir.copy(msg.dir ?? this.dir);
    }
    this.active = true;
    this.elapsed = 0;
  }

  canHandle(): number {
    return this.active ? 12 : 0;
  }

  expectedPerformance(): ControllerPerformance {
    return this.elapsed >= this.duration ? 'succeeded' : 'ok';
  }

  onEnter(): void {
    this.active = true;
    this.elapsed = 0;
  }

  /** Balance pre-pass: issue this frame's lean / hips request (or force push) before balance steps. */
  prepare(ctx: DmsContext, dt: number): void {
    this.elapsed += dt;
    const pelvis = ctx.rig.bodies[B.PELVIS];
    let w = 1;
    const u = this.u;
    if (this.mode === 'direction') {
      u.set(this.dir.x, 0, this.dir.z);
    } else if (this.mode === 'target' && this.target) {
      resolveDmsTarget(this.target, u).sub(pelvis.pos);
      u.y = 0;
      // Ease off when standing right over the target.
      w = THREE.MathUtils.clamp(u.length() / 0.4, 0, 1);
    } else {
      // Smooth wandering direction & strength (deterministic sum of slow sines).
      const t = ctx.time + this.seed * 7.3;
      const ang = 2.2 * Math.sin(0.23 * t) + 1.3 * Math.sin(0.11 * t + 1.7);
      u.set(Math.sin(ang), 0, Math.cos(ang));
      w = 0.65 + 0.35 * Math.sin(0.41 * t + 0.6);
    }
    if (u.lengthSq() < 1e-8) return;
    u.normalize();
    // Ease in (smoothstep over LEAN_EASE_IN).
    const e = THREE.MathUtils.smoothstep(this.elapsed, 0, ctx.tune.lean.easeIn);
    const k = this.amount * w * e;
    if (this.kind === 'torso') {
      facing(ctx, this.fwd, this.right);
      ctx.balance.addLean(k * u.dot(this.fwd), k * u.dot(this.right));

    } else if (this.kind === 'hips') {
      ctx.balance.addHipsOffset(u.x * k, u.z * k);
    } else {
      // External push on the upper body (constant force, so a per-frame impulse is exact).
      ctx.rig.applyImpulseAtBody(B.CHEST, _v1.copy(u).multiplyScalar(k * 0.6 * dt));
      ctx.rig.applyImpulseAtBody(B.PELVIS, _v1.copy(u).multiplyScalar(k * 0.4 * dt));
    }
  }

  /** Leaning drives no motors: all of it happens in {@link prepare}. */
  step(): void {}

  onExit(): void {
    this.active = false;
  }
}

// ---------------------------------------------------------------------------------------------------------------
// headLook
// ---------------------------------------------------------------------------------------------------------------

export type HeadLookMessage =
  | {
      /** What to look at (point, moving object or getter). */
      target: DmsTarget;
      /** Seconds (default: until stopped). */
      duration?: number;
      /** Neck/head tone [0..1] (default 0.7). */
      stiffness?: number;
      stop?: false;
    }
  | { stop: true; target?: DmsTarget; duration?: number; stiffness?: number };

/** Turns the neck and head toward a target, within the neck's range. Yields to higher-priority torso owners. */
export class HeadLookBehavior implements DmsBehavior {
  readonly name: DmsBehaviorName = 'headLook';
  readonly priority = 24;
  mask: number = DMS_REGION.NONE;
  active = false;
  elapsed = 0;
  private target: DmsTarget | null = null;
  private duration = Infinity;
  private stiffness = 0.7;
  /** Feel constants (set by the supervisor to its own `tune`). */
  tune: DmsTune = DEFAULT_DMS_TUNE;
  /** Last commanded (yaw, pitch) relative to the chest, for telemetry / tests. */
  readonly lastAngles = new THREE.Vector2();

  trigger(msg: HeadLookMessage): void {
    if (msg.stop) {
      this.active = false;
      return;
    }
    this.target = msg.target;
    this.duration = msg.duration ?? Infinity;
    this.stiffness = THREE.MathUtils.clamp(msg.stiffness ?? this.tune.headLook.stiffness, 0.1, 1);
    this.active = true;
    this.elapsed = 0;
  }

  canHandle(): number {
    return this.active ? 24 : 0;
  }

  expectedPerformance(): ControllerPerformance {
    return this.elapsed >= this.duration || !this.target ? 'succeeded' : 'ok';
  }

  onEnter(): void {
    this.active = true;
    this.elapsed = 0;
  }

  step(ctx: DmsContext, dt: number): void {
    this.elapsed += dt;
    if (!this.target || ctx.claimedRegions & DMS_REGION.TORSO) return;
    const rig = ctx.rig;
    const d = resolveDmsTarget(this.target, _v1).sub(rig.bodies[B.HEAD].pos);
    if (d.lengthSq() < 1e-6) return;
    d.applyQuaternion(_qInv.copy(rig.bodies[B.CHEST].quat).invert());
    const ht = ctx.tune.headLook;
    const yaw = THREE.MathUtils.clamp(Math.atan2(d.x, d.z), -ht.maxYaw, ht.maxYaw);
    const pitch = THREE.MathUtils.clamp(Math.atan2(-d.y, Math.hypot(d.x, d.z)), -ht.maxPitchUp, ht.maxPitchDown);
    this.lastAngles.set(yaw, pitch);
    driveLocal(rig.motors[J.NECK], pitch * 0.4, yaw * 0.45, 0, this.stiffness * 0.9);
    driveLocal(rig.motors[J.HEAD], pitch * 0.6, yaw * 0.55, 0, this.stiffness);
  }

  onExit(): void {
    this.active = false;
  }
}

// ---------------------------------------------------------------------------------------------------------------
// pointArm / pointGun (+ weapons)
// ---------------------------------------------------------------------------------------------------------------

export interface PointArmMessage {
  /** Point the left arm at this. */
  left?: DmsTarget;
  /** Point the right arm at this. */
  right?: DmsTarget;
  duration?: number;
  /** Arm tone [0..1] (default 0.8). */
  stiffness?: number;
  stop?: boolean;
}

/** Points one or both straight arms at targets. Yields an arm owned by a higher-priority behavior. */
export class PointArmBehavior implements DmsBehavior {
  readonly name: DmsBehaviorName = 'pointArm';
  readonly priority = 27;
  mask: number = DMS_REGION.NONE;
  active = false;
  elapsed = 0;
  private left: DmsTarget | null = null;
  private right: DmsTarget | null = null;
  private duration = Infinity;
  private stiffness = 0.8;
  /** Feel constants (set by the supervisor to its own `tune`). */
  tune: DmsTune = DEFAULT_DMS_TUNE;
  readonly aim = new AimCorrector();
  private readonly aimPt = new THREE.Vector3();

  trigger(msg: PointArmMessage): void {
    if (msg.stop) {
      this.active = false;
      return;
    }
    if (!this.active) this.aim.reset();
    this.left = msg.left ?? null;
    this.right = msg.right ?? null;
    this.mask = (this.left ? DMS_REGION.LEFT_ARM : 0) | (this.right ? DMS_REGION.RIGHT_ARM : 0);
    this.duration = msg.duration ?? Infinity;
    this.stiffness = THREE.MathUtils.clamp(msg.stiffness ?? this.tune.arms.pointStiffness, 0.1, 1);
    this.active = this.mask !== 0;
    this.elapsed = 0;
  }

  canHandle(): number {
    return this.active ? 27 : 0;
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
    const e = THREE.MathUtils.smoothstep(this.elapsed, 0, ctx.tune.arms.aimEaseIn);
    for (let side = 0; side < 2; side++) {
      const t = side === 0 ? this.left : this.right;
      if (!t || ctx.claimedRegions & (side === 0 ? DMS_REGION.LEFT_ARM : DMS_REGION.RIGHT_ARM)) continue;
      const pt = this.aim.correct(ctx, side, resolveDmsTarget(t, _v4), dt, e >= 1, this.aimPt);
      reachArm(ctx.rig, side, pt, this.stiffness * (0.4 + 0.6 * e), true, 0.08, e, B.PELVIS);
    }
  }

  /** Balance pre-pass: lean back against the outstretched arms' weight this frame. */
  prepare(ctx: DmsContext): void {
    counterbalanceArms(ctx, 1);
  }

  onExit(): void {
    this.active = false;
  }
}

export type WeaponHand = 'left' | 'right';
export type WeaponMode = 'none' | 'pistol' | 'dual' | 'rifle';

export interface WeaponDef {
  /** Hand that holds it (default 'right'). */
  hand?: WeaponHand;
  /** Mass in kg, added to the hand while held (default 1.0). */
  mass?: number;
  /** Recoil impulse per shot (N·s, default 6). */
  recoil?: number;
  /** Barrel length (m) from the hand, for the support-hand grip on rifles (default 0.45). */
  length?: number;
}

export interface PointGunExtraConfig {
  /** Arm tone while aiming [0..1] (default 0.85). */
  stiffness: number;
  /** Largest angle (rad) between aim and chest-forward before the arms drop out of aim (default 1.4). */
  clampAngle: number;
  /** Use the free hand to support a pistol grip (default true). */
  supportHand: boolean;
  /** Turn the head to look down the aim (default true). */
  lookAtTarget: boolean;
}

export const DEFAULT_POINT_GUN_EXTRA: PointGunExtraConfig = {
  stiffness: 0.85,
  clampAngle: 1.4,
  supportHand: true,
  lookAtTarget: true,
};

/** Registered weapons and the current carry mode, shared by `pointGun`, `fireWeapon` and the supervisor. */
export class WeaponState {
  readonly weapons = new Map<string, Required<WeaponDef>>();
  mode: WeaponMode = 'none';
  /** Weapon id per hand while armed. */
  readonly held: { left: string | null; right: string | null } = { left: null, right: null };
  shotsFired = 0;

  register(id: string, def: WeaponDef): void {
    this.weapons.set(id, {
      hand: def.hand ?? 'right',
      mass: Math.max(0, def.mass ?? 1.0),
      recoil: Math.max(0, def.recoil ?? 6),
      length: Math.max(0.05, def.length ?? 0.45),
    });
  }

  /** Choose which registered weapons are held for `mode`; returns false if none is registered. */
  setMode(mode: WeaponMode, weaponId?: string): boolean {
    this.held.left = this.held.right = null;
    this.mode = 'none';
    if (mode === 'none') return true;
    const ids = [...this.weapons.keys()];
    if (ids.length === 0) return false;
    const pick = (hand: WeaponHand): string => {
      if (weaponId && this.weapons.has(weaponId)) return weaponId;
      return ids.find((k) => this.weapons.get(k)!.hand === hand) ?? ids[0];
    };
    if (mode === 'dual') {
      this.held.left = pick('left');
      this.held.right = pick('right');
    } else {
      const id = pick('right');
      const hand = this.weapons.get(id)!.hand;
      this.held[hand] = id;
    }
    this.mode = mode;
    return true;
  }

  /** Primary (trigger) hand while armed. */
  get primaryHand(): WeaponHand | null {
    if (this.mode === 'none') return null;
    return this.held.right ? 'right' : this.held.left ? 'left' : null;
  }
}

export type PointGunMessage =
  | {
      target: DmsTarget;
      duration?: number;
      stop?: false;
    }
  | { stop: true; target?: DmsTarget; duration?: number };

/** Aims the held weapon(s) at a target according to `WeaponState.mode`. */
export class PointGunBehavior implements DmsBehavior {
  readonly name: DmsBehaviorName = 'pointGun';
  readonly priority = 28;
  mask: number = DMS_REGION.ARMS;
  active = false;
  elapsed = 0;
  readonly extra: PointGunExtraConfig = { ...DEFAULT_POINT_GUN_EXTRA };
  private target: DmsTarget | null = null;
  private duration = Infinity;
  /** World aim direction last frame (unit), used by `fireWeapon` recoil. */
  readonly aimDir = new THREE.Vector3(0, 0, 1);
  /** True when the target is within `clampAngle` and the arms are on it. */
  onTarget = false;
  private readonly tgt = new THREE.Vector3();
  private readonly grip = new THREE.Vector3();
  readonly aim = new AimCorrector();
  private readonly aimPt = new THREE.Vector3();
  /** Last commanded head (yaw, pitch) relative to the chest from `lookAtTarget`, for telemetry / tests. */
  readonly lookAngles = new THREE.Vector2();

  constructor(private readonly weapons: WeaponState) {}

  trigger(msg: PointGunMessage): boolean {
    if (msg.stop) {
      this.active = false;
      return true;
    }
    if (this.weapons.mode === 'none') return false;
    if (!this.active) this.aim.reset();
    this.target = msg.target;
    this.duration = msg.duration ?? Infinity;
    this.active = true;
    this.elapsed = 0;
    return true;
  }

  canHandle(): number {
    return this.active ? 28 : 0;
  }

  expectedPerformance(): ControllerPerformance {
    return this.elapsed >= this.duration || !this.target ? 'succeeded' : 'ok';
  }

  onEnter(): void {
    this.active = true;
    this.elapsed = 0;
  }

  /**
   * Balance pre-pass (before the motor pass): find the aim and whether the target is inside the arc, claim
   * only the arms that will actually aim (none off target; no support arm when `supportHand` is off, so the
   * free arm stays with lower-priority behaviors), and counterbalance the raised arms.
   */
  prepare(ctx: DmsContext): void {
    const w = this.weapons;
    this.mask = DMS_REGION.NONE;
    if (!this.target || w.mode === 'none') {
      this.onTarget = false;
      return;
    }
    const chest = ctx.rig.bodies[B.CHEST];
    const tgt = resolveDmsTarget(this.target, this.tgt);
    const fwd = _v3.set(0, 0, 1).applyQuaternion(chest.quat);
    fwd.y = 0;
    const aim = _v1.subVectors(tgt, chest.pos);
    if (aim.lengthSq() < 1e-6) {
      this.onTarget = false;
      return;
    }
    this.aimDir.copy(aim.normalize());
    const horiz = Math.hypot(aim.x, aim.z);
    const off = fwd.lengthSq() > 1e-6 && horiz > 1e-6
      ? Math.acos(THREE.MathUtils.clamp((aim.x * fwd.x + aim.z * fwd.z) / (horiz * fwd.length()), -1, 1))
      : 0;
    this.onTarget = off <= this.extra.clampAngle;
    if (!this.onTarget) return; // out of the aiming arc: arms left to the base behavior
    const primaryArm = w.primaryHand === 'left' ? DMS_REGION.LEFT_ARM : DMS_REGION.RIGHT_ARM;
    this.mask = w.mode === 'pistol' && !this.extra.supportHand ? primaryArm : DMS_REGION.ARMS;
    counterbalanceArms(ctx, 1);
  }

  step(ctx: DmsContext, dt: number): void {
    this.elapsed += dt;
    const w = this.weapons;
    if (!this.onTarget || !this.target || w.mode === 'none') return;
    const rig = ctx.rig;
    const tgt = this.tgt;
    const aim = this.aimDir;
    // Raise the arms over `tune.arms.aimEaseIn`: snapping them up throws the balance forward.
    const e = THREE.MathUtils.smoothstep(this.elapsed, 0, ctx.tune.arms.aimEaseIn);
    const k = this.extra.stiffness * (0.4 + 0.6 * e);
    const free = (side: number) => !(ctx.claimedRegions & (side === 0 ? DMS_REGION.LEFT_ARM : DMS_REGION.RIGHT_ARM));
    const primary = w.primaryHand === 'left' ? 0 : 1;
    if (w.mode === 'dual') {
      for (let side = 0; side < 2; side++) {
        if (free(side)) reachArm(rig, side, this.aim.correct(ctx, side, tgt, dt, e >= 1, this.aimPt), k, true, 0.08, e, B.PELVIS);
      }
    } else if (w.mode === 'pistol') {
      if (free(primary)) reachArm(rig, primary, this.aim.correct(ctx, primary, tgt, dt, e >= 1, this.aimPt), k, true, 0.08, e, B.PELVIS);
      const other = 1 - primary;
      if (this.extra.supportHand && free(other)) {
        // Cup the gun hand: reach for a point just behind the primary hand.
        const grip = handPos(rig, primary, this.grip).addScaledVector(aim, -0.05);
        reachArm(rig, other, grip, k * 0.85, false, 0.08, e, B.PELVIS);
      }
    } else {
      // Rifle: trigger hand near the shoulder (stock), support hand out along the barrel.
      const sh = shoulderPos(rig, primary, _v1);
      const id = (primary === 0 ? w.held.left : w.held.right) ?? '';
      const len = w.weapons.get(id)?.length ?? 0.45;
      const triggerPt = this.grip.copy(sh).addScaledVector(aim, 0.28).addScaledVector(DOWN, 0.04);
      const barrel = _v4.copy(triggerPt).addScaledVector(aim, Math.min(0.6, len));
      if (free(primary)) reachArm(rig, primary, triggerPt, k, false, 0.08, e, B.PELVIS);
      if (free(1 - primary)) reachArm(rig, 1 - primary, barrel, k, false, 0.08, e, B.PELVIS);
    }
    // Look down the aim (`lookAtTarget`), unless a higher-priority behavior owns the torso / head.
    if (this.extra.lookAtTarget && !(ctx.claimedRegions & DMS_REGION.TORSO)) {
      const d = _v3.copy(tgt).sub(rig.bodies[B.HEAD].pos);
      if (d.lengthSq() > 1e-6) {
        d.applyQuaternion(_qInv.copy(rig.bodies[B.CHEST].quat).invert());
        const yaw = THREE.MathUtils.clamp(Math.atan2(d.x, d.z), -1.15, 1.15);
        const pitch = THREE.MathUtils.clamp(Math.atan2(-d.y, Math.hypot(d.x, d.z)), -0.7, 0.75);
        this.lookAngles.set(yaw, pitch);
        driveLocal(rig.motors[J.NECK], pitch * 0.4, yaw * 0.45, 0, 0.6 * (0.4 + 0.6 * e));
        driveLocal(rig.motors[J.HEAD], pitch * 0.6, yaw * 0.55, 0, 0.7 * (0.4 + 0.6 * e));
      }
    }
  }

  onExit(): void {
    this.active = false;
    this.onTarget = false;
    this.mask = DMS_REGION.ARMS;
  }
}

// ---------------------------------------------------------------------------------------------------------------
// armsWindmillAdaptive
// ---------------------------------------------------------------------------------------------------------------

export interface WindmillMessage {
  duration?: number;
  /** [0..1.5], default 1. */
  intensity?: number;
  /** 'both' (default), 'left' or 'right'. */
  arms?: 'both' | 'left' | 'right';
}

export class ArmsWindmillAdaptiveBehavior implements DmsBehavior {
  readonly name: DmsBehaviorName = 'armsWindmillAdaptive';
  readonly priority = 26;
  mask: number = DMS_REGION.ARMS;
  active = false;
  elapsed = 0;
  private duration = 2;
  private intensity = 1;
  private which = 0;
  private readonly st: WindmillState = { phase: 0 };

  trigger(msg: WindmillMessage = {}): void {
    this.duration = msg.duration ?? 2;
    this.intensity = msg.intensity ?? 1;
    this.which = msg.arms === 'left' ? 1 : msg.arms === 'right' ? 2 : 0;
    this.mask = this.which === 1 ? DMS_REGION.LEFT_ARM : this.which === 2 ? DMS_REGION.RIGHT_ARM : DMS_REGION.ARMS;
    this.active = true;
    this.elapsed = 0;
    resetWindmillState(this.st);
  }

  canHandle(): number {
    return this.active ? 26 : 0;
  }

  expectedPerformance(): ControllerPerformance {
    return this.elapsed >= this.duration ? 'succeeded' : 'ok';
  }

  onEnter(): void {
    this.active = true;
    this.elapsed = 0;
    resetWindmillState(this.st);
  }

  /** Forget the smoothed circling direction (`resetCharacterState`). */
  resetWindmill(): void {
    resetWindmillState(this.st);
  }

  step(ctx: DmsContext, dt: number): void {
    this.elapsed += dt;
    // Ease out over the last 0.4 s so the arms don't snap back and unbalance the character.
    const fade = THREE.MathUtils.clamp((this.duration - this.elapsed) / Math.max(1e-3, ctx.tune.windmill.fadeOut), 0, 1);
    adaptiveWindmill(ctx, this.st, dt, this.intensity * fade, this.which, true);
  }

  onExit(): void {
    this.active = false;
  }
}

// ---------------------------------------------------------------------------------------------------------------
// teeter
// ---------------------------------------------------------------------------------------------------------------

/**
 * Probe for a ledge in horizontal direction (dx, dz) from the feet: returns the distance (m) to the first point
 * where the ground drops by more than `minDrop`, or -1 if there is none within `range`.
 */
export function findLedge(
  ctx: DmsContext,
  dx: number,
  dz: number,
  range = ctx.tune.teeter.probeRange,
  minDrop = ctx.tune.teeter.minDrop,
): number {
  const fl = ctx.rig.bodies[B.FOOT_L].pos;
  const fr = ctx.rig.bodies[B.FOOT_R].pos;
  const cx = 0.5 * (fl.x + fr.x);
  const cz = 0.5 * (fl.z + fr.z);
  const g0 = dmsGroundUnderFeet(ctx);
  for (let d = 0.08; d <= range + 1e-6; d += 0.06) {
    const g = dmsGroundHeightAt(ctx.env, cx + dx * d, cz + dz * d, g0 + 0.2);
    if (g0 - g > minDrop) return d;
  }
  return -1;
}

/**
 * Teeter at a ledge: when the capture point heads toward a drop, block protective steps over the edge, lean
 * and shift the hips away from it, and windmill the arms. Gives up (letting balance step or fall) once the
 * capture point is well past the edge. Armed automatically (`DmsSupervisorConfig.autoTeeter`).
 */
export class TeeterBehavior implements DmsBehavior {
  readonly name: DmsBehaviorName = 'teeter';
  readonly priority = 16;
  mask: number = DMS_REGION.ARMS;
  active = false;
  elapsed = 0;
  private readonly edgeDir = new THREE.Vector3();
  private edgeDist = 0;
  private calm = 0;
  private gaveUp = false;
  private urgency = 0;
  private readonly st: WindmillState = { phase: 0 };
  private readonly fwd = new THREE.Vector3();
  private readonly right = new THREE.Vector3();
  /** Feel constants (set by the supervisor to its own `tune`). */
  tune: DmsTune = DEFAULT_DMS_TUNE;

  /** Is the capture point moving toward a ledge? Fills `edgeDir` / `edgeDist` when it is. */
  detect(ctx: DmsContext): boolean {
    const s = ctx.sensors;
    const ox = s.capturePoint.x - s.supportCenter.x;
    const oz = s.capturePoint.z - s.supportCenter.z;
    const off = Math.hypot(ox, oz);
    if (off < 0.04 || !(s.leftFootContact || s.rightFootContact)) return false;
    const d = findLedge(ctx, ox / off, oz / off);
    if (d < 0 || off < d * ctx.tune.teeter.trigger) return false;
    this.edgeDir.set(ox / off, 0, oz / off);
    this.edgeDist = d;
    return true;
  }

  canHandle(ctx: DmsContext): number {
    if (this.active) return 16;
    const st = ctx.balance.state;
    if (st === 'fallen') return 0;
    return this.detect(ctx) ? 16 : 0;
  }

  expectedPerformance(ctx: DmsContext): ControllerPerformance {
    if (ctx.balance.state === 'fallen' || this.gaveUp) return 'failed';
    return this.calm > this.tune.teeter.calmTime ? 'succeeded' : 'ok';
  }

  explain(ctx: DmsContext): string {
    if (this.gaveUp) return 'capture point went past the edge';
    if (ctx.balance.state === 'fallen') return 'balance lost';
    return `back from the edge for ${this.tune.teeter.calmTime} s`;
  }

  onEnter(): void {
    this.active = true;
    this.elapsed = 0;
    this.calm = 0;
    this.gaveUp = false;
    this.urgency = 0.5;
    resetWindmillState(this.st);
  }

  /** Forget the smoothed circling direction (`resetCharacterState`). */
  resetWindmill(): void {
    resetWindmillState(this.st);
  }

  /**
   * Balance pre-pass: re-probe the ledge (the character shuffles and turns while teetering, so the edge found
   * on entry goes stale), then block steps over it and lean / shift the hips away, this frame.
   */
  prepare(ctx: DmsContext, dt: number): void {
    if (this.gaveUp) return;
    const s = ctx.sensors;
    // `detect` refreshes `edgeDir` / `edgeDist` while the capture point still heads for a drop; when it
    // doesn't (recovering), keep the last edge.
    this.detect(ctx);
    const ox = s.capturePoint.x - s.supportCenter.x;
    const oz = s.capturePoint.z - s.supportCenter.z;
    const toward = ox * this.edgeDir.x + oz * this.edgeDir.z;
    // Recovered once the capture point stays back from the edge.
    this.calm = toward < this.edgeDist * 0.5 ? this.calm + dt : 0;
    const tt = ctx.tune.teeter;
    if (toward > this.edgeDist + tt.giveUpPast) {
      this.gaveUp = true;
      return;
    }
    // Smoothed (~0.25 s): reacting instantly to the capture point made lean and hips chase it into a rocking
    // oscillation at the edge.
    const target = THREE.MathUtils.clamp(toward / Math.max(0.05, this.edgeDist), 0, 1.2);
    this.urgency += (target - this.urgency) * Math.min(1, dt / tt.urgencySmoothing);
    const urgency = this.urgency;
    const b = ctx.balance;
    b.blockStepsToward(this.edgeDir.x, this.edgeDir.z);
    facing(ctx, this.fwd, this.right);
    const away = -tt.leanAway * urgency;
    b.addLean(away * this.edgeDir.dot(this.fwd), away * this.edgeDir.dot(this.right));
    b.addHipsOffset(-this.edgeDir.x * tt.hipsAway * urgency, -this.edgeDir.z * tt.hipsAway * urgency);
  }

  step(ctx: DmsContext, dt: number): void {
    this.elapsed += dt;
    if (this.gaveUp) return;
    adaptiveWindmill(ctx, this.st, dt, 0.5 + this.urgency * 0.7);
  }

  onExit(): void {
    this.active = false;
  }
}

// ---------------------------------------------------------------------------------------------------------------
// fallOverWall
// ---------------------------------------------------------------------------------------------------------------

export interface FallOverWallConfig {
  /** Wall top height above the feet (m) that counts as "waist high". Default [0.55, 1.3]. */
  minHeight: number;
  maxHeight: number;
  /** Max horizontal distance (m) from the pelvis to the wall to trigger. Default 0.45. */
  reach: number;
  /** Min horizontal COM speed toward the wall (m/s) to trigger automatically. Default 0.8. */
  minSpeed: number;
  /** [0..1] scale on the external roll-over assist. Default 1. */
  assist: number;
  /**
   * Highest the wall top may be above the pelvis (m). A wall above the hips can't be tipped over: without this, a
   * character that slipped off a ledge and slid back against its face (feet on the floor below, pelvis low) took
   * the ledge for a waist-high wall and rolled back up onto it. Default 0.35 (≈ 1.3 m wall, standing pelvis).
   */
  maxAbovePelvis: number;
}


export const DEFAULT_FALL_OVER_WALL: FallOverWallConfig = {
  minHeight: 0.55,
  maxHeight: 1.3,
  reach: 0.45,
  minSpeed: 0.8,
  assist: 1,
  maxAbovePelvis: 0.35,
};

/**
 * Tip over a waist-high wall/railing when driven into it: jack-knife over the top, reach down the far side,
 * and hand over to the falling reaction once the body is across. Triggers automatically when balance is
 * carried into such a box fast enough (`autoFallOverWall`), or on `send('fallOverWall')`.
 */
export class FallOverWallBehavior implements DmsBehavior {
  readonly name: DmsBehaviorName = 'fallOverWall';
  readonly priority = 33;
  mask: number = DMS_REGION.FULL;
  active = false;
  elapsed = 0;
  readonly config: FallOverWallConfig = { ...DEFAULT_FALL_OVER_WALL };
  /** Edge point on the wall top nearest the character, and the direction across the wall (unit, horizontal). */
  readonly edge = new THREE.Vector3();
  readonly across = new THREE.Vector3();
  private thickness = 0.2;
  private readonly pivot = new THREE.Vector3();
  /** Set once the COM has crossed the far side. */
  over = false;

  /** Find a waist-high box ahead in horizontal direction (dx, dz); fills `edge` / `across` / thickness. */
  findWall(ctx: DmsContext, dx: number, dz: number): boolean {
    const boxes = ctx.env.boxes;
    if (!boxes) return false;
    const p = ctx.rig.bodies[B.PELVIS].pos;
    const g0 = dmsGroundUnderFeet(ctx);
    let best = this.config.reach;
    let found = false;
    for (let i = 0; i < boxes.length; i++) {
      const bx = boxes[i];
      const top = bx.cy + bx.hy;
      const h = top - g0;
      if (h < this.config.minHeight || h > this.config.maxHeight) continue;
      if (top > p.y + this.config.maxAbovePelvis) continue;
      // Closest point of the footprint in the box's rotated local XZ frame, then back to world space.
      const loc = worldToBoxLocalXZ(bx, p.x, p.z, { x: 0, z: 0 });
      const clx = THREE.MathUtils.clamp(loc.x, -bx.hx, bx.hx);
      const clz = THREE.MathUtils.clamp(loc.z, -bx.hz, bx.hz);
      const elx = clx - loc.x;
      const elz = clz - loc.z;
      const dist = Math.hypot(elx, elz);
      if (dist > best || dist < 1e-4) continue;
      const wDir = boxLocalToWorldDirXZ(bx, elx, elz, { x: 0, z: 0 });
      if ((wDir.x * dx + wDir.z * dz) / dist < 0.5) continue; // not in front
      const wCl = boxLocalToWorldDirXZ(bx, clx, clz, { x: 0, z: 0 });
      best = dist;
      found = true;
      this.edge.set(bx.cx + wCl.x, top, bx.cz + wCl.z);
      // Across = outward face normal reversed in box-local frame, rotated to world: compare the exterior distances
      // themselves so a long thin wall doesn't pick the wrong face when the pelvis is off its end.
      if (Math.abs(elx) > Math.abs(elz)) {
        const wAcross = boxLocalToWorldDirXZ(bx, Math.sign(elx), 0, { x: 0, z: 0 });
        this.across.set(wAcross.x, 0, wAcross.z);
        this.thickness = bx.hx * 2;
      } else {
        const wAcross = boxLocalToWorldDirXZ(bx, 0, Math.sign(elz), { x: 0, z: 0 });
        this.across.set(wAcross.x, 0, wAcross.z);
        this.thickness = bx.hz * 2;
      }
    }
    return found;
  }

  canHandle(ctx: DmsContext): number {
    if (this.active) return 33;
    if (ctx.balance.state === 'fallen') return 0;
    const v = ctx.sensors.comVel;
    const sp = Math.hypot(v.x, v.z);
    if (sp < this.config.minSpeed) return 0;
    return this.findWall(ctx, v.x / sp, v.z / sp) ? 33 : 0;
  }

  /** Force a fall over the nearest waist-high box in front (by COM velocity, else facing). */
  trigger(ctx: DmsContext): boolean {
    const v = ctx.sensors.comVel;
    let dx = v.x;
    let dz = v.z;
    if (Math.hypot(dx, dz) < 0.2) {
      facing(ctx, _v1, _v2);
      dx = _v1.x;
      dz = _v1.z;
    }
    const l = Math.hypot(dx, dz);
    const save = this.config.reach;
    this.config.reach = Math.max(save, 0.7);
    const ok = this.findWall(ctx, dx / l, dz / l);
    this.config.reach = save;
    if (ok) this.onEnter(ctx);
    return ok;
  }

  expectedPerformance(): ControllerPerformance {
    if (this.over) return 'succeeded';
    return this.elapsed > 3.5 ? 'failed' : 'ok';
  }

  explain(): string {
    return this.over ? 'centre of mass is across the wall' : 'did not get over within 3.5 s';
  }

  onEnter(ctx: DmsContext): void {
    this.active = true;
    this.elapsed = 0;
    this.over = false;
    ctx.balance.state = 'fallen';
    ctx.balance.performance = 'failed';
  }

  step(ctx: DmsContext, dt: number): void {
    this.elapsed += dt;
    const rig = ctx.rig;
    const m = rig.motors;
    // Jack-knife over the top: bend forward at the waist and swing the legs up behind (hip extension) so the
    // body seesaws about the wall edge; arms reach over and down the far side.
    for (const idx of [J.SPINE, J.CHEST]) driveLocal(m[idx], 0.55, 0, 0, 0.7);
    driveLocal(m[J.NECK], -0.2, 0, 0, 0.5);
    driveLocal(m[J.HEAD], -0.1, 0, 0, 0.5);
    for (let side = 0; side < 2; side++) {
      driveLocal(m[side === 0 ? J.HIP_L : J.HIP_R], 0.45, 0, 0, 0.5);
      driveLocal(m[side === 0 ? J.KNEE_L : J.KNEE_R], 0.45, 0, 0, 0.4);
      const reach = _v3.copy(this.edge).addScaledVector(this.across, this.thickness + 0.25).addScaledVector(DOWN, 0.6);
      reachArm(rig, side, reach, 0.7, true);
    }
    // External roll-over assist: steer the whole body toward a rigid rotation about the wall's top edge (a
    // seesaw: torso down the far side, legs up behind), so planted feet are lifted rather than left anchoring
    // the hips below the top, and only until the centre of mass is across. It is a bounded push (at most
    // `tune.fallOverWall.assistAccel` / `assistAngAccel` per body), not a velocity overwrite, so gravity, contacts and the
    // joint motors still act; and a body resting against the wall's near face is never pushed into it (it slides
    // up instead), so the assist doesn't fight the wall contact.
    const a = THREE.MathUtils.clamp(this.config.assist, 0, 1);
    if (a > 0 && !this.over) {
      const wt = ctx.tune.fallOverWall;
      const axis = _v1.copy(UP).cross(this.across).normalize();
      const omega = _v2.copy(axis).multiplyScalar(wt.rollRate);
      const maxDv = wt.assistAccel * a * dt;
      const maxDw = wt.assistAngAccel * a * dt;
      // Pivot over the middle of the wall top (slightly above it), so the body rolls over rather than
      // parking its chest on the near edge.
      const pivot = this.pivot.copy(this.edge).addScaledVector(this.across, this.thickness * 0.5);
      pivot.y += 0.12;
      for (const body of rig.bodies) {
        // v_target = ω × (p − pivot), plus some drift across so the body clears the far side
        const r = _v3.subVectors(body.pos, pivot);
        const dv = _v4.crossVectors(omega, r).addScaledVector(this.across, 0.7).sub(body.vel);
        if (body.inContact && this.onNearFace(body.lastContactPoint)) {
          const into = dv.dot(this.across);
          if (into > 0) dv.addScaledVector(this.across, -into);
        }
        const l = dv.length();
        if (l > maxDv) dv.multiplyScalar(maxDv / l);
        const vx0 = body.vel.x, vy0 = body.vel.y, vz0 = body.vel.z;
        const wx0 = body.angVel.x, wy0 = body.angVel.y, wz0 = body.angVel.z;
        body.vel.add(dv);
        const dw = _v4b.subVectors(omega, body.angVel);
        const lw = dw.length();
        if (lw > maxDw) dw.multiplyScalar(maxDw / lw);
        body.angVel.add(dw);
        rig.recordAssistVelocityChange(body.index, vx0, vy0, vz0, wx0, wy0, wz0);
      }
    }
    const com = ctx.sensors.com;
    const across = (com.x - this.edge.x) * this.across.x + (com.z - this.edge.z) * this.across.z;
    if (across > this.thickness + 0.1) this.over = true;
  }

  /** Is world point `p` on the near (character-side) face of the wall, below its top? */
  private onNearFace(p: THREE.Vector3): boolean {
    const d = (p.x - this.edge.x) * this.across.x + (p.z - this.edge.z) * this.across.z;
    return Math.abs(d) < 0.06 && p.y < this.edge.y - 0.03;
  }

  onExit(): void {
    this.active = false;
  }
}

// ---------------------------------------------------------------------------------------------------------------
// bodyRollUp / bodyRelax / smartFall
// ---------------------------------------------------------------------------------------------------------------


/** Shared "settled on the ground" test used by the falling reactions. */
function settledOnGround(ctx: DmsContext): boolean {
  return ctx.sensors.comVel.length() < ctx.tune.catchFall.settleSpeed && dmsPelvisHeightAboveSupport(ctx) < 0.65;
}

/** Curl into a tight ball (knees to chest, arms wrapped, chin tucked), e.g. to roll through a hard landing. */
export function applyRollUpPose(rig: ArticulatedHumanoid, tone: number): void {
  const m = rig.motors;
  driveLocal(m[J.SPINE], 0.6, 0, 0, tone);
  driveLocal(m[J.CHEST], 0.55, 0, 0, tone);
  driveLocal(m[J.NECK], 0.45, 0, 0, tone * 0.9);
  driveLocal(m[J.HEAD], 0.4, 0, 0, tone * 0.9);
  for (let side = 0; side < 2; side++) {
    const sign = side === 0 ? 1 : -1;
    driveLocal(m[side === 0 ? J.SHOULDER_L : J.SHOULDER_R], -1.0, 0, -0.35 * sign, tone);
    driveLocal(m[side === 0 ? J.ELBOW_L : J.ELBOW_R], -1.9, 0, 0, tone);
    driveLocal(m[side === 0 ? J.HIP_L : J.HIP_R], -1.3, 0, 0, tone);
    driveLocal(m[side === 0 ? J.KNEE_L : J.KNEE_R], 2.1, 0, 0, tone);
    driveLocal(m[side === 0 ? J.ANKLE_L : J.ANKLE_R], 0.3, 0, 0, tone * 0.6);
  }
}

export interface TimedMessage {
  /** Seconds; as a falling reaction it runs until settled instead. */
  duration?: number;
}

/** `bodyRollUp`: tuck into a ball. As a falling reaction it holds until the body settles. */
export class BodyRollUpBehavior implements DmsBehavior {
  readonly name: DmsBehaviorName = 'bodyRollUp';
  readonly priority = 25;
  mask: number = DMS_REGION.FULL;
  active = false;
  elapsed = 0;
  private duration = Infinity;
  private quiet = 0;
  /** Feel constants (set by the supervisor to its own `tune`). */
  tune: DmsTune = DEFAULT_DMS_TUNE;

  trigger(msg: TimedMessage = {}): void {
    this.duration = msg.duration ?? 1.5;
    this.active = true;
    this.elapsed = 0;
    this.quiet = 0;
  }

  canHandle(): number {
    return this.active ? 25 : 0;
  }

  expectedPerformance(): ControllerPerformance {
    // A timed roll-up hands over (to get-up) only once the body has come to rest, or after a grace period.
    if (this.elapsed >= this.duration) return this.quiet > 0 || this.elapsed >= this.duration + this.tune.rollUp.settleGrace ? 'succeeded' : 'ok';
    return this.duration === Infinity && this.elapsed > 0.6 && this.quiet > 0.4 ? 'succeeded' : 'ok';
  }

  onEnter(): void {
    this.active = true;
    this.elapsed = 0;
    this.quiet = 0;
    this.duration = Infinity;
  }

  step(ctx: DmsContext, dt: number): void {
    this.elapsed += dt;
    this.quiet = settledOnGround(ctx) ? this.quiet + dt : 0;
    applyRollUpPose(ctx.rig, ctx.tune.rollUp.tone);
  }

  onExit(): void {
    this.active = false;
  }
}

export interface RelaxMessage extends TimedMessage {
  /** Remaining muscle tone [0..1] (default 0.05). */
  relaxation?: number;
}

/** `bodyRelax`: go (nearly) limp. As a falling reaction it holds until the body settles. */
export class BodyRelaxBehavior implements DmsBehavior {
  readonly name: DmsBehaviorName = 'bodyRelax';
  readonly priority = 25;
  mask: number = DMS_REGION.FULL;
  active = false;
  elapsed = 0;
  private duration = Infinity;
  private tone = 0.05;
  private quiet = 0;
  /** Feel constants (set by the supervisor to its own `tune`). */
  tune: DmsTune = DEFAULT_DMS_TUNE;

  trigger(msg: RelaxMessage = {}): void {
    this.duration = msg.duration ?? 2;
    this.tone = THREE.MathUtils.clamp(msg.relaxation ?? this.tune.relax.tone, 0, 1);
    this.active = true;
    this.elapsed = 0;
    this.quiet = 0;
  }

  canHandle(): number {
    return this.active ? 25 : 0;
  }

  expectedPerformance(): ControllerPerformance {
    // A timed relax hands over (to get-up) only once the body has come to rest, or after a grace period.
    if (this.elapsed >= this.duration) return this.quiet > 0 || this.elapsed >= this.duration + this.tune.rollUp.settleGrace ? 'succeeded' : 'ok';
    return this.duration === Infinity && this.elapsed > 0.6 && this.quiet > 0.5 ? 'succeeded' : 'ok';
  }

  onEnter(): void {
    this.active = true;
    this.elapsed = 0;
    this.quiet = 0;
    this.duration = Infinity;
    this.tone = this.tune.relax.tone;
  }

  step(ctx: DmsContext, dt: number): void {
    this.elapsed += dt;
    this.quiet = settledOnGround(ctx) ? this.quiet + dt : 0;
    for (const m of ctx.rig.motors) {
      m.worldSpace = false;
      m.driveParentWorld = false;
      m.targetQuat.identity();
      m.strength = this.tone;
      m.damping = 0.25;
    }
  }

  onExit(): void {
    this.active = false;
  }
}

/**
 * `smartFall`: a falling reaction that reads the fall. Airborne it windmills the arms adaptively and pedals;
 * just before impact it braces for the direction it is falling (hands forward, chin tuck and arms back, or a
 * side arm out); a fast landing rolls through in a ball; then it lies until settled.
 */
export class SmartFallBehavior implements DmsBehavior {
  readonly name: DmsBehaviorName = 'smartFall';
  readonly priority = 25;
  mask: number = DMS_REGION.FULL;
  active = false;
  elapsed = 0;
  phase: 'airborne' | 'brace' | 'roll' | 'settle' = 'airborne';
  private rollTime = 0;
  private braceTime = 0;
  private restTime = 0;
  private quiet = 0;
  private readonly st: WindmillState = { phase: 0 };
  private readonly fwd = new THREE.Vector3();
  private readonly right = new THREE.Vector3();
  /** Feel constants (set by the supervisor to its own `tune`). */
  tune: DmsTune = DEFAULT_DMS_TUNE;

  /** Forget the smoothed circling direction (`resetCharacterState`). */
  resetWindmill(): void {
    resetWindmillState(this.st);
  }

  canHandle(ctx: DmsContext): number {
    if (this.active) return 25;
    const s = ctx.sensors;
    _v1.set(0, 1, 0).applyQuaternion(ctx.rig.bodies[B.CHEST].quat);
    const falling = s.comVel.y < -1.35 || s.pelvisHeight > 1.35;
    const downed = ctx.balance.state === 'fallen' || _v1.y < 0.42 || s.pelvisHeight < 0.52;
    return falling || downed ? 16 : 0;
  }

  expectedPerformance(): ControllerPerformance {
    return this.phase === 'settle' && this.quiet >= this.tune.catchFall.settleTime && this.elapsed > 0.55 ? 'succeeded' : 'ok';
  }

  /** Brace time so far (s), for tests / telemetry. */
  get bracedFor(): number {
    return this.braceTime;
  }

  onEnter(): void {
    this.active = true;
    this.elapsed = 0;
    this.phase = 'airborne';
    this.rollTime = 0;
    this.braceTime = 0;
    this.restTime = 0;
    this.quiet = 0;
    resetWindmillState(this.st);
  }

  step(ctx: DmsContext, dt: number): void {
    this.elapsed += dt;
    const rig = ctx.rig;
    const s = ctx.sensors;
    const m = rig.motors;
    const grounded = s.leftFootContact || s.rightFootContact || rig.bodies[B.PELVIS].inContact ||
      rig.bodies[B.CHEST].inContact;
    const vy = s.comVel.y;
    const horizSpeed = Math.hypot(s.comVel.x, s.comVel.z);
    // Time to impact for the pelvis.
    const tti = vy < -0.1 ? Math.max(0, s.pelvisHeight - 0.3) / -vy : Infinity;
    const st = ctx.tune.smartFall;

    if (this.phase === 'airborne' && (tti < st.braceLead || (grounded && s.pelvisHeight < 0.8))) this.phase = 'brace';
    if (this.phase === 'brace') {
      this.braceTime += dt;
      // Landed: the pelvis is down, or the body rests on something else (an arm, the torso, a knee on a box,
      // propped on a wall) and has stopped moving. Waiting for pelvis contact alone left a body propped on
      // its hands or a ledge braced forever, so it never settled or got up.
      let bodyDown = false;
      for (const bi of LANDING_BODIES) if (rig.bodies[bi].inContact) bodyDown = true;
      this.restTime = bodyDown && s.comVel.length() < 0.4 ? this.restTime + dt : 0;
      if (rig.bodies[B.PELVIS].inContact) {
        this.phase = horizSpeed > st.rollSpeed ? 'roll' : 'settle';
      } else if (this.restTime > 0.25 || this.braceTime > st.braceTimeout) {
        this.phase = 'settle';
      }
    }
    if (this.phase === 'roll') {
      this.rollTime += dt;
      if (this.rollTime > st.rollTime || horizSpeed < 0.8) this.phase = 'settle';
    }
    this.quiet = this.phase === 'settle' && this.restingQuietly(ctx) ? this.quiet + dt : 0;

    if (this.phase === 'roll') {
      applyRollUpPose(rig, 0.7);
      return;
    }
    if (this.phase === 'settle') {
      // Soft protective lie: slight curl, arms in.
      // (Torso slightly stiffer than the limbs: 1.2 × the lie tone.)
      const lie = st.settleTone;
      for (const idx of [J.SPINE, J.CHEST]) driveLocal(m[idx], 0.2, 0, 0, lie * 1.2);
      for (const idx of [J.NECK, J.HEAD]) driveLocal(m[idx], 0.15, 0, 0, lie * 1.2);
      for (let side = 0; side < 2; side++) {
        driveLocal(m[side === 0 ? J.SHOULDER_L : J.SHOULDER_R], -0.4, 0, 0, lie);
        driveLocal(m[side === 0 ? J.ELBOW_L : J.ELBOW_R], -0.7, 0, 0, lie);
        driveLocal(m[side === 0 ? J.HIP_L : J.HIP_R], -0.35, 0, 0, lie);
        driveLocal(m[side === 0 ? J.KNEE_L : J.KNEE_R], 0.5, 0, 0, lie);
      }
      return;
    }

    // Legs: pedal in the air, bend to absorb when bracing.
    const t = ctx.time;
    for (let side = 0; side < 2; side++) {
      const ped = this.phase === 'airborne' ? -0.45 + Math.sin(t * 10.5 + side * Math.PI) * 0.5 : -0.3;
      driveLocal(m[side === 0 ? J.HIP_L : J.HIP_R], ped, 0, 0, 0.4);
      driveLocal(m[side === 0 ? J.KNEE_L : J.KNEE_R], this.phase === 'airborne' ? 0.8 : 0.6, 0, 0, 0.4);
    }

    if (this.phase === 'airborne') {
      for (const idx of [J.SPINE, J.CHEST]) driveLocal(m[idx], 0.1, 0, 0, 0.45);
      adaptiveWindmill(ctx, this.st, dt, 1);
      return;
    }

    // Brace for the direction of the fall: which way is the torso tipping (chest-up tilt + COM velocity)?
    facing(ctx, this.fwd, this.right);
    const up = _v1.set(0, 1, 0).applyQuaternion(rig.bodies[B.CHEST].quat);
    const tipX = up.x + s.comVel.x * 0.25;
    const tipZ = up.z + s.comVel.z * 0.25;
    const fwdness = tipX * this.fwd.x + tipZ * this.fwd.z;
    const sideness = tipX * this.right.x + tipZ * this.right.z;
    const ground = _v3;
    if (Math.abs(sideness) > Math.abs(fwdness) * 1.2) {
      // Sideways: arm on the falling side out and down to take the impact, chin away.
      const fallSide = sideness > 0 ? 1 : 0;
      const p = rig.bodies[B.CHEST].pos;
      ground.set(p.x + this.right.x * (fallSide === 1 ? 0.6 : -0.6), p.y - 1.0, p.z + this.right.z * (fallSide === 1 ? 0.6 : -0.6));
      reachArm(rig, fallSide, ground, 0.75, false, 0.2);
      driveLocal(m[fallSide === 0 ? J.SHOULDER_R : J.SHOULDER_L], -0.9, 0, 0, 0.5);
      driveLocal(m[J.NECK], 0.2, 0, (fallSide === 1 ? -0.3 : 0.3), 0.6);
    } else if (fwdness >= 0) {
      // Forward: both hands out ahead and down, elbows soft, head up.
      const p = rig.bodies[B.CHEST].pos;
      for (let side = 0; side < 2; side++) {
        const off = side === 0 ? -0.18 : 0.18;
        ground.set(
          p.x + this.fwd.x * 0.55 + this.right.x * off,
          p.y - 0.9,
          p.z + this.fwd.z * 0.55 + this.right.z * off,
        );
        reachArm(rig, side, ground, 0.75, false, 0.25);
      }
      driveLocal(m[J.NECK], -0.3, 0, 0, 0.6);
      driveLocal(m[J.HEAD], -0.2, 0, 0, 0.6);
    } else {
      // Backward: chin tuck, arms back and out to slap the ground, round the back.
      for (const idx of [J.SPINE, J.CHEST]) driveLocal(m[idx], 0.35, 0, 0, 0.55);
      driveLocal(m[J.NECK], 0.5, 0, 0, 0.75);
      driveLocal(m[J.HEAD], 0.4, 0, 0, 0.75);
      for (let side = 0; side < 2; side++) {
        const sign = side === 0 ? 1 : -1;
        driveLocal(m[side === 0 ? J.SHOULDER_L : J.SHOULDER_R], 0.35, 0, 0.9 * sign, 0.6);
        driveLocal(m[side === 0 ? J.ELBOW_L : J.ELBOW_R], -0.25, 0, 0, 0.5);
      }
    }
  }

  /**
   * Settled for hand-over: the usual low-and-still test, or still while resting on a non-foot body (lying
   * across a box or propped up, where the pelvis is too high above the floor for `settledOnGround`).
   */
  private restingQuietly(ctx: DmsContext): boolean {
    if (settledOnGround(ctx)) return true;
    if (ctx.sensors.comVel.length() >= ctx.tune.catchFall.settleSpeed) return false;
    for (const bi of LANDING_BODIES) if (ctx.rig.bodies[bi].inContact) return true;
    return false;
  }

  onExit(): void {
    this.active = false;
  }
}

/** Non-foot bodies a fall can come to rest on (for `smartFall`'s brace → settle). */
const LANDING_BODIES = [
  B.PELVIS, B.SPINE, B.CHEST, B.HEAD, B.UPPER_ARM_L, B.LOWER_ARM_L, B.UPPER_ARM_R, B.LOWER_ARM_R,
  B.THIGH_L, B.THIGH_R, B.SHIN_L, B.SHIN_R,
] as const;

// ---------------------------------------------------------------------------------------------------------------
// balancerCollisionsReaction
// ---------------------------------------------------------------------------------------------------------------

/** Default `BalancerCollisionsReactionBehavior.holdTime` (s). */
export const DEFAULT_COLLISION_HOLD = 0.8;

const COLLISION_BODIES = [
  B.PELVIS, B.SPINE, B.CHEST, B.UPPER_ARM_L, B.LOWER_ARM_L, B.UPPER_ARM_R, B.LOWER_ARM_R, B.THIGH_L, B.THIGH_R,
] as const;

/**
 * While balancing, react to bumping into something with the body (not the feet): lean and shift the hips away
 * from the contact and put the nearest hand out against it. Armed automatically
 * (`DmsSupervisorConfig.autoCollisionReaction`).
 */
export class BalancerCollisionsReactionBehavior implements DmsBehavior {
  readonly name: DmsBehaviorName = 'balancerCollisionsReaction';
  readonly priority = 18;
  mask: number = DMS_REGION.NONE;
  active = false;
  elapsed = 0;
  /** Seconds the reaction lasts after the latest contact. Default {@link DEFAULT_COLLISION_HOLD}. */
  holdTime = DEFAULT_COLLISION_HOLD;
  readonly contact = new THREE.Vector3();
  private sinceContact = 0;
  /** Reaction weight this frame (1 at contact, fading over `holdTime`), set by `prepare`. */
  private fade = 0;
  private side = 0;
  private readonly fwd = new THREE.Vector3();
  private readonly right = new THREE.Vector3();

  /** Find an obstacle contact on a non-foot body above the floor; fills `contact`. */
  detect(ctx: DmsContext): boolean {
    const g = dmsGroundUnderFeet(ctx);
    for (const bi of COLLISION_BODIES) {
      const b = ctx.rig.bodies[bi];
      if (b.inContact && b.lastContactPoint.y > g + 0.3) {
        this.contact.copy(b.lastContactPoint);
        return true;
      }
    }
    return false;
  }

  canHandle(ctx: DmsContext): number {
    if (this.active) return 18;
    if (ctx.balance.state === 'fallen') return 0;
    return this.detect(ctx) ? 18 : 0;
  }

  expectedPerformance(ctx: DmsContext): ControllerPerformance {
    if (ctx.balance.state === 'fallen') return 'failed';
    return this.sinceContact > this.holdTime ? 'succeeded' : 'ok';
  }

  explain(ctx: DmsContext): string {
    return ctx.balance.state === 'fallen' ? 'balance lost' : `no contact for ${this.holdTime.toFixed(1)} s`;
  }

  onEnter(): void {
    this.active = true;
    this.elapsed = 0;
    this.sinceContact = 0;
    this.fade = 0;
  }

  /** Balance pre-pass: track the contact and lean / shift the hips away from it this frame. */
  prepare(ctx: DmsContext, dt: number): void {
    if (this.detect(ctx)) this.sinceContact = 0;
    else this.sinceContact += dt;
    this.fade = 0;
    const pel = ctx.rig.bodies[B.PELVIS].pos;
    const away = _v1.set(pel.x - this.contact.x, 0, pel.z - this.contact.z);
    if (away.lengthSq() < 1e-6) return;
    away.normalize();
    const fade = THREE.MathUtils.clamp(1 - this.sinceContact / this.holdTime, 0, 1);
    this.fade = fade;
    facing(ctx, this.fwd, this.right);
    const ct = ctx.tune.collision;
    ctx.balance.addLean(ct.leanAway * fade * away.dot(this.fwd), ct.leanAway * fade * away.dot(this.right));
    ctx.balance.addHipsOffset(away.x * ct.hipsAway * fade, away.z * ct.hipsAway * fade);
  }

  step(ctx: DmsContext, dt: number): void {
    this.elapsed += dt;
    const rig = ctx.rig;
    // Nearest hand braces against the contact point.
    const dl = shoulderPos(rig, 0, _v2).distanceToSquared(this.contact);
    const dr = shoulderPos(rig, 1, _v2).distanceToSquared(this.contact);
    this.side = dl <= dr ? 0 : 1;
    if (!(ctx.claimedRegions & (this.side === 0 ? DMS_REGION.LEFT_ARM : DMS_REGION.RIGHT_ARM)) && this.fade > 0.05) {
      reachArm(rig, this.side, this.contact, ctx.tune.collision.handTone * this.fade + 0.1, false, 0.3);
    }
  }

  onExit(): void {
    this.active = false;
  }
}

// ---------------------------------------------------------------------------------------------------------------
// carried
// ---------------------------------------------------------------------------------------------------------------

export type CarriedMessage =
  | {
      /** Where the carrier holds the pelvis (e.g. over the shoulder); point, moving object or getter. */
      pelvis: DmsTarget;
      /** Optional second hold point for the chest. */
      chest?: DmsTarget;
      /** Muscle tone while carried [0..1] (default 0.15: mostly limp). */
      tone?: number;
      duration?: number;
      stop?: false;
    }
  | { stop: true; pelvis?: DmsTarget; chest?: DmsTarget; tone?: number; duration?: number };

/** Pin slots used while carried. */
export const CARRIED_PIN_PELVIS = 6;
export const CARRIED_PIN_CHEST = 7;

/**
 * Being carried (fireman's lift, over the shoulder, dragged): the pelvis (and optionally chest) follow the
 * carrier's hold points through soft, unbreakable pins while the body hangs with little tone.
 */
export class CarriedBehavior implements DmsBehavior {
  readonly name: DmsBehaviorName = 'carried';
  readonly priority = 34;
  mask: number = DMS_REGION.FULL;
  active = false;
  elapsed = 0;
  private pelvis: DmsTarget | null = null;
  private chest: DmsTarget | null = null;
  private tone = 0.15;
  private duration = Infinity;
  /** Feel constants (set by the supervisor to its own `tune`). */
  tune: DmsTune = DEFAULT_DMS_TUNE;

  trigger(msg: CarriedMessage): void {
    if (msg.stop) {
      this.duration = 0;
      return;
    }
    this.pelvis = msg.pelvis;
    this.chest = msg.chest ?? null;
    this.tone = THREE.MathUtils.clamp(msg.tone ?? this.tune.carried.tone, 0, 1);
    this.duration = msg.duration ?? Infinity;
    this.active = true;
    this.elapsed = 0;
  }

  canHandle(): number {
    return this.active ? 34 : 0;
  }

  expectedPerformance(): ControllerPerformance {
    return this.elapsed >= this.duration ? 'succeeded' : 'ok';
  }

  onEnter(ctx: DmsContext): void {
    this.active = true;
    this.elapsed = 0;
    ctx.balance.state = 'fallen';
    ctx.balance.performance = 'failed';
  }

  step(ctx: DmsContext, dt: number): void {
    this.elapsed += dt;
    const rig = ctx.rig;
    if (this.pelvis) {
      // Stiff enough that the body's own weight (~750 N) stretches the hold only a few centimetres.
      rig.setPin(CARRIED_PIN_PELVIS, B.PELVIS, _v1.set(0, 0, 0), resolveDmsTarget(this.pelvis, _v2), 6000, 0.00008, false);
    }
    if (this.chest) {
      rig.setPin(CARRIED_PIN_CHEST, B.CHEST, _v1.set(0, 0, 0), resolveDmsTarget(this.chest, _v2), 4000, 0.00015, false);
    } else {
      rig.clearPin(CARRIED_PIN_CHEST);
    }
    // Hanging: slight curl, limbs loose.
    const m = rig.motors;
    for (const idx of [J.SPINE, J.CHEST]) driveLocal(m[idx], 0.15, 0, 0, this.tone);
    for (const idx of [J.NECK, J.HEAD]) driveLocal(m[idx], 0.2, 0, 0, this.tone * 0.8);
    // Arms and legs (joints SHOULDER_L … ANKLE_R) hang loose.
    for (let i: number = J.SHOULDER_L; i <= J.ANKLE_R; i++) {
      const mm = m[i];
      mm.worldSpace = false;
      mm.driveParentWorld = false;
      mm.targetQuat.identity();
      mm.strength = this.tone * 0.6;
      mm.damping = 0.3;
    }
  }

  onExit(ctx: DmsContext): void {
    this.active = false;
    ctx.rig.clearPin(CARRIED_PIN_PELVIS);
    ctx.rig.clearPin(CARRIED_PIN_CHEST);
  }
}

// ---------------------------------------------------------------------------------------------------------------
// underwater (treading water) — base behavior while `setCharacterUnderwater(true)` and submerged
// ---------------------------------------------------------------------------------------------------------------

/** Treading water: slow sculling arms, flutter-kicking legs, head held up. */
export class UnderwaterBehavior implements DmsBehavior {
  readonly name: DmsBehaviorName = 'underwater';
  readonly priority = 9;
  mask: number = DMS_REGION.FULL;
  active = false;
  elapsed = 0;

  canHandle(): number {
    return this.active ? 9 : 0;
  }

  expectedPerformance(): ControllerPerformance {
    return 'ok';
  }

  onEnter(ctx: DmsContext): void {
    this.active = true;
    this.elapsed = 0;
    ctx.balance.state = 'fallen';
    ctx.balance.performance = 'ok';
  }

  step(ctx: DmsContext, dt: number): void {
    this.elapsed += dt;
    const m = ctx.rig.motors;
    const t = ctx.time;
    const scull = Math.sin(t * ctx.tune.underwater.scullRate);
    const kick = Math.sin(t * ctx.tune.underwater.kickRate);
    for (const idx of [J.SPINE, J.CHEST]) driveLocal(m[idx], 0.05, 0, 0, 0.35);
    driveLocal(m[J.NECK], -0.35, 0, 0, 0.55);
    driveLocal(m[J.HEAD], -0.2, 0, 0, 0.55);
    for (let side = 0; side < 2; side++) {
      const sign = side === 0 ? 1 : -1;
      driveLocal(m[side === 0 ? J.SHOULDER_L : J.SHOULDER_R], -0.6 + 0.25 * scull, 0.3 * scull * sign, 0.7 * sign, 0.35);
      driveLocal(m[side === 0 ? J.ELBOW_L : J.ELBOW_R], -0.6, 0, 0, 0.3);
      driveLocal(m[side === 0 ? J.HIP_L : J.HIP_R], -0.15 + 0.3 * kick * sign, 0, 0, 0.3);
      driveLocal(m[side === 0 ? J.KNEE_L : J.KNEE_R], 0.35 + 0.15 * kick, 0, 0, 0.3);
    }
  }

  onExit(): void {
    this.active = false;
  }
}
