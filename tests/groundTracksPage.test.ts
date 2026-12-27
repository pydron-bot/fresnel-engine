import { describe, expect, it } from 'vitest';
import { centreOf, kindAt, KINDS, LANE, landHeight } from '../examples/features/ground-tracks/ground';

describe('the ground of the tracks page', () => {
  it('gives each kind its own part of the world', () => {
    for (const kind of KINDS) {
      expect(kindAt(centreOf[kind])).toBe(kind);
      expect(kindAt(centreOf[kind] - LANE / 2 + 0.01)).toBe(kind);
      expect(kindAt(centreOf[kind] + LANE / 2 - 0.01)).toBe(kind);
    }
    // Far outside there is still an answer.
    expect(kindAt(-1e6)).toBe('sand');
    expect(kindAt(1e6)).toBe('gravel');
  });
  it('is gentle where the car drives, and the beach falls towards the sea without a step', () => {
    for (const kind of KINDS)
      for (let a = 0; a < 40; a++)
        for (let r = 1; r < 27; r += 2) {
          const x = centreOf[kind] + Math.sin(a) * r, z = Math.cos(a) * r, h = landHeight(kind, x, z);
          expect(Math.abs(h)).toBeLessThan(1.4);
          expect(Math.abs(landHeight(kind, x + 0.1, z) - h)).toBeLessThan(0.02);
          expect(Math.abs(landHeight(kind, x, z + 0.1) - h)).toBeLessThan(0.02);
        }
    expect(landHeight('sand', centreOf.sand, 30)).toBeCloseTo(-0.5, 5);
  });
  it('rises to a rim that does not grow without end', () => {
    for (const kind of KINDS) {
      expect(landHeight(kind, centreOf[kind] + 180, -40)).toBeGreaterThan(7);
      expect(landHeight(kind, centreOf[kind] + 5000, -40)).toBeLessThan(11);
    }
  });
});
