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
 * Composition: every frame, active behaviors run from lowest to highest priority and write motor
 * targets directly, so for any joint the highest-priority behavior that writes it wins. Each
 * behavior's `mask` declares the regions it drives; `DmsContext.claimedRegions` tells a behavior
 * which regions higher-priority active behaviors own this frame, so it can yield them.
 */
import * as THREE from 'three';
import {
  ARTICULATED_BODY,
  ARTICULATED_JOINT,
  type ArticulatedEnvironment,
  type ArticulatedHumanoid,
  type ArticulatedSensors,
} from './articulatedBody';
import {
  BalanceController,
  type BalanceConfig,
  type BalanceState,
  type ControllerPerformance,
} from './balanceController';

const B = ARTICULATED_BODY;
const J = ARTICULATED_JOINT;

// Joint index groups hoisted to module scope so per-frame motor loops allocate nothing.
const SPINE_CHEST = [J.SPINE, J.CHEST] as const;
const SPINE_TO_HEAD = [J.SPINE, J.CHEST, J.NECK, J.HEAD] as const;
const ELBOWS = [J.ELBOW_L, J.ELBOW_R] as const;
const HIPS = [J.HIP_L, J.HIP_R] as const;
const KNEES = [J.KNEE_L, J.KNEE_R] as const;
const ANKLES = [J.ANKLE_L, J.ANKLE_R] as const;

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

export type DmsBehaviorName = 'balance' | 'shot' | 'catchFall' | 'grab' | 'writhe' | 'electrocute' | 'onFire' | 'getUp';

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

export interface DmsSupervisorConfig {
  /** Automatically attempt physical `getUp` after settling from `catchFall`. Default `true`. */
  autoGetUp: boolean;
  /** Automatically attempt `grab` when falling near a 3D box/railing edge. Default `true`. */
  autoGrab: boolean;
  /** Optional `BalanceController` config overrides (including `assist`). */
  balance?: Partial<BalanceConfig>;
  /**
   * Failed `getUp` attempts allowed before the character gives up and stays down (in `catchFall`)
   * until `reset()`, `send('getUp')` or `send('balance')`. Default `3`.
   */
  maxGetUpAttempts: number;
  /**
   * Scale [0..1] on the external forces `getUp` uses (pelvis/chest lift, roll torque, orientation
   * drive). At `0` getting up relies on joint motors alone and will usually fail. Default `1`.
   */
  getUpAssist: number;
}

export const DEFAULT_DMS_CONFIG: DmsSupervisorConfig = {
  autoGetUp: true,
  autoGrab: true,
  maxGetUpAttempts: 3,
  getUpAssist: 1,
};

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
}

// ---- Individual Composable Behaviors -----------------------------------------------------------

class BalanceBehavior implements DmsBehavior {
  readonly name: DmsBehaviorName = 'balance';
  readonly priority = 10;
  mask: number = DMS_REGION.FULL;
  active = true;
  elapsed = 0;

  canHandle(ctx: DmsContext): number {
    if (ctx.balance.state === 'fallen') return 0;
    return ctx.sensors.pelvisHeight > 0.58 ? 12 : 0;
  }

  expectedPerformance(ctx: DmsContext): ControllerPerformance {
    return ctx.balance.performance;
  }

  onEnter(ctx: DmsContext): void {
    this.active = true;
    this.elapsed = 0;
    if (ctx.balance.state === 'fallen') ctx.balance.reset();
  }

  step(ctx: DmsContext, dt: number): void {
    this.elapsed += dt;
    ctx.balance.update(ctx.rig, dt, ctx.env.heightAt);
  }

  onExit(): void {
    this.active = false;
  }
}

class ShotReactionBehavior implements DmsBehavior {
  readonly name: DmsBehaviorName = 'shot';
  readonly priority = 30;
  mask: number = DMS_REGION.UPPER;
  active = false;
  elapsed = 0;

  private duration = 1.3;
  private hitBody: number = B.CHEST;
  private reachForWound = true;
  private isLegHit = false;
  private hitOnLeft = false;
  private readonly euler = new THREE.Euler(0, 0, 0, 'YXZ');

