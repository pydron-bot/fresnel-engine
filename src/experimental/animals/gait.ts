/**
 * Procedural quadruped gait selection (Alexander Froude number) & zero-slide world-locked
 * ground foot placement with analytical limb IK (`src/experimental/animals/gait.ts`).
 * Pure TypeScript (zero Three.js / DOM imports) — deterministic & directly testable in Vitest!
 *
 * Feet lock to exact world `(x, groundY(x, z), z)` coordinates throughout stance so horizontal
 * slide is `<= 2 cm` (typically `0.000 m`) even across rolling uneven terrain.
 */
import { ANIMAL_BONE, ANIMAL_BONE_PARENTS, buildAnimalRestSkeleton, type AnimalRestSkeleton, type V3 } from './mesh';
import { functionalLegLength, type AnimalGait, type AnimalParams } from './params';

const GRAVITY = 9.81;

/** Alexander Froude number (`Fr = v² / (g * L_leg)`). */
export function animalFroude(speedMps: number, legLenM: number): number {
  return (speedMps * speedMps) / Math.max(0.1, GRAVITY * legLenM);
}

/** Choose natural quadruped gait purely from forward speed & functional leg length. */
export function selectAnimalGait(speedMps: number, p: AnimalParams): AnimalGait {
  if (Math.abs(speedMps) < 0.08) return 'stand';
  const fr = animalFroude(speedMps, functionalLegLength(p));
  if (fr < 0.50) return 'walk';
  if (fr < 2.20) return 'trot';
  return 'run';
}

interface GaitSpec {
  /** Phase offset per leg `[FL, FR, RL, RR]` in `[0..1)`. */
  readonly offsets: readonly [number, number, number, number];
  /** Fraction of cycle each foot stays planted on ground. */
  readonly duty: number;
  /** Cycle frequency relative to `sqrt(g / L) * speedFactor`. */
  readonly freqScale: number;
  /** Foot swing lift height as fraction of leg length. */
  readonly liftFrac: number;
  /** Body vertical bob amplitude as fraction of leg length. */
  readonly bobFrac: number;
  /** Dynamic spine flexion pitch amplitude (rad). */
  readonly spineFlexRad: number;
}

const GAIT_SPECS: Readonly<Record<AnimalGait, GaitSpec>> = {
  stand: { offsets: [0, 0, 0, 0], duty: 1.0, freqScale: 0, liftFrac: 0, bobFrac: 0, spineFlexRad: 0 },
  // 4-beat lateral sequence (RL -> FL -> RR -> FR)
  walk: { offsets: [0.25, 0.75, 0.00, 0.50], duty: 0.68, freqScale: 0.72, liftFrac: 0.14, bobFrac: 0.025, spineFlexRad: 0.025 },
  // 2-beat diagonal pairs (FL+RR vs FR+RL)
  trot: { offsets: [0.00, 0.50, 0.50, 0.00], duty: 0.48, freqScale: 1.02, liftFrac: 0.22, bobFrac: 0.068, spineFlexRad: 0.045 },
  // Asymmetric rotary gallop with dramatic spinal arch/extension & brief flight!
  run: { offsets: [0.52, 0.66, 0.00, 0.14], duty: 0.36, freqScale: 1.18, liftFrac: 0.30, bobFrac: 0.12, spineFlexRad: 0.20 },
};

export interface FootState {
  /** World-space position of the foot tip. */
  x: number;
  y: number;
  z: number;
  /** Exact world coordinate pinned during stance. */
  plantedX: number;
  plantedY: number;
  plantedZ: number;
  /** Swing origin & landing target. */
  swingStartX: number;
  swingStartY: number;
  swingStartZ: number;
  swingTargetX: number;
  swingTargetY: number;
  swingTargetZ: number;
  stance: boolean;
  /** Running maximum horizontal slide measured while in stance (m). */
  maxSlideM: number;
  prevLegPhase: number;
}

