/**
 * Environment-Aware Humanoid Locomotion Reactions (`src/physics/environmentReaction.ts`):
 *
 * Gives a manually controlled or AI `CharacterActor` (18-bone `HumanoidRig`) real-time
 * physical awareness of nearby 3D environment geometry (`BoxCollider3D`, `CylinderCollider3D`,
 * and base terrain `heightAt`):
 *  1. **Stair Traversal (`sampleWalkableHeight` + stair gait overlay):**
 *     Detects climbable steps (`<= maxStepUp`, default `0.38 m`) beneath and ahead of the
 *     character so walking toward a staircase smoothly ascends/descends step-by-step with
 *     slope-matched torso lean and higher swing-leg knee lift.
 *  2. **Wall / Pillar Hand-Brace (`wallBrace`):**
 *     Probes ahead for tall walls/boxes (`> maxHopHeight`) and pillars (`CylinderCollider3D`).
 *     When approaching a wall or pillar, raises both arms forward with palms dorsiflexed
 *     toward the surface and bends elbows as distance closes to catch the impact.
 *  3. **Low-Obstacle Automatic Hop (`lowHop`):**
 *     Probes ahead for low barriers (`maxStepUp < h <= maxHopHeight`, e.g. `0.40–1.08 m`)
 *     while moving forward; automatically triggers a jump/hurdle with high knee-tuck pose
 *     overlay to clear the obstacle cleanly onto the far side.
 */
import * as THREE from 'three';
import type { HumanoidBone } from '../assets/humanoid/rig';
import type { BoxCollider3D, CylinderCollider3D } from './articulatedBody';
import type { CharacterActor, CharacterControlInput } from './character';

export interface EnvironmentReactionGeometry {
  readonly heightAt?: (x: number, z: number) => number;
  readonly boxes?: readonly BoxCollider3D[];
  readonly cylinders?: readonly CylinderCollider3D[];
}

export interface EnvironmentReactionConfig {
  /** Maximum single-step rise (m) the character automatically walks up as stairs. Default `0.38`. */
  maxStepUp: number;
  /** Minimum obstacle height (m) above feet to trigger an automatic hop. Default `0.38`. */
  minHopHeight: number;
  /** Maximum obstacle height (m) above feet the character can hop over. Default `1.12`. */
  maxHopHeight: number;
  /** Forward probe distance (m) for wall-brace detection. Default `1.05`. */
  wallProbeDist: number;
  /** Forward probe distance (m) for low-obstacle hop detection. Default `0.95`. */
  hopProbeDist: number;
  /** Minimum horizontal speed (m/s) to trigger an automatic low-obstacle hop. Default `0.95`. */
  minHopSpeed: number;
  /** Cooldown (s) between automatic hops. Default `0.75`. */
  hopCooldownSec: number;
  /** Character torso radius (m) for wall distance offset. Default `0.26`. */
  bodyRadius: number;
  /** Largest drop (m) below the feet an automatic hop may land on. Default `1.2`. */
  maxHopDrop: number;
  /** Distance (m) from a wall inside which forward input is scaled down while bracing. Default `0.45`. */
  cushionDist: number;
  /** Lowest input scale the wall cushion applies (right at the wall). Default `0.3`. */
  cushionMinInput: number;
}

export const DEFAULT_ENVIRONMENT_REACTION_CONFIG: EnvironmentReactionConfig = {
  maxStepUp: 0.38,
  minHopHeight: 0.38,
  maxHopHeight: 1.12,
  wallProbeDist: 1.05,
  hopProbeDist: 0.95,
  minHopSpeed: 0.95,
  hopCooldownSec: 0.75,
  bodyRadius: 0.26,
  maxHopDrop: 1.2,
  cushionDist: 0.45,
  cushionMinInput: 0.3,
};

export type EnvironmentReactionState = 'none' | 'stairsUp' | 'stairsDown' | 'wallBrace' | 'lowHop';

export interface EnvironmentReactionTelemetry {
  state: EnvironmentReactionState;
  /** Wall hand-brace blend weight [0..1]. */
  wallBraceWeight: number;
  /** Distance to detected wall/pillar surface (m), or `Infinity` when none. */
  wallDistance: number;
  /** Detected stair slope ahead (rad, + uphill / - downhill). */
  stairSlopeRad: number;
  /** Stair gait overlay weight [0..1]. */
  stairWeight: number;
  /** Low-obstacle hop hurdle pose weight [0..1]. */
  hopWeight: number;
  /** Height (m) of the detected low obstacle ahead, or `0`. */
  hopObstacleHeight: number;
}

