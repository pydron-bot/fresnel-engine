/**
 * Fresnel Engine — `vehicleDamage` (`src/physics/vehicleDamage.ts`): 1:1 port of Original Curbside's vehicle damage
 * (`curbside/src/systems/damage.ts`), with the blast and fire rules of `game/combat.ts` (`blast`, `stepFires`,
 * `vehicleExploded`), the wreck's smoulder of `render/fxDriving.ts` / `render/sceneCensus.ts`, the bodywork look of
 * `main.ts` (`mesh.damage`) and the per-car wear roll of `render/vehicleBatch.ts` (`carWear`, `wearRoll`). Pure logic,
 * no three.js.
 *
 * Impacts wear health down; at `SMOKE_AT` of its max a car smokes, at `FIRE_AT` it catches fire for good and burns
 * down at `BURN_RATE` of its max per second (from `FIRE_AT`: `FIRE_AT / BURN_RATE` = 4.44 s to get out), then
 * explodes: a `BLASTS.car` blast (9 m: hurts, shoves, and sets cars within `igniteRadius` 4.8 m of it alight on a
 * short fuse, so a jam goes up in a rippling chain) and a charred wreck that burns out over `WRECK_FLAMES` s and
 * smoulders to `WRECK_SMOULDER` s. In a car-on-car crash the rammer takes less than the car it hits, the heavier car
 * less than the lighter; the player's own car takes `PLAYER_CRASH_SHARE` of crash damage. Burst tyres (a stinger:
 * `physics/stinger.ts`) live on the same state (`flat`, `pull`: `stepVehicle`'s `tyres`), so a fresh state mends them.
 */

export interface DamageState {
  health: number;
  maxHealth: number;
  burning: boolean;
  wrecked: boolean;
  /** Sim time the player last damaged it (rammed, shot, blew up next to it); -Infinity if never. */
  lastPlayerHit: number;
  /** Share of each hit it takes (the BODYWORK perk on the player's car); 1 if left out. */
  taken?: number;
  /** Burst tyres (`stepVehicle`'s `tyres`): left out until a stinger, a fresh state mends them. */
  flat?: number;
  pull?: number;
}

export type DamageStage = 'ok' | 'smoking' | 'burning' | 'wrecked';

/** Fractions of max health. */
export const SMOKE_AT = 0.6;
export const FIRE_AT = 0.2;
/** Health lost per second while on fire (as a fraction of max): ~4.5 s to get out from FIRE_AT. */
export const BURN_RATE = 0.045;
/** Seconds from catching fire at FIRE_AT to the explosion (the doom timer): FIRE_AT / BURN_RATE. */
export const DOOM_SECONDS = FIRE_AT / BURN_RATE;
/** A wreck counts as the player's doing if they hurt it within this many seconds. */
export const ATTRIBUTION_SECONDS = 10;
/** Impacts below this speed (m/s) are free: parking taps, scrapes, glancing touches. */
export const IMPACT_THRESHOLD = 6;
export const DAMAGE_PER_MS = 2.6;
/** In a car-on-car crash each car takes at least this share; the rest by who brought the speed. */
export const RAMMER_SHARE = 0.3;
/** The player's own car takes this share of crash damage (walls and cars; not landings, blasts or bullets). */
export const PLAYER_CRASH_SHARE = 0.6;

export function createDamage(maxHealth = 100): DamageState {
  return { health: maxHealth, maxHealth, burning: false, wrecked: false, lastPlayerHit: -Infinity };
}

/** Mend `d` in place as a fresh `createDamage(maxHealth)` would be (a recycled car, a respray): flats too. */
export function resetDamage(d: DamageState, maxHealth = d.maxHealth): void {
  d.health = d.maxHealth = maxHealth;
  d.burning = false;
  d.wrecked = false;
  d.lastPlayerHit = -Infinity;
  d.flat = undefined;
  d.pull = undefined;
}

/** Remember that the player just hurt this vehicle (for blame when it blows up). */
export function markPlayerHit(d: DamageState, now: number): void {
  d.lastPlayerHit = now;
}

/** Did the player damage it recently enough to take the credit (or blame)? */
export function blamesPlayer(d: DamageState, now: number): boolean {
  return now - d.lastPlayerHit <= ATTRIBUTION_SECONDS;
}

/** Damage from hitting something at `impactSpeed` (m/s along the contact normal). */
export function impactDamage(impactSpeed: number): number {
  return Math.max(0, impactSpeed - IMPACT_THRESHOLD) * DAMAGE_PER_MS;
}

/**
 * One car's damage from a car-on-car crash: `own` and `other` are the closing speed each car brought
 * (`CarContact.closingA/B`), masses relative. Ramming a parked car costs the rammer 30% of what the parked car
 * takes; a head-on between equals costs each 65%; a van shrugs off a compact.
 */
