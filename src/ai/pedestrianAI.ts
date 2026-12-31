/**
 * GTA V-Class Pedestrian AI Core (`src/ai/pedestrianAI.ts`):
 *
 * Clean-room, zero-DOM, allocation-conscious AI layer implementing items **P1–P11** of
 * `docs/archive/curbside/PEDESTRIAN_AI_TODO.md`, designed to compose cleanly with `SidewalkCrowdSim`,
 * `TrafficSystem`, `DmsSupervisor` (R6 `threat` + `headLook`), and `DmsBvhDriver`:
 *
 *  - **P1. `ShockEventBus`**: typed broadcast events (`gunshot`, `explosion`, `crash`, `siren`,
 *    `deadBody`, `fire`, `weaponDrawn`, `playerSprint`, `carAlarm`, `honk`, `bump`, `fight`,
 *    `weirdPerson`, `ragdoll`, `vehicleThreat`) with `heardRange` & `seenRange` via `SpatialHash2D`.
 *  - **P2. `checkSightCone()`**: single source of truth for front half-circle sight, short side
 *    awareness (`5 m`), and hearing; feeds both event perception and DMS `threat.seen`.
 *  - **P3. Per-person reaction delay**: seeded ripple queue so crowds react naturally in waves.
 *  - **P4. Data-driven `DecisionRule` table & `PedTaskChain` runner**: e.g. `stare -> leave`,
 *    `react -> flee -> phoneOut`, `comment -> moveAway`.
 *  - **P5. `BraveryProfile` types** (`calm`, `tough`, `weak`, `gang`, `worker`, `guard`) with
 *    fight/flee odds by held weapon (`none | fists | melee | firearm`), group courage, crash chase,
 *    and carjack refusal odds.
 *  - **P6. `AngerMeter` & Arguments**: provocation escalation (`mouthOff -> squareUp -> swing`),
 *    leaving-early `'wonArgument'` bark, and 15% `'callCops'` insult threat.
 *  - **P7. `AttentionScorer`**: weighted look-at selection (walk `1` .. hassled `100`) driving DMS
 *    `headLook` plus photo (`40%` flashy car ≤ 8 m) and crash-film (`25%`) rolls.
 *  - **P8. `ScenarioPointManager`**: scheduled spots (`smoke`, `lean`, `sit`, `sleep`, `phone`,
 *    `chat`) with hour windows, rain veto, and staggered weather transitions (`8` per `3 s`).
 *  - **P9. `CityEventDirector`**: ambient scene timers running at half speed when player stands still.
 *  - **P10. Despawn rules**: fleed pedestrians (`10 s` if `≥ 20 m`) and abandoned drivers (`50%` > `10 m`).
 *  - **P11. `DriverPersonality`**: skill/aggression `[0..10]` + favorite radio genres per archetype.
 *  - **Weapon unease & carjacking helpers (C2/C3)** + **DMS bridge helper (C4)**.
 */
import { SpatialHash2D } from './spatialHash';

// ============================================================================
// P1 & P3. ShockEventBus + Reaction Delay Queue
// ============================================================================

export type ShockEventKind =
  | 'gunshot'
  | 'explosion'
  | 'crash'
  | 'siren'
  | 'deadBody'
  | 'fire'
  | 'weaponDrawn'
  | 'playerSprint'
  | 'carAlarm'
  | 'honk'
  | 'bump'
  | 'fight'
  | 'weirdPerson'
  | 'ragdoll'
  | 'vehicleThreat';

export type WeaponCarryState = 'holstered' | 'slung' | 'held';
export type PlayerHeldWeapon = 'none' | 'fists' | 'melee' | 'firearm';

export interface ShockEventSpec {
  readonly heardRange: number;
  readonly seenRange: number;
  readonly delayMin: number;
  readonly delayMax: number;
  /** Additional distance delay in metres per second, for a readable ripple. Omit for immediate propagation. */
  readonly propagationSpeed?: number;
  /** Higher priority overrides lower-priority pending reactions. */
  readonly priority: number;
}

/** Clean-room starting ranges & ripple delays (m, s). Games may override any entry. */
export const DEFAULT_SHOCK_EVENT_SPECS: Readonly<Record<ShockEventKind, ShockEventSpec>> = {
  gunshot: { heardRange: 100, seenRange: 45, delayMin: 0.2, delayMax: 0.5, priority: 90 },
  explosion: { heardRange: 140, seenRange: 70, delayMin: 0.15, delayMax: 0.4, priority: 100 },
  crash: { heardRange: 45, seenRange: 35, delayMin: 0.15, delayMax: 0.45, priority: 70 },
  siren: { heardRange: 60, seenRange: 40, delayMin: 0.25, delayMax: 0.8, priority: 40 },
  deadBody: { heardRange: 0, seenRange: 14, delayMin: 0.2, delayMax: 0.6, priority: 60 },
  fire: { heardRange: 18, seenRange: 35, delayMin: 0.2, delayMax: 0.5, priority: 80 },
  weaponDrawn: { heardRange: 0, seenRange: 16, delayMin: 0.2, delayMax: 0.55, priority: 65 },
  playerSprint: { heardRange: 6, seenRange: 12, delayMin: 0.1, delayMax: 0.25, priority: 30 },
  carAlarm: { heardRange: 30, seenRange: 12, delayMin: 0.3, delayMax: 0.9, priority: 35 },
  honk: { heardRange: 22, seenRange: 12, delayMin: 0.12, delayMax: 0.35, priority: 25 },
  bump: { heardRange: 4, seenRange: 6, delayMin: 0.05, delayMax: 0.15, priority: 50 },
  fight: { heardRange: 20, seenRange: 28, delayMin: 0.2, delayMax: 0.55, priority: 68 },
  weirdPerson: { heardRange: 0, seenRange: 4, delayMin: 0.3, delayMax: 0.9, priority: 20 },
  ragdoll: { heardRange: 8, seenRange: 18, delayMin: 0.15, delayMax: 0.4, priority: 55 },
  vehicleThreat: { heardRange: 16, seenRange: 24, delayMin: 0.04, delayMax: 0.14, priority: 95 },
};