/**
 * Pure helper: compute the highest walkable surface height at `(x, z)` that is reachable
 * from `currentY` within `maxStepUp` (ignores walls/barriers taller than `currentY + maxStepUp`).
 */
export function sampleWalkableHeight(
  x: number,
  z: number,
  currentY: number,
  env: EnvironmentReactionGeometry,
  maxStepUp = DEFAULT_ENVIRONMENT_REACTION_CONFIG.maxStepUp,
  footMargin = 0.12,
): number {
  let best = env.heightAt ? env.heightAt(x, z) : 0;
  const boxes = env.boxes;
  if (!boxes) return best;
  const reachY = currentY + maxStepUp;
  for (let i = 0; i < boxes.length; i++) {
    const b = boxes[i];
    const topY = b.cy + b.hy;
    if (topY <= best || topY > reachY) continue;
    if (pointInBoxXZ(x, z, b, footMargin)) {
      best = topY;
    }
  }
  return best;
}

function pointInBoxXZ(x: number, z: number, b: BoxCollider3D, margin: number): boolean {
  let dx = x - b.cx;
  let dz = z - b.cz;
  if (b.yaw) {
    const c = Math.cos(-b.yaw);
    const s = Math.sin(-b.yaw);
    const rx = dx * c - dz * s;
    const rz = dx * s + dz * c;
    dx = rx;
    dz = rz;
  }
  return Math.abs(dx) <= b.hx + margin && Math.abs(dz) <= b.hz + margin;
}

/**
 * 2D ray-vs-OBB distance in XZ from `(ox, oz)` along unit `(dx, dz)` up to `maxDist`.
 * Returns hit distance `t >= 0` or `Infinity` on miss.
 */
function rayBoxXZ(ox: number, oz: number, dx: number, dz: number, b: BoxCollider3D, maxDist: number): number {
  let lx = ox - b.cx;
  let lz = oz - b.cz;
  let ldx = dx;
  let ldz = dz;
  if (b.yaw) {
    const c = Math.cos(-b.yaw);
    const s = Math.sin(-b.yaw);
    const rlx = lx * c - lz * s;
    const rlz = lx * s + lz * c;
    const rdx = ldx * c - ldz * s;
    const rdz = ldx * s + ldz * c;
    lx = rlx;
    lz = rlz;
    ldx = rdx;
    ldz = rdz;
  }
  let tMin = 0;
  let tMax = maxDist;
  if (Math.abs(ldx) < 1e-6) {
    if (lx < -b.hx || lx > b.hx) return Infinity;
  } else {
    const inv = 1 / ldx;
    let t1 = (-b.hx - lx) * inv;
    let t2 = (b.hx - lx) * inv;
    if (t1 > t2) { const tmp = t1; t1 = t2; t2 = tmp; }
    if (t1 > tMin) tMin = t1;
    if (t2 < tMax) tMax = t2;
    if (tMin > tMax) return Infinity;
  }
  if (Math.abs(ldz) < 1e-6) {
    if (lz < -b.hz || lz > b.hz) return Infinity;
  } else {
    const inv = 1 / ldz;
    let t1 = (-b.hz - lz) * inv;
    let t2 = (b.hz - lz) * inv;
    if (t1 > t2) { const tmp = t1; t1 = t2; t2 = tmp; }
    if (t1 > tMin) tMin = t1;
    if (t2 < tMax) tMax = t2;
    if (tMin > tMax) return Infinity;
  }
  return tMin;
}

/**
 * Outward XZ normal of the box face nearest the world point `(x, z)` (a point on/near the box
 * surface, e.g. a ray hit), written into `out` as `(x, z)`.
 */
