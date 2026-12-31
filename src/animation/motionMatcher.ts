/**
 * Motion matching (`MotionDatabase`, `MotionMatcher`) beside `AnimGraph` / `AnimationStateMachine` (Job 264).
 *
 * Chooses the next pose + clip position by comparing:
 *   1. Desired future ground trajectory (+0.2 s, +0.4 s, +0.6 s local position + facing direction), and
 *   2. Current bone positions and velocities (local to the character root via FK over `AnimSkeleton`).
 *
 * Zero renderer dependencies and zero per-frame allocations inside `MotionMatcher.update()`.
 * Designed to consume Fresnel's own `AnimLibrary` clips (e.g. `buildHumanoidClips`, `clipOfPoses`)
 * or any permissively licensed motion clips added by a game.
 */
import { sampleMotion, type AnimLibrary, type AnimMotion } from './motion';
import { ANIM_STRIDE, quatApply, quatNlerp, type AnimPose, type AnimSkeleton } from './pose';

const S = ANIM_STRIDE;

export interface TrajectoryPoint {
  /** Local X offset (+X right or left, matching `AnimTravel`). */
  x: number;
  /** Local Z offset (+Z forward). */
  z: number;
  /** Unit facing X component in character-local space. */
  dirX: number;
  /** Unit facing Z component in character-local space. */
  dirZ: number;
}

export interface MotionDatabaseOptions {
  /** Clip names from `AnimLibrary` to index. Defaults to all motions in `library`. */
  motions?: readonly string[];
  /** Sampling cadence in frames per second (default: 30). */
  sampleRateHz?: number;
  /** Future trajectory probe offsets in seconds (default: `[0.2, 0.4, 0.6]`). */
  trajectoryHorizons?: readonly number[];
  /** Bone names included in pose+velocity matching (default: hips/feet/hands if present). */
  featureBones?: readonly string[];
  /** Cost weights (higher = stronger pull). */
  trajectoryPosWeight?: number;
  trajectoryDirWeight?: number;
  posePosWeight?: number;
  poseVelWeight?: number;
}

export interface MotionMatchQuery {
  readonly motionIndex: number;
  readonly share: number;
  readonly cost: number;
}

export interface MotionMatcherOptions {
  /** Seconds between database queries (default: `0.10`, i.e. 10 Hz). */
  searchIntervalSec?: number;
  /** Crossfade window when jumping to a new frame (default: `0.16`). */
  blendDurationSec?: number;
  /** Penalty discount factor (`0..1`) multiplying cost of the currently playing frame neighborhood to curb jitter. */
  continuationBias?: number;
  /** Minimum cursor distance (seconds) inside the same motion before triggering a jump blend. */
  minJumpSec?: number;
  /** Initial motion name (defaults to the first indexed motion). */
  initialMotion?: string;
}

export interface MotionMatcherStats {
  activeMotion: string;
  activeShare: number;
  lastCost: number;
  switchCount: number;
  searchCount: number;
  blending: boolean;
}

const DEFAULT_HORIZONS = [0.2, 0.4, 0.6] as const;
const DEFAULT_BONES = ['hips', 'footL', 'footR', 'handL', 'handR'] as const;

/**
 * Helper to synthesize a 3-point local future trajectory from desired local ground velocity
 * `(vx, vz)` and yaw turn rate `turnRate` (rad/s) for steering controllers.
 */
