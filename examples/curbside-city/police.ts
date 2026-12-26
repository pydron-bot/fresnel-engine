/**
 * Curbside police and wanted system
 * (`examples/curbside-city/police.ts`) — `v4.4.0`:
 *  1. `WantedDirector`: Continuous `heat ∈ [0..5]`, 5-second `Allowance` crime windows, `3.999` Civilian Cap,
 *     droppable 3–5 s 911 Witness phone calls, sub-1★ cooling, a short dispatch window and a last known position.
 *     At 1–2★ hiding works too. Beyond that, leave the search area to drop a star.
 *  2. Per-unit Building Line-of-Sight (`u.direct` via `CollisionWorld.raycast` + smoke clouds) vs shared radio
 *     `PursuitTarget`, plus random search-area combing (`searchSpot`) when lost.
 *  3. Scaling roster (`UNITS_BY_STARS = [0,1,2,4,6,7]`, `SWAT_BY_STARS = [0,0,0,0,2,3]`, `cop_bike` at 1–2★,
 *     `police_suv` at 3★+), staggered rolling `16 m/s` off-screen lane spawns (`75–140 m`, 65% ahead bias),
 *     off-screen hopeless/far recycling, and seamless `backToPatrol` dismissal (no pop-in/pop-out!).
 *  4. Crew lifecycle: `2` officers aboard (`1` on bike); cruisers PARK when officers deploy; `18 m` stop deploy
 *     + `2.5 s` park/beach stall deploy; re-boarding when player drives off (`>14 m`); 1–2★ cuff-only,
 *     3★+ shoot-on-sight with Unarmed Stationary Surrender rule (`< 1.0 m/s`), 4★+ passenger drive-by shots.
 *  5. Physical `3★+` Multi-Car Roadblocks (`120–170 m` ahead off-screen, `2–3` angled cruisers + armed officers
 *     behind them, packing up into active pursuit once passed by `45 m`).
 *  6. `5★`-only Helicopter (`HELI_FROM = 5`, `27 m/s` outrunnable physics, `7.5 m` wandering spotlight,
 *     `45 s / 30 s` refuel shifts, and `3.0 s` laser warning + lagging burst door gunner).
 */
import type { CarriedUnit } from './travel/carry';
import * as THREE from 'three/webgpu';
import type { CollisionWorld } from '../../src/index';
import type { SidewalkPed as PedestrianAgent, RoadEdge, RoadGraph } from '../../src/kits/urban/index';
import { PER_RANK, type VehicleArchetype } from './economy';
import {
  CRUISE_BY_STARS,
  CurbsidePursuitAI,
  UNITS_BY_STARS,
  createPhysicsCar,
  resetCarMotion,
  setCarArchetype,
  wrapAngle,
  type PhysicsCarState,
  type PursuitInput,
} from './curbsidePhysics';
import { VEHICLE_HEALTH } from './vehicles';
import { pickSearchSpot } from './lifeReactions';
import { driverDoorPosition, resetDamage } from '../../src/kits/vehicles/index';

/** An officer thrown off a police bike lies on the road this long (the original's `knockDown(…, 2.5)`), s. */
const BIKE_OFFICER_DOWN = 2.5;

// ---- Exact Original Curbside Police Liveries & Uniforms (`src/systems/police.ts`) ----
export const POLICE_PAINT_HEX = 0xf2f2f2;
export const SWAT_PAINT_HEX = 0x1b1f27;

export const COP_OUTFIT_HEX = {
  shirt: 0x2c4a8a,
  pants: 0x151d33,
  shoes: 0x0b0b0d,
  hair: 0x203469, // Navy peaked cap
  badge: 0xfbbf24,
} as const;

export const SWAT_OUTFIT_HEX = {
  shirt: 0x22262d,
  pants: 0x1a1d22,
  shoes: 0x0b0b0d,
  hair: 0x15171b, // Tactical helmet
  badge: 0x94a3b8,
} as const;

export const OFFICER_SKINS = [0xe0ac84, 0xc68e63, 0x8d5a3b, 0xf1c9a5, 0x5e3b26] as const;

export const WANTED_TITLES = ['', 'WANTED', 'HOT PURSUIT', 'ROADBLOCKS', 'SWAT RESPONSE', 'CHOPPER'] as const;
/** Curbside `SEARCH_RADIUS = [0, 42, 60, 110, 140, 170]` m. */
export const SEARCH_RADII = [0, 42, 60, 110, 140, 170] as const;

export const SWAT_BY_STARS = [0, 0, 0, 0, 2, 3] as const;
export const SPAWN_EVERY = [0, 5.0, 3.0, 2.0, 1.6, 1.2] as const;
export const FIRST_SPAWN = 0.6;
export const SPAWN_RANGE = [75, 140] as const;
export const SPAWN_SPEED = 16;
export const LEAVE_SPEED = 8;
export const DESPAWN_RANGE = 210;
export const VIEW_MARGIN = 8;

export const CAR_PROXIMITY = 20;
export const CAR_SIGHT = 62;
export const OFFICER_PROXIMITY = 15;
export const OFFICER_SIGHT = 40;
export const SIGHT_HZ = 4;

export const DEPLOY_RANGE = 18;
export const STALL_SECONDS = 2.5;
export const FOOT_CHASE_RANGE = 140;
export const STALL_SPEED = 1.5;
export const RECALL_RANGE = 14;
export const ABANDON_RANGE = 30;
export const OFFICER_DESPAWN = 90;
export const SHOOT_FROM = 7;
export const SURRENDER_SPEED = 1.0;
export const CAR_SHOT_RANGE = 20;
export const CAR_SHOT_EVERY = 2.2;
export const CREW_WAIT = 12;

export const ROADBLOCK_FROM = 3;
export const ROADBLOCK_EVERY = 25;
export const ROADBLOCK_PASSED = 45;
export const ROADBLOCK_LIFE = 35;

export const HELI_FROM = 5;
export const HELI_SPEED = 27;
export const HELI_ACCEL = 7;
export const HELI_SPAWN = 140;
export const HELI_GONE = 210;
export const HELI_SHIFT = 45;
export const HELI_REFUEL = 30;
export const SPOT_RADIUS = 7.5;

/** All tall static structure tags in `CollisionWorld` that block police/helicopter line-of-sight. */
export const BUILDING_LOS_TAGS: readonly string[] = [
  'building',
  'police',
  'hospital',
  'fire',
  'motel',
  'shop',
  'trailer',
  'house',
  'boathouse',
  'lighthouse',
  'solid',
];
/** What dulls the sounds behind it: the same but trailers, whose walls are thin. From `SOUND_WALL_HEIGHT` m up, so no rail or barrier. */
export const SOUND_WALL_TAGS: readonly string[] = BUILDING_LOS_TAGS.filter((t) => t !== 'trailer');
export const SOUND_WALL_HEIGHT = 2.5;

export function searchRadiusForStars(stars: number): number {
  return SEARCH_RADII[Math.min(5, Math.max(0, Math.floor(stars)))] ?? 0;
}

export interface SmokeSightView {
  inCloud(x: number, z: number): boolean;
  blocksSight(ax: number, az: number, bx: number, bz: number): boolean;
}

const NO_SMOKE: SmokeSightView = {
  inCloud: () => false,
  blocksSight: () => false,
};

/** Exact building + smoke 2D line-of-sight test (`src/systems/sight.ts`). */
export function hasPoliceLineOfSight(
  collision: CollisionWorld | null,
  smoke: SmokeSightView,
  ax: number,
  az: number,
  bx: number,
  bz: number,
): boolean {
  const dx = bx - ax;
  const dz = bz - az;
  const dist = Math.hypot(dx, dz);
  if (dist < 0.5) return true;
  if (smoke.inCloud(bx, bz) || smoke.blocksSight(ax, az, bx, bz)) return false;
  if (!collision) return true;
  const hit = collision.raycast(ax, az, dx / dist, dz / dist, dist - 0.35, BUILDING_LOS_TAGS);
  return hit === null;
}

// ============================================================================
// 1. Exact Crimes, 5s Allowances, Civilian Cap, Witnesses & Search Circle Evasion
// ============================================================================

export type CrimeKind =
  | 'assault'
  | 'carjack'
  | 'carTheft'
  | 'gunfire'
  | 'nuisance'
  | 'explosion'
  | 'ramCop'
  | 'shootCop'
  | 'copDown'
  | 'copCarWrecked'
  | 'copCarStolen'
  | 'tookGetaway';

interface CrimeSpec {
  add: number;
  floor?: number;
  againstPolice: boolean;
  windowCap?: number; // Max heat added per 5s window (`Allowance`)
  witnessable?: boolean;
  label: string;
}

const CRIME_SPECS: Readonly<Record<CrimeKind, CrimeSpec>> = {
  // A run through a crowd counts as one assault per 5 s window, not one per body.
  assault:       { add: 0.30, againstPolice: false, witnessable: true, windowCap: 0.45, label: 'Assault' },
  carjack:       { add: 0.35, againstPolice: false, witnessable: true, label: 'Grand Theft Auto' },
  // An empty car off the kerb (nobody dragged out).
  carTheft:      { add: 0.18, againstPolice: false, witnessable: true, windowCap: 0.18, label: 'Grand Theft Auto' },
  gunfire:       { add: 0.05, againstPolice: false, windowCap: 0.50, label: 'Shots Fired' },
  nuisance:      { add: 0.05, againstPolice: false, windowCap: 0.10, label: 'Reckless Disturbance' },
  explosion:     { add: 0.60, againstPolice: false, label: 'Explosion' },
  ramCop:        { add: 0.40, againstPolice: true, windowCap: 0.60, label: 'Ramming Police Unit' },
  shootCop:      { add: 0.15, againstPolice: true, windowCap: 0.60, label: 'Firing on Officers' },
  copDown:       { add: 1.00, againstPolice: true, windowCap: 1.00, label: 'Officer Down' },
  copCarWrecked: { add: 1.00, againstPolice: true, label: 'Police Vehicle Destroyed' },
  copCarStolen:  { add: 0.65, floor: 1.0, againstPolice: true, label: 'Stolen Police Cruiser' },
  tookGetaway:   { add: 0.50, floor: 2.0, againstPolice: true, label: 'Getaway Vehicle Spotted' },
};

const CIVILIAN_CAP = 3.999;
const ALLOWANCE_WINDOW = 5.0;
const COOL_AFTER = 10.0;
const WARNING_COOL_AFTER = 4;
const WARNING_COOL_RATE = 0.07;
/**
 * At 1★ and up, heat gathered toward the next star (over the current star's floor) bleeds off at this rate (/s) once
 * the police haven't seen the player for `COOL_AFTER` s: small crimes spread out don't stack into the next star.
 */
const PARTIAL_COOL_RATE = 0.04;
const responseGrace = (stars: number) => stars === 1 ? 2 : stars === 2 ? 3 : 8;
const evadeSeconds = (stars: number) => stars === 1 ? 4 : stars === 2 ? 6 : 6 + 3 * stars;
const searchAfter = (stars: number) => stars <= 2 ? 0.75 : 1.5;
const WITNESS_COP_RANGE = 60;
const WITNESS_PED_RANGE = 26;
const WITNESS_CALL_RANGE = 45;

export interface PendingWitness {
  x: number;
  z: number;
  timer: number;
  maxTimer: number;
  starsToAdd: number;
  crime?: CrimeKind;
  pedId?: number;
  reason: string;
}