export interface AnimalPose {
  /** World-space positions & rotations of all 25 bones (column-major 4×4 skin delta matrices!). */
  readonly boneWorldPos: V3[];
  /** Skinning matrices `worldBone * invBind` (25 × 16 floats) ready for GPU `Skeleton.boneMatrices`. */
  readonly skinMatrices: Float32Array;
  readonly gait: AnimalGait;
  readonly froude: number;
  readonly cyclePhase: number;
  readonly bodyY: number;
  readonly pitchRad: number;
  readonly feet: readonly FootState[];
}

const vAdd = (a: V3, b: V3): V3 => ({ x: a.x + b.x, y: a.y + b.y, z: a.z + b.z });
const vSub = (a: V3, b: V3): V3 => ({ x: a.x - b.x, y: a.y - b.y, z: a.z - b.z });
const vScale = (a: V3, s: number): V3 => ({ x: a.x * s, y: a.y * s, z: a.z * s });
const vNorm = (a: V3): V3 => { const l = Math.hypot(a.x, a.y, a.z) || 1; return { x: a.x / l, y: a.y / l, z: a.z / l }; };
const vCross = (a: V3, b: V3): V3 => ({ x: a.y * b.z - a.z * b.y, y: a.z * b.x - a.x * b.z, z: a.x * b.y - a.y * b.x });

/** Rotate a local point around X (pitch) then Y (yaw). */
function rotXY(p: V3, pitch: number, yaw: number): V3 {
  const cp = Math.cos(pitch), sp = Math.sin(pitch);
  const y1 = p.y * cp - p.z * sp;
  const z1 = p.y * sp + p.z * cp;
  const cy = Math.cos(yaw), sy = Math.sin(yaw);
  return { x: p.x * cy + z1 * sy, y: y1, z: -p.x * sy + z1 * cy };
}

const REST_RIGHT_X: V3 = { x: 1, y: 0, z: 0 };

/** Build a rigid 3D frame matrix mapping rest segment `(p0 -> p1)` onto posed `(q0 -> q1)`. */
function writeSegmentSkin(out: Float32Array, bone: number, rest0: V3, rest1: V3, pose0: V3, pose1: V3, hintX: V3): void {
  const rAxis = vNorm(vSub(rest1, rest0));
  const pAxis = vNorm(vSub(pose1, pose0));
  // Rest segment ALWAYS lives in canonical `yaw = 0` space (`+X` right)!
  // Only `pZ` uses the posed `hintX` (rotated by `yaw` / `headYaw`).
  const rZ = vNorm(vCross(REST_RIGHT_X, rAxis));
  const rX = vCross(rAxis, rZ);
  const pZ = vNorm(vCross(hintX, pAxis));
  const pX = vCross(pAxis, pZ);

  // Rotation R = [pX pAxis pZ] * [rX rAxis rZ]^T
  const m = [
    pX.x * rX.x + pAxis.x * rAxis.x + pZ.x * rZ.x, pX.x * rX.y + pAxis.x * rAxis.y + pZ.x * rZ.y, pX.x * rX.z + pAxis.x * rAxis.z + pZ.x * rZ.z,
    pX.y * rX.x + pAxis.y * rAxis.x + pZ.y * rZ.x, pX.y * rX.y + pAxis.y * rAxis.y + pZ.y * rZ.y, pX.y * rX.z + pAxis.y * rAxis.z + pZ.y * rZ.z,
    pX.z * rX.x + pAxis.z * rAxis.x + pZ.z * rZ.x, pX.z * rX.y + pAxis.z * rAxis.y + pZ.z * rZ.y, pX.z * rX.z + pAxis.z * rAxis.z + pZ.z * rZ.z,
  ];
  const tx = pose0.x - (m[0] * rest0.x + m[1] * rest0.y + m[2] * rest0.z);
  const ty = pose0.y - (m[3] * rest0.x + m[4] * rest0.y + m[5] * rest0.z);
  const tz = pose0.z - (m[6] * rest0.x + m[7] * rest0.y + m[8] * rest0.z);

  const o = bone * 16;
  // Column-major 4×4 for Three.js `Skeleton.boneMatrices`.
  out[o] = m[0]; out[o + 1] = m[3]; out[o + 2] = m[6]; out[o + 3] = 0;
  out[o + 4] = m[1]; out[o + 5] = m[4]; out[o + 6] = m[7]; out[o + 7] = 0;
  out[o + 8] = m[2]; out[o + 9] = m[5]; out[o + 10] = m[8]; out[o + 11] = 0;
  out[o + 12] = tx; out[o + 13] = ty; out[o + 14] = tz; out[o + 15] = 1;
}