export function buildDesiredTrajectory(
  vx: number,
  vz: number,
  turnRate: number,
  out: TrajectoryPoint[],
  horizons: readonly number[] = DEFAULT_HORIZONS,
): TrajectoryPoint[] {
  const speed = Math.hypot(vx, vz);
  for (let i = 0; i < horizons.length; i++) {
    const t = horizons[i];
    const yaw = turnRate * t;
    const s = Math.sin(yaw);
    const c = Math.cos(yaw);
    // Integrate curved arc roughly along current heading direction (+yaw turns +X toward +Z consistent with MotionDatabase).
    const px = speed > 1e-4 ? (vx * t * c + vz * t * s * 0.5) : 0;
    const pz = speed > 1e-4 ? (vz * t * c - vx * t * s * 0.5) : 0;
    let dx = 0;
    let dz = 1;
    if (speed > 0.08) {
      const nvx = vx / speed;
      const nvz = vz / speed;
      dx = nvx * c + nvz * s;
      dz = nvz * c - nvx * s;
      const len = Math.hypot(dx, dz) || 1;
      dx /= len;
      dz /= len;
    } else if (Math.abs(turnRate) > 1e-3) {
      dx = s;
      dz = c;
    }
    const slot = out[i] ?? (out[i] = { x: 0, z: 0, dirX: 0, dirZ: 1 });
    slot.x = px;
    slot.z = pz;
    slot.dirX = dx;
    slot.dirZ = dz;
  }
  return out;
}

/** Forward kinematics into flat `outWorldPos` (3 floats per bone) + `outWorldQuat` (4 floats per bone). */
function computeBoneWorldPositions(
  skeleton: AnimSkeleton,
  pose: AnimPose,
  workQuat: Float64Array,
  workPos: Float64Array,
  tmpVec: Float64Array,
): void {
  const parents = skeleton.parents;
  const n = skeleton.size;
  for (let i = 0; i < n; i++) {
    const p = parents[i];
    const po = i * S;
    if (p < 0) {
      workPos[i * 3] = pose[po];
      workPos[i * 3 + 1] = pose[po + 1];
      workPos[i * 3 + 2] = pose[po + 2];
      workQuat[i * 4] = pose[po + 3];
      workQuat[i * 4 + 1] = pose[po + 4];
      workQuat[i * 4 + 2] = pose[po + 5];
      workQuat[i * 4 + 3] = pose[po + 6];
    } else {
      const pq = p * 4;
      const pp = p * 3;
      quatApply(tmpVec, 0, workQuat, pq, pose, po);
      workPos[i * 3] = workPos[pp] + tmpVec[0];
      workPos[i * 3 + 1] = workPos[pp + 1] + tmpVec[1];
      workPos[i * 3 + 2] = workPos[pp + 2] + tmpVec[2];

      const ax = workQuat[pq], ay = workQuat[pq + 1], az = workQuat[pq + 2], aw = workQuat[pq + 3];
      const bx = pose[po + 3], by = pose[po + 4], bz = pose[po + 5], bw = pose[po + 6];
      workQuat[i * 4] = ax * bw + aw * bx + ay * bz - az * by;
      workQuat[i * 4 + 1] = ay * bw + aw * by + az * bx - ax * bz;
      workQuat[i * 4 + 2] = az * bw + aw * bz + ax * by - ay * bx;
      workQuat[i * 4 + 3] = aw * bw - ax * bx - ay * by - az * bz;
    }
  }
}

/**
 * Shared pre-indexed feature table built once from an `AnimLibrary`.
 * Multiple `MotionMatcher` characters share one `MotionDatabase` with no per-character copy.
 */
export class MotionDatabase {
  readonly skeleton: AnimSkeleton;
  readonly motions: readonly AnimMotion[];
  readonly horizons: readonly number[];
  readonly featureBones: readonly number[];
  readonly featureDim: number;
  readonly frameCount: number;
  /** Row-major normalized feature vectors (`frameCount * featureDim`). */
  readonly features: Float32Array;
  /** Motion index per frame. */
  readonly frameMotion: Int16Array;
  /** Normalized clip share (`0..1`) per frame. */
  readonly frameShare: Float32Array;
  /** Per-feature mean and inverse weighted scale (`weight / std`). */
  readonly mean: Float32Array;
  readonly scale: Float32Array;
  readonly sampleRateHz: number;
  readonly buildMs: number;

