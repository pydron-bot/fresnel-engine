import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

describe('Job 434 — exitVan.json', () => {
  const data = JSON.parse(
    fs.readFileSync(path.resolve(process.cwd(), 'examples/curbside-city/people/exitVan.json'), 'utf8'),
  );

  it('matches required dimensions, timing, and lands frame', () => {
    expect(data.kind).toBe('exit-van');
    expect(data.fps).toBe(24);
    expect(data.durationS).toBeLessThanOrEqual(1.5);
    expect(data.seat).toBe(0.98);
    expect(data.stepX).toBe(0.47);
    expect(data.stepHeight).toBeCloseTo(0.55, 4);
    expect(data.floorHeight).toBeCloseTo(0.71, 4);
    expect(data.roofRail).toBeCloseTo(2.05, 4);
    expect(data.lands).toBe(22);
    expect(data.maxStandingSlideMm).toBe(0);
    expect(data.maxCrownUnderRailM).toBeLessThan(data.roofRail);
    expect(data.way[0]).toEqual([0, 0.94, 0]);
    expect(data.way[data.way.length - 1]).toEqual([0.9, 0.915, -0.24]);
  });

  it('includes a valid low (0.70 m) block shaped like exitLowCar.json', () => {
    const low = data.low;
    expect(low.seat).toBe(0.7);
    expect(low.stepHeight).toBeCloseTo(0.27, 4);
    expect(low.floorHeight).toBeCloseTo(0.43, 4);
    expect(low.lands).toBe(22);
    expect(low.maxStandingSlideMm).toBe(0);
    expect(low.maxCrownUnderRailM).toBeLessThan(low.roofRail);
    expect(low.hips).toHaveLength(37);
    expect(low.hips[0]).toBeCloseTo(0.66, 4);
    expect(low.hips[36]).toBeCloseTo(0.915, 4);
    expect(Object.keys(low.turns).length).toBeGreaterThanOrEqual(10);
    for (const arr of Object.values(low.turns) as number[][]) {
      expect(arr).toHaveLength(37 * 4);
    }
  });
});