/** Analytical 2-bone limb IK bending `bendDir` (`-1` elbow back for front legs, `+1` stifle forward for hind). */
function solveTwoBone(socket: V3, target: V3, l1: number, l2: number, fwdAxis: V3, bendSign: 1 | -1): V3 {
  const delta = vSub(target, socket);
  const maxReach = (l1 + l2) * 0.992;
  const minReach = Math.abs(l1 - l2) + 0.015;
  const d = Math.max(minReach, Math.min(maxReach, Math.hypot(delta.x, delta.y, delta.z) || 0.01));
  const dir = vNorm(delta);
  const cosA = Math.max(-1, Math.min(1, (l1 * l1 + d * d - l2 * l2) / (2 * l1 * d)));
  const sinA = Math.sqrt(Math.max(0, 1 - cosA * cosA));
  // Orthogonal bend direction projected against `dir`
  const dotF = fwdAxis.x * dir.x + fwdAxis.y * dir.y + fwdAxis.z * dir.z;
  const ortho = vNorm({ x: fwdAxis.x - dir.x * dotF, y: fwdAxis.y - dir.y * dotF, z: fwdAxis.z - dir.z * dotF });
  return {
    x: socket.x + (dir.x * cosA + ortho.x * sinA * bendSign) * l1,
    y: socket.y + (dir.y * cosA + ortho.y * sinA * bendSign) * l1,
    z: socket.z + (dir.z * cosA + ortho.z * sinA * bendSign) * l1,
  };
}

export class AnimalWalker {
  params: AnimalParams;
  skeleton: AnimalRestSkeleton;
  x = 0;
  z = 0;
  yaw = 0;
  /** Optional head/neck turn in local animal frame (`+` yaw turns left, `+` pitch looks up). */
  headYaw = 0;
  headPitch = 0;
  phase = 0;
  private bodyY = 0;
  private pitchRad = 0;
  readonly feet: FootState[];
  readonly skinMatrices = new Float32Array(ANIMAL_BONE.COUNT * 16);
  readonly boneWorldPos: V3[] = Array.from({ length: ANIMAL_BONE.COUNT }, () => ({ x: 0, y: 0, z: 0 }));

  /** Aim neck & head smoothly toward a world point (clamped to realistic anatomical range). */
  lookAt(target: V3): void {
    const hb = this.boneWorldPos[ANIMAL_BONE.HEAD];
    const dx = target.x - hb.x;
    const dy = target.y - hb.y;
    const dz = target.z - hb.z;
    const horiz = Math.hypot(dx, dz) || 1e-4;
    const worldYaw = Math.atan2(dx, dz);
    let relYaw = worldYaw - this.yaw;
    while (relYaw > Math.PI) relYaw -= Math.PI * 2;
    while (relYaw < -Math.PI) relYaw += Math.PI * 2;
    const relPitch = Math.atan2(dy, horiz);
    this.headYaw = Math.max(-1.15, Math.min(1.15, relYaw));
    this.headPitch = Math.max(-0.55, Math.min(0.68, relPitch));
  }