export interface ShockEvent {
  readonly id: number;
  readonly kind: ShockEventKind;
  readonly x: number;
  readonly z: number;
  readonly heardRange: number;
  readonly seenRange: number;
  readonly priority: number;
  readonly isPlayerSource: boolean;
  readonly sourceId: number;
  readonly timestamp: number;
  readonly weaponCarry?: WeaponCarryState;
}

export interface PedPerceptionTarget {
  readonly id: number;
  readonly x: number;
  readonly z: number;
  readonly yaw: number;
  readonly inVehicle?: boolean;
  readonly braveryId?: BraveryId;
  readonly nearbyAllies?: number;
}

export interface SightConeConfig {
  /** Maximum frontal sight distance (m). Default `60`. */
  readonly frontRange: number;
  /** Short side-awareness radius (m) for peripheral motion. Default `5`. */
  readonly sideRange: number;
  /** Minimum cosine of half-FOV for frontal sight (`0` = front 180° half-circle). Default `0`. */
  readonly cosHalfFov: number;
}

export const DEFAULT_SIGHT_CONE: SightConeConfig = {
  frontRange: 60,
  sideRange: 5,
  cosHalfFov: 0.25, // ~150° frontal vision; sideways peripheral only within sideRange (5 m)
};

export interface PerceptionResult {
  readonly perceived: boolean;
  readonly seen: boolean;
  readonly heard: boolean;
  readonly dist: number;
}

/**
 * **P2.** Single source of truth for pedestrian awareness & DMS `threat.seen`.
 * Uses yaw convention matching `src/ai/sidewalks.ts` (`forward = (sin yaw, cos yaw)`).
 */
export function checkSightCone(
  observerX: number,
  observerZ: number,
  observerYaw: number,
  targetX: number,
  targetZ: number,
  seenRange: number,
  heardRange = 0,
  cfg: SightConeConfig = DEFAULT_SIGHT_CONE,
): PerceptionResult {
  const dx = targetX - observerX;
  const dz = targetZ - observerZ;
  const distSq = dx * dx + dz * dz;
  const dist = Math.sqrt(distSq);
  const heard = heardRange > 0 && dist <= heardRange;

  let seen = false;
  const maxSeen = Math.min(seenRange, cfg.frontRange);
  if (maxSeen > 0 && dist <= maxSeen) {
    if (dist <= 1e-4) {
      seen = true;
    } else {
      const fx = Math.sin(observerYaw);
      const fz = Math.cos(observerYaw);
      const dot = (dx * fx + dz * fz) / dist;
      // Front half-circle at full range; sideways only within sideRange; nothing behind.
      if (dot >= cfg.cosHalfFov) seen = true;
      else if (dot >= -0.15 && dist <= cfg.sideRange) seen = true;
    }
  }
  return { perceived: seen || heard, seen, heard, dist };
}

export interface PendingShockReaction {
  readonly pedId: number;
  readonly event: ShockEvent;
  readonly seen: boolean;
  readonly heard: boolean;
  readonly dist: number;
  triggerAt: number;
}

/**
 * **P1 + P3.** Spatial-hash broadcast bus with per-person random ripple delays.
 */
export class ShockEventBus {
  readonly specs: Record<ShockEventKind, ShockEventSpec>;
  private readonly hash: SpatialHash2D<PedPerceptionTarget>;
  private readonly queryScratch: PedPerceptionTarget[] = [];
  private readonly pending: PendingShockReaction[] = [];
  private readonly readyScratch: PendingShockReaction[] = [];
  private nextEventId = 1;
  private rngState: number;
  time = 0;

  constructor(
    seed = 1337,
    specOverrides?: Partial<Record<ShockEventKind, Partial<ShockEventSpec>>>,
    cellSize = 24,
  ) {
    this.rngState = seed >>> 0 || 1;
    this.hash = new SpatialHash2D<PedPerceptionTarget>(cellSize);
    this.specs = { ...DEFAULT_SHOCK_EVENT_SPECS };
    if (specOverrides) {
      for (const [k, v] of Object.entries(specOverrides) as [ShockEventKind, Partial<ShockEventSpec>][]) {
        if (v) this.specs[k] = { ...this.specs[k], ...v };
      }
    }
  }