export interface SearchCircle {
  x: number;
  z: number;
  radius: number;
}

export interface RoadblockState {
  active: boolean;
  x: number;
  z: number;
  yaw: number;
  smashed: boolean;
  group?: THREE.Group;
}

export class WantedDirector {
  /** Continuous heat in `[0, 5]`; `stars === Math.floor(heat)`. */
  heat = 0;
  stars = 0;
  peakStars = 0;
  state: 'calm' | 'chasing' | 'searching' = 'calm';
  evadeTimer = 0;
  evading = false;
  blinkPhase = 0;
  /** Remaining `RESPONSE_GRACE` seconds during which dispatch knows live suspect coordinates. */
  graceTimer = 0;
  unseenTimer = 0;
  quietTimer = 0;

  searchCircle: SearchCircle | null = null;
  witness: PendingWitness | null = null;
  lastScannerLine = '';
  scannerTimer = 0;

  // Exposed for HUD / compatibility
  heliFuel = HELI_SHIFT;
  heliRefueling = false;
  gunnerCooldown = 3.0;
  gunnerAimPos: { x: number; z: number; charge: number } | null = null;
  roadblock: RoadblockState | null = null;

  private readonly allowanceUsed = new Map<CrimeKind, { used: number; resetIn: number }>();

  get tracked(): boolean {
    return this.graceTimer > 0;
  }

  get evadeProgress(): number {
    if (this.stars <= 0) return 0;
    const dur = evadeSeconds(this.stars);
    return Math.min(1, this.evadeTimer / dur);
  }

  private takeAllowance(crime: CrimeKind, amount: number, cap?: number): number {
    if (cap === undefined) return amount;
    let slot = this.allowanceUsed.get(crime);
    if (!slot || slot.resetIn <= 0) {
      slot = { used: 0, resetIn: ALLOWANCE_WINDOW };
      this.allowanceUsed.set(crime, slot);
    }
    const allowed = Math.max(0, Math.min(amount, cap - slot.used));
    slot.used += allowed;
    return allowed;
  }

  /** Cancel an active 911 witness phone call if that pedestrian was knocked down or stunned! */
  cancelWitnessIfPed(pedId: number, px?: number, pz?: number): boolean {
    if (!this.witness) return false;
    if (this.witness.pedId !== undefined && this.witness.pedId === pedId) {
      this.witness = null;
      return true;
    }
    if (px !== undefined && pz !== undefined && Math.hypot(px - this.witness.x, pz - this.witness.z) < 2.2) {
      this.witness = null;
      return true;
    }
    return false;
  }

  /**
   * Commit an exact Curbside `CrimeKind` (or legacy `reportCrime` payload) with 5-second allowances,
   * a civilian cap, and witness reports worth the same heat as a direct observation.
   */
  commitCrime(opts: {
    crime: CrimeKind;
    x: number;
    z: number;
    nearestCopDist: number;
    peds?: readonly PedestrianAgent[];
    canWitness?: (x: number, z: number) => boolean;
    district: string;
    carLabel: string;
    reason?: string;
  }): { escalated: boolean; newStars: number; scannerLine?: string; witnessStarted?: boolean } {
    const spec = CRIME_SPECS[opts.crime];
    // Witness check: `assault` and `carjack` at 0★ with no cop within 60m require a passer-by to dial 911!
    if (spec.witnessable && !spec.againstPolice && this.stars === 0 && opts.nearestCopDist > WITNESS_COP_RANGE) {
      if (opts.peds && opts.peds.length > 0) {
        let caller: PedestrianAgent | null = null;
        let bestD = WITNESS_PED_RANGE;
        for (let i = 0; i < opts.peds.length; i++) {
          const p = opts.peds[i];
          if (p.mode === 'down') continue;
          const dx = opts.x - p.x;
          const dz = opts.z - p.z;
          const d = Math.hypot(dx, dz);
          if (d < 0.8 || d >= bestD) continue;
          const pfx = Math.sin(p.yaw), pfz = Math.cos(p.yaw);
          const inCone = d < 4.0 || (dx * pfx + dz * pfz) / d >= 0.2588; // cos(75°)
          if (inCone && (!opts.canWitness || opts.canWitness(p.x, p.z))) {
            bestD = d;
            caller = p;
          }
        }
        if (!caller) {
          // Unwitnessed crime in an empty alley!
          return { escalated: false, newStars: this.stars };
        }
        if (!this.witness) {
          const callDur = 3.2 + (caller.id % 5) * 0.35;
          this.witness = {
            x: caller.x,
            z: caller.z,
            timer: callDur,
            maxTimer: callDur,
            starsToAdd: spec.add,
            crime: opts.crime,
            pedId: caller.id,
            reason: opts.reason ?? spec.label,
          };
          return { escalated: false, newStars: this.stars, witnessStarted: true };
        }
        return { escalated: false, newStars: this.stars };
      } else if (!opts.peds && !this.witness) {
        this.witness = {
          x: opts.x,
          z: opts.z,
          timer: 3.2,
          maxTimer: 3.2,
          starsToAdd: spec.add,
          crime: opts.crime,
          reason: opts.reason ?? spec.label,
        };
        return { escalated: false, newStars: this.stars, witnessStarted: true };
      }
      return { escalated: false, newStars: this.stars };
    }

    const delta = this.takeAllowance(opts.crime, spec.add, spec.windowCap);
    return this.applyHeatDelta(delta, spec.floor ?? 0, spec.againstPolice, opts.x, opts.z, opts.reason ?? spec.label, opts.district, opts.carLabel);
  }

  /** Backwards-compatible crime report entry point (maps onto continuous `heat` + `CIVILIAN_CAP` + `RESPONSE_GRACE`). */
  reportCrime(opts: {
    x: number;
    z: number;
    deltaStars: number;
    againstPolice: boolean;
    nearestCopDist: number;
    reason: string;
    district: string;
    carLabel: string;
    crime?: CrimeKind;
    peds?: readonly PedestrianAgent[];
  }): { escalated: boolean; newStars: number; scannerLine?: string; witnessStarted?: boolean } {
    if (opts.crime) {
      return this.commitCrime({
        crime: opts.crime,
        x: opts.x,
        z: opts.z,
        nearestCopDist: opts.nearestCopDist,
        peds: opts.peds,
        district: opts.district,
        carLabel: opts.carLabel,
        reason: opts.reason,
      });
    }
    const immediate = opts.againstPolice || opts.nearestCopDist <= WITNESS_COP_RANGE || this.stars >= 1;
    if (!immediate) {
      if (!this.witness) {
        this.witness = {
          x: opts.x,
          z: opts.z,
          timer: 3.2,
          maxTimer: 3.2,
          starsToAdd: opts.deltaStars,
          reason: opts.reason,
        };
        return { escalated: false, newStars: this.stars, witnessStarted: true };
      }
      return { escalated: false, newStars: this.stars };
    }
    return this.applyHeatDelta(opts.deltaStars, 0, opts.againstPolice, opts.x, opts.z, opts.reason, opts.district, opts.carLabel);
  }

  private applyHeatDelta(
    delta: number,
    floorHeat: number,
    againstPolice: boolean,
    x: number,
    z: number,
    reason: string,
    district: string,
    carLabel: string,
  ): { escalated: boolean; newStars: number; scannerLine?: string } {
    const prevStars = this.stars;
    const cap = againstPolice ? 5.0 : Math.max(this.heat, CIVILIAN_CAP);
    const next = Math.min(cap, Math.max(this.heat + delta, floorHeat));
    if (next <= this.heat && !againstPolice) return { escalated: false, newStars: this.stars };
    this.quietTimer = 0;
    this.heat = next;
    this.stars = Math.min(5, Math.floor(this.heat));

    if (this.stars > this.peakStars) this.peakStars = this.stars;
    // Minor incidents below the next star don't tell a searching patrol exactly where to turn.
    if (this.stars > prevStars || this.stars >= 3 || (againstPolice && this.stars > 0 && delta > 0)) {
      this.updateSearchCircle(x, z);
      this.evadeTimer = 0;
      this.evading = false;
      this.unseenTimer = 0;
      this.state = 'chasing';
    }

    let scannerLine: string | undefined;
    if (this.stars > prevStars) {
      this.graceTimer = responseGrace(this.stars);
      scannerLine = `DISPATCH: ${WANTED_TITLES[this.stars]} (${this.stars}★) — ${carLabel} in ${district} (${reason})`;
      this.lastScannerLine = scannerLine;
      this.scannerTimer = 5.5;
    }
    return { escalated: this.stars > prevStars, newStars: this.stars, scannerLine };
  }

  setHeatDirect(h: number, x = 0, z = 0): void {
    this.heat = Math.max(0, Math.min(5, h));
    this.stars = Math.min(5, Math.floor(this.heat));
    if (this.stars > this.peakStars) this.peakStars = this.stars;
    if (this.stars > 0) {
      this.state = 'chasing';
      this.graceTimer = responseGrace(this.stars);
      this.unseenTimer = 0;
      this.evadeTimer = 0;
      this.evading = false;
      this.updateSearchCircle(x, z);
    } else {
      this.clearHeat();
    }
  }

  updateSearchCircle(x: number, z: number): void {
    if (this.stars <= 0) {
      this.searchCircle = null;
      return;
    }
    this.searchCircle = { x, z, radius: searchRadiusForStars(this.stars) };
  }

  clearHeat(): void {
    this.heat = 0;
    this.stars = 0;
    this.state = 'calm';
    this.graceTimer = 0;
    this.unseenTimer = 0;
    this.evadeTimer = 0;
    this.evading = false;
    this.searchCircle = null;
    this.witness = null;
    this.gunnerAimPos = null;
    this.allowanceUsed.clear();
  }