  constructor(params: AnimalParams, readonly groundAt: (x: number, z: number) => number = () => 0) {
    this.params = params;
    this.skeleton = buildAnimalRestSkeleton(params);
    this.bodyY = groundAt(0, 0);
    this.feet = [ANIMAL_BONE.FL_FOOT, ANIMAL_BONE.FR_FOOT, ANIMAL_BONE.RL_FOOT, ANIMAL_BONE.RR_FOOT].map((b) => {
      const rp = this.skeleton.restPos[b];
      const gy = groundAt(rp.x, rp.z);
      return {
        x: rp.x, y: gy, z: rp.z,
        plantedX: rp.x, plantedY: gy, plantedZ: rp.z,
        swingStartX: rp.x, swingStartY: gy, swingStartZ: rp.z,
        swingTargetX: rp.x, swingTargetY: gy, swingTargetZ: rp.z,
        stance: true,
        maxSlideM: 0,
        prevLegPhase: 0,
      };
    });
    this.updatePose(0, 'stand', 0);
  }

  /** Update animal parameters live (e.g. morph slider `0 = deer` ↔ `1 = dog`) without breaking planted feet! */
  setParams(params: AnimalParams): void {
    this.params = params;
    this.skeleton = buildAnimalRestSkeleton(params);
  }

  resetSlideMetrics(): void {
    for (const f of this.feet) f.maxSlideM = 0;
  }

