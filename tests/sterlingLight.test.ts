import { apronMarkings, quayHardware } from '../examples/curbside-city/quayFinish';
import { cranes, stacks } from '../examples/curbside-city/sterling';
import { describe, expect, it } from 'vitest';
import { createSkyState, sampleSky } from '../src/index';
import { CURBSIDE_SKY_KEYS, curbsideGradeExposure } from '../examples/curbside-city/curbsideLook';
import { STERLING_SKY_KEYS } from '../examples/curbside-city/places/sterling';

describe('Port Sterling lighting', () => {
  it('preserves window and moon schedules, including the midnight wrap', () => {
    for (let h = -1; h <= 25; h += 0.25) {
      const key = sampleSky(h, createSkyState(), STERLING_SKY_KEYS);
      expect(key.night).toBe(sampleSky(h, createSkyState(), CURBSIDE_SKY_KEYS).night);
      expect(curbsideGradeExposure(h, {}, STERLING_SKY_KEYS)).toBe(key.exposure);
      expect(key.fogNear).toBeLessThan(key.fogFar);
    }
  });

  it('keeps the night fill blue and cool through the change to moonlight', () => {
    for (const h of [19.8, 20, 21, 0, 4]) {
      const {
        skyColor: [r, g, b],
      } = sampleSky(h, createSkyState(), STERLING_SKY_KEYS);
      expect(g).toBeGreaterThan(r);
      expect(b).toBeGreaterThan(g);
    }
  });
});

describe('Port Sterling pier detail', () => {
  it('batches the six walls outside the crossings and matches the Blender paint format', () => {
    const quay = quayHardware();
    expect(quay.attributes.color.normalized).toBe(true);
    expect(quay.attributes.color.itemSize).toBe(4);
    const p = quay.attributes.position;
    expect(p.array.every(Number.isFinite)).toBe(true);
    for (let i = 0; i < p.count; i++) {
      if (Math.abs(Math.abs(p.getX(i)) - 140) < 17 || Math.abs(p.getZ(i)) < 48)
        throw new Error('detail obstructing crossing or shipping channel');
    }
    expect(quay.index!.count / 3).toBeLessThan(30000);
    quay.dispose();
  });

  it('stencils every lift and stack on the raised aprons in one batch', () => {
    const paint = apronMarkings(stacks, cranes);
    expect(paint.index!.count).toBe((stacks.length + cranes.length) * 6);
    const p = paint.attributes.position;
    for (let i = 0; i < p.count; i++) {
      expect(Math.abs(p.getZ(i))).toBeGreaterThan(51.5);
      expect(Math.abs(p.getZ(i))).toBeLessThan(82.5);
      expect(p.getY(i)).toBeGreaterThan(0.07);
    }
    paint.dispose();
  });
});
