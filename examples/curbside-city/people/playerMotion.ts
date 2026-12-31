/**
 * Player motion matching (`PlayerMotionSource`): wraps `PlayerBody`'s `Animator` as an `AnimSource` for the player only.
 *
 * Uses Fresnel's `MotionDatabase` + `MotionMatcher` over the player's existing `Idle`, `Walk`, `Run` clips (0 extra
 * downloads, ~90–250 frames @ 30 Hz shared via a `WeakMap` per `AnimLibrary`, zero per-frame allocations).
 *
 * Feeding `AnimCharacter` directly keeps foot locking, kerb IK, hip sink, trunk twist, eye gaze, and hand IK intact.
 * Upper-body weapon/action layers (`chest` and descendants) blend cleanly from `animator.pose` whenever active.
 * Entering/leaving cars, sitting, ragdoll/climbing (`led`), kneeling, jumping, swimming, rising, or backpedalling
 * smoothly hand control back to `animator.pose` over `0.12 s`.
 */
import type { Animator, AnimatorSave } from '../../../src/animation/animator';
import {
  buildDesiredTrajectory,
  MotionDatabase,
  MotionMatcher,
  type AnimLibrary,
  type AnimPose,
  type AnimSkeleton,
  type AnimSource,
  type AnimTravel,
  type MotionMatcherStats,
  type TrajectoryPoint,
} from '../../../src/animation/index';
import { AnimOffset, blendPose } from '../../../src/animation/pose';
import { PEOPLE_RUN_SPEED, PEOPLE_WALK_SPEED } from '../peopleSpec';

const LOCO_CLIPS = ['Idle', 'Walk', 'Run'] as const;
const STILL_SPEED = 0.25;
const SHARP_TURN_DOT = 0.2;
const HAND_BLEND_SEC = 0.22;
const SWITCH_BLEND_SEC = 0.16;
const START_BLEND_SEC = 0.14;
const UPPER_HOLD_SEC = 0.38;
const MAX_TURN_RATE = 6.0;
const MIN_STRIDE_RATE = 0.65;
const MAX_STRIDE_RATE = 1.45;
const SEARCH_INTERVAL_SEC = 0.10;
const IMMEDIATE_COOLDOWN_SEC = 0.18;

const DB_CACHE = new WeakMap<AnimLibrary, MotionDatabase>();

function getPlayerMotionDatabase(library: AnimLibrary): MotionDatabase {
  let db = DB_CACHE.get(library);
  if (!db) {
    db = new MotionDatabase(library, {
      motions: LOCO_CLIPS,
      sampleRateHz: 30,
      trajectoryHorizons: [0.2, 0.4, 0.6],
      trajectoryPosWeight: 3.2,
      trajectoryDirWeight: 1.6,
      posePosWeight: 0.9,
      poseVelWeight: 0.7,
    });
    DB_CACHE.set(library, db);
  }
  return db;
}

export function canMotionMatchLibrary(library: AnimLibrary): boolean {
  return LOCO_CLIPS.every((name) => library.has(name));
}

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

/** Collect `boneName` and all descendant bone indices in `skeleton`. */
function subtreeMask(skeleton: AnimSkeleton, rootName: string): Int16Array {
  const root = skeleton.indexOf(rootName);
  if (root < 0) return new Int16Array(0);
  const included = new Uint8Array(skeleton.size);
  included[root] = 1;
  const list: number[] = [root];
  for (let i = root + 1; i < skeleton.size; i++) {
    const p = skeleton.parents[i];
    if (p >= 0 && included[p]) {
      included[i] = 1;
      list.push(i);
    }
  }
  return Int16Array.from(list);
}

/**
 * `AnimSource` wrapper around `PlayerBody`'s `Animator` that drives ground locomotion via `MotionMatcher`.
 */