  // Scratch FK buffers reused during build (never shared across concurrent calls).
  private readonly fkQuat: Float64Array;
  private readonly fkPos: Float64Array;
  private readonly fkVec: Float64Array;
  private readonly tmpPoseA: AnimPose;
  private readonly tmpPoseB: AnimPose;

  constructor(library: AnimLibrary, options: MotionDatabaseOptions = {}) {
    const t0 = performance.now();
    this.skeleton = library.skeleton;
    this.sampleRateHz = options.sampleRateHz ?? 30;
    this.horizons = options.trajectoryHorizons ?? DEFAULT_HORIZONS;

    const names = options.motions ?? library.names;
    if (names.length === 0) throw new RangeError('MotionDatabase requires at least one motion');
    this.motions = names.map((n) => library.get(n));

    const boneNames = options.featureBones ?? DEFAULT_BONES;
    const boneIdx: number[] = [];
    for (const b of boneNames) {
      const i = this.skeleton.indexOf(b);
      if (i >= 0) boneIdx.push(i);
    }
    if (boneIdx.length === 0) {
      boneIdx.push(0); // fallback to root bone for minimal custom skeletons
    }
    this.featureBones = boneIdx;

    // 4 floats per horizon (x, z, dirX, dirZ) + 6 floats per bone (pos XYZ, vel XYZ).
    this.featureDim = this.horizons.length * 4 + boneIdx.length * 6;

    this.fkQuat = new Float64Array(this.skeleton.size * 4);
    this.fkPos = new Float64Array(this.skeleton.size * 3);
    this.fkVec = new Float64Array(3);
    this.tmpPoseA = new Float64Array(this.skeleton.size * S);
    this.tmpPoseB = new Float64Array(this.skeleton.size * S);

    // Count frames across all indexed motions.
    const counts = this.motions.map((m) => Math.max(1, Math.floor(m.duration * this.sampleRateHz)));
    this.frameCount = counts.reduce((a, b) => a + b, 0);

    const raw = new Float32Array(this.frameCount * this.featureDim);
    this.frameMotion = new Int16Array(this.frameCount);
    this.frameShare = new Float32Array(this.frameCount);

    let cursor = 0;
    const dtVel = 1 / Math.max(10, this.sampleRateHz);
    const posNow = new Float64Array(boneIdx.length * 3);
    const prevPos = new Float64Array(boneIdx.length * 3);

    for (let mi = 0; mi < this.motions.length; mi++) {
      const m = this.motions[mi];
      const count = counts[mi];
      const invCount = 1 / count;
      const yawRate = inferTurnRate(m);

      for (let fi = 0; fi < count; fi++) {
        const share = fi * invCount;
        this.frameMotion[cursor] = mi;
        this.frameShare[cursor] = share;

        const row = cursor * this.featureDim;
        let off = 0;

        // 1. Future trajectory (in character-local space).
        for (let hi = 0; hi < this.horizons.length; hi++) {
          const dt = this.horizons[hi];
          const futureShare = m.loop
            ? (share + dt / m.duration) % 1
            : Math.min(1, share + dt / m.duration);
          const travelDt = m.loop ? dt : (futureShare - share) * m.duration;
          const speed = m.speed;
          const yaw = yawRate * travelDt;
          const s = Math.sin(yaw);
          const c = Math.cos(yaw);
          raw[row + off++] = speed * travelDt * s * 0.5;
          raw[row + off++] = speed * travelDt * c;
          raw[row + off++] = s;
          raw[row + off++] = c;
        }

        // 2. Bone positions and finite-difference velocities.
        const sharePrev = m.loop
          ? (share - dtVel / m.duration + 1) % 1
          : Math.max(0, share - dtVel / m.duration);
        const shareNext = m.loop
          ? (share + dtVel / m.duration) % 1
          : Math.min(1, share + dtVel / m.duration);
        const actualDt = Math.max(1e-4, m.loop ? 2 * dtVel : (shareNext - sharePrev) * m.duration);

        sampleMotion(this.skeleton, m, share, this.tmpPoseA);
        computeBoneWorldPositions(this.skeleton, this.tmpPoseA, this.fkQuat, this.fkPos, this.fkVec);
        for (let k = 0; k < boneIdx.length; k++) {
          const b = boneIdx[k] * 3;
          posNow[k * 3] = this.fkPos[b];
          posNow[k * 3 + 1] = this.fkPos[b + 1];
          posNow[k * 3 + 2] = this.fkPos[b + 2];
          raw[row + off++] = this.fkPos[b];
          raw[row + off++] = this.fkPos[b + 1];
          raw[row + off++] = this.fkPos[b + 2];
        }

        sampleMotion(this.skeleton, m, sharePrev, this.tmpPoseA);
        computeBoneWorldPositions(this.skeleton, this.tmpPoseA, this.fkQuat, this.fkPos, this.fkVec);
        for (let k = 0; k < boneIdx.length; k++) {
          const b = boneIdx[k] * 3;
          prevPos[k * 3] = this.fkPos[b];
          prevPos[k * 3 + 1] = this.fkPos[b + 1];
          prevPos[k * 3 + 2] = this.fkPos[b + 2];
        }

        sampleMotion(this.skeleton, m, shareNext, this.tmpPoseB);
        computeBoneWorldPositions(this.skeleton, this.tmpPoseB, this.fkQuat, this.fkPos, this.fkVec);
        const invDt = 1 / actualDt;
        for (let k = 0; k < boneIdx.length; k++) {
          const b = boneIdx[k] * 3;
          raw[row + off++] = (this.fkPos[b] - prevPos[k * 3]) * invDt;
          raw[row + off++] = (this.fkPos[b + 1] - prevPos[k * 3 + 1]) * invDt;
          raw[row + off++] = (this.fkPos[b + 2] - prevPos[k * 3 + 2]) * invDt;
        }

        cursor++;
      }
    }

    // Compute mean and standard deviation per feature dimension, then bake group-balanced weighted rows.
    // Dividing each feature group's weight by sqrt(groupDimCount) keeps steering intent from being
    // drowned out when many pose bones are tracked.
    this.mean = new Float32Array(this.featureDim);
    this.scale = new Float32Array(this.featureDim);
    const trajPosW = (options.trajectoryPosWeight ?? 3.0) / Math.sqrt(this.horizons.length * 2);
    const trajDirW = (options.trajectoryDirWeight ?? 1.5) / Math.sqrt(this.horizons.length * 2);
    const posePosW = (options.posePosWeight ?? 1.0) / Math.sqrt(boneIdx.length * 3);
    const poseVelW = (options.poseVelWeight ?? 0.8) / Math.sqrt(boneIdx.length * 3);

    for (let d = 0; d < this.featureDim; d++) {
      let sum = 0;
      for (let f = 0; f < this.frameCount; f++) sum += raw[f * this.featureDim + d];
      const mu = sum / this.frameCount;
      this.mean[d] = mu;

      let vSum = 0;
      for (let f = 0; f < this.frameCount; f++) {
        const diff = raw[f * this.featureDim + d] - mu;
        vSum += diff * diff;
      }
      const std = Math.max(0.05, Math.sqrt(vSum / this.frameCount));
      let weight = poseVelW;
      const trajEnd = this.horizons.length * 4;
      if (d < trajEnd) {
        weight = d % 4 < 2 ? trajPosW : trajDirW;
      } else if (d < trajEnd + boneIdx.length * 3) {
        weight = posePosW;
      }
      this.scale[d] = weight / std;
    }

    this.features = new Float32Array(raw.length);
    for (let f = 0; f < this.frameCount; f++) {
      const row = f * this.featureDim;
      for (let d = 0; d < this.featureDim; d++) {
        this.features[row + d] = (raw[row + d] - this.mean[d]) * this.scale[d];
      }
    }

    this.buildMs = performance.now() - t0;
  }

