import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

interface MotionJson {
  kind: string;
  fps: number;
  durationS: number;
  seat: number;
  roofRail: number;
  maxStandingSlideMm: number;
  maxCrownUnderRailM: number;
  way: number[][];
  turns: Record<string, number[]>;
  low?: {
    seat: number;
    roofRail: number;
    maxStandingSlideMm: number;
    maxCrownUnderRailM: number;
    hips: number[];
  };
}

describe('Job 347 procedural cabin motions (no Curbside edits)', () => {
  it('exitLowCar.json exits cleanly in ~1.5 s with <= 1 mm/frame shoe slide and head under roof rail', () => {
    const data = JSON.parse(readFileSync(resolve('docs/proof/j347/exitLowCar.json'), 'utf8')) as MotionJson;
    expect(data.fps).toBe(24);
    expect(data.durationS).toBeCloseTo(1.5, 2);
    expect(data.way.length).toBe(37);
    expect(data.maxStandingSlideMm).toBeLessThanOrEqual(1.0);
    expect(data.maxCrownUnderRailM).toBeLessThan(data.roofRail);
    expect(data.low).toBeDefined();
    expect(data.low!.maxStandingSlideMm).toBeLessThanOrEqual(1.0);
    expect(data.low!.maxCrownUnderRailM).toBeLessThan(data.low!.roofRail);
    expect(Object.keys(data.turns).length).toBeGreaterThanOrEqual(15);
  });

  it('boardVan.json boards a 0.85 m seat van in ~1.5 s with <= 1 mm/frame shoe slide and head under roof rail', () => {
    const data = JSON.parse(readFileSync(resolve('docs/proof/j347/boardVan.json'), 'utf8')) as MotionJson;
    expect(data.fps).toBe(24);
    expect(data.durationS).toBeCloseTo(1.5, 2);
    expect(data.seat).toBeCloseTo(0.85, 3);
    expect(data.way.length).toBe(37);
    expect(data.maxStandingSlideMm).toBeLessThanOrEqual(1.0);
    expect(data.maxCrownUnderRailM).toBeLessThan(data.roofRail);
    expect(data.way[data.way.length - 1][1]).toBeCloseTo(0.81, 2);
  });
});
