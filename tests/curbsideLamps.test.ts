/**
 * Curbside RC12: asphalt lamp realism in `drawCarLights` (opt-in `look.lamps`): softer near edge, beam reach and spread
 * by speed, daylight falloff, a capped daylight-aware brake light; phone vs desktop. The default look stays the original's.
 */
import { describe, expect, it } from 'vitest';
import { GLOW, type GlowSprites } from '../src/vfx/glowSprites';
import {
  BEAM_REACH,
  BEAM_REACH_FAST,
  BEAM_REACH_STILL,
  DEFAULT_CAR_LIGHT_LOOK,
  PHONE_BEAM_SCALE,
  TAIL_MAX,
  beamLevel,
  beamReach,
  beamSpread,
  drawCarLights,
  tailLevel,
  type CarLightLook,
  type LitCar,
} from '../src/vfx/carLights';

const DIMS = { halfWidth: 0.93, front: 2.25, rear: 2.18, height: 1.42, lampX: 0.66 };
const DESKTOP: CarLightLook = { headlights: 1, underglow: 1, lamps: 'desktop' };
const PHONE: CarLightLook = { headlights: 1, underglow: 1, lamps: 'phone' };

/** One recorded quad: [x, y, z, heading, width, length, r, g, b, shape]. */
const draw = (over: Partial<LitCar>, look: CarLightLook, night = 1): number[][] => {
  const quads: number[][] = [];
  const add = (...a: unknown[]) => {
    quads.push(a.slice(0, 10) as number[]);
  };
  const glows = { addFlat: add, addFacing: add, addUpright: add, faceAmount: () => 0, lampFacing: () => 1, nearness: () => 0 } as unknown as GlowSprites;
  const car: LitCar = {
    dims: DIMS,
    x: 0,
    z: 0,
    sin: 0,
    cos: 1,
    heading: 0,
    floor: 0,
    beams: 1,
    brake: 0,
    speed: 0,
    siren: false,
    ...over,
  };
  drawCarLights(glows, car, 0, night, look);
  return quads;
};
const cone = (q: number[][]) => q.find((r) => r[9] === GLOW.cone);