  trigger(rig: ArticulatedHumanoid, msg: ShotMessage): void {
    this.active = true;
    this.elapsed = 0;
    this.duration = msg.duration ?? 1.3;
    this.hitBody = THREE.MathUtils.clamp(Math.round(msg.bodyIndex), 0, B.COUNT - 1);
    this.reachForWound = msg.reachForWound ?? true;
    this.isLegHit =
      this.hitBody === B.THIGH_L || this.hitBody === B.SHIN_L ||
      this.hitBody === B.THIGH_R || this.hitBody === B.SHIN_R;
    this.hitOnLeft =
      this.hitBody === B.UPPER_ARM_L || this.hitBody === B.LOWER_ARM_L ||
      this.hitBody === B.THIGH_L || this.hitBody === B.SHIN_L;
    this.mask = this.isLegHit ? DMS_REGION.FULL : DMS_REGION.UPPER;

    // Apply physical localized impulse
    const imp = msg.dir.clone().normalize().multiplyScalar(msg.impulse);
    const body = rig.bodies[this.hitBody];
    const hitPt = msg.worldPoint ?? body.pos.clone().add(new THREE.Vector3(this.hitOnLeft ? 0.08 : -0.08, 0.04, 0));
    rig.applyImpulseAtBody(this.hitBody, imp, hitPt);
  }

  canHandle(): number {
    return this.active ? 18 : 0;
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
    const t = THREE.MathUtils.clamp(1 - this.elapsed / Math.max(0.1, this.duration), 0, 1);
    const motors = ctx.rig.motors;

    // Torso recoil / gut curl (`shotInGuts` / `shotShockSpin`)
    const gutCurl = this.hitBody === B.PELVIS || this.hitBody === B.SPINE ? 0.55 : 0.32;
    const twist = this.hitOnLeft ? -0.35 : 0.35;
    for (const idx of SPINE_CHEST) {
      const m = motors[idx];
      m.worldSpace = false;
      m.driveParentWorld = false;
      m.targetQuat.setFromEuler(this.euler.set(gutCurl * t, twist * t, 0, 'YXZ'));
      m.strength = 0.72;
      m.damping = 0.35;
    }

    // Head looks down/toward wound (`shotHeadLook`)
    const mHead = motors[J.HEAD];
    mHead.worldSpace = false;
    mHead.targetQuat.setFromEuler(this.euler.set(0.38 * t, -twist * 0.6 * t, 0, 'YXZ'));
    mHead.strength = 0.65;

    // Reach-for-wound: drive free arm across chest/shoulder toward the struck zone
    if (this.reachForWound) {
      const useRightArm = this.hitOnLeft || this.hitBody === B.CHEST || this.hitBody === B.SPINE;
      const shIdx = useRightArm ? J.SHOULDER_R : J.SHOULDER_L;
      const elIdx = useRightArm ? J.ELBOW_R : J.ELBOW_L;
      const sign = useRightArm ? 1 : -1;

      const mSh = motors[shIdx];
      mSh.worldSpace = false;
      mSh.driveParentWorld = false;
      // Lift arm forward (-X) and inward across chest (sign * Z)
      mSh.targetQuat.setFromEuler(this.euler.set(-1.05 * t, 0.35 * sign * t, 0.42 * sign * t, 'YXZ'));
      mSh.strength = 0.85;
      mSh.damping = 0.32;

      const mEl = motors[elIdx];
      mEl.worldSpace = false;
      mEl.driveParentWorld = false;
      mEl.targetQuat.setFromEuler(this.euler.set(-1.65 * t, 0, 0, 'YXZ'));
      mEl.strength = 0.85;
      mEl.damping = 0.3;
    }

    // Leg buckle (`shotFallToKnees` / `configureShotInjuredLeg`): drop struck leg knee/hip tone
    if (this.isLegHit) {
      const kneeIdx = this.hitOnLeft ? J.KNEE_L : J.KNEE_R;
      const hipIdx = this.hitOnLeft ? J.HIP_L : J.HIP_R;
      motors[kneeIdx].strength = 0.12;
      motors[kneeIdx].targetQuat.setFromEuler(this.euler.set(1.35 * t, 0, 0, 'YXZ'));
      motors[hipIdx].strength = 0.25;
    }
  }