  /** Advance animal forward at `speedMps` along `yaw`, locking stance feet strictly to ground (`<= 2 cm` slide!). */
  step(dt: number, speedMps: number, forcedGait?: AnimalGait, groundOnly = false): AnimalPose {
    const p = this.params;
    const gait = forcedGait ?? selectAnimalGait(speedMps, p);
    const spec = GAIT_SPECS[gait];
    const legL = functionalLegLength(p);
    const froude = animalFroude(speedMps, legL);

    if (!groundOnly && speedMps > 0.001) {
      this.x += Math.sin(this.yaw) * speedMps * dt;
      this.z += Math.cos(this.yaw) * speedMps * dt;
    }

    const cycleHz = gait === 'stand' ? 0 : Math.max(0.55, (Math.sqrt(GRAVITY / legL) * 0.28 + speedMps / Math.max(0.45, legL * 2.1)) * spec.freqScale);
    this.phase = (this.phase + cycleHz * dt) % 1;
    const cycleDur = cycleHz > 1e-4 ? 1 / cycleHz : 1;

    // Terrain height & pitch beneath front & rear sockets.
    const fwdX = Math.sin(this.yaw), fwdZ = Math.cos(this.yaw);
    const sk = this.skeleton;
    const frontG = this.groundAt(this.x + fwdX * sk.frontSocketZ, this.z + fwdZ * sk.frontSocketZ);
    const rearG = this.groundAt(this.x + fwdX * sk.hindSocketZ, this.z + fwdZ * sk.hindSocketZ);
    const targetGroundY = (frontG + rearG) * 0.5;
    const targetPitch = Math.atan2(rearG - frontG, Math.max(0.25, p.trunkLength * 0.88));
    this.bodyY += (targetGroundY - this.bodyY) * Math.min(1, dt * 14 + 0.08);
    this.pitchRad += (targetPitch - this.pitchRad) * Math.min(1, dt * 12 + 0.08);

    // Update each of the 4 feet independently in WORLD coordinates.
    const restFeet = [ANIMAL_BONE.FL_FOOT, ANIMAL_BONE.FR_FOOT, ANIMAL_BONE.RL_FOOT, ANIMAL_BONE.RR_FOOT];
    const cy = Math.cos(this.yaw), sy = Math.sin(this.yaw);
    const toWorld = (lx: number, ly: number, lz: number): V3 => ({
      x: this.x + lx * cy + lz * sy,
      y: this.bodyY + ly,
      z: this.z - lx * sy + lz * cy,
    });

    for (let i = 0; i < 4; i++) {
      const f = this.feet[i];
      const rf = sk.restPos[restFeet[i]];
      const legPhase = (this.phase + spec.offsets[i]) % 1;

      if (gait === 'stand') {
        const ideal = toWorld(rf.x, 0, rf.z);
        const gy = this.groundAt(ideal.x, ideal.z);
        if (!f.stance) {
          f.plantedX = ideal.x; f.plantedY = gy; f.plantedZ = ideal.z;
          f.stance = true;
        }
        f.x = f.plantedX; f.y = f.plantedY; f.z = f.plantedZ;
        f.prevLegPhase = legPhase;
        continue;
      }

      const shouldBeStance = legPhase < spec.duty;
      if (shouldBeStance && !f.stance) {
        // Touch down -> LOCK exact world ground spot!
        const gy = this.groundAt(f.swingTargetX, f.swingTargetZ);
        f.plantedX = f.swingTargetX;
        f.plantedY = gy;
        f.plantedZ = f.swingTargetZ;
        f.x = f.plantedX;
        f.y = f.plantedY;
        f.z = f.plantedZ;
        f.stance = true;
      } else if (!shouldBeStance && f.stance) {
        // Lift off -> predict landing point half a stance ahead along motion (zero drift on slopes!).
        const stanceHalf = 0.5 * spec.duty * cycleDur * (groundOnly ? speedMps : speedMps);
        const leadZ = groundOnly ? Math.min(legL * 0.42, stanceHalf) : Math.min(legL * 0.52, stanceHalf);
        const ideal = toWorld(rf.x, 0, rf.z + leadZ);
        const gy = this.groundAt(ideal.x, ideal.z);
        f.swingStartX = f.x; f.swingStartY = f.y; f.swingStartZ = f.z;
        f.swingTargetX = ideal.x; f.swingTargetY = gy; f.swingTargetZ = ideal.z;
        f.stance = false;
      }

      if (f.stance) {
        // Keep foot STRICTLY pinned to world coordinate — ZERO horizontal slide!
        if (groundOnly) {
          // Treadmill preview mode: move planted foot backward strictly at belt speed.
          f.plantedX -= fwdX * speedMps * dt;
          f.plantedZ -= fwdZ * speedMps * dt;
          f.plantedY = this.groundAt(f.plantedX, f.plantedZ);
        } else {
          const slide = Math.hypot(f.x - f.plantedX, f.z - f.plantedZ);
          if (slide > f.maxSlideM) f.maxSlideM = slide;
        }
        f.x = f.plantedX;
        f.y = f.plantedY;
        f.z = f.plantedZ;
      } else {
        // Smooth cycloidal swing arc over uneven bumps!
        const swT = Math.max(0, Math.min(1, (legPhase - spec.duty) / Math.max(0.01, 1 - spec.duty)));
        const ease = swT * swT * (3 - 2 * swT);
        const tx = f.swingStartX + (f.swingTargetX - f.swingStartX) * ease;
        const tz = f.swingStartZ + (f.swingTargetZ - f.swingStartZ) * ease;
        const groundUnder = this.groundAt(tx, tz);
        const baseLinY = f.swingStartY + (f.swingTargetY - f.swingStartY) * ease;
        const lift = Math.sin(swT * Math.PI) * legL * spec.liftFrac;
        f.x = tx;
        f.z = tz;
        f.y = Math.max(baseLinY, groundUnder) + lift;
      }
      f.prevLegPhase = legPhase;
    }

    return this.updatePose(speedMps, gait, froude);
  }