  private rand(): number {
    let x = this.rngState;
    x ^= x << 13;
    x ^= x >>> 17;
    x ^= x << 5;
    this.rngState = x >>> 0;
    return this.rngState / 4294967296;
  }

  get pendingCount(): number {
    return this.pending.length;
  }

  rebuildIndex(peds: readonly PedPerceptionTarget[], include?: (p: PedPerceptionTarget) => boolean): void {
    this.hash.rebuild(peds, include);
  }

  /**
   * Broadcast a shock event and enqueue delayed reactions for every pedestrian who sees or hears it.
   * Note: a slung weapon (`weaponCarry === 'slung'`) does NOT trigger `weaponDrawn` unease (C2).
   */
  emit(
    kind: ShockEventKind,
    x: number,
    z: number,
    opts?: {
      isPlayerSource?: boolean;
      sourceId?: number;
      heardRange?: number;
      seenRange?: number;
      weaponCarry?: WeaponCarryState;
    },
  ): number {
    if (kind === 'weaponDrawn' && opts?.weaponCarry && opts.weaponCarry !== 'held') return 0;
    const spec = this.specs[kind];
    const heardRange = opts?.heardRange ?? spec.heardRange;
    const seenRange = opts?.seenRange ?? spec.seenRange;
    const maxR = Math.max(heardRange, seenRange);
    if (maxR <= 0) return 0;

    const event: ShockEvent = {
      id: this.nextEventId++,
      kind,
      x,
      z,
      heardRange,
      seenRange,
      priority: spec.priority,
      isPlayerSource: !!opts?.isPlayerSource,
      sourceId: opts?.sourceId ?? -1,
      timestamp: this.time,
      weaponCarry: opts?.weaponCarry,
    };

    const near = this.hash.queryInto(x, z, maxR, this.queryScratch);
    let queued = 0;
    for (let i = 0; i < near.length; i++) {
      const p = near[i];
      if (p.id === event.sourceId) continue;
      const per = checkSightCone(p.x, p.z, p.yaw, x, z, seenRange, heardRange);
      if (!per.perceived) continue;

      // Replace existing lower-priority pending reaction for this ped
      let skip = false;
      for (let j = this.pending.length - 1; j >= 0; j--) {
        const cur = this.pending[j];
        if (cur.pedId !== p.id) continue;
        if (cur.event.priority > event.priority) {
          skip = true;
          break;
        }
        this.pending.splice(j, 1);
      }
      if (skip) continue;

      const delay = spec.delayMin + this.rand() * Math.max(0, spec.delayMax - spec.delayMin);
      this.pending.push({
        pedId: p.id,
        event,
        seen: per.seen,
        heard: per.heard,
        dist: per.dist,
        triggerAt: this.time + delay + (spec.propagationSpeed && spec.propagationSpeed > 0 ? per.dist / spec.propagationSpeed : 0),
      });
      queued++;
    }
    return queued;
  }

  /** Advance clock and return every reaction whose ripple delay has elapsed. */
  tick(dt: number): PendingShockReaction[] {
    this.time += Math.max(0, dt);
    const out = this.readyScratch;
    out.length = 0;
    for (let i = this.pending.length - 1; i >= 0; i--) {
      if (this.pending[i].triggerAt <= this.time) {
        out.push(this.pending[i]);
        this.pending.splice(i, 1);
      }
    }
    return out;
  }

  clear(): void {
    this.pending.length = 0;
  }
}

// ============================================================================
// P5. Bravery Profiles (Fight / Flee Odds & Carjack Refusal)
// ============================================================================

export type BraveryId = 'calm' | 'tough' | 'weak' | 'gang' | 'worker' | 'guard';

export interface BraveryProfile {
  readonly id: BraveryId;
  /** Probability [0..1] of fighting back per weapon the player holds. */
  readonly fightOdds: Readonly<Record<PlayerHeldWeapon, number>>;
  /** Extra fight odds added when ≥ 2 allies are nearby. */
  readonly groupCourageBonus: number;
  /** Whether they chase after a hit-and-run crash. */
  readonly chaseAfterCrash: boolean;
  /** Probability [0..1] of refusing a carjacking when unarmed. */
  readonly refuseCarjackOdds: number;
  /** Probability [0..1] of shooting back when armed and carjacked. */
  readonly armedCarjackShootOdds: number;
}

