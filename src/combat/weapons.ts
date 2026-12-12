/**
 * Reusable FPS / Tactical Arena Combat & 8-Weapon Arsenal Module (`src/combat/weapons.ts`) for Fresnel Engine:
 *  - Complete 8-weapon Tethered-style arsenal (Pulse Carbine, Scatter Cannon, Hydra Launcher,
 *    Coil Pistol, Arc Blade, Flechette SMG, Rail Rifle, Arc Mortar)
 *  - 4 Tactical Roles (Assault/Bulwark, Engineer/Sentry, Infiltrator/Cloak, Support/Nanite Pulse)
 *  - Cover-aware `resolveHitscan` against `CollisionWorld` + `stepProjectile` (rockets & bouncing mortars)
 */
import type { CollisionWorld } from '../physics/collision';

export type WeaponKind = 'hitscan' | 'melee' | 'rocket' | 'mortar';

export interface WeaponSpec {
  readonly slot: number;
  readonly id: 'carbine' | 'scatter' | 'hydra' | 'pistol' | 'blade' | 'smg' | 'rail' | 'mortar';
  readonly name: string;
  readonly short: string;
  readonly kind: WeaponKind;
  readonly damage: number;
  readonly pellets: number;
  readonly refire: number;
  readonly spread: number;
  readonly range: number;
  readonly speed: number;
  readonly gravity: number;
  readonly splashRadius: number;
  readonly bounces: number;
  readonly maxAmmo: number;
  readonly spawnAmmo: number;
  readonly color: number;
  readonly idealMin: number;
  readonly idealMax: number;
}