  /**
   * Compute a normalized query feature vector into `outQuery` (zero-alloc when `outQuery` is reused).
   */
  fillQuery(
    desiredTrajectory: readonly TrajectoryPoint[],
    currentBonePos: Float64Array,
    currentBoneVel: Float64Array,
    outQuery: Float32Array,
  ): void {
    const mean = this.mean;
    const scale = this.scale;
    let off = 0;
    for (let hi = 0; hi < this.horizons.length; hi++) {
      const p = desiredTrajectory[hi] ?? desiredTrajectory[desiredTrajectory.length - 1];
      outQuery[off] = (p.x - mean[off]) * scale[off]; off++;
      outQuery[off] = (p.z - mean[off]) * scale[off]; off++;
      outQuery[off] = (p.dirX - mean[off]) * scale[off]; off++;
      outQuery[off] = (p.dirZ - mean[off]) * scale[off]; off++;
    }
    const n = this.featureBones.length * 3;
    for (let k = 0; k < n; k++) {
      outQuery[off] = (currentBonePos[k] - mean[off]) * scale[off]; off++;
    }
    for (let k = 0; k < n; k++) {
      outQuery[off] = (currentBoneVel[k] - mean[off]) * scale[off]; off++;
    }
  }

  /**
   * Find the lowest-cost frame in the database for `query`.
   * Applies `continuationBias` (`< 1`) inside `±0.12 s` of `(curMotion, curShare)` to avoid chattering.
   */
  findBest(
    query: Float32Array,
    curMotion: number,
    curShare: number,
    continuationBias: number,
    out: MotionMatchQuery,
  ): MotionMatchQuery {
    const features = this.features;
    const dim = this.featureDim;
    const count = this.frameCount;
    const motions = this.frameMotion;
    const shares = this.frameShare;
    const curDur = this.motions[curMotion]?.duration ?? 1;
    const biasShare = 0.12 / Math.max(0.1, curDur);

    let bestCost = Infinity;
    let bestFrame = 0;

    for (let f = 0; f < count; f++) {
      const row = f * dim;
      let cost = 0;
      for (let d = 0; d < dim; d++) {
        const diff = features[row + d] - query[d];
        cost += diff * diff;
        if (cost >= bestCost + 0.02) break; // early reject (leaves slack for continuation discount)
      }
      if (cost < bestCost) {
        let adjusted = cost;
        if (motions[f] === curMotion) {
          let ds = Math.abs(shares[f] - curShare);
          if (this.motions[curMotion].loop) ds = Math.min(ds, 1 - ds);
          // Multiplicative bias plus a small floor discount prevents chatter among near-zero idle poses.
          if (ds < biasShare) adjusted = cost * continuationBias - 0.02;
        }
        if (adjusted < bestCost) {
          bestCost = adjusted;
          bestFrame = f;
        }
      }
    }

    (out as { motionIndex: number }).motionIndex = motions[bestFrame];
    (out as { share: number }).share = shares[bestFrame];
    (out as { cost: number }).cost = Math.max(0, bestCost);
    return out;
  }