  /**
   * Step the witness countdown, warnings, patrol response and star-by-star evasion.
   * Note: `nearestCopDistOrSeen` accepts either a boolean (`police.seen`) or legacy distance in meters.
   */
  step(
    dt: number,
    playerX: number,
    playerZ: number,
    nearestCopDistOrSeen: number | boolean,
    inSmoke: boolean,
    ghostRank: number,
    district: string,
    carLabel: string,
  ): {
    witnessTriggered: boolean;
    starDropped: boolean;
    allEvaded: boolean;
    scannerLine?: string;
    gunnerFired?: { x: number; z: number };
  } {
    let witnessTriggered = false;
    let starDropped = false;
    let allEvaded = false;
    let scannerLine: string | undefined;

    if (this.scannerTimer > 0) this.scannerTimer = Math.max(0, this.scannerTimer - dt);

    // Tick 5-second crime allowance windows
    for (const [k, slot] of this.allowanceUsed) {
      slot.resetIn -= dt;
      if (slot.resetIn <= 0) this.allowanceUsed.delete(k);
    }

    // 1. 911 Witness phone call timer (flee > 45m, hide in smoke, or knock caller down to drop call!)
    if (this.witness) {
      const wd = Math.hypot(playerX - this.witness.x, playerZ - this.witness.z);
      if (wd > WITNESS_CALL_RANGE || inSmoke) {
        this.witness = null;
      } else {
        this.witness.timer -= dt;
        if (this.witness.timer <= 0) {
          const w = this.witness;
          this.witness = null;
          const delta = w.crime ? this.takeAllowance(w.crime, w.starsToAdd, CRIME_SPECS[w.crime].windowCap) : w.starsToAdd;
          const report = this.applyHeatDelta(delta, 0, false, w.x, w.z, w.reason, district, carLabel);
          witnessTriggered = true;
          scannerLine = report.scannerLine;
        }
      }
    }

    // 2. A warning cools quickly when the player stays out of trouble.
    if (this.stars === 0) {
      this.state = 'calm';
      if (this.heat > 0) {
        this.quietTimer += dt;
        if (this.quietTimer >= WARNING_COOL_AFTER) {
          this.heat = Math.max(0, this.heat - WARNING_COOL_RATE * dt);
        }
      }
      return { witnessTriggered, starDropped, allEvaded, scannerLine };
    }

    // 3. Determine whether police currently have eyes on suspect
    const seen = typeof nearestCopDistOrSeen === 'boolean'
      ? (nearestCopDistOrSeen && !inSmoke)
      : (!inSmoke && nearestCopDistOrSeen < (this.stars >= 4 ? 46 : 36));

    if (seen) {
      // First real visual contact ends `RESPONSE_GRACE` and pins Search Circle to live position!
      this.graceTimer = 0;
      this.unseenTimer = 0;
      this.evadeTimer = 0;
      this.evading = false;
      this.state = 'chasing';
      this.updateSearchCircle(playerX, playerZ);
    } else if (this.graceTimer > 0) {
      // Low-star units get only the report location until they make visual contact.
      this.graceTimer = Math.max(0, this.graceTimer - dt);
      this.unseenTimer = 0;
      this.evadeTimer = 0;
      this.evading = false;
      this.state = 'chasing';
      if (this.stars >= 3) this.updateSearchCircle(playerX, playerZ);
    } else {
      this.unseenTimer += dt;
      if (this.unseenTimer >= COOL_AFTER && this.heat > this.stars) this.heat = Math.max(this.stars, this.heat - PARTIAL_COOL_RATE * dt);
      if (this.unseenTimer >= searchAfter(this.stars)) {
        this.state = 'searching';
        this.blinkPhase += dt * 6.5;
      }
      if (!this.searchCircle) {
        this.updateSearchCircle(playerX, playerZ);
      }
      const sc = this.searchCircle!;
      const distFromLastKnown = Math.hypot(playerX - sc.x, playerZ - sc.z);
      const outsideCircle = distFromLastKnown > sc.radius;
      const hiding = this.stars <= 2 && this.state === 'searching';
      this.evading = outsideCircle || hiding;

      if (this.evading) {
        const ghostMult = 1 + ghostRank * PER_RANK.ghost;
        this.evadeTimer += dt * ghostMult * (outsideCircle ? 1 : 0.5);
        const needed = evadeSeconds(this.stars);
        if (this.evadeTimer >= needed) {
          this.evadeTimer = 0;
          const nextStars = Math.max(0, this.stars - 1);
          starDropped = true;
          if (nextStars === 0) {
            allEvaded = true;
            this.clearHeat();
            scannerLine = `DISPATCH: Suspect lost in ${district}. All units resume patrol.`;
            this.lastScannerLine = scannerLine;
            this.scannerTimer = 4.5;
          } else {
            this.stars = nextStars;
            this.heat = nextStars;
            this.updateSearchCircle(sc.x, sc.z);
            scannerLine = `DISPATCH: Visual lost — dropping response to ${nextStars}★ (${WANTED_TITLES[nextStars]}).`;
            this.lastScannerLine = scannerLine;
            this.scannerTimer = 3.5;
          }
        }
      } else {
        // Roadblocks and stronger responses still require getting outside the cordon.
        this.evadeTimer = 0;
      }
    }

    return { witnessTriggered, starDropped, allEvaded, scannerLine };
  }

  hideRoadblock(): void {
    if (this.roadblock) {
      this.roadblock.active = false;
      if (this.roadblock.group) this.roadblock.group.visible = false;
    }
  }
}

// ============================================================================
// 2. Road-Graph Ahead Roadblock Site Finder (`src/systems/graphRoadblock.ts`)
// ============================================================================

export interface GroundViewRect {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
}

export function isInsideView(x: number, z: number, view: GroundViewRect | null, margin = VIEW_MARGIN): boolean {
  if (!view) return false;
  return (
    x >= view.minX - margin &&
    x <= view.maxX + margin &&
    z >= view.minZ - margin &&
    z <= view.maxZ + margin
  );
}

export interface RoadblockSite {
  x: number;
  z: number;
  /** Direction suspect is travelling along the road (`atan2(edge.dx, edge.dz)`). */
  heading: number;
  width: number;
  edge: RoadEdge;
}

/**
 * Trace straight ahead along the player's current road direction (`120–170 m` ahead, off-screen)
 * to place a physical multi-car police roadblock across the lanes (`graphRoadblock.ts`).
 */
export function findRoadblockSite(
  graph: RoadGraph,
  px: number,
  pz: number,
  vx: number,
  vz: number,
  view: GroundViewRect | null,
): RoadblockSite | null {
  const spd = Math.hypot(vx, vz);
  if (spd < 10 || graph.edges.length === 0) return null;
  const dirX = vx / spd;
  const dirZ = vz / spd;

  // 1. Find the road edge the suspect is currently speeding along (`along >= 0.8`)
  let startEdge: RoadEdge | null = null;
  let startAlong = 0;
  let bestLat = 14;
  for (let i = 0; i < graph.edges.length; i++) {
    const e = graph.edges[i];
    const dot = e.dx * dirX + e.dz * dirZ;
    if (dot < 0.8) continue;
    const a = graph.nodes[e.from];
    const rx = px - a.x, rz = pz - a.z;
    const along = rx * e.dx + rz * e.dz;
    if (along < -6 || along > e.length + 6) continue;
    const lat = Math.abs(rx * (-e.dz) + rz * e.dx);
    if (lat < bestLat) {
      bestLat = lat;
      startEdge = e;
      startAlong = Math.max(0, Math.min(e.length, along));
    }
  }
  if (!startEdge) return null;

  // 2. Walk straight through connected intersections (`dot >= 0.82`) until `120..170 m` ahead
  let cur = startEdge;
  let travelled = -startAlong;
  for (let hop = 0; hop < 8; hop++) {
    const segStart = Math.max(0, 120 - travelled);
    const segEnd = Math.min(cur.length, 170 - travelled);
    // Keep at least 14m clear of intersection nodes so barricade sits cleanly across the street!
    const lo = Math.max(14, segStart);
    const hi = Math.min(cur.length - 14, segEnd);
    if (hi >= lo) {
      const mid = (lo + hi) * 0.5;
      const a = graph.nodes[cur.from];
      const sx = a.x + cur.dx * mid;
      const sz = a.z + cur.dz * mid;
      if (!isInsideView(sx, sz, view, 12)) {
        return {
          x: sx,
          z: sz,
          heading: Math.atan2(cur.dx, cur.dz),
          width: cur.roadWidth ?? 14,
          edge: cur,
        };
      }
    }
    travelled += cur.length;
    if (travelled > 175) break;

    const outs = graph.outgoing.get(cur.to) ?? [];
    let straight: RoadEdge | null = null;
    let bestDot = 0.82;
    for (const cand of outs) {
      if (cand.to === cur.from) continue;
      const d = cur.dx * cand.dx + cur.dz * cand.dz;
      if (d > bestDot) {
        bestDot = d;
        straight = cand;
      }
    }
    if (!straight) break;
    cur = straight;
  }
  return null;
}

// ============================================================================
// 3. 5★ Police Helicopter & Lagging Burst Door Gunner (`helicopter.ts`, `heliGunner.ts`)
// ============================================================================

export interface HeliSimState {
  active: boolean;
  leaving: boolean;
  refuelTimer: number;
  shiftTimer: number;
  x: number;
  z: number;
  vx: number;
  vz: number;
  heading: number;
  spotX: number;
  spotZ: number;
  sees: boolean;
  phase: number;
  hp: number;
  downTimer: number;
}

export interface GunnerSimState {
  phase: 'idle' | 'aim' | 'burst';
  aimX: number;
  aimZ: number;
  /** `0..1` warning progress during `'aim'` (ring closes & blinks faster!). */
  warn: number;
  timer: number;
  roundsLeft: number;
  shotCooldown: number;
  hasFiredBefore: boolean;
}

export function createHeliSim(): HeliSimState {
  return {
    active: false,
    leaving: false,
    refuelTimer: 0,
    shiftTimer: HELI_SHIFT,
    x: 0,
    z: 0,
    vx: 0,
    vz: 0,
    heading: 0,
    spotX: 0,
    spotZ: 0,
    sees: false,
    phase: 0,
    hp: 220,
    downTimer: 0,
  };
}

export function createGunnerSim(): GunnerSimState {
  return {
    phase: 'idle',
    aimX: 0,
    aimZ: 0,
    warn: 0,
    timer: 3.0,
    roundsLeft: 0,
    shotCooldown: 0,
    hasFiredBefore: false,
  };
}

