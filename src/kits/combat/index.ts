/**
 * Fresnel Engine — Combat Kit (`fresnel-engine/combat`).
 *
 * Hitscan & ballistic weapon resolution, player health/armour/damage rules,
 * and energy shield domes.
 */

export {
  resolveHitscan,
  stepProjectile,
  type WeaponKind,
  type WeaponSpec,
  type RoleId,
  type RoleSpec,
  type HitTarget,
  type HitscanOutcome,
  type BallisticProjectile,
  type SplashHit,
} from '../../combat/weapons';
export {
  PlayerHealth,
  MAX_HEALTH,
  MAX_ARMOUR,
  REGEN_DELAY,
  REGEN_TO,
  REGEN_RATE,
  OWN_CAR_BLAST_DAMAGE,
  OWN_CAR_THROW_SPEED,
  OWN_CAR_STUN,
  NPC_PUNCH_DAMAGE,
  NPC_SHOT_DAMAGE,
  NPC_FAR,
  NPC_FAR_DAMAGE,
  NPC_VEHICLE_SHARE,
  HELI_FOOT_DAMAGE,
  HELI_CAR_DAMAGE,
  FIRE_PLAYER_DPS,
  FIRE_PLAYER_TICK,
  HEALTH_PICKUP,
  ARMOUR_PICKUP,
  LETHAL,
  npcShotDamage,
  blastDamage,
  type PlayerHurtEvent,
  type PlayerHealthHooks,
} from '../../combat/playerHealth';
export { ShieldDomes, createShieldMaterial, type ShieldLook, type ShieldUniforms } from '../../vfx/shieldDome';