describe('Curbside RC12 lamps', () => {
  it('keeps the lamp visible while the reflected tail fades on dry asphalt', () => {
    const sheen = (wetness: number) => draw({}, { ...PHONE, wetness }).find((q) => q[9] === GLOW.beam)![6];
    expect(sheen(0)).toBeCloseTo(sheen(1) * 0.08);
    expect(sheen(0.5)).toBeCloseTo(sheen(1) * 0.54);
    expect(sheen(2)).toBe(sheen(1));
  });
  it("without `lamps` the original's cone and tail numbers are untouched", () => {
    const q = draw({ brake: 0.5, speed: 12 }, DEFAULT_CAR_LIGHT_LOOK, 0.8);
    const c = cone(q)!;
    expect(c[5]).toBe(BEAM_REACH);
    expect(c[2]).toBeCloseTo(DIMS.front + BEAM_REACH / 2 - 0.3, 9);
    expect([c[6], c[7], c[8]]).toEqual([0.34, 0.29, 0.2]);
  });

  it('draws the same number of quads as the original look (no new draws)', () => {
    for (const over of [{}, { brake: 1, speed: 15 }, { beams: 0.4 }, { beams: 0, brake: 1 }, { ownView: true }]) {
      expect(draw(over, DESKTOP).length).toBe(draw(over, DEFAULT_CAR_LIGHT_LOOK).length);
      expect(draw(over, PHONE).length).toBe(draw(over, DEFAULT_CAR_LIGHT_LOOK).length);
    }
  });

  it('the near edge is softer: the pool starts past the bumper and peaks below the original', () => {
    const c = cone(draw({}, DESKTOP))!;
    const start = c[2] - c[5] / 2;
    expect(start).toBeGreaterThan(DIMS.front);
    expect(c[6]).toBeLessThan(0.34);
    expect(c[6]).toBeGreaterThan(0.1);
  });

  it("reach grows with speed and a phone's pool is shorter and narrower", () => {
    expect(beamReach(0)).toBe(BEAM_REACH_STILL);
    expect(beamReach(25)).toBe(BEAM_REACH_FAST);
    expect(beamReach(-25)).toBe(BEAM_REACH_FAST);
    expect(beamReach(10)).toBeGreaterThan(beamReach(0));
    expect(beamReach(10)).toBeLessThan(beamReach(25));
    expect(beamReach(0, true)).toBeCloseTo(BEAM_REACH_STILL * PHONE_BEAM_SCALE, 9);
    expect(beamSpread(0)).toBeGreaterThan(beamSpread(25));
    expect(beamSpread(0, true)).toBeLessThan(beamSpread(0));
    const slow = cone(draw({ speed: 0 }, DESKTOP))!;
    const fast = cone(draw({ speed: 25 }, DESKTOP))!;
    const phone = cone(draw({ speed: 0 }, PHONE))!;
    expect(fast[5]).toBeGreaterThan(slow[5]);
    expect(fast[4]).toBeLessThan(slow[4]);
    expect(phone[5]).toBeLessThan(slow[5]);
    expect(phone[4] * phone[5]).toBeLessThan(slow[4] * slow[5]);
    // Reach stays sensible: never past the far limit, never under the phone's still one.
    for (const s of [0, 3, 8, 15, 40]) {
      expect(beamReach(s)).toBeLessThanOrEqual(BEAM_REACH_FAST);
      expect(beamReach(s, true)).toBeGreaterThanOrEqual(BEAM_REACH_STILL * PHONE_BEAM_SCALE);
    }
  });

  it("beam width stays within the model's lamp-set limits (scaled by the spread)", () => {
    for (const lampX of [0.1, 0.66, 3]) {
      const c = cone(draw({ dims: { ...DIMS, lampX }, speed: 10 }, DESKTOP))!;
      expect(c[4]).toBeGreaterThanOrEqual(4.5 * beamSpread(10) - 1e-9);
      expect(c[4]).toBeLessThanOrEqual(10 * beamSpread(10) + 1e-9);
    }
  });

  it('daylight falloff: nil by day, faint at dusk, full at night, monotonic', () => {
    expect(beamLevel(0)).toBe(0);
    expect(beamLevel(1)).toBe(1);
    expect(beamLevel(0.3)).toBeLessThan(0.3);
    let last = -1;
    for (let b = 0; b <= 1.0001; b += 0.05) {
      const v = beamLevel(b);
      expect(v).toBeGreaterThanOrEqual(last);
      last = v;
    }
    expect(draw({ beams: 0 }, DESKTOP).some((r) => r[9] === GLOW.cone)).toBe(false);
    const dusk = cone(draw({ beams: 0.3 }, DESKTOP))!;
    const night = cone(draw({ beams: 1 }, DESKTOP))!;
    expect(dusk[6]).toBeLessThan(night[6] * 0.3);
    expect(dusk[6]).toBeGreaterThan(0);
  });

  it('tail lights: dim running light, brake lifts it, capped, weaker in daylight', () => {
    expect(tailLevel(0, 0, 0)).toBe(0);
    expect(tailLevel(1, 0, 1)).toBeCloseTo(0.5, 9);
    expect(tailLevel(1, 1, 1)).toBeGreaterThan(tailLevel(1, 0, 1));
    expect(tailLevel(1, 1, 1)).toBeLessThanOrEqual(TAIL_MAX);
    expect(tailLevel(1, 50, 1)).toBe(TAIL_MAX);
    // By day the brake still shows, but less than at night.
    expect(tailLevel(0, 1, 0)).toBeGreaterThan(0.3);
    expect(tailLevel(0, 1, 0)).toBeLessThan(tailLevel(0, 1, 1));
    // In the draw: the brake bar is brighter than the running one, and a braking car by day still has one.
    const bar = (q: number[][]) => q.find((r) => r[9] === GLOW.bar);
    expect(bar(draw({ brake: 1 }, DESKTOP))![6]).toBeGreaterThan(bar(draw({ brake: 0 }, DESKTOP))![6]);
    expect(bar(draw({ beams: 0, brake: 1 }, DESKTOP, 0))).toBeDefined();
    expect(bar(draw({ beams: 0, brake: 0 }, DESKTOP, 0))).toBeUndefined();
  });

  it('own view stays softer than the outside', () => {
    const out = cone(draw({}, DESKTOP))!;
    const own = cone(draw({ ownView: true }, DESKTOP))!;
    expect(own[6]).toBeLessThan(out[6]);
  });

  it('all numbers stay finite across speeds, brakes and both devices', () => {
    for (const look of [DESKTOP, PHONE]) {
      for (const speed of [-30, 0, 5, 30]) {
        for (const brake of [0, 0.5, 1]) {
          for (const beams of [0, 0.02, 0.5, 1]) {
            for (const r of draw({ speed, brake, beams }, look, beams))
              for (const v of r) expect(Number.isFinite(v)).toBe(true);
          }
        }
      }
    }
  });
});