  /** Memory occupied by indexed features + metadata arrays, in bytes. */
  get byteLength(): number {
    return (
      this.features.byteLength +
      this.frameMotion.byteLength +
      this.frameShare.byteLength +
      this.mean.byteLength +
      this.scale.byteLength
    );
  }
}

/** Optional heuristic: read turning rate from clip names like `TurnLeft` / `TurnRight` if path lacks yaw. */
function inferTurnRate(m: AnimMotion): number {
  if (m.path) {
    const last = (m.path.frames - 1) * 3;
    return (m.path.values[last + 2] - m.path.values[2]) / Math.max(0.1, m.duration);
  }
  const lower = m.name.toLowerCase();
  if (lower.includes('turnleft')) return -1.8;
  if (lower.includes('turnright')) return 1.8;
  return 0;
}

/**
 * Per-character runtime that selects poses from a shared `MotionDatabase` with zero per-frame allocations.
 */
export class MotionMatcher {
  readonly database: MotionDatabase;
  /** Output skeletal pose (parents first, `ANIM_STRIDE` floats per bone). */
  readonly pose: AnimPose;

  private readonly searchIntervalSec: number;
  private readonly blendDurationSec: number;
  private readonly continuationBias: number;
  private readonly minJumpSec: number;

  private curMotion = 0;
  private curShare = 0;
  private prevMotion = 0;
  private prevShare = 0;
  private blendElapsed = 1;
  private searchTimer = 0;
  private lastCost = 0;
  private switchCount = 0;
  private searchCount = 0;