export const DEFAULT_BRAVERY_PROFILES: Readonly<Record<BraveryId, BraveryProfile>> = {
  calm: {
    id: 'calm',
    fightOdds: { none: 0.08, fists: 0.15, melee: 0.02, firearm: 0 },
    groupCourageBonus: 0.12,
    chaseAfterCrash: false,
    refuseCarjackOdds: 0.05,
    armedCarjackShootOdds: 0.15,
  },
  tough: {
    id: 'tough',
    fightOdds: { none: 0.35, fists: 0.55, melee: 0.18, firearm: 0.04 },
    groupCourageBonus: 0.2,
    chaseAfterCrash: true,
    refuseCarjackOdds: 0.35,
    armedCarjackShootOdds: 0.4,
  },
  weak: {
    id: 'weak',
    fightOdds: { none: 0, fists: 0, melee: 0, firearm: 0 },
    groupCourageBonus: 0,
    chaseAfterCrash: false,
    refuseCarjackOdds: 0,
    armedCarjackShootOdds: 0,
  },
  gang: {
    id: 'gang',
    fightOdds: { none: 0.85, fists: 0.92, melee: 0.8, firearm: 0.68 },
    groupCourageBonus: 0.25,
    chaseAfterCrash: true,
    refuseCarjackOdds: 0.85,
    armedCarjackShootOdds: 0.85,
  },
  worker: {
    id: 'worker',
    fightOdds: { none: 0.45, fists: 0.72, melee: 0.15, firearm: 0 },
    groupCourageBonus: 0.18,
    chaseAfterCrash: true,
    refuseCarjackOdds: 0.3,
    armedCarjackShootOdds: 0.2,
  },
  guard: {
    id: 'guard',
    fightOdds: { none: 0.9, fists: 0.95, melee: 0.9, firearm: 0.85 },
    groupCourageBonus: 0.1,
    chaseAfterCrash: true,
    refuseCarjackOdds: 0.9,
    armedCarjackShootOdds: 0.9,
  },
};

export type BraveryMix = Readonly<Partial<Record<BraveryId, number>>>;

export function rollBraveryFromMix(mix: BraveryMix, rand: () => number): BraveryId {
  let total = 0;
  for (const w of Object.values(mix)) if (w && w > 0) total += w;
  if (total <= 0) return 'calm';
  let r = rand() * total;
  for (const [id, w] of Object.entries(mix) as [BraveryId, number][]) {
    if (!w || w <= 0) continue;
    r -= w;
    if (r <= 0) return id;
  }
  return 'calm';
}

export function decideFightOrFlee(
  bravery: BraveryProfile,
  playerWeapon: PlayerHeldWeapon,
  nearbyAllies: number,
  rand: () => number,
): 'fight' | 'flee' {
  let odds = bravery.fightOdds[playerWeapon];
  if (odds > 0 && nearbyAllies >= 2) odds = Math.min(1, odds + bravery.groupCourageBonus);
  return rand() < odds ? 'fight' : 'flee';
}

/** **C3.** Decide how an occupied car's driver reacts to a carjacking attempt. */
export type CarjackReaction = 'comply' | 'refuse' | 'shootBack';

export function resolveCarjackReaction(
  bravery: BraveryProfile,
  isArmed: boolean,
  playerWeapon: PlayerHeldWeapon,
  rand: () => number,
): CarjackReaction {
  if (isArmed && rand() < bravery.armedCarjackShootOdds) return 'shootBack';
  const refuse = playerWeapon === 'firearm' ? bravery.refuseCarjackOdds * 0.4 : bravery.refuseCarjackOdds;
  return rand() < refuse ? 'refuse' : 'comply';
}

// ============================================================================
// P4. Decision Rules as Data & Task Chain Runner
// ============================================================================

export type PedTaskKind =
  | 'ignore'
  | 'stare'
  | 'comment'
  | 'cower'
  | 'hurryOff'
  | 'flee'
  | 'fight'
  | 'shoot'
  | 'phoneOut'
  | 'filmPhone'
  | 'callCops'
  | 'checkBody'
  | 'moveAway'
  | 'chase';

export interface PedTaskStep {
  readonly kind: PedTaskKind;
  readonly duration: number;
}

export interface DecisionRule {
  readonly maxDist: number;
  readonly inVehicle?: boolean;
  readonly playerSourceOnly?: boolean;
  readonly bravery?: readonly BraveryId[];
  /** Probability [0..1] this rule fires when matched (default `1`). */
  readonly chance?: number;
  readonly chain: readonly PedTaskStep[];
}

export type DecisionRuleTable = Readonly<Partial<Record<ShockEventKind, readonly DecisionRule[]>>>;