function boxFaceNormalXZ(x: number, z: number, b: BoxCollider3D, out: THREE.Vector2): THREE.Vector2 {
  let lx = x - b.cx;
  let lz = z - b.cz;
  const yaw = b.yaw ?? 0;
  if (yaw) {
    const c = Math.cos(-yaw);
    const s = Math.sin(-yaw);
    const rx = lx * c - lz * s;
    const rz = lx * s + lz * c;
    lx = rx;
    lz = rz;
  }
  // Face whose plane the point is closest to (relative to the half extent).
  const ex = Math.abs(Math.abs(lx) - b.hx);
  const ez = Math.abs(Math.abs(lz) - b.hz);
  let nx = 0;
  let nz = 0;
  if (ex < ez) nx = lx >= 0 ? 1 : -1;
  else nz = lz >= 0 ? 1 : -1;
  if (yaw) {
    // Back to world: inverse of the rotation by -yaw above.
    const c = Math.cos(yaw);
    const s = Math.sin(yaw);
    const wx = nx * c - nz * s;
    const wz = nx * s + nz * c;
    nx = wx;
    nz = wz;
  }
  return out.set(nx, nz);
}

/** Spacing (m) of the chained-height samples along the forward probe ray. */
const CHAIN_STEP = 0.1;

/** 2D ray-vs-circle distance in XZ from `(ox, oz)` along unit `(dx, dz)` up to `maxDist`. */
function rayCylinderXZ(ox: number, oz: number, dx: number, dz: number, c: CylinderCollider3D, maxDist: number): number {
  const fx = ox - c.x;
  const fz = oz - c.z;
  const b = fx * dx + fz * dz;
  const cTerm = fx * fx + fz * fz - c.radius * c.radius;
  if (cTerm <= 0) return 0;
  if (b > 0) return Infinity;
  const disc = b * b - cTerm;
  if (disc < 0) return Infinity;
  const t = -b - Math.sqrt(disc);
  return t >= 0 && t <= maxDist ? t : Infinity;
}

/**
 * Stateful per-character environment reaction controller.
 * Call `preUpdate(actor, ctrl, env, dt)` right before `actor.update(...)` and
 * `applyBoneOverlays(bones, actor, dt)` right after `actor.update(...)` (when upright).
 */
export class EnvironmentReactionController {
  readonly config: EnvironmentReactionConfig;

  private wallBraceWeight = 0;
  private wallDistance = Infinity;
  private stairSlopeRad = 0;
  private stairWeight = 0;
  private hopWeight = 0;
  private hopObstacleHeight = 0;
  private hopTimer = 0;
  private hopCooldown = 0;
  private gaitPhase = 0;
  private state: EnvironmentReactionState = 'none';
  /** Feet height the actor last stood at; while ragdolled it only ratchets down (see {@link walkableHeightAt}). */
  private supportY = 0;
  private supportValid = false;

  // Scratch objects (zero per-frame allocations)
  private readonly qDelta = new THREE.Quaternion();
  private readonly euler = new THREE.Euler(0, 0, 0, 'YXZ');
  private readonly normalOut = new THREE.Vector2();
  /** Chained walkable heights along the forward probe ray, one sample per {@link CHAIN_STEP}. */
  private chainProfile = new Float32Array(32);
  private chainCount = 0;

  constructor(config?: Partial<EnvironmentReactionConfig>) {
    this.config = { ...DEFAULT_ENVIRONMENT_REACTION_CONFIG, ...config };
  }

  reset(): void {
    this.wallBraceWeight = 0;
    this.wallDistance = Infinity;
    this.stairSlopeRad = 0;
    this.stairWeight = 0;
    this.hopWeight = 0;
    this.hopObstacleHeight = 0;
    this.hopTimer = 0;
    this.hopCooldown = 0;
    this.gaitPhase = 0;
    this.state = 'none';
    this.supportValid = false;
  }

  /**
   * Ground height for `actor` at `(x, z)` including step-up boxes: pass this as the actor's
   * `heightAt` so stairs work while walking. The step-up reach is measured from the actor's
   * **feet**, never from its ragdolled pelvis: while upright that is `actor.position.y`; while
   * ragdolled it is the last height it stood at, lowered as the body falls down steps (updated
   * in {@link preUpdate}). Without this, ragdoll particles snap up onto hurdles/boxes up to
   * `maxStepUp` above the pelvis (≈0.2–0.9 m up), i.e. onto a 0.56 m hurdle or 0.92 m vault.
   */
  walkableHeightAt(x: number, z: number, actor: CharacterActor, env: EnvironmentReactionGeometry): number {
    const feetY = actor.ragdoll && this.supportValid ? this.supportY : actor.ragdoll ? (env.heightAt ? env.heightAt(x, z) : 0) : actor.position.y;
    return sampleWalkableHeight(x, z, feetY, env, this.config.maxStepUp);
  }