export function stepCurbsideHelicopter(
  h: HeliSimState,
  g: GunnerSimState,
  dt: number,
  opts: {
    stars: number;
    targetX: number;
    targetZ: number;
    suspectX: number;
    suspectZ: number;
    surrendering: boolean;
    collision: CollisionWorld | null;
    smoke: SmokeSightView;
  },
): { scannerLine?: string; shots: { x: number; z: number }[] } {
  const shots: { x: number; z: number }[] = [];
  let scannerLine: string | undefined;

  if (h.downTimer > 0) {
    h.downTimer = Math.max(0, h.downTimer - dt);
    h.active = false;
    h.sees = false;
    g.phase = 'idle';
    return { shots };
  }

  const wanted = opts.stars >= HELI_FROM;
  if (!wanted) {
    if (h.active) h.leaving = true;
    h.refuelTimer = 0;
    h.shiftTimer = HELI_SHIFT;
  } else if (!h.active) {
    if (h.refuelTimer > 0) {
      h.refuelTimer -= dt;
      if (h.refuelTimer > 0) {
        h.sees = false;
        g.phase = 'idle';
        return { shots };
      }
      scannerLine = 'AIR-1: Refueled and back on station!';
    }
    // Spawn 140m out and fly in at 27 m/s!
    const ang = (h.phase * 1.7 + 0.9) % (Math.PI * 2);
    h.x = opts.targetX + Math.cos(ang) * HELI_SPAWN;
    h.z = opts.targetZ + Math.sin(ang) * HELI_SPAWN;
    h.heading = Math.atan2(opts.targetX - h.x, opts.targetZ - h.z);
    h.vx = Math.sin(h.heading) * HELI_SPEED * 0.75;
    h.vz = Math.cos(h.heading) * HELI_SPEED * 0.75;
    h.spotX = h.x;
    h.spotZ = h.z;
    h.active = true;
    h.leaving = false;
    h.shiftTimer = HELI_SHIFT;
    g.phase = 'idle';
    g.hasFiredBefore = false;
    if (!scannerLine) scannerLine = 'AIR-1: Chopper on station — spotlight active!';
  } else if (!h.leaving) {
    h.shiftTimer -= dt;
    if (h.shiftTimer <= 0) {
      h.leaving = true;
      h.refuelTimer = HELI_REFUEL;
      scannerLine = 'AIR-1: Bingo fuel — breaking off for 30s refuel!';
    }
  }

  if (!h.active) {
    h.sees = false;
    g.phase = 'idle';
    return { scannerLine, shots };
  }

  h.phase += dt;

  // Goal point: orbit gently ~12m around target when on station, or peel off 220m away when leaving!
  let goalX: number;
  let goalZ: number;
  if (h.leaving) {
    const awayX = h.x - opts.suspectX;
    const awayZ = h.z - opts.suspectZ;
    const awayLen = Math.hypot(awayX, awayZ) || 1;
    goalX = opts.suspectX + (awayX / awayLen) * (HELI_GONE + 40);
    goalZ = opts.suspectZ + (awayZ / awayLen) * (HELI_GONE + 40);
  } else {
    const orbit = h.phase * 0.42;
    goalX = opts.targetX + Math.cos(orbit) * 11;
    goalZ = opts.targetZ + Math.sin(orbit) * 11;
  }

  const dx = goalX - h.x;
  const dz = goalZ - h.z;
  const dist = Math.hypot(dx, dz);
  const wantSpeed = h.leaving ? HELI_SPEED : Math.min(HELI_SPEED, dist * 1.15 + 3.5);
  const wantVx = dist > 0.5 ? (dx / dist) * wantSpeed : 0;
  const wantVz = dist > 0.5 ? (dz / dist) * wantSpeed : 0;

  const dvx = wantVx - h.vx;
  const dvz = wantVz - h.vz;
  const dv = Math.hypot(dvx, dvz);
  const maxDv = HELI_ACCEL * dt;
  if (dv <= maxDv) {
    h.vx = wantVx;
    h.vz = wantVz;
  } else {
    h.vx += (dvx / dv) * maxDv;
    h.vz += (dvz / dv) * maxDv;
  }
  h.x += h.vx * dt;
  h.z += h.vz * dt;

  const spd = Math.hypot(h.vx, h.vz);
  if (spd > 1.2) {
    const targetHeading = Math.atan2(h.vx, h.vz);
    const diff = wrapAngle(targetHeading - h.heading);
    h.heading = wrapAngle(h.heading + Math.max(-2.2 * dt, Math.min(2.2 * dt, diff)));
  }

  if (h.leaving) {
    h.sees = false;
    g.phase = 'idle';
    if (Math.hypot(h.x - opts.suspectX, h.z - opts.suspectZ) >= HELI_GONE) {
      h.active = false;
      h.leaving = false;
    }
    return { scannerLine, shots };
  }

  // Wandering 7.5m spotlight beam (`SPOT_WANDER = 3.5m`)
  const wanderX = Math.sin(h.phase * 1.3) * 3.5 + Math.cos(h.phase * 0.7) * 1.4;
  const wanderZ = Math.cos(h.phase * 1.1) * 3.5 + Math.sin(h.phase * 0.8) * 1.4;
  const desiredSpotX = h.x + (opts.targetX - h.x) * 0.45 + wanderX;
  const desiredSpotZ = h.z + (opts.targetZ - h.z) * 0.45 + wanderZ;
  const spotFollow = Math.min(1, dt * 3.4);
  h.spotX += (desiredSpotX - h.spotX) * spotFollow;
  h.spotZ += (desiredSpotZ - h.spotZ) * spotFollow;

  const spotDist = Math.hypot(opts.suspectX - h.spotX, opts.suspectZ - h.spotZ);
  h.sees =
    spotDist <= SPOT_RADIUS + 2.5 &&
    !opts.smoke.inCloud(opts.suspectX, opts.suspectZ) &&
    hasPoliceLineOfSight(opts.collision, opts.smoke, h.x, h.z, opts.suspectX, opts.suspectZ);

  // Door Gunner (`5★` while caught in spotlight and NOT surrendering unarmed!)
  if (!h.sees || opts.surrendering || opts.stars < HELI_FROM) {
    g.phase = 'idle';
    g.warn = 0;
    return { scannerLine, shots };
  }

  // Lagging tracking aim (`TRACK_RATE = 3.2/s` — lags behind speeding cars!)
  const trackK = Math.min(1, 3.2 * dt);
  if (g.phase === 'idle') {
    g.phase = 'aim';
    const aimDur = g.hasFiredBefore ? 1.6 : 3.0;
    g.timer = aimDur;
    g.aimX = opts.suspectX;
    g.aimZ = opts.suspectZ;
    g.warn = 0;
  } else if (g.phase === 'aim') {
    g.aimX += (opts.suspectX - g.aimX) * trackK;
    g.aimZ += (opts.suspectZ - g.aimZ) * trackK;
    const total = g.hasFiredBefore ? 1.6 : 3.0;
    g.timer -= dt;
    g.warn = Math.max(0, Math.min(1, 1 - g.timer / total));
    if (g.timer <= 0) {
      g.phase = 'burst';
      g.hasFiredBefore = true;
      g.roundsLeft = 6 + (Math.floor(h.phase * 10) % 3); // 6–8 rounds
      g.shotCooldown = 0;
    }
  } else if (g.phase === 'burst') {
    g.aimX += (opts.suspectX - g.aimX) * (trackK * 0.75);
    g.aimZ += (opts.suspectZ - g.aimZ) * (trackK * 0.75);
    g.shotCooldown -= dt;
    while (g.shotCooldown <= 0 && g.roundsLeft > 0) {
      g.shotCooldown += 0.11;
      g.roundsLeft--;
      const ang = (g.roundsLeft * 2.399 + h.phase * 7) % (Math.PI * 2);
      const rad = ((g.roundsLeft * 0.37) % 1) * 1.4;
      shots.push({
        x: g.aimX + Math.cos(ang) * rad,
        z: g.aimZ + Math.sin(ang) * rad,
      });
    }
    if (g.roundsLeft <= 0) {
      g.phase = 'aim';
      g.timer = 1.6;
      g.warn = 0;
    }
  }

  return { scannerLine, shots };
}

// ============================================================================
// 4. Full `CurbsidePoliceForce`: Units, Officers, Spawning, LOS, Roadblocks & Dismissal
// ============================================================================

export type PoliceUnitKind = 'patrol' | 'swat' | 'bike';
export type PoliceUnitRole = 'pursuit' | 'roadblock';

export interface DeployedOfficerState {
  id: number;
  unitSlot: number;
  active: boolean;
  isSwat: boolean;
  skinHex: number;
  x: number;
  z: number;
  vx: number;
  vz: number;
  yaw: number;
  hp: number;
  stunTimer: number;
  /** Knocked flat (thrown off a police bike, v6.2.0): lies on the road this long more, s (`stunTimer` holds them). */
  knocked: number;
  coughTimer: number;
  shootCooldown: number;
  seesPlayer: boolean;
  sightTimer: number;
  mode: 'chase' | 'shoot' | 'returning' | 'roadblock' | 'cough' | 'down';
  /** Attached visual rig managed by `main.ts` (`cop.glb` clone + `AnimationMixer`). */
  visualIndex: number;
}

export interface PoliceVehicleSlot {
  slotIndex: number;
  inDuty: boolean;
  dismissed: boolean;
  dismissWait: number;
  kind: PoliceUnitKind;
  role: PoliceUnitRole;
  archetype: VehicleArchetype;
  paintHex: number;
  aboard: number;
  maxCrew: number;
  phys: PhysicsCarState;
  ai: CurbsidePursuitAI;
  /** Direct building-unobstructed sight from THIS cruiser to suspect (`<= 62m`). */
  direct: boolean;
  seesPlayer: boolean;
  sightTimer: number;
  stallTimer: number;
  carShotCooldown: number;
  searchX: number;
  searchZ: number;
  searchTimer: number;
  roadblockAge: number;
  roadblockOriginX: number;
  roadblockOriginZ: number;
  roadblockDirX: number;
  roadblockDirZ: number;
  /** IDs of officers currently deployed on foot belonging to this cruiser. */
  officerIds: number[];
  carLost: boolean;
  /** A police bike down in a hard crash (v6.2.0, `tipBike`): it lies on its side, its officer thrown off. */
  tipped: boolean;
  /**
   * v6.3.0: its car caught fire and was left to burn (`abandonBurning`): the slot is held for the burning, then
   * burnt-out car until the game lets it go (`releaseHusk`), so it isn't sent out again while still on the road.
   */
  husk: boolean;
}

export interface PoliceStepContext {
  dt: number;
  simTime: number;
  stars: number;
  tracked: boolean;
  /** Last reported location. Low-star dispatch can route here without seeing through walls. */
  lead?: { x: number; z: number } | null;
  suspectX: number;
  suspectZ: number;
  suspectVx: number;
  suspectVz: number;
  suspectHeading: number;
  suspectInCar: boolean;
  suspectArmed: boolean;
  suspectStunned: boolean;
  viewRect: GroundViewRect | null;
  stationBays?: readonly { x: number; z: number; heading: number }[];
  stationPos?: { x: number; z: number };
  graph: RoadGraph;
  collision: CollisionWorld | null;
  smoke?: SmokeSightView;
  otherCars: readonly { x: number; z: number }[];
}

export interface PoliceShotEvent {
  fromX: number;
  fromY: number;
  fromZ: number;
  toX: number;
  toY: number;
  toZ: number;
  isSwat: boolean;
  fromCar: boolean;
  damage: number;
}

const PARKED_INPUT: PursuitInput = { throttle: 0, steer: 0, handbrake: true };

export class CurbsidePoliceForce {
  readonly slots: PoliceVehicleSlot[] = [];
  readonly officers: DeployedOfficerState[] = [];
  readonly heli = createHeliSim();
  readonly gunner = createGunnerSim();

  /** Shared radio target (`police.target` in Original Curbside) — ONLY updated when `seen || tracked`! */
  readonly radioTarget = {
    x: 0,
    z: 0,
    vx: 0,
    vz: 0,
    heading: 0,
    inCar: true,
    seen: false,
    known: false,
  };

  /** True if ANY car, officer, or helicopter currently has unobstructed sight of the suspect. */
  seen = false;
  spawnTimer = FIRST_SPAWN;
  roadblockTimer = 10;
  private rngState = 0x51f2a9c3;

  /**
   * Task 37 (1:1 original `crossingRuntime.ts` `policeEntry`): when a wanted player crosses
   * onto a new map, spawn up to 2 pursuing patrol units right behind them on the crossing road
   * so the chase carries straight off the bridge.
   */
  spawnCrossingPursuit(playerX: number, playerZ: number, heading: number, stars: number): number {
    const want = Math.min(2, Math.max(0, Math.floor(stars)));
    if (want <= 0) return 0;
    const fx = Math.sin(heading);
    const fz = Math.cos(heading);
    this.radioTarget.x = playerX;
    this.radioTarget.z = playerZ;
    this.radioTarget.heading = heading;
    this.radioTarget.known = true;
    this.radioTarget.seen = true;
    this.seen = true;
    let spawned = 0;
    for (let i = 0; i < this.slots.length && spawned < want; i++) {
      const s = this.slots[i];
      if (s.inDuty || s.husk) continue;
      const back = 20 + spawned * 14;
      const sx = playerX - fx * back;
      const sz = playerZ - fz * back;
      s.inDuty = true;
      s.dismissed = false;
      s.dismissWait = 0;
      s.kind = 'patrol';
      s.role = 'pursuit';
      s.archetype = 'police';
      s.paintHex = POLICE_PAINT_HEX;
      s.aboard = 2;
      s.maxCrew = 2;
      s.officerIds.length = 0;
      s.searchTimer = s.stallTimer = 0;
      s.phys = createPhysicsCar('police', sx, sz, heading);
      s.phys.vx = fx * 14;
      s.phys.vz = fz * 14;
      s.ai.reset();
      s.direct = true;
      s.seesPlayer = true;
      s.sightTimer = 0;
      s.carLost = false;
      s.tipped = false;
      s.husk = false;
      spawned++;
    }
    this.spawnTimer = 1.5;
    return spawned;
  }