export class PlayerMotionSource implements AnimSource {
  readonly skeleton: AnimSkeleton;
  readonly pose: AnimPose;
  readonly travel: AnimTravel = { x: 0, z: 0, yaw: 0 };
  readonly database: MotionDatabase;
  readonly matcher: MotionMatcher;

  private readonly upperMask: Int16Array;
  private readonly offset: AnimOffset;
  private readonly target: AnimPose;
  private readonly before: AnimPose;
  private prevH = 0;
  private lastUseMatch = false;
  private lastSwitchCount = 0;
  private lastClip = 'Idle';
  private hasPose = false;
  private readonly trajectory: TrajectoryPoint[] = [
    { x: 0, z: 0, dirX: 0, dirZ: 1 },
    { x: 0, z: 0, dirX: 0, dirZ: 1 },
    { x: 0, z: 0, dirX: 0, dirZ: 1 },
  ];

  private eligible = false;
  private blendWeight = 0;
  private upperWeight = 0;
  private upperHold = 0;
  private smoothedVx = 0;
  private smoothedVz = 0;
  private smoothedTurn = 0;
  private desiredSpeed = 0;
  private rawSpeed = 0;
  private prevDirX = 0;
  private prevDirZ = 1;
  private hasPrevDir = false;
  private wasStill = true;
  private lastSearchSpeed = 0;
  private immediateCooldown = 0;
  private readonly hasTurnClips: boolean;

  /** Number of immediate searches triggered by stand→move or sharp turns. */
  immediateSearches = 0;
  /** True when the last `update()` actively mixed in `MotionMatcher` output. */
  active = false;

  constructor(
    private readonly animator: Animator,
    library: AnimLibrary,
  ) {
    this.skeleton = animator.skeleton;
    this.pose = this.skeleton.pose();
    this.database = getPlayerMotionDatabase(library);
    this.hasTurnClips = this.database.motions.some((m) => /turn/i.test(m.name));
    this.matcher = new MotionMatcher(this.database, {
      initialMotion: 'Idle',
      searchIntervalSec: SEARCH_INTERVAL_SEC,
      // Zero internal crossfade: `AnimOffset` inertializes every switch so rapid re-queries never snap mid-blend.
      blendDurationSec: 0,
      continuationBias: 0.85,
      minJumpSec: 0.14,
    });
    this.upperMask = subtreeMask(this.skeleton, 'chest');
    this.offset = new AnimOffset(this.skeleton.size);
    this.target = this.skeleton.pose();
    this.before = this.skeleton.pose();
    this.pose.set(this.animator.pose);
    this.before.set(this.animator.pose);
  }