  /**
   * Sense stairs, walls/pillars, and low obstacles ahead of `actor`.
   * May set `ctrl.jump = true` to initiate an automatic hop over a low barrier, and may
   * gently cushion forward input right before a wall so the character catches itself cleanly.
   */
  preUpdate(
    actor: CharacterActor,
    ctrl: CharacterControlInput | null,
    env: EnvironmentReactionGeometry,
    dt: number,
  ): void {
    const safeDt = THREE.MathUtils.clamp(dt, 1e-4, 0.05);
    if (this.hopCooldown > 0) this.hopCooldown = Math.max(0, this.hopCooldown - safeDt);
    if (this.hopTimer > 0) this.hopTimer = Math.max(0, this.hopTimer - safeDt);

    if (actor.ragdoll) {
      // Lower the support height as the body tumbles down steps, so it can't climb back up them.
      if (this.supportValid) {
        const under = sampleWalkableHeight(actor.position.x, actor.position.z, this.supportY, env, this.config.maxStepUp);
        if (under < this.supportY) this.supportY = under;
      }
      this.wallBraceWeight *= Math.max(0, 1 - safeDt * 10);
      this.stairWeight *= Math.max(0, 1 - safeDt * 10);
      this.hopWeight *= Math.max(0, 1 - safeDt * 10);
      this.state = 'none';
      return;
    }

    const px = actor.position.x;
    const py = actor.position.y;
    const pz = actor.position.z;
    this.supportY = py;
    this.supportValid = true;
    const fx = Math.sin(actor.yaw);
    const fz = Math.cos(actor.yaw);
    const speed = actor.speed;
    this.gaitPhase += speed * safeDt * 2.85;

    // 1. Detect stairs / walkable slope ahead (`0.38 m` in front of feet)
    const hHere = sampleWalkableHeight(px, pz, py, env, this.config.maxStepUp);
    const isGrounded = py <= hHere + 0.08;
    const hAhead = sampleWalkableHeight(px + fx * 0.38, pz + fz * 0.38, py, env, this.config.maxStepUp);
    const hBack = sampleWalkableHeight(px - fx * 0.32, pz - fz * 0.32, py, env, this.config.maxStepUp);
    const dh = hAhead - hHere;
    const dhBack = hHere - hBack;
    // A step counts only within a climbable rise; a flat platform's edge (a 2.6 m drop behind or
    // ahead) must not read as a staircase.
    const stepLimit = this.config.maxStepUp + 0.05;
    const stepAhead = Math.abs(dh) > 0.06 && Math.abs(dh) <= stepLimit;
    const stepBehind = Math.abs(dhBack) > 0.06 && Math.abs(dhBack) <= stepLimit;
    const onStairs = isGrounded && speed > 0.25 && (stepAhead || stepBehind);

    const targetSlope = onStairs ? Math.atan2(stepAhead ? dh : dhBack, 0.38) : 0;
    const targetStairW = onStairs ? THREE.MathUtils.clamp(speed / 2.4, 0.35, 1) : 0;
    this.stairSlopeRad += (targetSlope - this.stairSlopeRad) * Math.min(1, safeDt * 10);
    this.stairWeight += (targetStairW - this.stairWeight) * Math.min(1, safeDt * 9);

    // 2. Forward raycast against boxes (walls vs low hoppable barriers) and cylinders (pillars)
    const maxProbe = Math.max(this.config.wallProbeDist, this.config.hopProbeDist) + this.config.bodyRadius;
    let nearestWall = Infinity;
    let wallNx = -fx;
    let wallNz = -fz;
    let nearestLow = Infinity;
    let nearestLowH = 0;

    const boxes = env.boxes;
    if (boxes) {
      let profileReady = false;
      for (let i = 0; i < boxes.length; i++) {
        const b = boxes[i];
        const topY = b.cy + b.hy;
        const botY = b.cy - b.hy;
        if (topY <= py + 0.08 || botY > py + 1.65) continue;
        const relH = topY - py;
        // Skip climbable stairs (handled by step 1)
        if (relH <= this.config.maxStepUp) continue;

        const dist = rayBoxXZ(px, pz, fx, fz, b, maxProbe);
        if (!Number.isFinite(dist)) continue;
        // A higher step of the staircase being climbed (reachable through the steps in front of
        // it, each within `maxStepUp`) is neither a hurdle to hop nor a wall to brace against.
        if (!profileReady) {
          this.buildChainProfile(px, py, pz, fx, fz, maxProbe, env);
          profileReady = true;
        }
        if (this.chainHeightBefore(dist) >= topY - this.config.maxStepUp - 1e-3) continue;
        const surfDist = Math.max(0, dist - this.config.bodyRadius);

        if (relH >= this.config.minHopHeight && relH <= this.config.maxHopHeight) {
          if (surfDist < nearestLow) {
            nearestLow = surfDist;
            nearestLowH = relH;
          }
        } else if (relH > this.config.maxHopHeight) {
          if (surfDist < nearestWall) {
            nearestWall = surfDist;
            boxFaceNormalXZ(px + fx * dist, pz + fz * dist, b, this.normalOut);
            wallNx = this.normalOut.x;
            wallNz = this.normalOut.y;
          }
        }
      }
    }

    const cyls = env.cylinders;
    if (cyls) {
      for (let i = 0; i < cyls.length; i++) {
        const c = cyls[i];
        const minY = c.minY ?? -100;
        const maxY = c.maxY ?? 100;
        if (maxY <= py + this.config.maxHopHeight || minY > py + 1.65) continue;
        const dist = rayCylinderXZ(px, pz, fx, fz, c, maxProbe);
        if (!Number.isFinite(dist)) continue;
        const surfDist = Math.max(0, dist - this.config.bodyRadius);
        if (surfDist < nearestWall) {
          nearestWall = surfDist;
          const nx = px + fx * dist - c.x;
          const nz = pz + fz * dist - c.z;
          const nl = Math.hypot(nx, nz);
          if (nl > 1e-6) {
            wallNx = nx / nl;
            wallNz = nz / nl;
          } else {
            wallNx = -fx;
            wallNz = -fz;
          }
        }
      }
    }

    this.wallDistance = nearestWall;
    this.hopObstacleHeight = nearestLow < this.config.hopProbeDist ? nearestLowH : 0;

    // 3. Automatic low-obstacle hop (only when there is somewhere to land on the far side; never
    //    mid-staircase, where the next-but-one riser can look like a hurdle)
    // World-space input direction (same camera basis as `CharacterActor.update`).
    let inX = 0;
    let inZ = 0;
    let inMag = 0;
    if (ctrl) {
      const cy = ctrl.cameraYaw;
      inX = -Math.sin(cy) * ctrl.moveY + Math.cos(cy) * ctrl.moveX;
      inZ = -Math.cos(cy) * ctrl.moveY - Math.sin(cy) * ctrl.moveX;
      inMag = Math.hypot(inX, inZ);
    }
    const movingForward = ctrl
      ? inMag > 0.15 && (inX * fx + inZ * fz) / inMag > 0.3
      : speed > this.config.minHopSpeed;
    // Pushing into the wall: input against the wall's outward normal (backing away never brakes).
    const pushingIntoWall = ctrl
      ? inMag > 0.15 && -(inX * wallNx + inZ * wallNz) / inMag > 0.2
      : speed > 0.35;
    if (
      isGrounded &&
      !onStairs &&
      this.hopCooldown <= 0 &&
      movingForward &&
      speed >= this.config.minHopSpeed &&
      nearestLow <= this.config.hopProbeDist &&
      this.hopLandingClear(px, py, pz, fx, fz, speed, nearestLow, env)
    ) {
      if (ctrl) ctrl.jump = true;
      this.hopTimer = 0.56;
      this.hopCooldown = this.config.hopCooldownSec;
    }

    const targetHopW = this.hopTimer > 0 && !isGrounded ? Math.sin((this.hopTimer / 0.56) * Math.PI) : 0;
    this.hopWeight += (targetHopW - this.hopWeight) * Math.min(1, safeDt * 18);

    // 4. Wall / pillar hand-brace weight
    const approachingWall =
      nearestWall <= this.config.wallProbeDist &&
      (speed > 0.35 || (pushingIntoWall && nearestWall <= 0.65));
    const proximity = approachingWall
      ? THREE.MathUtils.clamp(1 - nearestWall / this.config.wallProbeDist, 0, 1)
      : 0;
    const speedBoost = THREE.MathUtils.clamp(speed / 2.2, 0.35, 1.0);
    const targetBrace = approachingWall ? THREE.MathUtils.clamp(proximity * 1.35 * speedBoost, 0, 1) : 0;
    this.wallBraceWeight += (targetBrace - this.wallBraceWeight) * Math.min(1, safeDt * (targetBrace > this.wallBraceWeight ? 16 : 9));

    // 5. Cushion forward input in the last stretch before a wall so the hands, not the face, take it
    if (ctrl && approachingWall && pushingIntoWall && nearestWall < this.config.cushionDist) {
      const k = THREE.MathUtils.clamp(nearestWall / this.config.cushionDist, this.config.cushionMinInput, 1);
      ctrl.moveX *= k;
      ctrl.moveY *= k;
      ctrl.sprint = false;
    }

    // Derive primary telemetry state
    if (this.hopWeight > 0.12) this.state = 'lowHop';
    else if (this.wallBraceWeight > 0.15) this.state = 'wallBrace';
    else if (this.stairWeight > 0.15) this.state = this.stairSlopeRad >= 0 ? 'stairsUp' : 'stairsDown';
    else this.state = 'none';
  }

