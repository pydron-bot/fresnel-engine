import { describe, expect, it } from 'vitest';
import { SaveStore, projectToRadar, computeStickAxes, worldToMapPixel, mapPixelToWorld } from '../src/index';

describe('Fresnel Engine v0.8.0 — SaveStore & MinimapRadar projection', () => {
  it('persists, merges, resets, and migrates versioned SaveStore data safely', () => {
    const mem = new Map<string, string>();
    const fakeStorage = {
      getItem: (k: string) => mem.get(k) ?? null,
      setItem: (k: string, v: string) => { mem.set(k, v); },
      removeItem: (k: string) => { mem.delete(k); },
    };

    const s1 = new SaveStore('test-game', 1, { bestCred: 0, tier: 'high' }, fakeStorage);
    expect(s1.data.bestCred).toBe(0);
    s1.save({ bestCred: 450 });

    // Reload same version -> keeps saved value
    const s2 = new SaveStore('test-game', 1, { bestCred: 0, tier: 'high' }, fakeStorage);
    expect(s2.data.bestCred).toBe(450);
    expect(s2.data.tier).toBe('high');

    // Bump schema version -> cleanly resets to defaults
    const s3 = new SaveStore('test-game', 2, { bestCred: 0, tier: 'medium' }, fakeStorage);
    expect(s3.data.bestCred).toBe(0);
    expect(s3.data.tier).toBe('medium');

    s1.reset();
    expect(s1.data.bestCred).toBe(0);
  });

  it('projects world targets ahead of player to UP on heading-up MinimapRadar', () => {
    // Player at origin facing +Z (yaw = 0); target at (0, +50) is directly ahead -> py < center!
    const ahead = projectToRadar(0, 50, 0, 0, 0, 100, 80, true);
    expect(ahead.px).toBeCloseTo(80, 4);
    expect(ahead.py).toBeCloseTo(40, 4);

    // Player facing +X (yaw = PI/2); target at (+50, 0) is directly ahead -> py < center!
    const aheadEast = projectToRadar(50, 0, 0, 0, Math.PI * 0.5, 100, 80, true);
    expect(aheadEast.px).toBeCloseTo(80, 4);
    expect(aheadEast.py).toBeCloseTo(40, 4);
  });

  it('computes clamped analog joystick axes with deadzone in TouchControls', () => {
    // Inside deadzone -> zero
    expect(computeStickAxes(1, 1, 40, 0.1).x).toBe(0);
    expect(computeStickAxes(1, 1, 40, 0.1).y).toBe(0);

    // Pushed far straight up (-dy) -> forward (+1), clamped to radius
    const up = computeStickAxes(0, -120, 40, 0.08);
    expect(up.y).toBeCloseTo(1, 4);
    expect(up.x).toBeCloseTo(0, 4);
    expect(up.clampedDy).toBeCloseTo(-40, 4);

    // Diagonal clamped to unit circle
    const diag = computeStickAxes(100, -100, 40, 0.08);
    expect(Math.hypot(diag.x, diag.y)).toBeCloseTo(1, 4);
    expect(diag.x).toBeGreaterThan(0.6);
    expect(diag.y).toBeGreaterThan(0.6);
  });

  it('round-trips worldToMapPixel and mapPixelToWorld accurately for WorldMapOverlay', () => {
    const bounds = { minX: -512, minZ: -512, maxX: 512, maxZ: 512 };
    const p = worldToMapPixel(128, -256, bounds, 560, 20);
    const back = mapPixelToWorld(p.px, p.py, bounds, 560, 20);
    expect(back.x).toBeCloseTo(128, 3);
    expect(back.z).toBeCloseTo(-256, 3);
  });
});