/** Clean-room default ruleset inspired by natural street crowds. */
export const DEFAULT_DECISION_RULES: DecisionRuleTable = {
  gunshot: [
    { maxDist: 16, bravery: ['gang', 'guard'], chain: [{ kind: 'shoot', duration: 6.0 }] },
    { maxDist: 12, chain: [{ kind: 'cower', duration: 1.8 }, { kind: 'flee', duration: 8.0 }, { kind: 'callCops', duration: 4.0 }] },
    { maxDist: 100, chain: [{ kind: 'flee', duration: 9.0 }, { kind: 'phoneOut', duration: 4.0 }] },
  ],
  explosion: [
    { maxDist: 18, chain: [{ kind: 'cower', duration: 1.5 }, { kind: 'flee', duration: 10.0 }] },
    { maxDist: 140, chain: [{ kind: 'flee', duration: 9.0 }, { kind: 'callCops', duration: 4.0 }] },
  ],
  crash: [
    { maxDist: 7, bravery: ['tough', 'gang', 'worker'], playerSourceOnly: true, chain: [{ kind: 'chase', duration: 6.0 }] },
    { maxDist: 7, chain: [{ kind: 'flee', duration: 7.0 }] },
    { maxDist: 22, chance: 0.25, chain: [{ kind: 'stare', duration: 2.5 }, { kind: 'filmPhone', duration: 5.0 }, { kind: 'hurryOff', duration: 5.0 }] },
    { maxDist: 45, chain: [{ kind: 'hurryOff', duration: 6.0 }] },
  ],
  deadBody: [
    { maxDist: 14, bravery: ['guard'], chain: [{ kind: 'checkBody', duration: 6.0 }, { kind: 'callCops', duration: 4.0 }] },
    { maxDist: 14, chain: [{ kind: 'stare', duration: 2.2 }, { kind: 'hurryOff', duration: 6.0 }] },
  ],
  fire: [
    { maxDist: 12, chain: [{ kind: 'flee', duration: 8.0 }] },
    { maxDist: 35, chain: [{ kind: 'moveAway', duration: 6.0 }, { kind: 'callCops', duration: 4.0 }] },
  ],
  weaponDrawn: [
    { maxDist: 16, bravery: ['gang', 'guard'], chain: [{ kind: 'shoot', duration: 6.0 }] },
    { maxDist: 16, chain: [{ kind: 'moveAway', duration: 5.0 }, { kind: 'callCops', duration: 4.0 }] },
  ],
  vehicleThreat: [
    { maxDist: 24, chain: [{ kind: 'flee', duration: 3.5 }] },
  ],
  ragdoll: [
    { maxDist: 18, chance: 0.35, chain: [{ kind: 'stare', duration: 1.8 }, { kind: 'comment', duration: 1.5 }] },
    { maxDist: 18, chain: [{ kind: 'stare', duration: 1.2 }, { kind: 'moveAway', duration: 3.0 }] },
  ],
  fight: [
    { maxDist: 20, bravery: ['gang', 'guard'], chain: [{ kind: 'fight', duration: 6.0 }] },
    { maxDist: 20, chance: 0.3, chain: [{ kind: 'stare', duration: 2.0 }, { kind: 'filmPhone', duration: 4.5 }] },
    { maxDist: 28, chain: [{ kind: 'moveAway', duration: 5.0 }] },
  ],
  weirdPerson: [
    { maxDist: 4, chain: [{ kind: 'stare', duration: 2.0 }, { kind: 'comment', duration: 1.6 }] },
  ],
  carAlarm: [
    { maxDist: 18, chain: [{ kind: 'stare', duration: 1.5 }, { kind: 'moveAway', duration: 4.0 }] },
  ],
  honk: [
    { maxDist: 14, bravery: ['tough', 'gang', 'worker'], chain: [{ kind: 'comment', duration: 1.8 }] },
  ],
  bump: [
    { maxDist: 6, bravery: ['tough', 'gang', 'worker'], chain: [{ kind: 'comment', duration: 1.8 }] },
    { maxDist: 6, chain: [{ kind: 'moveAway', duration: 2.0 }] },
  ],
  playerSprint: [
    { maxDist: 8, chain: [{ kind: 'moveAway', duration: 2.0 }] },
  ],
  siren: [
    { maxDist: 30, chain: [{ kind: 'moveAway', duration: 3.0 }] },
  ],
};

export function evaluateDecisionRules(
  reaction: PendingShockReaction,
  braveryId: BraveryId = 'calm',
  inVehicle = false,
  table: DecisionRuleTable = DEFAULT_DECISION_RULES,
  rand: () => number = Math.random,
): readonly PedTaskStep[] {
  const rules = table[reaction.event.kind];
  if (!rules) return [{ kind: 'ignore', duration: 0 }];
  for (let i = 0; i < rules.length; i++) {
    const r = rules[i];
    if (reaction.dist > r.maxDist) continue;
    if (r.inVehicle !== undefined && r.inVehicle !== inVehicle) continue;
    if (r.playerSourceOnly && !reaction.event.isPlayerSource) continue;
    if (r.bravery && !r.bravery.includes(braveryId)) continue;
    if (r.chance !== undefined && rand() >= r.chance) continue;
    return r.chain;
  }
  return [{ kind: 'ignore', duration: 0 }];
}

/** Allocation-free sequential task-chain runner (e.g. `stare -> filmPhone -> hurryOff`). */
export class PedTaskChainRunner {
  private chain: readonly PedTaskStep[] = [];
  private index = 0;
  private remaining = 0;

  get activeTask(): PedTaskKind | null {
    return this.index < this.chain.length ? this.chain[this.index].kind : null;
  }

  get idle(): boolean {
    return this.index >= this.chain.length;
  }

  start(chain: readonly PedTaskStep[]): void {
    this.chain = chain;
    this.index = 0;
    this.remaining = chain.length > 0 ? chain[0].duration : 0;
  }

  clear(): void {
    this.chain = [];
    this.index = 0;
    this.remaining = 0;
  }

  /** Advance timers; returns the current active task (or `null` when chain finishes). */
  tick(dt: number): PedTaskKind | null {
    if (this.index >= this.chain.length) return null;
    this.remaining -= Math.max(0, dt);
    while (this.remaining <= 0 && this.index < this.chain.length) {
      this.index++;
      if (this.index < this.chain.length) {
        this.remaining += this.chain[this.index].duration;
      }
    }
    return this.activeTask;
  }
}

// ============================================================================
// P6. Anger Meter & Arguments
// ============================================================================

export type ProvocationKind = 'inFace' | 'following' | 'bump' | 'honk' | 'insult';
export type ArgumentState = 'calm' | 'mouthOff' | 'squareUp' | 'swing' | 'wonArgument';