  /**
   * Feed this frame's desired ground velocity in world space (`worldVx`, `worldVz`), yaw turn rate (`turnRate` rad/s),
   * instantaneous unfiltered speed (`rawSpeed` m/s), and whether motion matching owns the legs this frame.
   */
  setIntent(worldVx: number, worldVz: number, turnRate: number, rawSpeed: number, eligible: boolean): void {
    this.eligible = eligible;
    this.rawSpeed = rawSpeed;
    if (!eligible) {
      this.smoothedVx = 0;
      this.smoothedVz = 0;
      this.smoothedTurn = 0;
      this.desiredSpeed = 0;
      this.hasPrevDir = false;
      this.wasStill = true;
      return;
    }

    const speed = Math.hypot(worldVx, worldVz);
    const effectiveSpeed = Math.max(speed, rawSpeed);
    const isMoving = effectiveSpeed >= STILL_SPEED;
    const isStill = !isMoving;

    // Immediate stand→move trigger: eliminate wait for the next 10 Hz search slot.
    if (this.wasStill && isMoving) {
      this.smoothedVz = effectiveSpeed;
      this.smoothedVx = 0;
      this.lastSearchSpeed = effectiveSpeed;
      this.matcher.requestSearch();
      this.immediateCooldown = IMMEDIATE_COOLDOWN_SEC;
      this.immediateSearches++;
    } else {
      // On large speed shifts (`Δspeed >= 2.0 m/s`), query immediately once cooled down so `Walk` never drags at sprint speed or thrashes during stop-and-go.
      if (this.immediateCooldown <= 0 && Math.abs(effectiveSpeed - this.lastSearchSpeed) >= 2.0) {
        this.smoothedVz = effectiveSpeed;
        this.lastSearchSpeed = effectiveSpeed;
        this.matcher.requestSearch();
        this.immediateCooldown = IMMEDIATE_COOLDOWN_SEC;
        this.immediateSearches++;
      } else {
        this.smoothedVz += (effectiveSpeed - this.smoothedVz) * 0.45;
      }
      this.smoothedVx = 0;
    }

    // Immediate sharp-turn trigger (`dot < 0.2`) in WORLD space so pivots don't wait for the periodic query.
    if (effectiveSpeed >= STILL_SPEED && speed > 1e-4) {
      const dx = worldVx / speed;
      const dz = worldVz / speed;
      if (this.hasPrevDir && this.immediateCooldown <= 0) {
        const dot = dx * this.prevDirX + dz * this.prevDirZ;
        if (dot < SHARP_TURN_DOT) {
          this.matcher.requestSearch();
          this.immediateCooldown = IMMEDIATE_COOLDOWN_SEC;
          this.immediateSearches++;
        }
      }
      this.prevDirX = dx;
      this.prevDirZ = dz;
      this.hasPrevDir = true;
    } else {
      this.hasPrevDir = false;
    }

    // Only project curvature into the trajectory query if the database contains turning clips;
    // projecting ±6 rad/s against straight-ahead `Idle`/`Walk`/`Run` clips scores `Idle` above `Run`.
    const effectiveTurn = this.hasTurnClips ? clamp(turnRate, -MAX_TURN_RATE, MAX_TURN_RATE) : 0;
    this.smoothedTurn += (effectiveTurn - this.smoothedTurn) * 0.35;
    this.desiredSpeed = effectiveSpeed;
    this.wasStill = isStill;
  }

  /** Ease matching off smoothly over `HAND_BLEND_SEC` (car entry/exit, seat run-up, climbing). */
  softSuspend(): void {
    this.eligible = false;
    this.smoothedVx = 0;
    this.smoothedVz = 0;
    this.smoothedTurn = 0;
    this.desiredSpeed = 0;
    this.rawSpeed = 0;
    this.hasPrevDir = false;
    this.wasStill = true;
  }

  /** Immediately suspend matching (teleport / fresh placement) without carrying an offset across town. */
  suspend(): void {
    this.softSuspend();
    this.blendWeight = 0;
    this.lastUseMatch = false;
    this.offset.clear();
    this.hasPose = false;
  }