  /** The cars after the player, as they are now, to go on after them elsewhere ({@link bringPursuit}). */
  pursuing(): CarriedUnit[] {
    return this.slots
      .filter((s) => s.inDuty && !s.dismissed && !s.husk && !s.carLost && !s.tipped && s.officerIds.length === 0)
      .map((s) => ({ archetype: s.archetype, paint: s.paintHex, kind: s.kind, crew: s.aboard, health: s.phys.damage.health, x: s.phys.x, z: s.phys.z, heading: s.phys.heading, vx: s.phys.vx, vz: s.phys.vz }));
  }

  /**
   * The cars that were after the player where they came from ({@link pursuing}, moved to this map), each as it was:
   * the chase goes on without a break. How many there was a car free for.
   */
  bringPursuit(units: readonly CarriedUnit[], player: { x: number; z: number; heading: number }): number {
    let brought = 0;
    for (const u of units) {
      const s = this.slots.find((k) => !k.inDuty && !k.husk);
      if (!s) break;
      s.inDuty = true;
      s.dismissed = false;
      s.dismissWait = 0;
      s.kind = u.kind as PoliceUnitKind;
      s.role = 'pursuit';
      s.archetype = u.archetype as VehicleArchetype;
      s.paintHex = u.paint;
      s.aboard = s.maxCrew = u.crew;
      s.officerIds.length = 0;
      s.searchTimer = s.stallTimer = s.sightTimer = 0;
      s.phys = createPhysicsCar(s.archetype, u.x, u.z, u.heading);
      s.phys.vx = u.vx;
      s.phys.vz = u.vz;
      s.phys.damage.health = Math.min(s.phys.damage.maxHealth, u.health);
      s.ai.reset();
      s.direct = s.seesPlayer = true;
      s.carLost = s.tipped = s.husk = false;
      brought++;
    }
    if (brought > 0) {
      Object.assign(this.radioTarget, { x: player.x, z: player.z, heading: player.heading, known: true, seen: true });
      this.seen = true;
      this.spawnTimer = Math.max(this.spawnTimer, 1.5);
    }
    return brought;
  }

  constructor(poolSlots = 10, officerPoolSlots = 14) {
    for (let i = 0; i < poolSlots; i++) {
      this.slots.push({
        slotIndex: i,
        inDuty: false,
        dismissed: false,
        dismissWait: 0,
        kind: 'patrol',
        role: 'pursuit',
        archetype: 'police',
        paintHex: POLICE_PAINT_HEX,
        aboard: 2,
        maxCrew: 2,
        phys: createPhysicsCar('police', 9999, 9999, 0),
        ai: new CurbsidePursuitAI(),
        direct: false,
        seesPlayer: false,
        sightTimer: (i * 0.07) % (1 / SIGHT_HZ),
        stallTimer: 0,
        carShotCooldown: 1.2 + (i % 3) * 0.5,
        searchX: 0,
        searchZ: 0,
        searchTimer: 0,
        roadblockAge: 0,
        roadblockOriginX: 0,
        roadblockOriginZ: 0,
        roadblockDirX: 0,
        roadblockDirZ: 1,
        officerIds: [],
        carLost: false,
        tipped: false,
        husk: false,
      });
    }

    for (let i = 0; i < officerPoolSlots; i++) {
      this.officers.push({
        id: i,
        unitSlot: -1,
        active: false,
        isSwat: false,
        skinHex: OFFICER_SKINS[i % OFFICER_SKINS.length],
        x: 9999,
        z: 9999,
        vx: 0,
        vz: 0,
        yaw: 0,
        hp: 65,
        stunTimer: 0,
        knocked: 0,
        coughTimer: 0,
        shootCooldown: 0.5,
        seesPlayer: false,
        sightTimer: (i * 0.09) % (1 / SIGHT_HZ),
        mode: 'chase',
        visualIndex: i,
      });
    }
  }

  private rand(): number {
    let x = this.rngState | 0;
    x ^= x << 13;
    x ^= x >>> 17;
    x ^= x << 5;
    this.rngState = x;
    return ((x >>> 0) % 100000) / 100000;
  }

  resetAll(): void {
    for (const s of this.slots) {
      s.inDuty = false;
      s.dismissed = false;
      s.carLost = false;
      s.tipped = false;
      s.husk = false;
      s.officerIds.length = 0;
      resetCarMotion(s.phys);
    }
    for (const o of this.officers) {
      o.active = false;
      o.unitSlot = -1;
    }
    this.heli.active = false;
    this.heli.leaving = false;
    this.heli.downTimer = 0;
    this.heli.hp = 220;
    this.gunner.phase = 'idle';
    this.seen = false;
    this.radioTarget.seen = false;
    this.radioTarget.known = false;
    this.spawnTimer = FIRST_SPAWN;
    this.roadblockTimer = 10;
  }

  /** Number of active non-dismissed pursuit units (`role === 'pursuit'`). */
  get activePursuitCount(): number {
    let n = 0;
    for (const s of this.slots) {
      if (s.inDuty && !s.dismissed && s.role === 'pursuit' && !s.carLost && !s.tipped) n++;
    }
    return n;
  }

  private activeSwatCount(): number {
    let n = 0;
    for (const s of this.slots) {
      if (s.inDuty && !s.dismissed && s.role === 'pursuit' && s.kind === 'swat' && !s.carLost) n++;
    }
    return n;
  }

  private activeBikeCount(): number {
    let n = 0;
    for (const s of this.slots) {
      if (s.inDuty && !s.dismissed && s.kind === 'bike' && !s.carLost) n++;
    }
    return n;
  }

  /** Detach a police car when wrecked or stolen by the player; surviving crew remains on foot! */
  loseCar(slotIndex: number): void {
    const s = this.slots[slotIndex];
    if (!s || !s.inDuty) return;
    s.carLost = true;
    s.aboard = 0;
    // Orphan any deployed officers into independent on-foot strays
    for (const oid of s.officerIds) {
      const o = this.officers[oid];
      if (o && o.active) o.unitSlot = -1;
    }
    s.officerIds.length = 0;
    s.inDuty = false;
    s.dismissed = false;
  }

  private configureSlotArchetype(s: PoliceVehicleSlot, kind: PoliceUnitKind, stars: number): void {
    s.kind = kind;
    s.direct = s.seesPlayer = false;
    s.sightTimer = 0;
    if (kind === 'swat') {
      s.archetype = 'swat';
      s.paintHex = SWAT_PAINT_HEX;
      s.maxCrew = 2;
      s.aboard = 2;
      setCarArchetype(s.phys, 'swat');
      resetDamage(s.phys.damage, VEHICLE_HEALTH.swat);
    } else if (kind === 'bike') {
      s.archetype = 'cop_bike';
      s.paintHex = POLICE_PAINT_HEX;
      s.maxCrew = 1;
      s.aboard = 1;
      setCarArchetype(s.phys, 'cop_bike');
      resetDamage(s.phys.damage, VEHICLE_HEALTH.cop_bike);
    } else {
      const useSuv = stars >= 3 && this.rand() < 0.5;
      s.archetype = useSuv ? 'police_suv' : 'police';
      s.paintHex = POLICE_PAINT_HEX;
      s.maxCrew = 2;
      s.aboard = 2;
      setCarArchetype(s.phys, s.archetype);
      resetDamage(s.phys.damage, VEHICLE_HEALTH[s.archetype]);
    }
  }

  /** Pick an off-screen right-hand road lane `75–140 m` away, biased `65%` ahead on fresh call (`30%` mid-chase). */
  private pickOffscreenSpawn(
    ctx: PoliceStepContext,
    freshCall: boolean,
  ): { x: number; z: number; heading: number; speed: number; edge: RoadEdge | null } | null {
    // A dispatch without visual contact can only send a unit towards the report.
    const target = ctx.stars <= 2 ? this.radioTarget : null;
    const x = target?.x ?? ctx.suspectX;
    const z = target?.z ?? ctx.suspectZ;
    const vx = target?.vx ?? ctx.suspectVx;
    const vz = target?.vz ?? ctx.suspectVz;
    if (ctx.stationBays && ctx.stationBays.length > 0 && this.rand() < 0.25) {
      const bay = ctx.stationBays[Math.floor(this.rand() * ctx.stationBays.length)];
      const bd = Math.hypot(bay.x - x, bay.z - z);
      if (bd >= 55 && bd <= 155 && !isInsideView(bay.x, bay.z, ctx.viewRect, VIEW_MARGIN)) {
        return { x: bay.x, z: bay.z, heading: bay.heading, speed: LEAVE_SPEED, edge: null };
      }
    }

    const edges = ctx.graph.edges;
    if (edges.length === 0) return null;
    const sSpd = Math.hypot(vx, vz);
    const hasTravelDir = sSpd > 3.0;
    const travelX = hasTravelDir ? vx / sSpd : 0;
    const travelZ = hasTravelDir ? vz / sSpd : 0;
    const wantAhead = hasTravelDir && this.rand() < (freshCall ? 0.65 : 0.30);

    let best: { x: number; z: number; heading: number; speed: number; edge: RoadEdge } | null = null;
    let bestScore = -Infinity;

    // The first response has a short dispatch window on a big map. Sample
    // more lanes once instead of spawning reinforcements throughout a search.
    const attempts = freshCall && ctx.stars <= 2 ? 128 : 26;
    for (let attempt = 0; attempt < attempts; attempt++) {
      const edge = edges[Math.floor(this.rand() * edges.length)];
      const t = 0.2 + this.rand() * 0.6;
      const lp = ctx.graph.lanePosition(edge, t, 2.6);
      const dx = lp.x - x;
      const dz = lp.z - z;
      const d = Math.hypot(dx, dz);
      if (d < SPAWN_RANGE[0] || d > SPAWN_RANGE[1]) continue;
      if (isInsideView(lp.x, lp.z, ctx.viewRect, VIEW_MARGIN)) continue;

      // Avoid spawning right on top of another police cruiser
      let crowded = false;
      for (const other of this.slots) {
        if (other.inDuty && Math.hypot(other.phys.x - lp.x, other.phys.z - lp.z) < 11) {
          crowded = true;
          break;
        }
      }
      if (crowded) continue;

      const aheadDot = (dx * travelX + dz * travelZ) / d;
      // Prefer edges pointing roughly toward suspect so rolling cruisers close in naturally!
      const toSuspectDot = (-dx * edge.dx - dz * edge.dz) / d;
      let score = toSuspectDot * 2.0 - Math.abs(d - 98) * 0.015;
      if (wantAhead) score += aheadDot * 2.4;
      if (score > bestScore) {
        bestScore = score;
        best = {
          x: lp.x,
          z: lp.z,
          heading: Math.atan2(edge.dx, edge.dz),
          speed: SPAWN_SPEED,
          edge,
        };
      }
    }
    return best;
  }

  private allocateSlot(view: GroundViewRect | null): PoliceVehicleSlot | null {
    // Prefer completely free slot first; otherwise reclaim a far dismissed slot
    for (const s of this.slots) {
      if (!s.inDuty && !s.husk) return s;
    }
    for (const s of this.slots) {
      if (s.inDuty && s.dismissed && s.officerIds.length === 0 && !isInsideView(s.phys.x, s.phys.z, view)) {
        s.inDuty = false;
        s.dismissed = false;
        return s;
      }
    }
    return null;
  }