export interface PedBarkEvent {
  readonly kind: 'mouthOff' | 'squareUp' | 'swing' | 'wonArgument' | 'callCops' | 'weirdComment' | 'photo';
  readonly pedId: number;
}

export class AngerMeter {
  level = 0;
  state: ArgumentState = 'calm';
  private coolTimer = 0;
  private faceTimer = 0;
  private followTimer = 0;

  reset(): void {
    this.level = 0;
    this.state = 'calm';
    this.coolTimer = 0;
    this.faceTimer = 0;
    this.followTimer = 0;
  }

  /** Add a discrete provocation (`+0.25` typical) and return any bark event triggered. */
  provoke(
    pedId: number,
    kind: ProvocationKind,
    bravery: BraveryProfile,
    rand: () => number = Math.random,
  ): PedBarkEvent | null {
    this.coolTimer = 4.0;
    // Weak / ultra-calm civilians rarely escalate beyond muttering
    if (bravery.id === 'weak') {
      this.level = Math.min(0.25, this.level + 0.15);
      this.state = 'mouthOff';
      return { kind: 'mouthOff', pedId };
    }
    const delta = kind === 'insult' ? 0.34 : 0.25;
    this.level = Math.min(1, this.level + delta);
    if (kind === 'insult' && rand() < 0.15) {
      this.state = 'mouthOff';
      return { kind: 'callCops', pedId };
    }
    if (this.level >= 0.75) {
      this.state = 'swing';
      return { kind: 'swing', pedId };
    }
    if (this.level >= 0.5) {
      this.state = 'squareUp';
      return { kind: 'squareUp', pedId };
    }
    if (this.level >= 0.25) {
      this.state = 'mouthOff';
      return { kind: 'mouthOff', pedId };
    }
    return null;
  }

  /** Update proximity standing-in-face, following (~10 s), and cooldown / leaving early. */
  tick(
    pedId: number,
    dt: number,
    distToPlayer: number,
    playerFollowing: boolean,
    bravery: BraveryProfile,
    rand: () => number = Math.random,
  ): PedBarkEvent | null {
    if (distToPlayer < 1.8) {
      this.faceTimer += dt;
      if (this.faceTimer >= 2.0) {
        this.faceTimer = 0;
        return this.provoke(pedId, 'inFace', bravery, rand);
      }
    } else {
      this.faceTimer = 0;
    }
    if (playerFollowing && distToPlayer < 6.0) {
      this.followTimer += dt;
      if (this.followTimer >= 10.0) {
        this.followTimer = 0;
        return this.provoke(pedId, 'following', bravery, rand);
      }
    } else {
      this.followTimer = Math.max(0, this.followTimer - dt);
    }

    if (this.state !== 'calm' && this.state !== 'wonArgument' && distToPlayer > 5.0) {
      this.coolTimer -= dt;
      if (this.coolTimer <= 0) {
        const hadArg = this.level >= 0.25;
        this.level = 0;
        this.state = hadArg ? 'wonArgument' : 'calm';
        return hadArg ? { kind: 'wonArgument', pedId } : null;
      }
    }
    return null;
  }
}

// ============================================================================
// P7. Attention Scoring (Head-Look & Photo / Film Chances)
// ============================================================================

export type AttentionActivity =
  | 'walk'
  | 'run'
  | 'fight'
  | 'flashyCar'
  | 'crash'
  | 'ragdoll'
  | 'beingHassled';

export const ATTENTION_WEIGHTS: Readonly<Record<AttentionActivity, number>> = {
  walk: 1,
  run: 5,
  fight: 10,
  flashyCar: 20,
  crash: 25,
  ragdoll: 30,
  beingHassled: 100,
};

export interface AttentionCandidate {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly activity: AttentionActivity;
  readonly score: number;
}

/** Pick highest-scoring visible target (feeds directly into `dms.send('headLook', ...)`). */
export function selectAttentionTarget(
  obsX: number,
  obsZ: number,
  obsYaw: number,
  candidates: readonly { x: number; y: number; z: number; activity: AttentionActivity }[],
  maxRange = 22,
): AttentionCandidate | null {
  let best: AttentionCandidate | null = null;
  for (let i = 0; i < candidates.length; i++) {
    const c = candidates[i];
    const per = checkSightCone(obsX, obsZ, obsYaw, c.x, c.z, maxRange, 0);
    if (!per.seen) continue;
    const score = ATTENTION_WEIGHTS[c.activity] / (1 + per.dist * 0.12);
    if (!best || score > best.score) {
      best = { x: c.x, y: c.y, z: c.z, activity: c.activity, score };
    }
  }
  return best;
}

export function shouldStopForFlashyCarPhoto(dist: number, rand: () => number): boolean {
  return dist <= 8 && rand() < 0.4;
}

export function shouldFilmCrash(watchingCrash: boolean, rand: () => number): boolean {
  return watchingCrash && rand() < 0.25;
}

// ============================================================================
// P8. Scenario Points with Schedules & Staggered Rain Transition
// ============================================================================

export type ScenarioActivity = 'smoke' | 'lean' | 'sit' | 'sleep' | 'phone' | 'chat';