export function crashDamage(impact: number, own: number, other: number, ownMass = 1, otherMass = 1): number {
  const base = impactDamage(impact);
  if (base <= 0) return 0;
  const total = Math.max(0, own) + Math.max(0, other);
  const fromOther = total > 1e-6 ? Math.max(0, other) / total : 0.5;
  const mass = Math.min(1.4, Math.max(0.7, Math.sqrt(otherMass / ownMass)));
  return base * (RAMMER_SHARE + (1 - RAMMER_SHARE) * fromOther) * mass;
}

export function applyDamage(d: DamageState, amount: number): void {
  if (d.wrecked || amount <= 0) return;
  d.health = Math.max(0, d.health - amount * (d.taken ?? 1));
  if (d.health <= d.maxHealth * FIRE_AT) d.burning = true;
}

/** Set it alight on a short fuse: burning, with at most `fuse` seconds of burning left (a blast next to it). */
export function ignite(d: DamageState, fuse: number): void {
  if (d.wrecked) return;
  d.burning = true;
  d.health = Math.min(d.health, Math.max(0.001, fuse * d.maxHealth * BURN_RATE));
}

/** Burn down; returns true on the step the vehicle explodes. */
export function stepDamage(d: DamageState, dt: number): boolean {
  if (d.wrecked) return false;
  if (d.burning) d.health -= d.maxHealth * BURN_RATE * dt;
  if (d.health <= 0) {
    d.health = 0;
    d.burning = false;
    d.wrecked = true;
    return true;
  }
  return false;
}

export function damageStage(d: DamageState): DamageStage {
  if (d.wrecked) return 'wrecked';
  if (d.burning) return 'burning';
  if (d.health <= d.maxHealth * SMOKE_AT) return 'smoking';
  return 'ok';
}

/** Seconds of burning left before it explodes (Infinity when not burning; 0 once wrecked). */
export function burnLeft(d: DamageState): number {
  if (d.wrecked) return 0;
  if (!d.burning) return Infinity;
  return d.health / (d.maxHealth * BURN_RATE);
}

/**
 * The bodywork's look (original `main.ts` `mesh.damage`): dents and scratches as it takes damage, at their worst as
 * it catches fire, 0..1.
 */
export function bodyworkDamage(d: DamageState): number {
  return Math.min(1, Math.max(0, (1 - d.health / d.maxHealth) / (1 - FIRE_AT)));
}

// --- Blasts and fire (original `game/combat.ts`) ------------------------------------------------------------

/** What a blast does: a car going up, a grenade, a rocket. */
export interface BlastSpec {
  /** Cars, people and the player inside this are hurt, m. */
  readonly radius: number;
  /** Damage to a car at the centre (falls off to 0 at the radius). */
  readonly carDamage: number;
  /** Cars this close (to their nearest part) catch fire on a short fuse, m. */
  readonly igniteRadius: number;
  /** Damage to the player on foot at the centre. */
  readonly playerDamage: number;
  /** Damage to a pedestrian at the centre (100 HP each). */
  readonly pedDamage: number;
  /** Shove on cars at the centre, m/s. */
  readonly push: number;
}

export const BLASTS = {
  car: { radius: 9, carDamage: 85, igniteRadius: 4.8, playerDamage: 60, pedDamage: 120, push: 9 },
  grenade: { radius: 8, carDamage: 105, igniteRadius: 3.2, playerDamage: 70, pedDamage: 150, push: 9 },
  rocket: { radius: 10, carDamage: 160, igniteRadius: 5.5, playerDamage: 90, pedDamage: 200, push: 13 },
} as const satisfies Record<string, BlastSpec>;

export type BlastKind = keyof typeof BLASTS;

/** Explosion falloff: full damage at the centre, none at `radius`. */
export function blastFalloff(distance: number, radius: number, max: number): number {
  return distance >= radius ? 0 : max * (1 - distance / radius);
}

/** A blast that sets the player's own car alight leaves at least this long (+ up to 1 s) to get out, s. */
export const PLAYER_CAR_FUSE = 3;
/** Any other car set alight by a blast goes up after CHAIN_FUSE_MIN + rand × CHAIN_FUSE_SPREAD s. */
export const CHAIN_FUSE_MIN = 0.5;
export const CHAIN_FUSE_SPREAD = 1.4;
/** A sticky charge going off on a car: it goes up on a breath of a fuse (original `systems/charges.ts`). */
export const DETONATE_FUSE = 0.05;
/** Explosions further than this from the player don't score KABOOM, m. */
export const BOOM_SCORE_RANGE = 60;
/** A molotov's fire: radius (m), life (s), and damage per second to cars in it (original `projectiles.ts`, `combat.ts`). */
export const FIRE_RADIUS = 3.2;
export const FIRE_LIFE = 6;
export const FIRE_CAR_DPS = 12;
/** A fire's reach `age` s after it caught: the fuel spreads out quickly (original `stepFires`). */
export function fireReach(radius: number, age: number): number {
  return radius * Math.min(1, 0.4 + age * 3);
}