  /** Jump directly to a specific cycle phase (`0, 0.25, 0.5, 0.75`) for deterministic side-view silhouette sheets! */
  poseAtPhase(phase01: number, gait: AnimalGait, speedMps: number): AnimalPose {
    const p = this.params;
    const spec = GAIT_SPECS[gait];
    const legL = functionalLegLength(p);
    this.phase = ((phase01 % 1) + 1) % 1;
    const cy = Math.cos(this.yaw), sy = Math.sin(this.yaw);
    const toWorld = (lx: number, lz: number): V3 => ({
      x: this.x + lx * cy + lz * sy,
      y: this.groundAt(this.x + lx * cy + lz * sy, this.z - lx * sy + lz * cy),
      z: this.z - lx * sy + lz * cy,
    });
    const restFeet = [ANIMAL_BONE.FL_FOOT, ANIMAL_BONE.FR_FOOT, ANIMAL_BONE.RL_FOOT, ANIMAL_BONE.RR_FOOT];
    const halfStride = gait === 'stand' ? 0 : gait === 'walk' ? legL * 0.25 : gait === 'trot' ? legL * 0.35 : legL * 0.44;
    for (let i = 0; i < 4; i++) {
      const f = this.feet[i];
      const rf = this.skeleton.restPos[restFeet[i]];
      const lp = (this.phase + spec.offsets[i]) % 1;
      if (gait === 'stand') {
        const w = toWorld(rf.x, rf.z);
        f.x = f.plantedX = w.x; f.y = f.plantedY = w.y; f.z = f.plantedZ = w.z;
        f.stance = true;
      } else if (lp < spec.duty) {
        const s = lp / Math.max(0.01, spec.duty); // 0 front touch -> 1 rear lift
        const zOff = halfStride * (1 - 2 * s);
        const w = toWorld(rf.x, rf.z + zOff);
        f.x = f.plantedX = w.x; f.y = f.plantedY = w.y; f.z = f.plantedZ = w.z;
        f.stance = true;
      } else {
        const s = (lp - spec.duty) / Math.max(0.01, 1 - spec.duty); // 0 rear lift -> 1 front touch
        const zOff = halfStride * (-1 + 2 * s);
        const w = toWorld(rf.x, rf.z + zOff);
        f.x = w.x; f.z = w.z;
        f.y = w.y + Math.sin(s * Math.PI) * legL * spec.liftFrac;
        f.stance = false;
      }
    }
    const froude = animalFroude(speedMps, legL);
    return this.updatePose(speedMps, gait, froude);
  }

