/**
 * Tethered arena data: the 8-weapon arsenal (Pulse Carbine, Scatter Cannon, Hydra Launcher, Coil Pistol,
 * Arc Blade, Flechette SMG, Rail Rifle, Arc Mortar) and the 4 tactical roles (Assault/Bulwark,
 * Engineer/Sentry, Infiltrator/Cloak, Support/Nanite Pulse), consumed through the engine's generic
 * `WeaponSpec` / `RoleSpec` shapes, `resolveHitscan` and `stepProjectile`.
 */
import type { RoleSpec, WeaponSpec } from '../../src/kits/combat/index';

export type TetherWeaponId = 'carbine' | 'scatter' | 'hydra' | 'pistol' | 'blade' | 'smg' | 'rail' | 'mortar';
export type TetherRoleId = 'assault' | 'engineer' | 'infiltrator' | 'support';

export const ARSENAL: readonly (WeaponSpec & { readonly id: TetherWeaponId })[] = [
  {
    slot: 0, id: 'carbine', name: 'Pulse Carbine', short: 'CARBINE', kind: 'hitscan',
    damage: 16, pellets: 1, refire: 0.13, spread: 0.016, range: 135, speed: 0, gravity: 0,
    splashRadius: 0, bounces: 0, maxAmmo: 200, spawnAmmo: 120, color: 0x38e8ff, idealMin: 12, idealMax: 65,
  },
  {
    slot: 1, id: 'scatter', name: 'Scatter Cannon', short: 'SCATTER', kind: 'hitscan',
    damage: 11, pellets: 8, refire: 0.68, spread: 0.095, range: 36, speed: 0, gravity: 0,
    splashRadius: 0, bounces: 0, maxAmmo: 40, spawnAmmo: 24, color: 0xffaa38, idealMin: 0, idealMax: 18,
  },
  {
    slot: 2, id: 'hydra', name: 'Hydra Launcher', short: 'HYDRA', kind: 'rocket',
    damage: 78, pellets: 1, refire: 0.85, spread: 0.018, range: 160, speed: 46, gravity: 0,
    splashRadius: 6.2, bounces: 0, maxAmmo: 30, spawnAmmo: 12, color: 0xff6b2b, idealMin: 14, idealMax: 85,
  },
  {
    slot: 3, id: 'pistol', name: 'Coil Pistol', short: 'PISTOL', kind: 'hitscan',
    damage: 24, pellets: 1, refire: 0.24, spread: 0.012, range: 105, speed: 0, gravity: 0,
    splashRadius: 0, bounces: 0, maxAmmo: 999, spawnAmmo: 999, color: 0x7fd8ff, idealMin: 5, idealMax: 45,
  },
  {
    slot: 4, id: 'blade', name: 'Arc Blade', short: 'BLADE', kind: 'melee',
    damage: 65, pellets: 1, refire: 0.42, spread: 0, range: 4.8, speed: 0, gravity: 0,
    splashRadius: 0, bounces: 0, maxAmmo: 1, spawnAmmo: 1, color: 0x5ef2c8, idealMin: 0, idealMax: 4.5,
  },
  {
    slot: 5, id: 'smg', name: 'Flechette SMG', short: 'SMG', kind: 'hitscan',
    damage: 9, pellets: 1, refire: 0.068, spread: 0.036, range: 85, speed: 0, gravity: 0,
    splashRadius: 0, bounces: 0, maxAmmo: 240, spawnAmmo: 160, color: 0xc084fc, idealMin: 4, idealMax: 32,
  },
  {
    slot: 6, id: 'rail', name: 'Rail Rifle', short: 'RAIL', kind: 'hitscan',
    damage: 105, pellets: 1, refire: 1.05, spread: 0.004, range: 240, speed: 0, gravity: 0,
    splashRadius: 0, bounces: 0, maxAmmo: 18, spawnAmmo: 8, color: 0x22d3ee, idealMin: 28, idealMax: 160,
  },
  {
    slot: 7, id: 'mortar', name: 'Arc Mortar', short: 'MORTAR', kind: 'mortar',
    damage: 85, pellets: 1, refire: 0.92, spread: 0.025, range: 110, speed: 30, gravity: 18,
    splashRadius: 6.8, bounces: 2, maxAmmo: 24, spawnAmmo: 10, color: 0xfacc15, idealMin: 16, idealMax: 70,
  },
];

export const ROLES: readonly (RoleSpec & { readonly id: TetherRoleId })[] = [
  { id: 'assault', name: 'Assault', abilityName: 'Bulwark Shield', cooldown: 11, basePlating: 65, speedMult: 1.0, primarySlot: 1, accent: 0xf97316 },
  { id: 'engineer', name: 'Engineer', abilityName: 'Auto-Sentry', cooldown: 14, basePlating: 50, speedMult: 0.98, primarySlot: 0, accent: 0x38bdf8 },
  { id: 'infiltrator', name: 'Infiltrator', abilityName: 'Optical Cloak', cooldown: 10, basePlating: 35, speedMult: 1.12, primarySlot: 5, accent: 0xc084fc },
  { id: 'support', name: 'Support', abilityName: 'Nanite Pulse', cooldown: 9, basePlating: 55, speedMult: 1.02, primarySlot: 0, accent: 0x34d399 },
];
