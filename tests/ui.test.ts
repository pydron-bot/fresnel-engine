import { describe, expect, it } from 'vitest';
import { SaveStore, projectToRadar } from '../src/index';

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
});
