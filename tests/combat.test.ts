import { describe, expect, it } from 'vitest';
import {
  ARSENAL,
  ROLES,
  CollisionWorld,
  resolveHitscan,
  stepProjectile,
  type BallisticProjectile,
  type HitTarget,
} from '../src/index';

describe('Fresnel Engine v1.3.0 — Tethered 8-Weapon Combat Arsenal & Ballistics', () => {
  it('defines all 8 Tethered weapons and 4 tactical roles cleanly', () => {
    expect(ARSENAL.map((w) => w.id)).toEqual([
      'carbine', 'scatter', 'hydra', 'pistol', 'blade', 'smg', 'rail', 'mortar',
    ]);
    expect(ROLES.map((r) => r.id)).toEqual(['assault', 'engineer', 'infiltrator', 'support']);
  });

  it('blocks hitscan shots behind CollisionWorld cover and hits exposed enemies', () => {
    const cw = new CollisionWorld(10);
    cw.addBoxCenter('bunker', 10, 0, 2, 6, 'cover', 5);
    const targets: HitTarget[] = [
      { id: 2, team: 1, x: 18, y: 0, z: 0, radius: 0.7, height: 1.9, alive: true },
      { id: 3, team: 1, x: 18, y: 0, z: 8, radius: 0.7, height: 1.9, alive: true },
    ];

    // Shot toward target #2 at (18, 0) is blocked by bunker at x=10
    const blocked = resolveHitscan(0, 1.4, 0, 1, 0, 0, 60, 1, 0, targets, cw);
    expect(blocked.hitKind).toBe('world');
    expect(blocked.targetId).toBeNull();
    expect(blocked.dist).toBeCloseTo(9.0, 2);

    // Shot toward exposed target #3 at (18, 8) connects cleanly
    const hit = resolveHitscan(0, 1.4, 8, 1, 0, 0, 60, 1, 0, targets, cw);
    expect(hit.hitKind).toBe('target');
    expect(hit.targetId).toBe(3);
  });

  it('bounces Arc Mortar grenades off terrain before splash detonation', () => {
    const mortar = ARSENAL.find((w) => w.id === 'mortar')!;
    const enemy: HitTarget = { id: 9, team: 1, x: 14, y: 0, z: 0, radius: 0.7, height: 1.9, alive: true };
    const proj: BallisticProjectile = {
      ownerId: 1,
      team: 0,
      weapon: mortar,
      x: 0, y: 2.0, z: 0,
      vx: 14, vy: 5, vz: 0,
      life: 1.4,
      bouncesLeft: mortar.bounces,
      exploded: false,
    };

    let splash: { targetId: number; damage: number }[] | null = null;
    for (let i = 0; i < 120 && !proj.exploded; i++) {
      splash = stepProjectile(proj, 1 / 60, () => 0, [enemy]);
    }
    expect(proj.exploded).toBe(true);
    expect(proj.bouncesLeft).toBeLessThan(mortar.bounces);
    expect(splash).not.toBeNull();
    expect(splash!.length).toBeGreaterThan(0);
    expect(splash![0].damage).toBeGreaterThan(25);
  });
});
