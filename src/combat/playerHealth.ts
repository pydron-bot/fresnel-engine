/**
 * Fresnel Engine — `playerHealth` (`src/combat/playerHealth.ts`): 1:1 port of Original Curbside's player health
 * model (`curbside/src/game/player.ts` `Player.hurt` / `addArmour` / `helpedUp` / `ownCarExploded` / `step` /
 * `respawn`, with the damage amounts of `game/combat.ts`, `systems/damage.ts`, `world/pickups.ts` and `main.ts`).
 * Pure logic, no three.js.
 *
 * Health (0..`maxHealth`, 100 unless raised by upgrades) is the player's life; body armour (0..`MAX_ARMOUR`, none
 * at the start of a life) soaks up every hit first. Out of the fight for `REGEN_DELAY` s, a wounded player creeps
 * back up to `REGEN_TO` at `REGEN_RATE` per second (never past it). At 0 they're dead until `respawn`, which brings
 * them back with full `maxHealth` and no armour. A vehicle's health is separate: in a car, hits go to the car (the
 * game's own damage state); the player is hurt there only when the car blows up under them
 * (`OWN_CAR_BLAST_DAMAGE`, once: they're thrown clear rather than also caught in the blast).
 */

export const MAX_HEALTH = 100;
/** Body armour soaks up damage before health does, up to this much. */
export const MAX_ARMOUR = 100;
/** Out of the fight this long (s), health creeps back up to REGEN_TO at REGEN_RATE per second. */
export const REGEN_DELAY = 6;
export const REGEN_TO = 40;
export const REGEN_RATE = 4;
/** Your own car blowing up under you: thrown clear, hurt and dazed (once, not also hit by the blast). */
export const OWN_CAR_BLAST_DAMAGE = 35;
/** …thrown out of the driver's side at this speed (m/s), and down this long (s). */
export const OWN_CAR_THROW_SPEED = 4;
export const OWN_CAR_STUN = 2.5;

/** NPCs (original `game/combat.ts`): a punch on the player, a bullet into the player (one from beyond NPC_FAR m hits for NPC_FAR_DAMAGE). */
export const NPC_PUNCH_DAMAGE = 9;
export const NPC_SHOT_DAMAGE = 8;
export const NPC_FAR = 14;
export const NPC_FAR_DAMAGE = 6;
/** NPC bullets hurt cars this much less than people (police chases stay survivable): a round into a car is NPC_SHOT_DAMAGE × this. */
export const NPC_VEHICLE_SHARE = 0.45;
/** The helicopter's door gun: a round into the player on foot; into a car (its health, not the player's). */
export const HELI_FOOT_DAMAGE = 6;
export const HELI_CAR_DAMAGE = 4;
/** Standing in fire: this much per second, dealt in ticks this long apart (s). */
export const FIRE_PLAYER_DPS = 14;
export const FIRE_PLAYER_TICK = 0.3;
/** Crates (original `world/pickups.ts`): health (to maxHealth) and armour (to MAX_ARMOUR). */
export const HEALTH_PICKUP = 50;
export const ARMOUR_PICKUP = 50;
/** Certain death (the shark's bite): more than any health and armour. */
export const LETHAL = 1e6;

/** The player's damage from the shot of an NPC standing `distance` m away. */
export function npcShotDamage(distance: number): number {
  return distance > NPC_FAR ? NPC_FAR_DAMAGE : NPC_SHOT_DAMAGE;
}

/** Explosion falloff (original `systems/damage.ts`): full damage at the centre, none at `radius`. */
export function blastDamage(distance: number, radius = 9, max = 85): number {
  return distance >= radius ? 0 : max * (1 - distance / radius);
}

/** One hit taken (the original's 'playerHurt' event). */
export interface PlayerHurtEvent {
  /** The hit's full size, before armour. */
  amount: number;
  /** Health and armour after it. */
  health: number;
  armour: number;
  /** How much of it the armour took. */
  absorbed: number;
}