  /**
   * Layer procedural reaction bone overlays onto the 18-bone `HumanoidRig` after `actor.update()`
   * (zero allocations; skipped automatically when `actor.ragdoll` is true).
   */
  applyBoneOverlays(
    bones: Readonly<Record<HumanoidBone, THREE.Object3D>>,
    actor: CharacterActor,
  ): void {
    if (actor.ragdoll) return;

    const addRot = (name: HumanoidBone, rx: number, ry: number, rz: number) => {
      const b = bones[name];
      if (!b) return;
      this.qDelta.setFromEuler(this.euler.set(rx, ry, rz, 'YXZ'));
      b.quaternion.multiply(this.qDelta);
    };

    // 1. Stair-climbing posture & high knee lift
    if (this.stairWeight > 0.02) {
      const w = this.stairWeight;
      const uphill = this.stairSlopeRad >= 0;
      const lean = uphill ? 0.18 * w : -0.11 * w;
      addRot('spine', lean * 0.6, 0, 0);
      addRot('chest', lean * 0.4, 0, 0);
      addRot('head', -lean * 0.65, 0, 0);

      // Sync high knee lift with gait phase so each stepping foot clears the riser
      const sinG = Math.sin(this.gaitPhase);
      const liftL = Math.max(0, sinG) * w;
      const liftR = Math.max(0, -sinG) * w;
      const hipScale = uphill ? -0.46 : -0.18;
      const kneeScale = uphill ? 0.62 : 0.32;
      addRot('thighL', hipScale * liftL, 0, 0);
      addRot('shinL', kneeScale * liftL, 0, 0);
      addRot('thighR', hipScale * liftR, 0, 0);
      addRot('shinR', kneeScale * liftR, 0, 0);
    }

    // 2. Wall / pillar hands-out impact brace
    if (this.wallBraceWeight > 0.02) {
      const w = this.wallBraceWeight;
      // Deeper elbow bend as distance closes (shock-absorbing catch)
      const closeFactor = Number.isFinite(this.wallDistance)
        ? THREE.MathUtils.clamp(1 - this.wallDistance / Math.max(0.2, this.config.wallProbeDist), 0, 1)
        : 0.5;
      // Slight torso recoil back away from wall
      addRot('spine', -0.10 * w, 0, 0);
      addRot('chest', -0.12 * w, 0, 0);
      addRot('head', 0.14 * w, 0, 0);
      // Raise both arms forward (-X swings hanging arms forward in rig.ts)
      const shPitch = -(1.18 + 0.18 * closeFactor) * w;
      addRot('upperArmL', shPitch, 0, 0.16 * w);
      addRot('upperArmR', shPitch, 0, -0.16 * w);
      // Bend elbows progressively as hands approach the wall
      const elBend = -(0.28 + 0.62 * closeFactor) * w;
      addRot('lowerArmL', elBend, 0, -0.12 * w);
      addRot('lowerArmR', elBend, 0, 0.12 * w);
      // Dorsiflex wrists so palms face flat toward the wall
      addRot('handL', -0.82 * w, 0, 0);
      addRot('handR', -0.82 * w, 0, 0);
    }

    // 3. Low-obstacle athletic hurdle / knee-tuck pose
    if (this.hopWeight > 0.02) {
      const w = this.hopWeight;
      addRot('spine', 0.16 * w, 0, 0);
      addRot('chest', 0.14 * w, 0, 0);
      addRot('upperArmL', -0.58 * w, 0, 0.28 * w);
      addRot('upperArmR', -0.58 * w, 0, -0.28 * w);
      addRot('lowerArmL', -0.45 * w, 0, 0);
      addRot('lowerArmR', -0.45 * w, 0, 0);
      // High tucked hurdle knees to clear the low barrier
      addRot('thighL', -0.92 * w, 0, 0.08 * w);
      addRot('shinL', 1.32 * w, 0, 0);
      addRot('thighR', -0.78 * w, 0, -0.08 * w);
      addRot('shinR', 1.15 * w, 0, 0);
    }

    bones.root.updateMatrixWorld(true);
  }