  private spawnOfficer(
    unit: PoliceVehicleSlot | null,
    x: number,
    z: number,
    yaw: number,
    isSwat: boolean,
    mode: DeployedOfficerState['mode'] = 'chase',
  ): DeployedOfficerState | null {
    let slot: DeployedOfficerState | null = null;
    for (const o of this.officers) {
      if (!o.active) {
        slot = o;
        break;
      }
    }
    if (!slot) return null;

    slot.active = true;
    slot.unitSlot = unit ? unit.slotIndex : -1;
    slot.isSwat = isSwat;
    slot.x = x;
    slot.z = z;
    slot.vx = 0;
    slot.vz = 0;
    slot.yaw = yaw;
    slot.hp = isSwat ? 95 : 65;
    slot.stunTimer = 0;
    slot.knocked = 0;
    slot.coughTimer = 0;
    slot.shootCooldown = 0.45 + this.rand() * 0.5;
    // A recycled officer needs a fresh sight check from the new position.
    slot.seesPlayer = false;
    slot.sightTimer = 0;
    slot.mode = mode;
    if (unit) unit.officerIds.push(slot.id);
    return slot;
  }

  /**
   * A police bike crashed hard (v6.2.0, 1:1 original `main.ts` `throwRider` + `systems/police.ts`): the bike is
   * left on its side and its officer thrown off by the driver's side, knocked flat `BIKE_OFFICER_DOWN` s, then on
   * foot without a unit. False if it isn't an on-duty bike still up.
   */
  tipBike(slotIndex: number, collision?: CollisionWorld | null): boolean {
    const s = this.slots[slotIndex];
    if (!s || !s.inDuty || s.carLost || s.tipped || s.kind !== 'bike') return false;
    s.tipped = true;
    s.role = 'pursuit';
    if (s.aboard > 0) {
      const door = driverDoorPosition(s.phys);
      const safe = collision ? collision.resolveCircle(door.x, door.z, 0.44) : door;
      const o = this.spawnOfficer(null, safe.x, safe.z, s.phys.heading, false, 'chase');
      if (o) {
        o.stunTimer = BIKE_OFFICER_DOWN;
        o.knocked = BIKE_OFFICER_DOWN;
      }
      s.aboard = 0;
    }
    for (const oid of s.officerIds) {
      const o = this.officers[oid];
      if (o) o.unitSlot = -1;
    }
    s.officerIds.length = 0;
    return true;
  }

  /**
   * v6.3.0, 1:1 original `checkUnits`: the unit's car is on fire: everyone out (beside the driver's door, on foot
   * without a unit) and the car is left to burn (the slot held as a husk). False if it has no car on duty.
   */
  abandonBurning(slotIndex: number, collision?: CollisionWorld | null): boolean {
    const s = this.slots[slotIndex];
    if (!s || !s.inDuty || s.carLost) return false;
    const crew = s.aboard;
    const fx = Math.sin(s.phys.heading);
    const fz = Math.cos(s.phys.heading);
    for (let k = 0; k < crew; k++) {
      const door = driverDoorPosition(s.phys);
      // The second one out of the far side.
      const side = k % 2 === 0 ? 0 : -2 * ((s.phys.body?.halfWidth ?? 0.98) + 0.62);
      const x = door.x + fz * side;
      const z = door.z - fx * side;
      const safe = collision ? collision.resolveCircle(x, z, 0.44) : { x, z };
      this.spawnOfficer(null, safe.x, safe.z, s.phys.heading, s.kind === 'swat', 'chase');
    }
    s.aboard = 0;
    this.loseCar(slotIndex);
    s.husk = true;
    return true;
  }

  /** v6.3.0: the burnt-out car has smouldered out of the way: its slot can be sent out again. */
  releaseHusk(slotIndex: number): void {
    const s = this.slots[slotIndex];
    if (s) s.husk = false;
  }

  /** Deploy `count` officers from stopped cruiser `s` onto safe ground beside its doors! */
  private deployCrew(s: PoliceVehicleSlot, count: number, ctx: PoliceStepContext): void {
    const toDeploy = Math.min(count, s.aboard);
    if (toDeploy <= 0) return;
    const fx = Math.sin(s.phys.heading);
    const fz = Math.cos(s.phys.heading);
    const rx = fz;
    const rz = -fx;

    for (let k = 0; k < toDeploy; k++) {
      const side = k === 0 ? -1 : 1;
      let ox = s.phys.x + rx * (s.kind === 'bike' ? 0.85 : 1.55) * side;
      let oz = s.phys.z + rz * (s.kind === 'bike' ? 0.85 : 1.55) * side;
      if (ctx.collision) {
        const safe = ctx.collision.resolveCircle(ox, oz, 0.44);
        ox = safe.x;
        oz = safe.z;
      }
      const yaw = Math.atan2(ctx.suspectX - ox, ctx.suspectZ - oz);
      const spawned = this.spawnOfficer(s, ox, oz, yaw, s.kind === 'swat', 'chase');
      if (spawned) {
        s.aboard--;
      }
    }
  }

  /** Spawn a physical 2- or 3-car angled roadblock + armed officers behind the barricade (`120–170m` ahead)! */
  private trySpawnRoadblock(ctx: PoliceStepContext): boolean {
    let activeRb = 0;
    for (const s of this.slots) if (s.inDuty && s.role === 'roadblock') activeRb++;
    if (activeRb > 0) return false;

    const site = findRoadblockSite(ctx.graph, ctx.suspectX, ctx.suspectZ, ctx.suspectVx, ctx.suspectVz, ctx.viewRect);
    if (!site) return false;

    const carCount = ctx.stars >= 4 ? 3 : 2;
    const lateralOffsets = carCount === 3 ? [-3.2, 1.4, 5.6] : [-2.4, 2.6];
    const dirX = Math.sin(site.heading);
    const dirZ = Math.cos(site.heading);
    const rightX = dirZ;
    const rightZ = -dirX;

    let placed = 0;
    for (let i = 0; i < carCount; i++) {
      const slot = this.allocateSlot(ctx.viewRect);
      if (!slot) break;
      const useSwat = ctx.stars >= 4 && i === 1;
      this.configureSlotArchetype(slot, useSwat ? 'swat' : 'patrol', ctx.stars);
      slot.inDuty = true;
      slot.dismissed = false;
      slot.carLost = false;
      slot.tipped = false;
      slot.role = 'roadblock';
      slot.officerIds.length = 0;
      slot.roadblockAge = 0;
      slot.roadblockOriginX = site.x;
      slot.roadblockOriginZ = site.z;
      slot.roadblockDirX = dirX;
      slot.roadblockDirZ = dirZ;

      const depthStagger = (i % 2 === 0 ? -1.1 : 1.1);
      const cx = site.x + rightX * lateralOffsets[i] + dirX * depthStagger;
      const cz = site.z + rightZ * lateralOffsets[i] + dirZ * depthStagger;
      // Parked sideways across the road (`±90°` + `0.25 rad` V-chevron toe-in facing approaching suspect!)
      const sideSign = i % 2 === 0 ? 1 : -1;
      const carHeading = wrapAngle(site.heading + sideSign * (Math.PI * 0.5 - 0.25));

      slot.phys.x = cx;
      slot.phys.z = cz;
      resetCarMotion(slot.phys);
      slot.phys.heading = carHeading;
      slot.ai.reset(site.edge);

      // Stand 1 armed officer 3.0m behind each barricade cruiser (facing approaching suspect!)
      const ox = cx + dirX * 3.0;
      const oz = cz + dirZ * 3.0;
      const faceSuspect = wrapAngle(site.heading + Math.PI);
      if (this.spawnOfficer(slot, ox, oz, faceSuspect, useSwat, 'roadblock')) {
        slot.aboard = Math.max(0, slot.aboard - 1);
      }
      placed++;
    }
    return placed > 0;
  }

