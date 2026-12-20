import { describe, expect, it } from 'vitest';
import {
  crashBystanderReaction,
  crashReactionPause,
  pickSearchSpot,
  trafficYieldFactor,
} from '../examples/curbside-city/lifeReactions';
import { searchRadiusForStars } from '../examples/curbside-city/police';

const base = { impact: 16, bravery: 'calm', facingOffset: 0, roll: 0.5 };

describe('RC26 living city reactions', () => {
  it('ignores far crashes and escalates with proximity', () => {
    expect(crashBystanderReaction({ ...base, dist: 40 })).toBe('ignore');
    expect(crashBystanderReaction({ ...base, dist: 2 })).toBe('flee');
    expect(['gawk', 'glance', 'flinch']).toContain(crashBystanderReaction({ ...base, dist: 14 }));
  });
  it('weak peds react at least as strongly as tough ones', () => {
    const rank = ['ignore', 'glance', 'gawk', 'flinch', 'flee'];
    const w = crashBystanderReaction({ ...base, bravery: 'weak', dist: 9 });
    const t = crashBystanderReaction({ ...base, bravery: 'tough', dist: 9 });
    expect(rank.indexOf(w)).toBeGreaterThanOrEqual(rank.indexOf(t));
  });
  it('peds facing away only glance or ignore distant minor crashes', () => {
    const r = crashBystanderReaction({ ...base, dist: 12, facingOffset: Math.PI, impact: 8 });
    expect(['ignore', 'glance']).toContain(r);
  });
  it('pauses are bounded and zero for flee/ignore', () => {
    expect(crashReactionPause('flee', 0.5)).toBe(0);
    expect(crashReactionPause('gawk', 1)).toBeLessThanOrEqual(3.8);
    expect(crashReactionPause('glance', 0)).toBeGreaterThan(0);
  });
  it('traffic yield is monotonic and bounded', () => {
    let prev = -1;
    for (let d = 0; d <= 60; d += 3) {
      const f = trafficYieldFactor(d, 10);
      expect(f).toBeGreaterThanOrEqual(prev);
      expect(f).toBeLessThanOrEqual(1);
      prev = f;
    }
    expect(trafficYieldFactor(0, 10)).toBe(0);
    expect(trafficYieldFactor(200, 10)).toBe(1);
  });
  it('search spots stay inside the legacy search radius and fan out by slot', () => {
    for (const stars of [1, 2, 3, 4, 5]) {
      const radius = searchRadiusForStars(stars);
      const pts = new Set<string>();
      for (let slot = 0; slot < 6; slot++) {
        for (const [r1, r2] of [
          [0, 0],
          [1, 1],
          [0.5, 0.5],
          [0.99, 0.01],
        ]) {
          const p = pickSearchSpot({
            targetX: 100,
            targetZ: -50,
            heading: 1,
            radius,
            slotIndex: slot,
            slotCount: 6,
            r1,
            r2,
          });
          expect(Math.hypot(p.x - 100, p.z + 50)).toBeLessThanOrEqual(radius * 0.85 + 1e-6);
        }
        const c = pickSearchSpot({
          targetX: 0,
          targetZ: 0,
          heading: 0,
          radius,
          slotIndex: slot,
          slotCount: 6,
          r1: 0.5,
          r2: 0.5,
        });
        pts.add(`${c.x.toFixed(1)},${c.z.toFixed(1)}`);
      }
      expect(pts.size).toBe(6);
    }
  });
  it('slot 0 probes ahead of the last heading', () => {
    const p = pickSearchSpot({
      targetX: 0,
      targetZ: 0,
      heading: 0,
      radius: 100,
      slotIndex: 0,
      slotCount: 4,
      r1: 0.5,
      r2: 0.5,
    });
    expect(p.z).toBeGreaterThan(40);
  });
});