  /**
   * Walk the forward probe ray in {@link CHAIN_STEP} increments, letting the support height climb
   * step-by-step (each rise within `maxStepUp`). The result is the height a walker following the
   * ray would stand at, so a riser further up a staircase is recognised as reachable.
   */
  private buildChainProfile(
    px: number,
    py: number,
    pz: number,
    fx: number,
    fz: number,
    maxDist: number,
    env: EnvironmentReactionGeometry,
  ): void {
    const n = Math.ceil(maxDist / CHAIN_STEP) + 1;
    if (this.chainProfile.length < n) this.chainProfile = new Float32Array(n);
    let y = py;
    for (let k = 0; k < n; k++) {
      const d = k * CHAIN_STEP;
      // Only ever climb: dips between steps must not lower the reach for the next riser.
      y = Math.max(y, sampleWalkableHeight(px + fx * d, pz + fz * d, y, env, this.config.maxStepUp));
      this.chainProfile[k] = y;
    }
    this.chainCount = n;
  }

  /** Chained support height just in front of a face hit at ray distance `dist`. */
  private chainHeightBefore(dist: number): number {
    const k = Math.floor(Math.max(0, dist - 0.03) / CHAIN_STEP);
    return this.chainProfile[Math.min(k, this.chainCount - 1)];
  }