  update(dt: number): void {
    if (this.immediateCooldown > 0) this.immediateCooldown = Math.max(0, this.immediateCooldown - dt);
    this.animator.update(dt);
    this.travel.x = this.animator.travel.x;
    this.travel.z = this.animator.travel.z;
    this.travel.yaw = this.animator.travel.yaw;

    const useMatch = this.eligible && this.animator.state('body') === 'ground';
    this.blendWeight = useMatch ? 1 : 0;

    // Track whether `arms` or `act` layers are holding or fading out.
    // Whenever upper-body ownership toggles, trigger `AnimOffset` so `chest` subtree never jumps.
    const prevUpperWeight = this.upperWeight;
    const upperActive = this.animator.state('arms') !== 'none' || this.animator.state('act') !== 'none';
    if (upperActive) {
      this.upperHold = UPPER_HOLD_SEC;
      this.upperWeight = 1;
    } else if (this.upperHold > 0) {
      this.upperHold = Math.max(0, this.upperHold - dt);
      this.upperWeight = this.upperHold > 0 ? 1 : 0;
    } else {
      this.upperWeight = 0;
    }

    let jumped = this.upperWeight !== prevUpperWeight;
    let fadeSec = jumped ? 0.16 : SWITCH_BLEND_SEC;

    if (!useMatch) {
      this.active = false;
      this.target.set(this.animator.pose);
      if (this.lastUseMatch) {
        jumped = true;
        fadeSec = HAND_BLEND_SEC;
      }
    } else {
      this.active = true;
      const speed = this.desiredSpeed;
      // Slight push-off lookahead when starting from rest so the matcher picks a Walk/Run frame on frame 1.
      const queryVz = speed >= STILL_SPEED && this.smoothedVz < PEOPLE_WALK_SPEED * 0.65
        ? Math.max(this.smoothedVz, Math.max(speed, PEOPLE_WALK_SPEED * 0.8))
        : this.smoothedVz;
      const queryVx = this.smoothedVx;

      buildDesiredTrajectory(queryVx, queryVz, this.smoothedTurn, this.trajectory);

      // Scale matcher playback dt to ground speed so stride length matches speed without sliding.
      let matchDt = dt;
      if (dt > 0 && speed >= STILL_SPEED) {
        const clipName = this.matcher.getStats().activeMotion;
        const naturalSpeed = clipName === 'Walk' ? PEOPLE_WALK_SPEED : clipName === 'Run' ? PEOPLE_RUN_SPEED : 0;
        if (naturalSpeed > 0) {
          matchDt = dt * clamp(Math.max(speed, this.rawSpeed) / naturalSpeed, MIN_STRIDE_RATE, MAX_STRIDE_RATE);
        }
      }
      this.matcher.update(matchDt, this.trajectory);
      const st = this.matcher.getStats();
      if (!this.lastUseMatch) {
        jumped = true;
        fadeSec = HAND_BLEND_SEC;
      } else if (st.switchCount !== this.lastSwitchCount) {
        jumped = true;
        fadeSec = this.lastClip === 'Idle' && st.activeMotion !== 'Idle' ? START_BLEND_SEC : SWITCH_BLEND_SEC;
      }
      this.lastSwitchCount = st.switchCount;
      this.lastClip = st.activeMotion;

      this.target.set(this.matcher.pose);
      // Preserve upper-body weapon holding / shooting / punching / stagger layers on `chest` subtree.
      if (this.upperWeight > 1e-4 && this.upperMask.length > 0) {
        blendPose(this.target, this.animator.pose, this.upperWeight, this.upperMask);
      }
    }

    this.lastUseMatch = useMatch;

    if (jumped && this.hasPose && dt > 0) {
      // Wait: if `aim` was already driving `chest` from `animator.pose`, don't let `AnimOffset` carry arm velocity on a leg switch!
      this.offset.take(this.pose, this.before, this.prevH, this.target, this.target, 0, fadeSec);
      if (this.upperWeight === 1 && prevUpperWeight === 1 && this.upperMask.length > 0) {
        for (let m = 0; m < this.upperMask.length; m++) {
          const o = this.upperMask[m] * 12;
          this.offset.data.fill(0, o, o + 12);
        }
      }
    }
    this.offset.advance(dt);
    this.pose.set(this.target);
    this.offset.apply(this.pose);
    if (dt > 0 || !this.hasPose) {
      this.before.set(this.pose);
      this.prevH = dt;
      this.hasPose = true;
    }
  }

  timeLeft(): number {
    return this.animator.timeLeft();
  }

  travelLeft(out: AnimTravel): AnimTravel {
    return this.animator.travelLeft(out);
  }

  save(): AnimatorSave {
    return this.animator.save();
  }

  restore(from: AnimatorSave): void {
    this.animator.restore(from);
  }

  getStats(): MotionMatcherStats & { active: boolean; blendWeight: number; immediateSearches: number } {
    return {
      ...this.matcher.getStats(),
      active: this.active,
      blendWeight: this.blendWeight,
      immediateSearches: this.immediateSearches,
    };
  }
}