  /** Advance one simulation frame: staggered building LOS, spawning, roadblocks, crew, pursuit & 5★ chopper! */
  step(ctx: PoliceStepContext): {
    seen: boolean;
    shots: PoliceShotEvent[];
    heliBursts: { x: number; z: number }[];
    scannerLine?: string;
    roadblockSpawned: boolean;
  } {
    const dt = Math.min(0.05, Math.max(0.001, ctx.dt));
    const smoke = ctx.smoke ?? NO_SMOKE;
    const shots: PoliceShotEvent[] = [];
    let scannerLine: string | undefined;
    let roadblockSpawned = false;

    const suspectSpeed = Math.hypot(ctx.suspectVx, ctx.suspectVz);
    const surrendering =
      !ctx.suspectInCar &&
      !ctx.suspectArmed &&
      (suspectSpeed < SURRENDER_SPEED || ctx.suspectStunned);

    // ---- 1. Staggered 4 Hz Line-of-Sight from every active cruiser & officer ----
    const localPatrol = ctx.stars === 1 || ctx.stars === 2;
    const carRange = ctx.stars === 1 ? 38 : ctx.stars === 2 ? 48 : CAR_SIGHT;
    const footRange = ctx.stars === 1 ? 24 : ctx.stars === 2 ? 30 : OFFICER_SIGHT;
    let anySeen = false;
    for (const s of this.slots) {
      // Retire a roadblock when the last roadblock star drops, even if there are no pursuit cars.
      if (ctx.stars < ROADBLOCK_FROM && s.inDuty && s.role === 'roadblock') {
        s.role = 'pursuit';
        s.dismissed = true;
        s.dismissWait = CREW_WAIT;
      }
      if (!s.inDuty || s.dismissed || s.carLost || s.tipped || !s.aboard) {
        s.direct = false;
        s.seesPlayer = false;
        continue;
      }
      const d = Math.hypot(ctx.suspectX - s.phys.x, ctx.suspectZ - s.phys.z);
      s.sightTimer -= dt;
      if (s.sightTimer <= 0) {
        s.sightTimer = 1 / SIGHT_HZ;
        const clear = d <= 72 && hasPoliceLineOfSight(ctx.collision, smoke, s.phys.x, s.phys.z, ctx.suspectX, ctx.suspectZ);
        s.direct = clear;
        // Beyond the immediate vicinity a low-star patrol watches the road ahead.
        const ahead = !localPatrol || d < CAR_PROXIMITY ||
          (ctx.suspectX - s.phys.x) * Math.sin(s.phys.heading) + (ctx.suspectZ - s.phys.z) * Math.cos(s.phys.heading) > 0;
        s.seesPlayer = clear && d <= carRange && ahead && !smoke.inCloud(ctx.suspectX, ctx.suspectZ);
      }
      if (ctx.stars > 0 && s.seesPlayer) anySeen = true;
    }

    for (const o of this.officers) {
      if (!o.active || o.mode === 'down' || o.stunTimer > 0 || o.knocked > 0 ||
          (o.unitSlot >= 0 && this.slots[o.unitSlot].dismissed)) {
        o.seesPlayer = false;
        continue;
      }
      const d = Math.hypot(ctx.suspectX - o.x, ctx.suspectZ - o.z);
      o.sightTimer -= dt;
      if (o.sightTimer <= 0) {
        o.sightTimer = 1 / SIGHT_HZ;
        const ahead = !localPatrol || d < OFFICER_PROXIMITY ||
          (ctx.suspectX - o.x) * Math.sin(o.yaw) + (ctx.suspectZ - o.z) * Math.cos(o.yaw) > 0;
        o.seesPlayer = d <= footRange && ahead &&
          !smoke.inCloud(ctx.suspectX, ctx.suspectZ) && !smoke.inCloud(o.x, o.z) &&
          hasPoliceLineOfSight(ctx.collision, smoke, o.x, o.z, ctx.suspectX, ctx.suspectZ);
      }
      if (ctx.stars > 0 && o.seesPlayer) anySeen = true;
    }

    // ---- 2. Step 5★ Police Helicopter & Lagging Door Gunner ----
    const heliTargetX = this.radioTarget.known ? this.radioTarget.x : ctx.suspectX;
    const heliTargetZ = this.radioTarget.known ? this.radioTarget.z : ctx.suspectZ;
    const heliRes = stepCurbsideHelicopter(this.heli, this.gunner, dt, {
      stars: ctx.stars,
      targetX: heliTargetX,
      targetZ: heliTargetZ,
      suspectX: ctx.suspectX,
      suspectZ: ctx.suspectZ,
      surrendering,
      collision: ctx.collision,
      smoke,
    });
    if (heliRes.scannerLine) scannerLine = heliRes.scannerLine;
    if (ctx.stars > 0 && this.heli.active && this.heli.sees) anySeen = true;

    this.seen = ctx.stars > 0 && anySeen;
    const known = ctx.stars > 0 && (this.seen || ctx.tracked);
    if (localPatrol && !this.seen && ctx.lead) {
      this.radioTarget.x = ctx.lead.x;
      this.radioTarget.z = ctx.lead.z;
      this.radioTarget.vx = this.radioTarget.vz = 0;
    } else if (known) {
      this.radioTarget.x = ctx.suspectX;
      this.radioTarget.z = ctx.suspectZ;
      this.radioTarget.vx = ctx.suspectVx;
      this.radioTarget.vz = ctx.suspectVz;
      this.radioTarget.heading = ctx.suspectHeading;
      this.radioTarget.inCar = ctx.suspectInCar;
    }
    this.radioTarget.seen = this.seen;
    this.radioTarget.known = known;

    // ---- 3. Force Staffing: Dismiss surplus units (`backToPatrol`) & stagger-spawn needed units ----
    const wantUnits = UNITS_BY_STARS[Math.min(5, Math.max(0, ctx.stars))] ?? 0;
    let curPursuit = this.activePursuitCount;

    if (curPursuit > wantUnits) {
      // Dismiss farthest units first -> they wait for officers, switch off sirens, and cruise back to patrol!
      const candidates = this.slots
        .filter((s) => s.inDuty && !s.dismissed && s.role === 'pursuit' && !s.tipped)
        .sort(
          (a, b) =>
            Math.hypot(b.phys.x - ctx.suspectX, b.phys.z - ctx.suspectZ) -
            Math.hypot(a.phys.x - ctx.suspectX, a.phys.z - ctx.suspectZ),
        );
      for (const s of candidates) {
        if (curPursuit <= wantUnits) break;
        s.dismissed = true;
        s.dismissWait = CREW_WAIT;
        curPursuit--;
      }
    } else if (curPursuit < wantUnits && ctx.stars > 0 &&
               (!localPatrol || this.seen || (ctx.tracked && curPursuit === 0))) {
      this.spawnTimer -= dt;
      if (this.spawnTimer <= 0) {
        const freshCall = curPursuit === 0;
        const spawn = this.pickOffscreenSpawn(ctx, freshCall);
        const slot = spawn ? this.allocateSlot(ctx.viewRect) : null;
        if (spawn && slot) {
          const wantSwat = SWAT_BY_STARS[ctx.stars] ?? 0;
          let kind: PoliceUnitKind = 'patrol';
          if (this.activeSwatCount() < wantSwat) {
            kind = 'swat';
          } else if (ctx.stars >= 1 && ctx.stars <= 2 && this.activeBikeCount() < 1 && this.rand() < 0.5) {
            kind = 'bike';
          }
          this.configureSlotArchetype(slot, kind, ctx.stars);
          slot.inDuty = true;
          slot.dismissed = false;
          slot.carLost = false;
          slot.tipped = false;
          slot.role = 'pursuit';
          slot.officerIds.length = 0;
          slot.stallTimer = 0;
          slot.searchTimer = 0;
          resetCarMotion(slot.phys);
          slot.phys.x = spawn.x;
          slot.phys.z = spawn.z;
          slot.phys.heading = spawn.heading;
          slot.phys.vx = Math.sin(spawn.heading) * spawn.speed;
          slot.phys.vz = Math.cos(spawn.heading) * spawn.speed;
          slot.ai.reset(spawn.edge);
          this.spawnTimer = SPAWN_EVERY[ctx.stars] ?? 2.5;
        } else {
          this.spawnTimer = 0.5;
        }
      }
    } else {
      this.spawnTimer = FIRST_SPAWN;
    }

    // ---- 4. Physical `3★+` Multi-Car Roadblocks (`120–170m` ahead off-screen) ----
    if (ctx.stars >= ROADBLOCK_FROM && ctx.suspectInCar) {
      this.roadblockTimer -= dt;
      if (this.roadblockTimer <= 0) {
        if (this.trySpawnRoadblock(ctx)) {
          roadblockSpawned = true;
          this.roadblockTimer = ROADBLOCK_EVERY;
          if (!scannerLine) scannerLine = 'DISPATCH: Units setting up roadblock ahead!';
        } else {
          this.roadblockTimer = 2.0;
        }
      }
    }

    // ---- 5. Step Each Duty Vehicle Slot (Deployment, Recall, Search Combing, Daze, Roadblocks, Patrol Return) ----
    for (const s of this.slots) {
      if (!s.inDuty || s.carLost) continue;

      const distToSuspect = Math.hypot(ctx.suspectX - s.phys.x, ctx.suspectZ - s.phys.z);
      const carSpeed = Math.hypot(s.phys.vx, s.phys.vz);
      const offscreen = !isInsideView(s.phys.x, s.phys.z, ctx.viewRect, 14);

      // A police bike down lies where it fell (nobody aboard) until it's well out of sight.
      if (s.tipped) {
        if (offscreen && distToSuspect > 85) {
          s.inDuty = false;
          s.tipped = false;
          s.dismissed = false;
        }
        continue;
      }

      // Smoke cloud confusion (`Daze`: 1/3 crawl, 1/3 stop, 1/3 wrong turn!)
      if (!s.dismissed && s.role === 'pursuit' && smoke.inCloud(s.phys.x, s.phys.z)) {
        s.ai.triggerSmokeDaze(this.rand());
      }

      // Roadblock pack-up check: once suspect passes 45m beyond roadblock (or 35s elapses), recall crew & join chase!
      if (s.role === 'roadblock' && !s.dismissed) {
        s.roadblockAge += dt;
        const passed =
          (ctx.suspectX - s.roadblockOriginX) * s.roadblockDirX +
          (ctx.suspectZ - s.roadblockOriginZ) * s.roadblockDirZ;
        if (passed > ROADBLOCK_PASSED || s.roadblockAge >= ROADBLOCK_LIFE) {
          s.role = 'pursuit';
          for (const oid of s.officerIds) {
            const o = this.officers[oid];
            if (o && o.active && o.mode !== 'down') o.mode = 'returning';
          }
        }
      }

      // Dismissed unit (`backToPatrol`): recall crew up to `CREW_WAIT = 12s`, then drive calmly off-screen!
      if (s.dismissed) {
        s.dismissWait -= dt;
        for (const oid of s.officerIds) {
          const o = this.officers[oid];
          if (o && o.active && o.mode !== 'down') o.mode = 'returning';
        }
        if (s.dismissWait <= 0 && s.officerIds.length > 0) {
          // Leave stragglers behind if they took >12s, or if no driver aboard leave car
          for (const oid of s.officerIds) {
            const o = this.officers[oid];
            if (o) o.unitSlot = -1;
          }
          s.officerIds.length = 0;
          if (s.aboard === 0) s.aboard = 1;
        }
        if (offscreen && distToSuspect > 85) {
          for (const oid of s.officerIds) {
            const o = this.officers[oid];
            if (o) { o.active = false; o.unitSlot = -1; }
          }
          s.officerIds.length = 0;
          s.inDuty = false;
          s.dismissed = false;
          continue;
        }
      } else {
        // Active duty recycling if fallen >210m behind off-screen or hopelessly wedged off-screen (`6` attempts)
        if (
          s.role === 'pursuit' &&
          s.officerIds.length === 0 &&
          offscreen &&
          (distToSuspect > DESPAWN_RANGE || (s.ai.isHopeless && distToSuspect > 45))
        ) {
          s.inDuty = false;
          this.spawnTimer = Math.min(this.spawnTimer, 0.5);
          continue;
        }

        // Crew Deployment & Recall (`DEPLOY_RANGE = 18m`, `STALL_SECONDS = 2.5s`, `RECALL_RANGE = 14m`)
        if (s.role === 'pursuit' && s.aboard > 0 && s.officerIds.length === 0 && (!localPatrol || s.seesPlayer)) {
          const suspectSlowOrFoot = !ctx.suspectInCar || suspectSpeed < 3.0;
          if (distToSuspect <= DEPLOY_RANGE && carSpeed < 2.8 && suspectSlowOrFoot) {
            const count = ctx.stars === 1 && s.kind !== 'swat' ? 1 : s.aboard;
            this.deployCrew(s, count, ctx);
          } else if (!ctx.suspectInCar && distToSuspect <= FOOT_CHASE_RANGE && carSpeed < STALL_SPEED) {
            s.stallTimer += dt;
            if (s.stallTimer >= STALL_SECONDS) {
              s.stallTimer = 0;
              this.deployCrew(s, s.aboard, ctx);
            }
          } else {
            s.stallTimer = 0;
          }
        } else if (s.role === 'pursuit' && s.officerIds.length > 0) {
          // If suspect jumped in a car and drove >14m away at >4 m/s, recall officers to their cruiser!
          if (ctx.suspectInCar && suspectSpeed > 4.0 && distToSuspect > RECALL_RANGE) {
            for (let k = s.officerIds.length - 1; k >= 0; k--) {
              const o = this.officers[s.officerIds[k]];
              if (!o || !o.active) {
                s.officerIds.splice(k, 1);
                continue;
              }
              const carD = Math.hypot(o.x - s.phys.x, o.z - s.phys.z);
              if (carD > ABANDON_RANGE) {
                // Too far from cruiser -> becomes independent stray officer on foot!
                o.unitSlot = -1;
                s.officerIds.splice(k, 1);
              } else if (o.mode !== 'down') {
                o.mode = 'returning';
              }
            }
          }
        }

        // 4★+ Passenger Window Drive-By Shooting (`CAR_SHOT_RANGE = 20m`, `CAR_SHOT_EVERY = 2.2s`)
        if (
          ctx.stars >= 4 &&
          s.role === 'pursuit' &&
          s.aboard > 0 &&
          s.officerIds.length === 0 &&
          s.seesPlayer &&
          !surrendering &&
          distToSuspect <= CAR_SHOT_RANGE
        ) {
          s.carShotCooldown -= dt;
          if (s.carShotCooldown <= 0) {
            s.carShotCooldown = CAR_SHOT_EVERY * (0.85 + this.rand() * 0.3);
            const spread = (this.rand() - 0.5) * 1.1;
            shots.push({
              fromX: s.phys.x,
              fromY: 1.15,
              fromZ: s.phys.z,
              toX: ctx.suspectX + spread,
              toY: ctx.suspectInCar ? 0.85 : 1.05,
              toZ: ctx.suspectZ + (this.rand() - 0.5) * 1.1,
              isSwat: s.kind === 'swat',
              fromCar: true,
              damage: s.kind === 'swat' ? 7 : 5,
            });
          }
        }
      }
    }

    // ---- 6. Step All Active On-Foot Officers (Chase, Re-board, Cuff/Surrender, 3★+ Shooting, Smoke Cough) ----
    for (const o of this.officers) {
      if (!o.active) continue;

      const dist = Math.hypot(ctx.suspectX - o.x, ctx.suspectZ - o.z);
      const offscreen = !isInsideView(o.x, o.z, ctx.viewRect, 12);

      // Despawn stray/downed officers far behind & off-screen (`OFFICER_DESPAWN = 90m`)
      if ((o.unitSlot < 0 || o.mode === 'down') && offscreen && dist > (o.mode === 'down' ? 45 : OFFICER_DESPAWN)) {
        o.active = false;
        o.unitSlot = -1;
        continue;
      }

      if (o.mode === 'down') continue;

      if (o.hp <= 0) {
        o.mode = 'down';
        if (o.unitSlot >= 0) {
          const u = this.slots[o.unitSlot];
          const idx = u ? u.officerIds.indexOf(o.id) : -1;
          if (u && idx >= 0) u.officerIds.splice(idx, 1);
          o.unitSlot = -1;
        }
        continue;
      }

      if (o.knocked > 0) o.knocked = Math.max(0, o.knocked - dt);
      if (o.stunTimer > 0) {
        o.stunTimer = Math.max(0, o.stunTimer - dt);
        o.vx = o.vz = 0;
        continue;
      }

      // Thick smoke makes on-foot officers stop and cough!
      if (smoke.inCloud(o.x, o.z)) {
        o.coughTimer = 1.2;
      }
      if (o.coughTimer > 0) {
        o.coughTimer = Math.max(0, o.coughTimer - dt);
        o.mode = 'cough';
        o.vx = o.vz = 0;
        continue;
      } else if (o.mode === 'cough') {
        o.mode = 'chase';
      }

      // Returning to board cruiser
      if (o.mode === 'returning') {
        const u = o.unitSlot >= 0 ? this.slots[o.unitSlot] : null;
        if (!u || !u.inDuty || u.carLost) {
          o.unitSlot = -1;
          o.mode = 'chase';
        } else {
          const cdx = u.phys.x - o.x;
          const cdz = u.phys.z - o.z;
          const cd = Math.hypot(cdx, cdz);
          if (cd < 2.35) {
            // Climbed back inside cruiser!
            u.aboard = Math.min(u.maxCrew, u.aboard + 1);
            const idx = u.officerIds.indexOf(o.id);
            if (idx >= 0) u.officerIds.splice(idx, 1);
            o.active = false;
            o.unitSlot = -1;
            continue;
          }
          const runSpd = 5.6;
          o.vx = (cdx / cd) * runSpd;
          o.vz = (cdz / cd) * runSpd;
          o.x += o.vx * dt;
          o.z += o.vz * dt;
          o.yaw = Math.atan2(cdx, cdz);
          if (ctx.collision) {
            const res = ctx.collision.resolveCircle(o.x, o.z, 0.42);
            if (res.hit) { o.x = res.x; o.z = res.z; }
          }
          continue;
        }
      }

      // Roadblock officer standing behind barricade aiming up the road (breaks into chase/shoot if close!)
      if (o.mode === 'roadblock') {
        o.vx = o.vz = 0;
        if (dist < 42) {
          o.yaw = Math.atan2(ctx.suspectX - o.x, ctx.suspectZ - o.z);
          if (ctx.stars >= 3 && o.seesPlayer && !surrendering && dist > SHOOT_FROM) {
            o.shootCooldown -= dt;
            if (o.shootCooldown <= 0) {
              o.shootCooldown = o.isSwat ? 0.34 : 0.95;
              shots.push({
                fromX: o.x,
                fromY: 1.32,
                fromZ: o.z,
                toX: ctx.suspectX + (this.rand() - 0.5) * 0.9,
                toY: ctx.suspectInCar ? 0.85 : 1.05,
                toZ: ctx.suspectZ + (this.rand() - 0.5) * 0.9,
                isSwat: o.isSwat,
                fromCar: false,
                damage: o.isSwat ? 6 : 8,
              });
            }
          }
        }
        continue;
      }

      // Cuff only at one and two stars, even if the player has a weapon equipped.
      const mayShoot = ctx.stars >= 3 && o.seesPlayer && dist > SHOOT_FROM && dist <= OFFICER_SIGHT && !surrendering;

      const goalX = this.radioTarget.known ? this.radioTarget.x : o.x;
      const goalZ = this.radioTarget.known ? this.radioTarget.z : o.z;
      const gdx = goalX - o.x;
      const gdz = goalZ - o.z;
      const gd = Math.hypot(gdx, gdz);

      if (mayShoot) {
        o.mode = 'shoot';
        o.yaw = Math.atan2(ctx.suspectX - o.x, ctx.suspectZ - o.z);
        // Advance slowly while firing if far (`> 16m`), plant feet within `16m`
        if (gd > 16) {
          o.vx = (gdx / gd) * 2.4;
          o.vz = (gdz / gd) * 2.4;
          o.x += o.vx * dt;
          o.z += o.vz * dt;
        } else {
          o.vx = o.vz = 0;
        }
        o.shootCooldown -= dt;
        if (o.shootCooldown <= 0) {
          o.shootCooldown = o.isSwat ? 0.28 + this.rand() * 0.14 : 0.85 + this.rand() * 0.35;
          const jitter = o.isSwat ? 0.85 : 0.7;
          shots.push({
            fromX: o.x,
            fromY: 1.32,
            fromZ: o.z,
            toX: ctx.suspectX + (this.rand() - 0.5) * jitter,
            toY: ctx.suspectInCar ? 0.85 : 1.05,
            toZ: ctx.suspectZ + (this.rand() - 0.5) * jitter,
            isSwat: o.isSwat,
            fromCar: false,
            damage: o.isSwat ? 5 : 8,
          });
        }
      } else {
        o.mode = 'chase';
        if (ctx.stars === 0) {
          // Calm down once wanted level clears
          o.vx = o.vz = 0;
        } else if (gd > 0.95) {
          const sprintSpd = ctx.stars === 1 ? 4.3 : ctx.stars === 2 ? 5 : o.isSwat ? 5.3 : 5.75;
          o.vx = (gdx / gd) * sprintSpd;
          o.vz = (gdz / gd) * sprintSpd;
          o.x += o.vx * dt;
          o.z += o.vz * dt;
          o.yaw = Math.atan2(gdx, gdz);
        } else {
          o.vx = o.vz = 0;
          if (this.radioTarget.known) o.yaw = Math.atan2(gdx, gdz);
        }
      }

      if (ctx.collision) {
        const res = ctx.collision.resolveCircle(o.x, o.z, 0.42);
        if (res.hit) {
          o.x = res.x;
          o.z = res.z;
        }
      }
    }

    return {
      seen: this.seen,
      shots,
      heliBursts: heliRes.shots,
      scannerLine,
      roadblockSpawned,
    };
  }

