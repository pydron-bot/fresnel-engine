/**
 * Reusable FPS / Tactical Arena Combat Module (`src/combat/weapons.ts`) for Fresnel Engine:
 *  - `WeaponSpec` / `RoleSpec` data shapes for a game's arsenal and class roles (the data itself lives with the game)
 *  - Cover-aware `resolveHitscan` against `CollisionWorld` + `stepProjectile` (rockets & bouncing mortars)
 */
import type { CollisionWorld, RaycastHit3D } from '../physics/collision';

/** Reused ray-hit records so per-shot / per-step traces don't allocate. */
let hitscanScratch: RaycastHit3D | undefined;
let projectileScratch: RaycastHit3D | undefined;
let losScratch: RaycastHit3D | undefined;

export type WeaponKind = 'hitscan' | 'melee' | 'rocket' | 'mortar';

export interface WeaponSpec {
  readonly slot: number;
  readonly id: string;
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

/** Class role id (free-form, chosen by the game). */
export type RoleId = string;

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

  // 1. Static cover: true 3D trace against each collider's vertical extent, so a shot passing over low
  //    cover keeps going (and can hit a farther, taller wall) while plunging shots still hit tall towers.
  if (collision) {
    const wHit = collision.raycast3D(ox, oy, oz, ux, uy, uz, range, undefined, hitscanScratch);
    if (wHit) {
      hitscanScratch = wHit;
      if (wHit.dist < bestDist) {
        bestDist = wHit.dist;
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

/** Distance a detonation / bounce point is backed off the wall surface so it never sits inside it. */
const PROJECTILE_SKIN = 0.06;

/**
 * Earliest fraction `t ∈ [0, tMax]` at which segment `s + seg * t` enters the target's (radius-padded)
 * vertical cylinder, or `Infinity` if it never does.
 */
function segmentVsTarget(
  sx: number, sy: number, sz: number,
  dx: number, dy: number, dz: number,
  tMax: number,
  t: HitTarget,
): number {
  const r = t.radius + 0.45;
  const fx = sx - t.x;
  const fz = sz - t.z;
  const a = dx * dx + dz * dz;
  const c = fx * fx + fz * fz - r * r;
  let lo: number;
  let hi: number;
  if (a < 1e-12) {
    if (c > 0) return Infinity;
    lo = -Infinity;
    hi = Infinity;
  } else {
    const b = fx * dx + fz * dz;
    const disc = b * b - a * c;
    if (disc < 0) return Infinity;
    const sq = Math.sqrt(disc);
    lo = (-b - sq) / a;
    hi = (-b + sq) / a;
  }
  const yMin = t.y - 0.1;
  const yMax = t.y + t.height + 0.2;
  if (Math.abs(dy) < 1e-12) {
    if (sy < yMin || sy > yMax) return Infinity;
  } else {
    const v1 = (yMin - sy) / dy;
    const v2 = (yMax - sy) / dy;
    lo = Math.max(lo, Math.min(v1, v2));
    hi = Math.min(hi, Math.max(v1, v2));
  }
  lo = Math.max(lo, 0);
  hi = Math.min(hi, tMax);
  return lo <= hi ? lo : Infinity;
}

/** True when no static cover blocks the straight line between two points. */
function hasLineOfSight(
  collision: CollisionWorld,
  ax: number, ay: number, az: number,
  bx: number, by: number, bz: number,
): boolean {
  const dx = bx - ax;
  const dy = by - ay;
  const dz = bz - az;
  const d = Math.hypot(dx, dy, dz);
  if (d < 1e-4) return true;
  const hit = collision.raycast3D(ax, ay, az, dx, dy, dz, d, undefined, losScratch);
  if (!hit) return true;
  losScratch = hit;
  return false;
}

/**
 * Advance a rocket or bouncing Arc Mortar grenade; returns splash hits if it detonated.
 *  - The whole path travelled this step is swept against `CollisionWorld` (no tunnelling through thin walls);
 *    impacts / bounces happen at the contact point, backed off the surface by `PROJECTILE_SKIN`.
 *  - Direct hits test the swept segment against each enemy cylinder.
 *  - Splash damage requires line of sight from the blast to the target (cover shields it).
 */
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

  const sx = p.x;
  const sy = p.y;
  const sz = p.z;
  const segX = p.vx * dt;
  const segY = p.vy * dt;
  const segZ = p.vz * dt;
  const segLen = Math.hypot(segX, segY, segZ);

  let detonate = p.life <= 0;
  let ex = sx + segX;
  let ey = sy + segY;
  let ez = sz + segZ;
  let tEnd = 1;

  // 1. Swept static cover hit along the segment travelled this step
  let wallHit = false;
  let wnx = 0;
  let wny = 0;
  let wnz = 0;
  if (collision && segLen > 1e-6) {
    const hit = collision.raycast3D(sx, sy, sz, segX, segY, segZ, segLen, undefined, projectileScratch);
    if (hit) {
      projectileScratch = hit;
      wallHit = true;
      wnx = hit.normalX;
      wny = hit.normalY;
      wnz = hit.normalZ;
      tEnd = hit.dist / segLen;
      const back = Math.min(hit.dist, PROJECTILE_SKIN) / segLen;
      ex = hit.x - segX * back + wnx * PROJECTILE_SKIN * 0.5;
      ey = hit.y - segY * back + wny * PROJECTILE_SKIN * 0.5;
      ez = hit.z - segZ * back + wnz * PROJECTILE_SKIN * 0.5;
    }
  }

  // 2. Direct enemy frame hit anywhere along the (possibly wall-truncated) segment
  let targetT = Infinity;
  for (let i = 0; i < targets.length; i++) {
    const t = targets[i];
    if (!t.alive || t.id === p.ownerId || t.team === p.team) continue;
    const tt = segmentVsTarget(sx, sy, sz, segX, segY, segZ, tEnd, t);
    if (tt < targetT) targetT = tt;
  }
  if (targetT !== Infinity) {
    detonate = true;
    wallHit = false;
    ex = sx + segX * targetT;
    ey = sy + segY * targetT;
    ez = sz + segZ * targetT;
  }

  // 3. Wall bounce (mortars) or impact detonation at the contact point
  if (wallHit) {
    if (!detonate && p.bouncesLeft > 0) {
      p.bouncesLeft--;
      const dot = p.vx * wnx + p.vy * wny + p.vz * wnz;
      p.vx -= 2 * dot * wnx;
      p.vy -= 2 * dot * wny;
      p.vz -= 2 * dot * wnz;
      if (Math.abs(wny) > 0.5) {
        // Landed on a roof / top face: behave like a ground bounce
        p.vy *= 0.52;
        p.vx *= 0.72;
        p.vz *= 0.72;
      } else {
        p.vx *= 0.62;
        p.vz *= 0.62;
      }
      p.x = ex;
      p.y = ey;
      p.z = ez;
      return null;
    }
    detonate = true;
  }

  // 4. Ground impact
  const gY = heightAt(ex, ez);
  if (!detonate && ey <= gY + 0.15) {
    if (p.bouncesLeft > 0) {
      p.bouncesLeft--;
      p.y = gY + 0.18;
      p.vy = Math.abs(p.vy) * 0.52;
      p.vx *= 0.72;
      p.vz *= 0.72;
      p.x = ex;
      p.z = ez;
      return null;
    }
    detonate = true;
  }

  p.x = ex;
  p.y = Math.max(gY + 0.12, ey);
  p.z = ez;

  if (!detonate) return null;

  p.exploded = true;
  const hits: SplashHit[] = [];
  const rad = Math.max(0.5, p.weapon.splashRadius);
  for (let i = 0; i < targets.length; i++) {
    const t = targets[i];
    if (!t.alive || t.team === p.team) continue;
    const cy = t.y + t.height * 0.5;
    const d = Math.hypot(p.x - t.x, p.y - cy, p.z - t.z);
    if (d > rad) continue;
    // Cover shields splash: need a clear line to the target's centre or head
    if (
      collision &&
      !hasLineOfSight(collision, p.x, p.y, p.z, t.x, cy, t.z) &&
      !hasLineOfSight(collision, p.x, p.y, p.z, t.x, t.y + t.height * 0.9, t.z)
    ) {
      continue;
    }
    const falloff = 1 - (d / rad) * 0.65;
    hits.push({ targetId: t.id, damage: Math.round(p.weapon.damage * falloff) });
  }
  return hits;
}
