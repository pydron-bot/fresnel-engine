/**
 * `src/core/storyState.ts` — Engine-generic story progression, cold-open sequencing, and
 * WASTED / BUSTED life-cycle state machines (pure logic, zero DOM/Three.js dependencies).
 */

export interface SpawnPose {
  readonly x: number;
  readonly z: number;
  readonly heading: number;
}

export interface LifeCycleSpawns {
  /** Post-opening load spawn (beside safe house). */
  readonly safeHouse: SpawnPose;
  /** BUSTED release spawn (police station steps). */
  readonly policeSteps: SpawnPose;
  /** WASTED respawn (hospital steps). */
  readonly hospitalSteps: SpawnPose;
}

export type LifePhase = 'alive' | 'wasted' | 'busted';

export interface LifeTransitionEvent {
  readonly kind: 'pullOutOfVehicle' | 'respawnHospital' | 'releasePoliceStation' | 'spawnSafeHouse';
  readonly pose: SpawnPose;
}

export const DEFAULT_WASTED_SECONDS = 3.0;
export const DEFAULT_BUSTED_SECONDS = 3.5;

/**
 * Pure life-cycle state machine for WASTED (3.0 s -> hospital), BUSTED (3.5 s + vehicle pull-out ->
 * police station steps), and post-opening load spawn (safe house).
 */
export class LifeCycleStateMachine {
  phase: LifePhase = 'alive';
  timer = 0;
  pulledFromVehicle = false;

  constructor(
    private readonly spawns: LifeCycleSpawns,
    private readonly wastedSeconds = DEFAULT_WASTED_SECONDS,
    private readonly bustedSeconds = DEFAULT_BUSTED_SECONDS,
  ) {}

  /** Post-opening load spawns at the safe house; fresh saves run the cold open first. */
  initialLoadSpawn(openingCompleted: boolean): LifeTransitionEvent | null {
    if (!openingCompleted) return null;
    this.phase = 'alive';
    this.timer = 0;
    this.pulledFromVehicle = false;
    return { kind: 'spawnSafeHouse', pose: this.spawns.safeHouse };
  }

  /** Trigger WASTED (3.0 s countdown). Ignored if already dead or in custody. */
  triggerWasted(): boolean {
    if (this.phase !== 'alive') return false;
    this.phase = 'wasted';
    this.timer = this.wastedSeconds;
    this.pulledFromVehicle = false;
    return true;
  }

  /**
   * Trigger BUSTED (3.5 s custody countdown). If `inVehicle` is true, immediately emits a
   * `pullOutOfVehicle` event so the game exits the player beside the driver's door.
   */
  triggerBusted(inVehicle: boolean, driverDoorPose?: SpawnPose): LifeTransitionEvent | null {
    if (this.phase !== 'alive') return null;
    this.phase = 'busted';
    this.timer = this.bustedSeconds;
    this.pulledFromVehicle = inVehicle;
    if (inVehicle) {
      return {
        kind: 'pullOutOfVehicle',
        pose: driverDoorPose ?? this.spawns.policeSteps,
      };
    }
    return null;
  }

  /** Advance timer by `dt` seconds. Emits the respawn/release event when the timer expires. */
  step(dt: number): LifeTransitionEvent | null {
    if (this.phase === 'alive' || dt <= 0) return null;
    this.timer -= dt;
    if (this.timer > 0) return null;
    const ended = this.phase;
    this.phase = 'alive';
    this.timer = 0;
    this.pulledFromVehicle = false;
    if (ended === 'busted') {
      return { kind: 'releasePoliceStation', pose: this.spawns.policeSteps };
    }
    return { kind: 'respawnHospital', pose: this.spawns.hospitalSteps };
  }

  reset(): void {
    this.phase = 'alive';
    this.timer = 0;
    this.pulledFromVehicle = false;
  }
}

// ---- Generic Cold-Open Sequence State Machine (1:1 timing constants)
export const COLD_OPEN_CHASE_WAIT = 2.0;
export const COLD_OPEN_CRASH_BY = 6.0;
export const COLD_OPEN_GIVE_UP = COLD_OPEN_CHASE_WAIT + COLD_OPEN_CRASH_BY + 2.0; // 10.0 s