export interface ScenarioPoint {
  readonly id: number;
  readonly x: number;
  readonly z: number;
  readonly yaw: number;
  readonly activity: ScenarioActivity;
  /** Hour window [0..24); wraps around midnight if `startHour > endHour`. */
  readonly startHour: number;
  readonly endHour: number;
  readonly allowInRain: boolean;
  readonly district?: string;
  occupantId: number;
}

export function isScenarioActiveAt(pt: ScenarioPoint, hour: number, rain: number): boolean {
  if (rain > 0.2 && !pt.allowInRain) return false;
  const h = ((hour % 24) + 24) % 24;
  if (pt.startHour <= pt.endHour) return h >= pt.startHour && h < pt.endHour;
  return h >= pt.startHour || h < pt.endHour;
}

/** Manages scheduled ambient spots + staggered rain-walk switch-over (`8` people per `3 s`). */
export class ScenarioPointManager {
  readonly points: ScenarioPoint[];
  private rainBatchTimer = 0;
  readonly rainBatchSize = 8;
  readonly rainBatchInterval = 3.0;

  constructor(points: readonly Omit<ScenarioPoint, 'occupantId'>[] = []) {
    this.points = points.map((p) => ({ ...p, occupantId: -1 }));
  }

  findFree(x: number, z: number, radius: number, hour: number, rain: number, district?: string): ScenarioPoint | null {
    const r2 = radius * radius;
    let best: ScenarioPoint | null = null;
    let bestD2 = r2;
    for (let i = 0; i < this.points.length; i++) {
      const p = this.points[i];
      if (p.occupantId >= 0) continue;
      if (district && p.district && p.district !== district) continue;
      if (!isScenarioActiveAt(p, hour, rain)) continue;
      const dx = p.x - x;
      const dz = p.z - z;
      const d2 = dx * dx + dz * dz;
      if (d2 <= bestD2) {
        bestD2 = d2;
        best = p;
      }
    }
    return best;
  }

  claim(pointId: number, pedId: number): boolean {
    const p = this.points.find((x) => x.id === pointId);
    if (!p || (p.occupantId >= 0 && p.occupantId !== pedId)) return false;
    p.occupantId = pedId;
    return true;
  }

  releaseByPed(pedId: number): void {
    for (let i = 0; i < this.points.length; i++) {
      if (this.points[i].occupantId === pedId) this.points[i].occupantId = -1;
    }
  }

  /**
   * Returns how many pedestrians may switch into rain-walk mode this tick (staggered 8 per 3 s).
   */
  consumeRainSwitchAllowance(dt: number, rain: number): number {
    if (rain <= 0.2) {
      this.rainBatchTimer = 0;
      return 0;
    }
    this.rainBatchTimer -= Math.max(0, dt);
    if (this.rainBatchTimer <= 0) {
      this.rainBatchTimer = this.rainBatchInterval;
      return this.rainBatchSize;
    }
    return 0;
  }
}

// ============================================================================
// P9. Ambient City Event Director
// ============================================================================

export type DirectorEventKind = 'jaywalker' | 'streetFight' | 'recklessDriver' | 'npcPursuit' | 'carAlarm';

export interface DirectorTimerConfig {
  readonly minCooldownSec: number;
  readonly maxCooldownSec: number;
}

export const DEFAULT_DIRECTOR_TIMERS: Readonly<Record<DirectorEventKind, DirectorTimerConfig>> = {
  jaywalker: { minCooldownSec: 60, maxCooldownSec: 180 },
  carAlarm: { minCooldownSec: 90, maxCooldownSec: 260 },
  recklessDriver: { minCooldownSec: 120, maxCooldownSec: 360 },
  streetFight: { minCooldownSec: 180, maxCooldownSec: 480 },
  npcPursuit: { minCooldownSec: 300, maxCooldownSec: 840 },
};

export class CityEventDirector {
  private readonly remaining = new Map<DirectorEventKind, number>();
  private readonly configs: Readonly<Record<DirectorEventKind, DirectorTimerConfig>>;
  private rngState: number;

  constructor(seed = 42, configs: Readonly<Record<DirectorEventKind, DirectorTimerConfig>> = DEFAULT_DIRECTOR_TIMERS) {
    this.rngState = seed >>> 0 || 1;
    this.configs = configs;
    for (const [k, c] of Object.entries(configs) as [DirectorEventKind, DirectorTimerConfig][]) {
      this.remaining.set(k, this.rollCooldown(c));
    }
  }

  private rand(): number {
    let x = this.rngState;
    x ^= x << 13;
    x ^= x >>> 17;
    x ^= x << 5;
    this.rngState = x >>> 0;
    return this.rngState / 4294967296;
  }

  private rollCooldown(c: DirectorTimerConfig): number {
    return c.minCooldownSec + this.rand() * Math.max(0, c.maxCooldownSec - c.minCooldownSec);
  }

  /** Tick timers (runs at half speed while the player stands still); returns events ready to stage. */
  tick(dt: number, playerSpeed: number): DirectorEventKind[] {
    const rate = playerSpeed < 0.35 ? 0.5 : 1.0;
    const ready: DirectorEventKind[] = [];
    for (const [kind, rem] of this.remaining) {
      const next = rem - dt * rate;
      if (next <= 0) {
        ready.push(kind);
        this.remaining.set(kind, this.rollCooldown(this.configs[kind]));
      } else {
        this.remaining.set(kind, next);
      }
    }
    return ready;
  }
}