  onExit(): void {
    this.active = false;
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
    if (this.elapsed > 0.55 && speed < 0.34 && ctx.sensors.pelvisHeight < 0.65) {
      return this.quietTime >= 0.42 ? 'succeeded' : 'ok';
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
    if (speed < 0.34 && ctx.sensors.pelvisHeight < 0.65) this.quietTime += dt;
    else this.quietTime = 0;

    const motors = ctx.rig.motors;
    const airborne = ctx.sensors.pelvisHeight > 1.05 && !ctx.sensors.leftFootContact && !ctx.sensors.rightFootContact;
    const t = ctx.time;

    // Head/torso and legs yield to higher-priority owners (e.g. a `shot` reaction owns the torso).
    if (!(ctx.claimedRegions & DMS_REGION.TORSO)) {
      // 1. Head tuck (`headTuck` / `braceForImpact`)
      const mNeck = motors[J.NECK];
      const mHead = motors[J.HEAD];
      mNeck.worldSpace = false;
      mHead.worldSpace = false;
      mNeck.targetQuat.setFromEuler(this.euler.set(0.32, 0, 0, 'YXZ'));
      mHead.targetQuat.setFromEuler(this.euler.set(0.45, 0, 0, 'YXZ'));
      mNeck.strength = 0.65;
      mHead.strength = 0.72;

      // 2. Torso slight protective curl (`bodyFoetal` / `braceForImpact`)
      for (const idx of SPINE_CHEST) {
        const m = motors[idx];
        m.worldSpace = false;
        m.driveParentWorld = false;
        m.targetQuat.setFromEuler(this.euler.set(airborne ? 0.15 : 0.32, 0, 0, 'YXZ'));
        m.strength = 0.42;
        m.damping = 0.32;
      }
    }

    // 3. Arms: `armsWindmill` when high in the air, directional `braceForImpact` near ground
    if (!(ctx.claimedRegions & DMS_REGION.ARMS)) {
      const wmL = airborne ? Math.sin(t * 9.5) * 0.95 : -1.15;
      const wmR = airborne ? Math.cos(t * 9.5) * 0.95 : -1.15;
      const spread = airborne ? 0.65 : 0.35;

      const mShL = motors[J.SHOULDER_L];
      mShL.worldSpace = false;
      mShL.driveParentWorld = false;
      mShL.targetQuat.setFromEuler(this.euler.set(wmL, 0, spread, 'YXZ'));
      mShL.strength = 0.58;
      mShL.damping = 0.25;

      const mShR = motors[J.SHOULDER_R];
      mShR.worldSpace = false;
      mShR.driveParentWorld = false;
      mShR.targetQuat.setFromEuler(this.euler.set(wmR, 0, -spread, 'YXZ'));
      mShR.strength = 0.58;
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
      const pedL = airborne ? -0.45 + Math.sin(t * 10.5) * 0.55 : -0.22;
      const pedR = airborne ? -0.45 - Math.sin(t * 10.5) * 0.55 : -0.22;
      for (let side = 0; side < 2; side++) {
        const hIdx = HIPS[side];
        const kIdx = KNEES[side];
        const hipA = side === 0 ? pedL : pedR;
        const mH = motors[hIdx];
        mH.worldSpace = false;
        mH.driveParentWorld = false;
        mH.targetQuat.setFromEuler(this.euler.set(hipA, 0, 0, 'YXZ'));
        mH.strength = 0.32;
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

  /** Half the spacing between the two hands along the grabbed edge (m). */
  private static readonly HAND_HALF_SPACING = 0.16;
  /** Hand-to-target distance (m) at which a hand latches its pin. */
  private static readonly LATCH_REACH = 0.55;

  private duration = 2.2;
  private maxForce = 650;
  private hasTarget = false;
  /** Per-hand latch history (slot 0 = left, slot 1 = right): a hand whose grip broke never re-latches. */
  private readonly latched: [boolean, boolean] = [false, false];
  private readonly targets: readonly [THREE.Vector3, THREE.Vector3] = [new THREE.Vector3(), new THREE.Vector3()];
  private readonly handBodies: readonly [number, number] = [B.LOWER_ARM_L, B.LOWER_ARM_R];
  private readonly handAnchor = new THREE.Vector3();
  private readonly v1 = new THREE.Vector3();
  private readonly v2 = new THREE.Vector3();
  private readonly euler = new THREE.Euler(0, 0, 0, 'YXZ');

  trigger(rig: ArticulatedHumanoid, msg: GrabMessage, env: ArticulatedEnvironment): boolean {
    this.duration = msg.duration ?? 2.2;
    this.maxForce = msg.maxForce ?? 650;
    this.handAnchor.set(0, -rig.dims.lowerArm * 0.55, 0);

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
    const s = GrabBehavior.HAND_HALF_SPACING;
    this.targets[0].copy(center).addScaledVector(leftDir, s);
    this.targets[1].copy(center).addScaledVector(leftDir, -s);
  }

  /**
   * Scan 3D BoxCollider3D top-face edges within 0.95 m of the chest for an automatic ledge/railing grab.
   * The grab point is the nearest point on the perimeter of each box's top face, and the hands spread
   * along that edge.
   */
  findNearestBoxEdge(rig: ArticulatedHumanoid, env: ArticulatedEnvironment): boolean {
    const boxes = env.boxes;
    if (!boxes || boxes.length === 0) return false;
    const chestPos = rig.bodies[B.CHEST].pos;
    // Pelvis local +X is the character's left in this rig.
    const left = this.v2.set(1, 0, 0).applyQuaternion(rig.bodies[B.PELVIS].quat);
    let bestDistSq = 0.95 * 0.95;
    let found = false;

    for (let i = 0; i < boxes.length; i++) {
      const box = boxes[i];
      const topY = box.cy + box.hy;
      if (topY < 0.35) continue; // ignore low curb
      // Skip a box the character is on top of: its edge is a ledge to grab only from beside or below it.
      const insideX = Math.abs(chestPos.x - box.cx) < box.hx - 0.05;
      const insideZ = Math.abs(chestPos.z - box.cz) < box.hz - 0.05;
      if (insideX && insideZ && chestPos.y > topY) continue;
      let ex = THREE.MathUtils.clamp(chestPos.x, box.cx - box.hx, box.cx + box.hx);
      let ez = THREE.MathUtils.clamp(chestPos.z, box.cz - box.hz, box.cz + box.hz);
      // If the chest projects inside the top face, snap to the nearest perimeter edge.
      const toMinX = ex - (box.cx - box.hx);
      const toMaxX = box.cx + box.hx - ex;
      const toMinZ = ez - (box.cz - box.hz);
      const toMaxZ = box.cz + box.hz - ez;
      const edgeGap = Math.min(toMinX, toMaxX, toMinZ, toMaxZ);
      // Edge runs along Z when the nearest perimeter side is an X face, and along X otherwise.
      let edgeAlongZ: boolean;
      if (edgeGap === toMinX) { ex = box.cx - box.hx; edgeAlongZ = true; }
      else if (edgeGap === toMaxX) { ex = box.cx + box.hx; edgeAlongZ = true; }
      else if (edgeGap === toMinZ) { ez = box.cz - box.hz; edgeAlongZ = false; }
      else { ez = box.cz + box.hz; edgeAlongZ = false; }

      const dx = ex - chestPos.x;
      const dy = topY - chestPos.y;
      const dz = ez - chestPos.z;
      const dSq = dx * dx + dy * dy + dz * dz;
      if (dSq < bestDistSq) {
        bestDistSq = dSq;
        // Orient the edge direction so the left hand (slot 0) ends up on the character's left.
        const edgeX = edgeAlongZ ? 0 : 1;
        const edgeZ = edgeAlongZ ? 1 : 0;
        const sign = edgeX * left.x + edgeZ * left.z >= 0 ? 1 : -1;
        const halfLen = edgeAlongZ ? box.hz : box.hx;
        const spread = Math.min(GrabBehavior.HAND_HALF_SPACING, halfLen);
        this.targets[0].set(ex + edgeX * sign * spread, topY, ez + edgeZ * sign * spread);
        this.targets[1].set(ex - edgeX * sign * spread, topY, ez - edgeZ * sign * spread);
        found = true;
      }
    }
    return found;
  }

  canHandle(ctx: DmsContext): number {
    if (this.active) return 19;
    // Opportunistic auto-grab when falling near a ledge/box
    if (ctx.sensors.comVel.y < -1.1 && this.findNearestBoxEdge(ctx.rig, ctx.env)) {
      this.hasTarget = true;
      return 17;
    }
    return 0;
  }

  expectedPerformance(ctx: DmsContext): ControllerPerformance {
    if (!this.hasTarget || this.elapsed >= this.duration) return 'succeeded';
    // If a grip latched and every latched grip has since broken from overload (`yanked`), report failure
    if ((this.latched[0] || this.latched[1]) && !ctx.rig.pins[0].active && !ctx.rig.pins[1].active) {
      return 'failed';
    }
    return 'ok';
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
    const motors = rig.motors;

    // Raise both arms overhead / forward toward grab edge
    for (let side = 0; side < 2; side++) {
      const shIdx = side === 0 ? J.SHOULDER_L : J.SHOULDER_R;
      const elIdx = side === 0 ? J.ELBOW_L : J.ELBOW_R;
      const sign = side === 0 ? 1 : -1;
      motors[shIdx].worldSpace = false;
      motors[shIdx].driveParentWorld = false;
      motors[shIdx].targetQuat.setFromEuler(this.euler.set(-2.1, 0, 0.18 * sign, 'YXZ'));
      motors[shIdx].strength = 0.85;
      motors[shIdx].damping = 0.35;

      motors[elIdx].worldSpace = false;
      motors[elIdx].targetQuat.setFromEuler(this.euler.set(-0.35, 0, 0, 'YXZ'));
      motors[elIdx].strength = 0.65;
    }

    // Latch each hand's force-limited pin independently when it comes within reach.
    // A hand that has latched once is never re-latched, so a grip broken by overload stays broken.
    for (let slot = 0; slot < 2; slot++) {
      if (this.latched[slot] || rig.pins[slot].active) continue;
      const b = rig.bodies[this.handBodies[slot]];
      const handPos = this.v1.copy(this.handAnchor).applyQuaternion(b.quat).add(b.pos);
      const target = this.targets[slot];
      if (handPos.distanceTo(target) < GrabBehavior.LATCH_REACH) {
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

  constructor(readonly name: 'writhe' | 'electrocute' | 'onFire') {
    this.mask = name === 'onFire' ? DMS_REGION.UPPER : DMS_REGION.FULL;
  }

  trigger(msg?: StatusMessage): void {
    this.active = true;
    this.elapsed = 0;
    this.duration = msg?.duration ?? (this.name === 'electrocute' ? 1.6 : 2.5);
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
      const buzz = Math.sin(t * 113) * 0.22 * k;
      const buzz2 = Math.cos(t * 97) * 0.18 * k;
      for (const idx of SPINE_CHEST) {
        motors[idx].worldSpace = false;
        motors[idx].targetQuat.setFromEuler(this.euler.set(-0.22 * k + buzz, buzz2, buzz, 'YXZ'));
        motors[idx].strength = 0.95;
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
      const flail = Math.sin(t * 13.5) * 0.95 * k;
      motors[J.SPINE].targetQuat.setFromEuler(this.euler.set(-0.18 * k, Math.sin(t * 7) * 0.3, 0, 'YXZ'));
      motors[J.SPINE].strength = 0.75;
      motors[J.SHOULDER_L].targetQuat.setFromEuler(this.euler.set(-1.6 + flail, 0, 0.75, 'YXZ'));
      motors[J.SHOULDER_R].targetQuat.setFromEuler(this.euler.set(-1.6 - flail, 0, -0.75, 'YXZ'));
      motors[J.SHOULDER_L].strength = 0.85;
      motors[J.SHOULDER_R].strength = 0.85;
      motors[J.ELBOW_L].targetQuat.setFromEuler(this.euler.set(-0.95, 0, 0, 'YXZ'));
      motors[J.ELBOW_R].targetQuat.setFromEuler(this.euler.set(-0.95, 0, 0, 'YXZ'));
      motors[J.ELBOW_L].strength = 0.7;
      motors[J.ELBOW_R].strength = 0.7;
    } else {
      // `writhe` (`bodyWrithe` / `injuredOnGround`): slow asymmetric curl & groan motion
      const wave = Math.sin(t * 3.4) * 0.35 * k;
      const wave2 = Math.cos(t * 2.6) * 0.28 * k;
      motors[J.SPINE].worldSpace = false;
      motors[J.SPINE].targetQuat.setFromEuler(this.euler.set(0.42 * k + wave * 0.4, wave2, wave * 0.3, 'YXZ'));
      motors[J.SPINE].strength = 0.45;
      motors[J.CHEST].worldSpace = false;
      motors[J.CHEST].targetQuat.setFromEuler(this.euler.set(0.35 * k, -wave2 * 0.6, 0, 'YXZ'));
      motors[J.CHEST].strength = 0.45;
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
    this.active = false;
    if (this.name === 'electrocute') {
      // After taser shock ends, force a brief collapse into CatchFall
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
  /** Seconds before an attempt that hasn't reached a stable upright pose is reported as `'failed'`. */
  timeout = 3.2;
  /** Scale [0..1] on the external lift force, roll torque and orientation drive. */
  assist = 1;
  private stageTime = 0;
  private targetYaw = 0;
  private stoodUp = false;
  private readonly euler = new THREE.Euler(0, 0, 0, 'YXZ');
  private readonly qTarget = new THREE.Quaternion();
  private readonly qErr = new THREE.Quaternion();
  private readonly vFwd = new THREE.Vector3();
  private readonly vUp = new THREE.Vector3();
  private readonly vAxis = new THREE.Vector3();

  canHandle(ctx: DmsContext): number {
    if (this.active) return 15;
    const settled = ctx.sensors.comVel.length() < 0.35 && ctx.sensors.pelvisHeight < 0.62;
    return settled && ctx.balance.state === 'fallen' ? 14 : 0;
  }

  expectedPerformance(ctx: DmsContext): ControllerPerformance {
    this.vUp.set(0, 1, 0).applyQuaternion(ctx.rig.bodies[B.CHEST].quat);
    // Hand back to balance only once the body has actually come to rest upright: handing over while the
    // lift is still carrying it up at 1–1.5 m/s left balance unable to catch it (fall → get up → fall loop).
    if (
      this.stage === 'rise' && ctx.sensors.pelvisHeight > 0.76 && this.vUp.y > 0.78 &&
      ctx.rig.bodies[B.PELVIS].frameVel.length() < 0.45 &&
      ctx.sensors.leftFootContact && ctx.sensors.rightFootContact &&
      // ...and with the capture point near the stance (within the margin balance tolerates just after
      // settling), so balance doesn't have to step straight away.
      Math.hypot(
        ctx.sensors.capturePoint.x - ctx.sensors.supportCenter.x,
        ctx.sensors.capturePoint.z - ctx.sensors.supportCenter.z,
      ) < ctx.balance.config.stepTriggerDist * 1.6
    ) {
      this.stoodUp = true;
      return 'succeeded';
    }
    if (this.elapsed > this.timeout) {
      // Upright but not perfectly settled: hand over anyway, balance can step to catch it.
      if (ctx.sensors.pelvisHeight > 0.76 && this.vUp.y > 0.78) {
        this.stoodUp = true;
        return 'succeeded';
      }
      // Still on the floor: report failure so the supervisor can retry or give up.
      return 'failed';
    }
    return 'ok';
  }

  onEnter(ctx: DmsContext): void {
    this.active = true;
    this.elapsed = 0;
    this.stageTime = 0;
    this.stoodUp = false;
    const pelvis = ctx.rig.bodies[B.PELVIS];
    this.vFwd.set(0, 0, 1).applyQuaternion(pelvis.quat);
    this.targetYaw = Math.atan2(this.vFwd.x, this.vFwd.z);
    // Supine (chest facing +Y sky) → roll over first; prone → go straight to pushUp
    this.stage = this.vFwd.y > 0.25 ? 'rollOver' : 'pushUp';
  }

  step(ctx: DmsContext, dt: number): void {
    this.elapsed += dt;
    this.stageTime += dt;
    const rig = ctx.rig;
    const motors = rig.motors;
    const pelvis = rig.bodies[B.PELVIS];
    const gY = ctx.env.heightAt ? ctx.env.heightAt(pelvis.pos.x, pelvis.pos.z) : 0;

    if (this.stage === 'rollOver') {
      // Roll supine → prone about the body's long axis (pelvis local +Y, horizontal while lying),
      // whichever way the character lies. The roll torque is an external assist.
      const axis = this.vAxis.set(0, 1, 0).applyQuaternion(pelvis.quat);
      if (pelvis.angVel.dot(axis) < 3.5) pelvis.angVel.addScaledVector(axis, 12 * this.assist * dt);
      for (const idx of SPINE_CHEST) {
        motors[idx].worldSpace = false;
        motors[idx].targetQuat.setFromEuler(this.euler.set(0.15, 0.35, 0.25, 'YXZ'));
        motors[idx].strength = 0.65;
      }
      this.vFwd.set(0, 0, 1).applyQuaternion(pelvis.quat);
      if (this.vFwd.y < -0.1 || this.stageTime > 0.5) {
        this.stage = 'pushUp';
        this.stageTime = 0;
      }
      return;
    }

    if (this.stage === 'pushUp') {
      // Tuck knees + plant arms + lift torso off ground
      const targetY = gY + 0.58;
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
      if (this.stageTime > 0.55 || pelvis.pos.y - gY > 0.52) {
        this.stage = 'rise';
        this.stageTime = 0;
      }
      return;
    }

    // Stage `'rise'`: extend legs & drive pelvis smoothly to standing height and upright orientation
    // Aim a little below the rest pelvis height so the feet are loaded: at the full rest height the lift
    // hovered the body with the feet just off the ground, and it dropped into a stumble on hand-over.
    const standY = gY + rig.dims.hipY + rig.dims.offsets.spine.y * 0.45 - 0.05;
    this.qTarget.setFromEuler(this.euler.set(0.04, this.targetYaw, 0, 'YXZ'));
    this.applyGetUpLift(rig, this.qTarget, standY, dt, 1.0);

    for (const idx of SPINE_TO_HEAD) {
      motors[idx].worldSpace = false;
      motors[idx].targetQuat.identity();
      motors[idx].strength = 0.9;
    }
    for (let side = 0; side < 2; side++) {
      const hIdx = HIPS[side];
      const kIdx = KNEES[side];
      const aIdx = ANKLES[side];
      motors[hIdx].worldSpace = false;
      motors[hIdx].driveParentWorld = false;
      motors[hIdx].targetQuat.setFromEuler(this.euler.set(-0.05, 0, 0, 'YXZ'));
      motors[hIdx].strength = 0.9;
      motors[kIdx].worldSpace = false;
      motors[kIdx].targetQuat.setFromEuler(this.euler.set(0.10, 0, 0, 'YXZ'));
      motors[kIdx].strength = 0.9;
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
    // Gravity-compensated push-off lift across pelvis & chest (75 kg body weight ≈ 736 N)
    const weight = rig.totalMass * Math.abs(rig.config.gravity);
    const hErr = targetY - pelvis.pos.y;
    // PD on pelvis height, close to critically damped for a ~75 kg body (zeta ≈ 1: 2·sqrt(950·75) ≈ 530).
    // The old 140 N·s/m gave zeta ≈ 0.27, so the rise overshot standing height and threw the feet off
    // the ground, and the character fell again as soon as balance took over.
    const kdLift = 2 * Math.sqrt(950 * rig.totalMass);
    const totalFy = THREE.MathUtils.clamp((weight + hErr * 950 - pelvis.vel.y * kdLift) * scale, -120, 2100 * scale);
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

/**
 * Faloutsos-style Composable Behavior Supervisor with typed Euphoria-like message bus.
 * Orchestrates multiple concurrent behaviors across disjoint or prioritized body-region masks.
 */
export class DmsSupervisor {
  readonly config: DmsSupervisorConfig;
  readonly balance: BalanceController;

  private readonly bBalance: BalanceBehavior;
  private readonly bShot: ShotReactionBehavior;
  private readonly bCatchFall: CatchFallBehavior;
  private readonly bGrab: GrabBehavior;
  private readonly bWrithe: StatusBehavior;
  private readonly bElectrocute: StatusBehavior;
  private readonly bOnFire: StatusBehavior;
  private readonly bGetUp: PhysicalGetUpBehavior;
  private readonly all: readonly DmsBehavior[];

  private time = 0;
  private getUpAttempts = 0;
  private gaveUpGettingUp = false;
  private readonly sensors: ArticulatedSensors;
  private readonly ctx: DmsContext;
  /** Per-behavior scratch: union of masks of active higher-priority behaviors (index-aligned with `all`). */
  private readonly higherClaims: Int32Array;

  constructor(readonly rig: ArticulatedHumanoid, config?: Partial<DmsSupervisorConfig>) {
    this.config = { ...DEFAULT_DMS_CONFIG, ...config };
    this.balance = new BalanceController(rig, this.config.balance);
    this.sensors = rig.computeSensors();

    this.bBalance = new BalanceBehavior();
    this.bShot = new ShotReactionBehavior();
    this.bCatchFall = new CatchFallBehavior();
    this.bGrab = new GrabBehavior();
    this.bWrithe = new StatusBehavior('writhe');
    this.bElectrocute = new StatusBehavior('electrocute');
    this.bOnFire = new StatusBehavior('onFire');
    this.bGetUp = new PhysicalGetUpBehavior();
    this.bGetUp.assist = this.config.getUpAssist;

    // Sorted highest priority first for mask arbitration (stable sort keeps declaration order on ties)
    this.all = [
      this.bElectrocute,
      this.bOnFire,
      this.bWrithe,
      this.bGrab,
      this.bShot,
      this.bCatchFall,
      this.bGetUp,
      this.bBalance,
    ].sort((a, b) => b.priority - a.priority);
    this.higherClaims = new Int32Array(this.all.length);

    this.ctx = {
      rig,
      sensors: this.sensors,
      env: {},
      balance: this.balance,
      time: 0,
      claimedRegions: 0,
    };
  }

  /** Reset supervisor and all behaviors to quiet standing `balance`. */
  reset(desiredYaw = 0): void {
    this.stopAll();
    this.rig.clearAllPins();
    this.getUpAttempts = 0;
    this.gaveUpGettingUp = false;
    this.balance.reset(desiredYaw);
    this.bBalance.onEnter(this.ctx);
  }

  /** Stop all active behaviors (`stopAllBehaviours`). */
  stopAll(): void {
    for (const b of this.all) {
      if (b.active) b.onExit(this.ctx);
    }
    this.rig.clearAllPins();
  }

  /** Typed Behavior Message Bus (`dms.send('shot', ...)`, `dms.send('electrocute', ...)`, etc.). */
  send(type: 'shot', params: ShotMessage): boolean;
  send(type: 'grab', params?: GrabMessage, env?: ArticulatedEnvironment): boolean;
  send(type: 'electrocute' | 'onFire' | 'writhe', params?: StatusMessage): boolean;
  send(type: 'balance' | 'catchFall' | 'getUp' | 'stopAll'): boolean;
  send(type: string, params?: unknown, env?: ArticulatedEnvironment): boolean {
    if (type === 'stopAll') {
      this.stopAll();
      return true;
    }
    if (type === 'shot') {
      this.bShot.trigger(this.rig, params as ShotMessage);
      return true;
    }
    if (type === 'grab') {
      return this.bGrab.trigger(this.rig, (params as GrabMessage) ?? {}, env ?? this.ctx.env);
    }
    if (type === 'electrocute') {
      this.bElectrocute.trigger(params as StatusMessage | undefined);
      return true;
    }
    if (type === 'onFire') {
      this.bOnFire.trigger(params as StatusMessage | undefined);
      return true;
    }
    if (type === 'writhe') {
      this.bWrithe.trigger(params as StatusMessage | undefined);
      return true;
    }
    if (type === 'catchFall') {
      this.balance.state = 'fallen';
      this.balance.performance = 'failed';
      if (!this.bCatchFall.active) this.bCatchFall.onEnter();
      return true;
    }
    if (type === 'getUp') {
      // An explicit request always gets a fresh set of attempts.
      this.getUpAttempts = 0;
      this.gaveUpGettingUp = false;
      if (this.bCatchFall.active) this.bCatchFall.onExit();
      this.bGetUp.onEnter(this.ctx);
      return true;
    }
    if (type === 'balance') {
      this.reset(this.balance.config.desiredYaw);
      return true;
    }
    return false;
  }

  /** Advance behavior arbitration, update motor targets, and step the XPBD articulated rig. */
  step(dt: number, env: ArticulatedEnvironment = {}): void {
    const safeDt = THREE.MathUtils.clamp(dt, 1e-4, 0.04);
    this.time += safeDt;
    this.rig.computeSensors(this.sensors, env.heightAt);

    // Update shared context in-place (zero allocation)
    (this.ctx as { env: ArticulatedEnvironment }).env = env;
    (this.ctx as { time: number }).time = this.time;
    this.ctx.claimedRegions = 0;

    // 1. Check Expected Performance of active behaviors; deactivate succeeded/failed ones
    for (const b of this.all) {
      if (!b.active) continue;
      const perf = b.expectedPerformance(this.ctx);
      if (perf === 'failed') {
        b.onExit(this.ctx);
        if (b === this.bGetUp) {
          // Couldn't stand: count the attempt, drop back to the floor, and retry or give up.
          this.getUpAttempts++;
          if (this.getUpAttempts >= Math.max(1, this.config.maxGetUpAttempts)) this.gaveUpGettingUp = true;
          if (!this.bCatchFall.active) this.bCatchFall.onEnter();
        } else if (b === this.bBalance && !this.bCatchFall.active) {
          this.bCatchFall.onEnter();
        }
      } else if (perf === 'succeeded') {
        if (b === this.bCatchFall && this.gaveUpGettingUp) {
          // Lying still after giving up: keep `catchFall` as the base behavior rather than cycling it.
          continue;
        }
        b.onExit(this.ctx);
        if (b === this.bCatchFall && this.config.autoGetUp && !this.bWrithe.active) {
          this.bGetUp.onEnter(this.ctx);
        } else if (b === this.bGetUp) {
          this.getUpAttempts = 0;
          this.bBalance.onEnter(this.ctx);
        }
      }
    }

    // 2. Opportunistic auto-grab when falling near a 3D box/ledge
    if (this.config.autoGrab && this.bCatchFall.active && !this.bGrab.active && this.bGrab.canHandle(this.ctx) > 0) {
      this.bGrab.onEnter(this.ctx);
    }

    // 3. Ensure at least one base locomotion/fall behavior is running
    const hasBase =
      this.bBalance.active || this.bCatchFall.active || this.bGetUp.active ||
      this.bElectrocute.active || this.bWrithe.active;
    if (!hasBase) {
      if (this.bBalance.canHandle(this.ctx) > 0) this.bBalance.onEnter(this.ctx);
      else if (this.bCatchFall.canHandle(this.ctx) > 0) this.bCatchFall.onEnter();
      else if (this.config.autoGetUp && !this.gaveUpGettingUp && this.bGetUp.canHandle(this.ctx) > 0) {
        this.bGetUp.onEnter(this.ctx);
      }
    }

    // 4. Execute active behaviors from lowest to highest priority so higher-priority behaviors overwrite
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
      this.ctx.claimedRegions = this.higherClaims[i];
      b.step(this.ctx, safeDt);
    }
    this.ctx.claimedRegions = 0;

    // 5. Advance XPBD rigid-body physics
    this.rig.step(safeDt, env);
  }

  getTelemetry(): DmsTelemetry {
    const activeBehaviors: DmsBehaviorName[] = [];
    for (const b of this.all) if (b.active) activeBehaviors.push(b.name);
    const bt = this.balance.getTelemetry();
    return {
      activeBehaviors,
      balanceState: bt.state,
      stepCount: bt.stepCount,
      icpOffset: bt.icpOffset,
      grabbing: this.rig.pins[0].active || this.rig.pins[1].active,
      leftPinForce: this.rig.pins[0].lastForce,
      rightPinForce: this.rig.pins[1].lastForce,
      getUpStage: this.bGetUp.active ? this.bGetUp.stage : 'none',
      getUpAttempts: this.getUpAttempts,
      gaveUpGettingUp: this.gaveUpGettingUp,
    };
  }
}