  /**
   * Compute vehicle driving controls for duty cruiser `s` (`police.ts` `drive`):
   *  - PARKED when acting as a roadblock OR when officers are deployed on foot (`nobody at the wheel`!)
   *  - Calm lane-following street patrol (`13 m/s`) when `s.dismissed` (`backToPatrol`)
   *  - Independent random Search-Circle combing (`searchSpot`) when `!radioTarget.known`
   *  - Masked `seen = radioTarget.seen && s.direct` so building-occluded cruisers route via road lanes!
   */
  driveSlot(
    s: PoliceVehicleSlot,
    stars: number,
    dt: number,
    graph: RoadGraph,
    otherCars: readonly { x: number; z: number }[],
    suspectBody?: PhysicsCarState['body'],
  ): PursuitInput {
    if (!s.inDuty || s.carLost) return PARKED_INPUT;

    // Parked: roadblock barricade OR officers out on foot (`u.officers.length > 0 || u.aboard === 0`)!
    if (s.role === 'roadblock' || s.officerIds.length > 0 || s.aboard === 0) {
      return PARKED_INPUT;
    }

    // Dismissed unit returning calmly to street patrol (`backToPatrol`)
    if (s.dismissed || stars <= 0) {
      const fwdGoalX = s.phys.x + Math.sin(s.phys.heading) * 60;
      const fwdGoalZ = s.phys.z + Math.cos(s.phys.heading) * 60;
      const ctrl = s.ai.step(
        s.phys,
        { x: fwdGoalX, z: fwdGoalZ, vx: 0, vz: 0, heading: s.phys.heading, inCar: true, seen: false, known: false },
        1,
        s.slotIndex,
        dt,
        graph,
        otherCars,
      );
      const cfx = Math.sin(s.phys.heading), cfz = Math.cos(s.phys.heading);
      const vF = s.phys.vx * cfx + s.phys.vz * cfz;
      return {
        throttle: vF > 13.5 ? -0.25 : Math.min(0.55, ctrl.throttle),
        steer: ctrl.steer,
        handbrake: false,
      };
    }

    // Lost suspect (`!radioTarget.known`): each cruiser independently combs random spots in `searchRadius(stars)`!
    if (!this.radioTarget.known) {
      const r = searchRadiusForStars(stars);
      s.searchTimer -= dt;
      const outOfArea = Math.hypot(s.searchX - this.radioTarget.x, s.searchZ - this.radioTarget.z) > r;
      const reached = Math.hypot(s.phys.x - s.searchX, s.phys.z - s.searchZ) < 15;
      if (s.searchTimer <= 0 || outOfArea || reached) {
        const spot = pickSearchSpot({
          targetX: this.radioTarget.x,
          targetZ: this.radioTarget.z,
          heading: this.radioTarget.heading,
          radius: r,
          slotIndex: s.slotIndex,
          slotCount: Math.max(1, this.slots.length),
          r1: this.rand(),
          r2: this.rand(),
        });
        s.searchX = spot.x;
        s.searchZ = spot.z;
        s.searchTimer = 20;
      }
      return s.ai.step(
        s.phys,
        {
          x: s.searchX,
          z: s.searchZ,
          vx: 0,
          vz: 0,
          heading: this.radioTarget.heading,
          inCar: this.radioTarget.inCar,
          seen: false,
          known: false,
        },
        stars,
        s.slotIndex,
        dt,
        graph,
        otherCars,
      );
    }

    // Shared radio coordinates, but ONLY `s.direct` (clear building LOS from THIS cruiser) unlocks straight `chase/pit/ram/box`!
    return s.ai.step(
      s.phys,
      {
        x: this.radioTarget.x,
        z: this.radioTarget.z,
        vx: this.radioTarget.vx,
        vz: this.radioTarget.vz,
        heading: this.radioTarget.heading,
        inCar: this.radioTarget.inCar,
        body: suspectBody,
        seen: stars <= 2 ? s.seesPlayer : this.radioTarget.seen && s.direct,
        known: true,
      },
      stars,
      s.slotIndex,
      dt,
      graph,
      otherCars,
    );
  }
}