// ============================================================================
// P10. Despawn Rules
// ============================================================================

export function shouldDespawnFleeingPed(
  fledDurationSec: number,
  distFromPlayer: number,
  inPlayerSight = false,
): boolean {
  return !inPlayerSight && fledDurationSec >= 10 && distFromPlayer >= 20;
}

export function shouldDespawnAbandonedDriver(
  distFromPlayer: number,
  pedSeedRoll: number,
): boolean {
  return distFromPlayer >= 10 && pedSeedRoll < 0.5;
}

// ============================================================================
// P11. Driver Personality (Feeds TrafficSim)
// ============================================================================

export interface DriverPersonality {
  /** Driving skill [0..10] (affects lane precision & braking reaction). */
  readonly skill: number;
  /** Aggression [0..10] (affects speed multiplier, overtaking, honking). */
  readonly aggression: number;
  /** Two favorite radio genres for ambient car audio. */
  readonly radioGenres: readonly [string, string];
  /** Convenience speed multiplier derived from aggression & skill. */
  readonly speedScale: number;
  /** Honk delay multiplier (lower = honks sooner). */
  readonly honkDelayScale: number;
}

const ARCHETYPE_RADIO: Readonly<Record<string, readonly [string, string]>> = {
  calm: ['talk', 'jazz'],
  elderly: ['classic', 'talk'],
  commuter: ['pop', 'indie'],
  sport: ['electronic', 'rock'],
  gang: ['hiphop', 'trap'],
  truck: ['country', 'rock'],
};

export function createDriverPersonality(
  archetype: 'calm' | 'elderly' | 'commuter' | 'sport' | 'gang' | 'truck',
  rand: () => number,
): DriverPersonality {
  let skill = 5, aggression = 4;
  if (archetype === 'elderly') { skill = 2 + rand() * 3; aggression = 1 + rand() * 2.5; }
  else if (archetype === 'calm') { skill = 4 + rand() * 3; aggression = 2 + rand() * 3; }
  else if (archetype === 'commuter') { skill = 4 + rand() * 4; aggression = 3 + rand() * 4; }
  else if (archetype === 'sport') { skill = 6 + rand() * 4; aggression = 6 + rand() * 4; }
  else if (archetype === 'gang') { skill = 7 + rand() * 3; aggression = 7 + rand() * 3; }
  else if (archetype === 'truck') { skill = 5 + rand() * 4; aggression = 4 + rand() * 4; }
  skill = Math.round(skill * 10) / 10;
  aggression = Math.round(aggression * 10) / 10;
  return {
    skill,
    aggression,
    radioGenres: ARCHETYPE_RADIO[archetype] ?? ['pop', 'rock'],
    speedScale: 0.85 + (aggression / 10) * 0.35,
    honkDelayScale: Math.max(0.35, 1.35 - (aggression / 10) * 0.9),
  };
}

// ============================================================================
// C2 & C4. Structural DMS Bridge Helpers (zero kit:urban -> kit:characters import)
// ============================================================================

interface DmsSendLike {
  send(type: string, params?: unknown): boolean;
}

interface Vec3Like {
  x: number;
  y: number;
  z: number;
}

/** **C4 / P7.** Drive DMS `headLook` toward the highest-scoring attention target. */
export function applyAttentionToDms(dms: DmsSendLike, target: AttentionCandidate | null): boolean {
  if (!target) return dms.send('headLook', { stop: true });
  return dms.send('headLook', {
    target: { x: target.x, y: target.y, z: target.z },
    weight: target.activity === 'beingHassled' ? 1.0 : target.activity === 'ragdoll' || target.activity === 'crash' ? 0.9 : 0.7,
  });
}

/**
 * **C4 / P2.** Forward an incoming vehicle into DMS R6 `anticipate` (`kind: 'vehicle'`),
 * using `checkSightCone()` as the single source of truth for `seen`.
 */
export function notifyVehicleThreatToDms(
  dms: DmsSendLike,
  observerX: number,
  observerZ: number,
  observerYaw: number,
  carPos: Vec3Like,
  carVel: Vec3Like,
  radius = 1.6,
  cfg: SightConeConfig = DEFAULT_SIGHT_CONE,
): PerceptionResult {
  const per = checkSightCone(observerX, observerZ, observerYaw, carPos.x, carPos.z, 28, 18, cfg);
  if (per.perceived) {
    dms.send('threat', {
      pos: carPos,
      vel: carVel,
      kind: 'vehicle',
      radius,
      seen: per.seen,
      id: 'vehicle',
    });
  }
  return per;
}

/** **C2.** Broadcast weapon unease only when the weapon is actively `'held'` (never `'slung'` or `'holstered'`). */
export function emitWeaponUnease(
  bus: ShockEventBus,
  x: number,
  z: number,
  carry: WeaponCarryState,
  isPlayerSource = true,
  sourceId = -1,
): number {
  if (carry !== 'held') return 0;
  return bus.emit('weaponDrawn', x, z, { isPlayerSource, sourceId, weaponCarry: carry });
}