  // Reusable per-instance scratch arrays (zero GC churn during update()).
  private readonly queryVec: Float32Array;
  private readonly bonePos: Float64Array;
  private readonly prevBonePos: Float64Array;
  private readonly boneVel: Float64Array;
  private readonly fkQuat: Float64Array;
  private readonly fkPos: Float64Array;
  private readonly fkVec: Float64Array;
  private readonly blendPoseA: AnimPose;
  private readonly blendPoseB: AnimPose;
  private readonly matchOut: MotionMatchQuery = { motionIndex: 0, share: 0, cost: 0 };

  constructor(database: MotionDatabase, options: MotionMatcherOptions = {}) {
    this.database = database;
    this.searchIntervalSec = options.searchIntervalSec ?? 0.10;
    this.blendDurationSec = options.blendDurationSec ?? 0.16;
    this.continuationBias = options.continuationBias ?? 0.85;
    this.minJumpSec = options.minJumpSec ?? 0.15;

    if (options.initialMotion !== undefined) {
      const idx = database.motions.findIndex((m) => m.name === options.initialMotion);
      if (idx < 0) throw new RangeError(`MotionDatabase does not contain '${options.initialMotion}'`);
      this.curMotion = idx;
      this.prevMotion = idx;
    }

    const skSize = database.skeleton.size;
    this.pose = new Float64Array(skSize * S);
    this.blendPoseA = new Float64Array(skSize * S);
    this.blendPoseB = new Float64Array(skSize * S);
    this.queryVec = new Float32Array(database.featureDim);
    const featLen = database.featureBones.length * 3;
    this.bonePos = new Float64Array(featLen);
    this.prevBonePos = new Float64Array(featLen);
    this.boneVel = new Float64Array(featLen);
    this.fkQuat = new Float64Array(skSize * 4);
    this.fkPos = new Float64Array(skSize * 3);
    this.fkVec = new Float64Array(3);

    sampleMotion(database.skeleton, database.motions[this.curMotion], 0, this.pose);
    this.extractFeaturesFromPose(this.pose, 0);
    this.prevBonePos.set(this.bonePos);
  }

  private extractFeaturesFromPose(pose: AnimPose, dt: number): void {
    computeBoneWorldPositions(this.database.skeleton, pose, this.fkQuat, this.fkPos, this.fkVec);
    const bones = this.database.featureBones;
    const invDt = dt > 1e-4 ? 1 / dt : 0;
    for (let k = 0; k < bones.length; k++) {
      const b = bones[k] * 3;
      const o = k * 3;
      const x = this.fkPos[b];
      const y = this.fkPos[b + 1];
      const z = this.fkPos[b + 2];
      this.boneVel[o] = (x - this.prevBonePos[o]) * invDt;
      this.boneVel[o + 1] = (y - this.prevBonePos[o + 1]) * invDt;
      this.boneVel[o + 2] = (z - this.prevBonePos[o + 2]) * invDt;
      this.prevBonePos[o] = x;
      this.prevBonePos[o + 1] = y;
      this.prevBonePos[o + 2] = z;
      this.bonePos[o] = x;
      this.bonePos[o + 1] = y;
      this.bonePos[o + 2] = z;
    }
  }