export type ColdOpenPhase = 'idle' | 'waiting' | 'chasing' | 'crashed' | 'done';

export interface ColdOpenStepResult {
  readonly phase: ColdOpenPhase;
  readonly spawnFallbackCrash: boolean;
  readonly launchOpeningJob: boolean;
  readonly grantHeatStars: number;
  readonly markOpeningDone: boolean;
}

/**
 * Pure state machine for the cold open (bus pull-in -> 2 s chase wait -> crash by 6 s or
 * fallback at 10 s -> player enters getaway -> 2★ heat + `save.opening = true`).
 */
export class ColdOpenMachine {
  phase: ColdOpenPhase = 'idle';
  elapsed = 0;
  usedFallback = false;

  start(): void {
    this.phase = 'waiting';
    this.elapsed = 0;
    this.usedFallback = false;
  }

  /** Advance `dt` seconds. `chaseCrashed` signals the staged getaway has piled into the kerb. */
  step(dt: number, chaseCrashed = false, playerEnteredGetaway = false): ColdOpenStepResult {
    let spawnFallbackCrash = false;
    let launchOpeningJob = false;
    let grantHeatStars = 0;
    let markOpeningDone = false;

    if (this.phase === 'idle' || this.phase === 'done') {
      return { phase: this.phase, spawnFallbackCrash, launchOpeningJob, grantHeatStars, markOpeningDone };
    }

    this.elapsed += Math.max(0, dt);

    if (this.phase === 'waiting' && this.elapsed >= COLD_OPEN_CHASE_WAIT) {
      this.phase = 'chasing';
    }

    if (this.phase === 'chasing') {
      if (chaseCrashed) {
        this.phase = 'crashed';
        launchOpeningJob = true;
      } else if (this.elapsed >= COLD_OPEN_GIVE_UP) {
        this.phase = 'crashed';
        this.usedFallback = true;
        spawnFallbackCrash = true;
        launchOpeningJob = true;
      }
    }

    if (this.phase === 'crashed' && playerEnteredGetaway) {
      this.phase = 'done';
      grantHeatStars = 2;
      markOpeningDone = true;
    }

    return { phase: this.phase, spawnFallbackCrash, launchOpeningJob, grantHeatStars, markOpeningDone };
  }
}

// ---- Generic Multi-Arc Story Job Queue
export type StoryArc = 'main' | 'night';

export interface StoryJobDef {
  readonly id: string;
  readonly title: string;
  readonly arc?: StoryArc;
  readonly reward: number;
  readonly direct?: boolean;
  readonly opening?: boolean;
  readonly opensSideModes?: boolean;
  readonly stepCount: number;
}

export function storyArcOf(job: Pick<StoryJobDef, 'arc'>): StoryArc {
  return job.arc ?? 'main';
}

export function storyArcRings(arc: StoryArc, hour: number, sunrise = 6, sunset = 20): boolean {
  const h = ((hour % 24) + 24) % 24;
  return arc === 'night' ? h >= sunset || h < sunrise : h >= sunrise;
}

export function storyReplayJob<T extends StoryJobDef>(
  jobs: readonly T[],
  passed: readonly string[],
  replays: number,
): T | null {
  const pool = jobs.filter((m) => passed.includes(m.id));
  if (pool.length === 0) return null;
  const idx = ((Math.floor(replays) % pool.length) + pool.length) % pool.length;
  return pool[idx];
}

export function nextStoryJobInArc<T extends StoryJobDef>(
  jobs: readonly T[],
  arc: StoryArc,
  passed: readonly string[],
  replays: number,
  skipDirect = false,
): { job: T; replay: boolean } | null {
  const inArc = jobs.filter((m) => storyArcOf(m) === arc);
  const next = inArc.find((m) => !passed.includes(m.id) && !(skipDirect && m.direct));
  if (next) return next.direct ? null : { job: next, replay: false };
  const rep = storyReplayJob(
    inArc.filter((m) => !m.direct),
    passed,
    replays,
  );
  return rep ? { job: rep, replay: true } : null;
}