  /**
   * Predict where an automatic hop lands (the actor's jump: 6.2 m/s up, 17.5 m/s² gravity, so
   * ≈0.71 s airborne at the current speed, but at least past the obstacle's near face plus a
   * stride) and refuse the hop when a wall/pillar taller than `maxHopHeight` lies on the flight
   * path past the obstacle, or the landing is more than `maxHopDrop` below the feet.
   */
  private hopLandingClear(
    px: number,
    py: number,
    pz: number,
    fx: number,
    fz: number,
    speed: number,
    obstacleDist: number,
    env: EnvironmentReactionGeometry,
  ): boolean {
    const air = (2 * 6.2) / 17.5;
    const r = this.config.bodyRadius;
    const dist = Math.max(speed * air, obstacleDist + r + 0.6);
    // Sweep the flight path past the obstacle: anything taller than a hop (wall, pillar) blocks it.
    const wallTop = py + this.config.maxHopHeight;
    for (let d = obstacleDist + r; ; d = Math.min(dist, d + 0.2)) {
      const sx = px + fx * d;
      const sz = pz + fz * d;
      const boxes = env.boxes;
      if (boxes) {
        for (let i = 0; i < boxes.length; i++) {
          const b = boxes[i];
          if (b.cy + b.hy <= wallTop || b.cy - b.hy > py + 1.65) continue;
          if (pointInBoxXZ(sx, sz, b, r)) return false;
        }
      }
      const cyls = env.cylinders;
      if (cyls) {
        for (let i = 0; i < cyls.length; i++) {
          const c = cyls[i];
          if ((c.maxY ?? 100) <= wallTop || (c.minY ?? -100) > py + 1.65) continue;
          if (Math.hypot(sx - c.x, sz - c.z) < c.radius + r) return false;
        }
      }
      if (d >= dist) break;
    }
    const lx = px + fx * dist;
    const lz = pz + fz * dist;
    const land = sampleWalkableHeight(lx, lz, py, env, this.config.maxStepUp);
    return land >= py - this.config.maxHopDrop;
  }

  getTelemetry(): EnvironmentReactionTelemetry {
    return {
      state: this.state,
      wallBraceWeight: this.wallBraceWeight,
      wallDistance: this.wallDistance,
      stairSlopeRad: this.stairSlopeRad,
      stairWeight: this.stairWeight,
      hopWeight: this.hopWeight,
      hopObstacleHeight: this.hopObstacleHeight,
    };
  }
}