/**
 * One car caught in a blast (original `Combat.blast`, per vehicle). `distance`: from the blast to the car's nearest
 * part (`nearestPart`). Within `igniteRadius` it catches fire on a short fuse (the player's own car, `ownCar`, on
 * `PLAYER_CAR_FUSE` + rand: time to bail), else it takes the falloff damage. Returns the shove (m/s, away from the
 * blast's centre: divide by the car's mass), 0 outside the radius. A wrecked car is left alone.
 */
export function blastVehicle(d: DamageState, distance: number, b: BlastSpec, ownCar: boolean, rand: () => number, byPlayer: boolean, now: number): number {
  if (d.wrecked || distance >= b.radius) return 0;
  const dmg = blastFalloff(distance, b.radius, b.carDamage);
  if (distance < b.igniteRadius) ignite(d, ownCar ? PLAYER_CAR_FUSE + rand() : CHAIN_FUSE_MIN + rand() * CHAIN_FUSE_SPREAD);
  else applyDamage(d, dmg);
  // A chain reaction is still the player's doing.
  if (byPlayer) markPlayerHit(d, now);
  return (dmg / b.carDamage) * b.push;
}

// --- The wreck (original `render/fxDriving.ts` `damage`, `render/sceneCensus.ts`) -----------------------------

/** A wreck's flames die down over this long after the blast, s. */
export const WRECK_FLAMES = 6;
/** Embers fly off a wreck this long, s. */
export const WRECK_EMBERS = 10;
/** A wreck smoulders (smoke) this long after the blast, s. */
export const WRECK_SMOULDER = 25;
/** A wreck's flames `age` s after it blew up, 0..1 (1 at the blast, 0 from WRECK_FLAMES). */
export function wreckFlames(age: number): number {
  return Math.max(0, 1 - age / WRECK_FLAMES);
}

/**
 * Damaged-car effect rates per second (original `fxDriving.damage`): a smoking car's smoke puffs (and their size),
 * a burning car's flames and smoke, a wreck's flames and smoke while it smoulders. `wreckAge` only matters once
 * wrecked; past `WRECK_SMOULDER` everything is 0.
 */
export interface DamageFxRates {
  smoke: number;
  smokeSize: number;
  fire: number;
  /** Fire glow under it, 0..1. */
  glow: number;
  embers: number;
}

export function damageFxRates(d: DamageState, wreckAge: number, out: DamageFxRates): DamageFxRates {
  out.smoke = out.smokeSize = out.fire = out.glow = out.embers = 0;
  const stage = damageStage(d);
  if (stage === 'smoking') {
    const hurt = 1 - d.health / d.maxHealth;
    out.smoke = 8 + 16 * hurt;
    out.smokeSize = 0.15 + hurt * 0.4;
  } else if (stage === 'burning') {
    out.fire = 42;
    out.smoke = 15;
    out.smokeSize = 0.9;
    out.embers = 6;
    out.glow = 1;
  } else if (stage === 'wrecked' && wreckAge < WRECK_SMOULDER) {
    const flames = wreckFlames(wreckAge);
    out.fire = 34 * flames;
    out.smoke = 4 + 8 * flames;
    out.smokeSize = 0.75;
    out.embers = wreckAge < WRECK_EMBERS ? 5 : 0;
    out.glow = flames;
  }
  return out;
}

// --- Wear (original `render/vehicleBatch.ts`) ----------------------------------------------------------------

/** Cars kept clean by default: the services' fleets and the limo. */
export const KEPT_CLEAN: readonly string[] = ['police', 'police_suv', 'swat', 'ambulance', 'firetruck', 'cop_bike', 'limo'];

/**
 * How worn a car looks from a roll in [0, 1): most a little grimy (0.05..0.35), one in five properly dirty
 * (0.4..0.7), one in ten a rusting beater (0.75..1: rust shows from 0.55); fleets and the limo kept clean (< 0.15).
 */
export function carWear(archetype: string, r: number, keptClean: readonly string[] = KEPT_CLEAN): number {
  if (keptClean.includes(archetype)) return r * 0.15;
  if (r < 0.7) return 0.05 + (r / 0.7) * 0.3;
  if (r < 0.9) return 0.4 + ((r - 0.7) / 0.2) * 0.3;
  return 0.75 + ((r - 0.9) / 0.1) * 0.25;
}

/** The original's wear roll for the `n`-th car made (a hashed counter: the same cars look the same run to run). */
export function wearRoll(n: number): number {
  let h = (n * 0x85ebca6b + 0x2545f491) >>> 0;
  h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d) >>> 0;
  h = Math.imul(h ^ (h >>> 12), 0x297a2d39) >>> 0;
  return ((h ^ (h >>> 15)) >>> 0) / 4294967296;
}

/** The per-car seed the wear shader reads (`aWear.z`) from its linear paint and wear. */
export function wearSeed(paintR: number, paintB: number, wear: number): number {
  return paintR * 7.13 + paintB * 3.71 + wear * 11.3;
}