export const ARSENAL: readonly WeaponSpec[] = [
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

export type RoleId = 'assault' | 'engineer' | 'infiltrator' | 'support';

export interface RoleSpec {
  readonly id: RoleId;
  readonly name: string;
  readonly abilityName: string;
  readonly cooldown: number;
  readonly basePlating: number;
  readonly speedMult: number;
  readonly primarySlot: number;
  readonly accent: number;
}

export const ROLES: readonly RoleSpec[] = [
  { id: 'assault', name: 'Assault', abilityName: 'Bulwark Shield', cooldown: 11, basePlating: 65, speedMult: 1.0, primarySlot: 1, accent: 0xf97316 },
  { id: 'engineer', name: 'Engineer', abilityName: 'Auto-Sentry', cooldown: 14, basePlating: 50, speedMult: 0.98, primarySlot: 0, accent: 0x38bdf8 },
  { id: 'infiltrator', name: 'Infiltrator', abilityName: 'Optical Cloak', cooldown: 10, basePlating: 35, speedMult: 1.12, primarySlot: 5, accent: 0xc084fc },
  { id: 'support', name: 'Support', abilityName: 'Nanite Pulse', cooldown: 9, basePlating: 55, speedMult: 1.02, primarySlot: 0, accent: 0x34d399 },
];

export interface HitTarget {
  id: number;
  team: number;
  x: number;
  y: number;
  z: number;
  radius: number;
  height: number;
  alive: boolean;
}

export interface HitscanOutcome {
  hitKind: 'none' | 'world' | 'target';
  dist: number;
  x: number;
  y: number;
  z: number;
  targetId: number | null;
}

/**
 * Cover-aware 3D/2.5D hitscan trace against `CollisionWorld` cover and combatant cylinders.
 */
export function resolveHitscan(
  ox: number,
  oy: number,
  oz: number,
  dx: number,
  dy: number,
  dz: number,
  range: number,
  shooterId: number,
  shooterTeam: number,
  targets: readonly HitTarget[],
  collision?: CollisionWorld,
): HitscanOutcome {
  const len = Math.hypot(dx, dy, dz);
  if (len < 1e-6) return { hitKind: 'none', dist: range, x: ox, y: oy, z: oz, targetId: null };
  const ux = dx / len;
  const uy = dy / len;
  const uz = dz / len;

  let bestDist = range;
  let hitKind: 'none' | 'world' | 'target' = 'none';
  let targetId: number | null = null;

  // 1. Static cover raycast in XZ (respects wall height!)
  const hLen = Math.hypot(ux, uz);
  if (collision && hLen > 1e-4) {
    const wHit = collision.raycast(ox, oz, ux / hLen, uz / hLen, range * hLen);
    if (wHit) {
      const dist3 = wHit.dist / hLen;
      const hitY = oy + uy * dist3;
      if (dist3 < bestDist && hitY >= -2 && hitY <= 12) {
        bestDist = dist3;
        hitKind = 'world';
      }
    }
  }

  // 2. Test enemy target vertical cylinders
  for (let i = 0; i < targets.length; i++) {
    const t = targets[i];
    if (!t.alive || t.id === shooterId || t.team === shooterTeam) continue;
    const fx = ox - t.x;
    const fz = oz - t.z;
    const a = ux * ux + uz * uz;
    if (a < 1e-6) continue;
    const b = fx * ux + fz * uz;
    const c = fx * fx + fz * fz - t.radius * t.radius;
    const disc = b * b - a * c;
    if (disc < 0) continue;
    const dist = (-b - Math.sqrt(disc)) / a;
    if (dist >= 0 && dist < bestDist) {
      const hy = oy + uy * dist;
      if (hy >= t.y - 0.15 && hy <= t.y + t.height + 0.25) {
        bestDist = dist;
        hitKind = 'target';
        targetId = t.id;
      }
    }
  }

  return {
    hitKind,
    dist: bestDist,
    x: ox + ux * bestDist,
    y: oy + uy * bestDist,
    z: oz + uz * bestDist,
    targetId,
  };
}

export interface BallisticProjectile {
  ownerId: number;
  team: number;
  weapon: WeaponSpec;
  x: number; y: number; z: number;
  vx: number; vy: number; vz: number;
  life: number;
  bouncesLeft: number;
  exploded: boolean;
}

export interface SplashHit {
  targetId: number;
  damage: number;
}

/** Advance a rocket or bouncing Arc Mortar grenade; returns splash hits if it detonated. */
export function stepProjectile(
  p: BallisticProjectile,
  dt: number,
  heightAt: (x: number, z: number) => number,
  targets: readonly HitTarget[],
  collision?: CollisionWorld,
): SplashHit[] | null {
  if (p.exploded) return null;
  p.life -= dt;
  p.vy -= p.weapon.gravity * dt;

  const nx = p.x + p.vx * dt;
  const ny = p.y + p.vy * dt;
  const nz = p.z + p.vz * dt;

  let detonate = p.life <= 0;

  // Static cover hit
  if (!detonate && collision) {
    const res = collision.resolveCircle(nx, nz, 0.28);
    if (res.hit && ny < 8.0) {
      if (p.bouncesLeft > 0) {
        p.bouncesLeft--;
        const dot = p.vx * res.normalX + p.vz * res.normalZ;
        p.vx = (p.vx - 2 * dot * res.normalX) * 0.62;
        p.vz = (p.vz - 2 * dot * res.normalZ) * 0.62;
        p.x = res.x;
        p.z = res.z;
        p.y = ny;
        return null;
      }
      detonate = true;
    }
  }

  // Ground impact
  const gY = heightAt(nx, nz);
  if (!detonate && ny <= gY + 0.15) {
    if (p.bouncesLeft > 0) {
      p.bouncesLeft--;
      p.y = gY + 0.18;
      p.vy = Math.abs(p.vy) * 0.52;
      p.vx *= 0.72;
      p.vz *= 0.72;
      p.x = nx;
      p.z = nz;
      return null;
    }
    detonate = true;
  }

  // Direct enemy frame hit
  if (!detonate) {
    for (let i = 0; i < targets.length; i++) {
      const t = targets[i];
      if (!t.alive || t.id === p.ownerId || t.team === p.team) continue;
      if (Math.hypot(nx - t.x, nz - t.z) < t.radius + 0.45 && ny >= t.y - 0.1 && ny <= t.y + t.height + 0.2) {
        detonate = true;
        break;
      }
    }
  }

  p.x = nx;
  p.y = Math.max(gY + 0.12, ny);
  p.z = nz;

  if (!detonate) return null;

  p.exploded = true;
  const hits: SplashHit[] = [];
  const rad = Math.max(0.5, p.weapon.splashRadius);
  for (let i = 0; i < targets.length; i++) {
    const t = targets[i];
    if (!t.alive || t.team === p.team) continue;
    const d = Math.hypot(p.x - t.x, p.y - (t.y + t.height * 0.5), p.z - t.z);
    if (d <= rad) {
      const falloff = 1 - (d / rad) * 0.65;
      hits.push({ targetId: t.id, damage: Math.round(p.weapon.damage * falloff) });
    }
  }
  return hits;
}