  /** Force a database query on the next `update()` (e.g. stand-to-move or sharp turn). */
  requestSearch(): void {
    this.searchTimer = 0;
  }

  /** Advance animation playback, optionally query the database, and write `this.pose`. */
  update(dt: number, desiredTrajectory: readonly TrajectoryPoint[]): void {
    const db = this.database;
    const mCur = db.motions[this.curMotion];
    const step = (dt * mCur.rate) / Math.max(1e-4, mCur.duration);
    this.curShare = mCur.loop ? (this.curShare + step) % 1 : Math.min(1, this.curShare + step);

    if (this.blendElapsed < this.blendDurationSec) {
      const mPrev = db.motions[this.prevMotion];
      const pStep = (dt * mPrev.rate) / Math.max(1e-4, mPrev.duration);
      this.prevShare = mPrev.loop ? (this.prevShare + pStep) % 1 : Math.min(1, this.prevShare + pStep);
      this.blendElapsed += dt;
    }

    // Periodically search for the best continuation pose + trajectory.
    this.searchTimer -= dt;
    if (this.searchTimer <= 0) {
      this.searchTimer = this.searchIntervalSec;
      db.fillQuery(desiredTrajectory, this.bonePos, this.boneVel, this.queryVec);
      db.findBest(this.queryVec, this.curMotion, this.curShare, this.continuationBias, this.matchOut);
      this.lastCost = this.matchOut.cost;
      this.searchCount++;

      const nextMotion = this.matchOut.motionIndex;
      const nextShare = this.matchOut.share;
      let shouldJump = nextMotion !== this.curMotion;
      if (!shouldJump) {
        let ds = Math.abs(nextShare - this.curShare);
        if (mCur.loop) ds = Math.min(ds, 1 - ds);
        shouldJump = ds * mCur.duration >= this.minJumpSec;
      }

      if (shouldJump) {
        this.prevMotion = this.curMotion;
        this.prevShare = this.curShare;
        this.curMotion = nextMotion;
        this.curShare = nextShare;
        this.blendElapsed = 0;
        this.switchCount++;
      }
    }

    // Sample current pose (and crossfade with previous pose while blending).
    const active = db.motions[this.curMotion];
    if (this.blendElapsed < this.blendDurationSec) {
      const t = Math.min(1, Math.max(0, this.blendElapsed / Math.max(1e-4, this.blendDurationSec)));
      const k = t * t * (3 - 2 * t);
      sampleMotion(db.skeleton, db.motions[this.prevMotion], this.prevShare, this.blendPoseA);
      sampleMotion(db.skeleton, active, this.curShare, this.blendPoseB);
      const pose = this.pose;
      const n = db.skeleton.size;
      for (let i = 0; i < n; i++) {
        const o = i * S;
        pose[o] = this.blendPoseA[o] + (this.blendPoseB[o] - this.blendPoseA[o]) * k;
        pose[o + 1] = this.blendPoseA[o + 1] + (this.blendPoseB[o + 1] - this.blendPoseA[o + 1]) * k;
        pose[o + 2] = this.blendPoseA[o + 2] + (this.blendPoseB[o + 2] - this.blendPoseA[o + 2]) * k;
        quatNlerp(pose, o + 3, this.blendPoseA, o + 3, this.blendPoseB, o + 3, k);
      }
    } else {
      sampleMotion(db.skeleton, active, this.curShare, this.pose);
    }

    this.extractFeaturesFromPose(this.pose, dt);
  }

  getStats(): MotionMatcherStats {
    return {
      activeMotion: this.database.motions[this.curMotion].name,
      activeShare: this.curShare,
      lastCost: this.lastCost,
      switchCount: this.switchCount,
      searchCount: this.searchCount,
      blending: this.blendElapsed < this.blendDurationSec,
    };
  }
}