export interface PlayerHealthHooks {
  /** Every hit that lands (god mode included: the flash and shake still play, health doesn't move). */
  onHurt?: (e: PlayerHurtEvent) => void;
  /** Health reached 0 (once per life). */
  onDied?: () => void;
}

export class PlayerHealth {
  health = MAX_HEALTH;
  /** Health a life starts with (raised by TOUGH SKIN and the like: `setMaxHealth`). */
  maxHealth = MAX_HEALTH;
  /** Body armour, 0..MAX_ARMOUR: takes every hit first. Lost on death. */
  armour = 0;
  /** Seconds since the last hit (for the slow regen). */
  sinceHurt = Infinity;
  /** God mode: hurt() never takes health or armour. */
  invulnerable = false;
  /** Held after an arrest: nothing hurts. */
  arrested = false;
  private dead = false;

  constructor(private readonly hooks: PlayerHealthHooks = {}) {}

  get alive(): boolean {
    return !this.dead;
  }

  /** Health as a share of this life's maximum, 0..1 (what the bar shows). */
  get share(): number {
    return this.maxHealth > 0 ? this.health / this.maxHealth : 0;
  }

  /**
   * Take damage (not while dead or held); armour soaks it up first. Returns true if it killed.
   */
  hurt(amount: number): boolean {
    if (this.dead || this.arrested || !(amount > 0)) return false;
    if (this.invulnerable) {
      this.sinceHurt = 0;
      this.hooks.onHurt?.({ amount, health: this.health, armour: this.armour, absorbed: 0 });
      return false;
    }
    const absorbed = Math.min(this.armour, amount);
    this.armour -= absorbed;
    this.health = Math.max(0, this.health - (amount - absorbed));
    this.sinceHurt = 0;
    this.hooks.onHurt?.({ amount, health: this.health, armour: this.armour, absorbed });
    if (this.health > 0) return false;
    this.dead = true;
    this.hooks.onDied?.();
    return true;
  }

  /** Put on body armour (a crate, the shop, a perk). Returns how much was taken: 0 when already full. */
  addArmour(amount: number): number {
    const added = Math.max(0, Math.min(amount, MAX_ARMOUR - this.armour));
    this.armour += added;
    return added;
  }

  /** Heal up to maxHealth (a health crate). Returns how much was taken: 0 when already full. */
  heal(amount: number): number {
    const added = Math.max(0, Math.min(amount, this.maxHealth - this.health));
    this.health += added;
    return added;
  }

  /** A passer-by gave them a hand up: `heal` health back, to maxHealth. Not when dead or held. */
  helpedUp(heal: number): void {
    if (this.dead || this.arrested) return;
    this.health = Math.min(this.maxHealth, this.health + heal);
  }

  /**
   * The car they were in blew up: thrown clear (the caller moves them), hurt OWN_CAR_BLAST_DAMAGE once (the caller
   * skips the ordinary blast damage for them). Returns true if it killed.
   */
  ownCarExploded(): boolean {
    return this.hurt(OWN_CAR_BLAST_DAMAGE);
  }

  /**
   * A new max health (original `progressDirector.applyUpgrades`): a new life or a fresh purchase (`fresh`) starts
   * full; mid-life a lower cap only trims.
   */
  setMaxHealth(max: number, fresh: boolean): void {
    if (this.maxHealth === max) return;
    this.maxHealth = max;
    if (!this.dead) this.health = fresh ? Math.max(this.health, max) : Math.min(this.health, max);
  }

  /** Advance one sim step: left alone for a while, a wounded player gets back on their feet a little. */
  step(dt: number): void {
    this.sinceHurt += dt;
    if (!this.dead && this.sinceHurt > REGEN_DELAY && this.health < REGEN_TO) {
      this.health = Math.min(REGEN_TO, this.health + REGEN_RATE * dt);
    }
  }

  /** Back on their feet with full health (maxHealth) and no armour. */
  respawn(): void {
    this.dead = false;
    this.arrested = false;
    this.health = this.maxHealth;
    this.armour = 0;
    this.sinceHurt = Infinity;
  }
}