  private updatePose(speedMps: number, gait: AnimalGait, froude: number): AnimalPose {
    const p = this.params;
    const sk = this.skeleton;
    const rp = sk.restPos;
    const spec = GAIT_SPECS[gait];
    const legL = functionalLegLength(p);
    void speedMps;

    // Dynamic vertical bob + gallop spine flexion & extension!
    const bobWave = gait === 'trot'
      ? Math.cos(this.phase * Math.PI * 4) * -0.5 + 0.5
      : gait === 'run'
        ? Math.sin(this.phase * Math.PI * 2 + 0.6) * 0.5 + 0.5
        : Math.cos(this.phase * Math.PI * 4) * 0.5 + 0.5;
    const bob = legL * spec.bobFrac * bobWave;
    const flex = Math.sin(this.phase * Math.PI * 2) * spec.spineFlexRad * p.spineFlex;
    // Slight fore-aft rock during gallop (front rises while hind pushes off, then dives forward).
    const bodyPitch = this.pitchRad + (gait === 'run' ? Math.cos(this.phase * Math.PI * 2) * 0.14 : 0);

    const placeBody = (local: V3, extraPitch = 0): V3 => {
      const rpPt = rotXY({ x: local.x, y: local.y - sk.pelvisY, z: local.z }, bodyPitch + extraPitch, this.yaw);
      return { x: this.x + rpPt.x, y: this.bodyY + sk.pelvisY + bob + rpPt.y, z: this.z + rpPt.z };
    };

    const wp = this.boneWorldPos;
    wp[ANIMAL_BONE.PELVIS] = placeBody(rp[ANIMAL_BONE.PELVIS], -flex * 0.55);
    wp[ANIMAL_BONE.SPINE1] = placeBody(rp[ANIMAL_BONE.SPINE1], flex * 0.25);
    wp[ANIMAL_BONE.SPINE2] = placeBody(rp[ANIMAL_BONE.SPINE2], flex * 0.65);

    // Neck follows thorax smoothly with optional head-turn look contribution; HEAD turns smoothly onto target!
    const nYaw = this.headYaw * 0.42;
    const nPitch = this.headPitch * 0.34;
    const neckAnchor = placeBody(rp[ANIMAL_BONE.NECK1], flex * 0.45);
    wp[ANIMAL_BONE.NECK1] = neckAnchor;
    const neck2Off = rotXY(vSub(rp[ANIMAL_BONE.NECK2], rp[ANIMAL_BONE.NECK1]), bodyPitch + flex * 0.20 - bodyPitch * 0.35 - nPitch * 0.65, this.yaw + nYaw * 0.65);
    wp[ANIMAL_BONE.NECK2] = vAdd(neckAnchor, neck2Off);
    const headOff = rotXY(vSub(rp[ANIMAL_BONE.HEAD], rp[ANIMAL_BONE.NECK2]), bodyPitch - bodyPitch * 0.85 - bob * 0.15 - nPitch, this.yaw + nYaw);
    wp[ANIMAL_BONE.HEAD] = vAdd(wp[ANIMAL_BONE.NECK2], headOff);

    // Tail swings lightly opposite stride cadence & arches dynamically on dog/deer run.
    const tWag = Math.sin(this.phase * Math.PI * 2) * 0.04;
    const tLift = gait === 'run' ? 0.04 : 0;
    wp[ANIMAL_BONE.TAIL1] = placeBody(rp[ANIMAL_BONE.TAIL1], -flex * 0.4);
    wp[ANIMAL_BONE.TAIL2] = vAdd(placeBody(rp[ANIMAL_BONE.TAIL2], -flex * 0.4 + tLift), rotXY({ x: tWag, y: tLift * 0.05, z: 0 }, 0, this.yaw));
    wp[ANIMAL_BONE.TAIL3] = vAdd(placeBody(rp[ANIMAL_BONE.TAIL3], -flex * 0.4 + tLift * 1.4), rotXY({ x: tWag * 2.1, y: tLift * 0.1, z: 0 }, 0, this.yaw));

    const fwdAxis = vNorm(rotXY({ x: 0, y: 0, z: 1 }, 0, this.yaw));
    const rightHint = vNorm(rotXY({ x: 1, y: 0, z: 0 }, 0, this.yaw));

    const solveLimb = (bUpper: number, footIdx: number, isHind: boolean, l1: number, l2: number, l3: number): void => {
      const f = this.feet[footIdx];
      const sock = placeBody(rp[bUpper], isHind ? -flex * 0.45 : flex * 0.55);
      wp[bUpper] = sock;
      const footTip = { x: f.x, y: f.y + p.footLength * 0.14, z: f.z };
      // Ankle/wrist sits cleanly above the ground pad (`pastern/cannon` angle).
      const ankleOff = isHind ? -p.hockBackOffset * 0.55 : -p.footLength * 0.12;
      const ankle = {
        x: footTip.x + fwdAxis.x * ankleOff,
        y: footTip.y + l3 * (isHind ? 0.90 : 0.88),
        z: footTip.z + fwdAxis.z * ankleOff,
      };
      // Front leg bends elbow BACK (`-1`); hind leg bends stifle FORWARD (`+1`) for true animal anatomy!
      const midJoint = solveTwoBone(sock, ankle, l1, l2, fwdAxis, isHind ? 1 : -1);
      wp[bUpper + 1] = midJoint;
      wp[bUpper + 2] = ankle;
      wp[bUpper + 3] = footTip;

      writeSegmentSkin(this.skinMatrices, bUpper, rp[bUpper], rp[bUpper + 1], sock, midJoint, rightHint);
      writeSegmentSkin(this.skinMatrices, bUpper + 1, rp[bUpper + 1], rp[bUpper + 2], midJoint, ankle, rightHint);
      writeSegmentSkin(this.skinMatrices, bUpper + 2, rp[bUpper + 2], rp[bUpper + 3], ankle, footTip, rightHint);
      // Foot pad stays flat on terrain under stance.
      const toeDir = vAdd(footTip, vScale(fwdAxis, p.footLength * 0.5));
      writeSegmentSkin(this.skinMatrices, bUpper + 3, rp[bUpper + 3], vAdd(rp[bUpper + 3], { x: 0, y: 0, z: p.footLength * 0.5 }), footTip, toeDir, rightHint);
    };

    solveLimb(ANIMAL_BONE.FL_UPPER, 0, false, sk.frontLen1, sk.frontLen2, sk.frontLen3);
    solveLimb(ANIMAL_BONE.FR_UPPER, 1, false, sk.frontLen1, sk.frontLen2, sk.frontLen3);
    solveLimb(ANIMAL_BONE.RL_UPPER, 2, true, sk.hindLen1, sk.hindLen2, sk.hindLen3);
    solveLimb(ANIMAL_BONE.RR_UPPER, 3, true, sk.hindLen1, sk.hindLen2, sk.hindLen3);

    // Trunk, neck, head, tail skin segments.
    writeSegmentSkin(this.skinMatrices, ANIMAL_BONE.PELVIS, rp[0], rp[1], wp[0], wp[1], rightHint);
    writeSegmentSkin(this.skinMatrices, ANIMAL_BONE.SPINE1, rp[1], rp[2], wp[1], wp[2], rightHint);
    writeSegmentSkin(this.skinMatrices, ANIMAL_BONE.SPINE2, rp[2], rp[3], wp[2], wp[3], rightHint);
    const neckHint = vNorm(rotXY({ x: 1, y: 0, z: 0 }, 0, this.yaw + nYaw * 0.65));
    const headHint = vNorm(rotXY({ x: 1, y: 0, z: 0 }, 0, this.yaw + this.headYaw));
    writeSegmentSkin(this.skinMatrices, ANIMAL_BONE.NECK1, rp[3], rp[4], wp[3], wp[4], neckHint);
    writeSegmentSkin(this.skinMatrices, ANIMAL_BONE.NECK2, rp[4], rp[5], wp[4], wp[5], neckHint);
    // Stabilized head stays calm & horizontal, adding optional lookAt yaw/pitch (`+` pitch looks UP)!
    const headFwdRest = { x: 0, y: -0.02, z: 0.16 };
    const headFwdWorld = rotXY(headFwdRest, -this.pitchRad * 0.15 - this.headPitch, this.yaw + this.headYaw);
    writeSegmentSkin(this.skinMatrices, ANIMAL_BONE.HEAD, rp[5], vAdd(rp[5], headFwdRest), wp[5], vAdd(wp[5], headFwdWorld), headHint);
    writeSegmentSkin(this.skinMatrices, ANIMAL_BONE.TAIL1, rp[6], rp[7], wp[6], wp[7], rightHint);
    writeSegmentSkin(this.skinMatrices, ANIMAL_BONE.TAIL2, rp[7], rp[8], wp[7], wp[8], rightHint);
    writeSegmentSkin(this.skinMatrices, ANIMAL_BONE.TAIL3, rp[8], vAdd(rp[8], vSub(rp[8], rp[7])), wp[8], vAdd(wp[8], vSub(wp[8], wp[7])), rightHint);

    void ANIMAL_BONE_PARENTS;
    return {
      boneWorldPos: wp,
      skinMatrices: this.skinMatrices,
      gait,
      froude,
      cyclePhase: this.phase,
      bodyY: this.bodyY,
      pitchRad: bodyPitch,
      feet: this.feet,
    };
  }
}
