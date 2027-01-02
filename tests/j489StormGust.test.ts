import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { GullSim, type Outside, type Pose } from '../external/storm-rescue/src/gulls';
import { Handling } from '../external/storm-rescue/src/handling';
import * as L from '../external/storm-rescue/src/layout';
import { GUST_LEAD, GUST_PERIODS, GUST_SPEED, WIND, gust } from '../external/storm-rescue/src/wind';

const flatWater = {
  heightAt: () => 0,
  normalAt: (_x: number, _z: number, out: { x: number; y: number; z: number }) => { out.x = 0; out.y = 1; out.z = 0; return out; },
};

describe('Job 489 Step 1 — Storm Rescue gust (?squall=1)', () => {
  it('travels along WIND at exactly 8 m/s and is purely deterministic', () => {
    expect(GUST_SPEED).toBe(8);
    const samples = [GUST_LEAD - 1.2, GUST_LEAD, GUST_LEAD + 0.8, GUST_LEAD + 26, GUST_LEAD + 26.5];
    for (const t of samples) {
      const a = gust(t, 15, -20);
      const b = gust(t + 1, 15 + 8 * WIND.x, -20 + 8 * WIND.z);
      const c = gust(t + 3, 15 + 24 * WIND.x, -20 + 24 * WIND.z);
      expect(b).toBeCloseTo(a, 10);
      expect(c).toBeCloseTo(a, 10);
      // Same inputs always yield the exact same output (pure function).
      expect(gust(t, 15, -20)).toBe(a);
    }
    // Negative times wrap cleanly without NaN.
    const neg = gust(-100, 0, 0);
    expect(Number.isFinite(neg)).toBe(true);
    expect(neg).toBeGreaterThanOrEqual(0);
    expect(neg).toBeLessThanOrEqual(1);
  });

  it('has a quiet phase before each front and spaces peaks within 20..40 s', () => {
    // Quiet lead-in before the first gust hits the origin.
    for (let t = 0; t <= 6; t += 0.5) expect(gust(t, 0, 0)).toBe(0);
    expect(gust(GUST_LEAD, 0, 0)).toBeCloseTo(1, 6);

    // Every configured gap between consecutive fronts lies strictly inside 20..40 s.
    for (const gap of GUST_PERIODS) {
      expect(gap).toBeGreaterThanOrEqual(20);
      expect(gap).toBeLessThanOrEqual(40);
    }

    // Confirm detected peaks across a full 240 s trace match at most one gust every 20..40 s.
    const step = 0.25;
    const peaks: number[] = [];
    for (let t = 0; t < 240; t += step) {
      const prev = gust(t - step, 0, 0);
      const cur = gust(t, 0, 0);
      const next = gust(t + step, 0, 0);
      if (cur > 0.9 && cur >= prev && cur > next) peaks.push(t);
    }
    expect(peaks.length).toBeGreaterThanOrEqual(6);
    for (let i = 1; i < peaks.length; i++) {
      const gap = peaks[i] - peaks[i - 1];
      expect(gap).toBeGreaterThanOrEqual(20);
      expect(gap).toBeLessThanOrEqual(40);
    }
  });

  it('stays zero at or below sea 0.4 and ramps smoothly above it', () => {
    for (const sea of [0, 0.16, 0.3, 0.4]) {
      expect(gust(GUST_LEAD, 0, 0, sea)).toBe(0);
    }
    const low = gust(GUST_LEAD, 0, 0, 0.45);
    const mid = gust(GUST_LEAD, 0, 0, 0.525);
    const high = gust(GUST_LEAD, 0, 0, 0.65);
    expect(low).toBeGreaterThan(0);
    expect(mid).toBeGreaterThan(low);
    expect(high).toBeCloseTo(1, 6);
  });

  it('keeps ?squall=1 off by default, leaves handling.ts untouched, and defers headlightCones to Step 2', () => {
    const worldSrc = readFileSync(resolve('external/storm-rescue/src/world.ts'), 'utf8');
    const effectsSrc = readFileSync(resolve('external/storm-rescue/src/effects.ts'), 'utf8');
    const handlingSrc = readFileSync(resolve('external/storm-rescue/src/handling.ts'), 'utf8');
    const rigSrc = readFileSync(resolve('external/storm-rescue/src/rigging.ts'), 'utf8');

    expect(worldSrc).toContain("q.get('squall') === '1'");
    expect(worldSrc).toContain('return this.squallEnabled ? gust(');
    expect(effectsSrc).toContain('world.gustAt(');
    expect(rigSrc).toContain('this.world.gustAt(');
    // Step 1 leaves headlightCones / weather.ts untouched.
    expect(effectsSrc).not.toContain('headlightCones');
    // Boat physics never reads gust.
    expect(handlingSrc).not.toContain('gust');
    expect(handlingSrc).toContain('const blow = 3 + sea * 12;');
  });

  it('leaves GullSim bit-for-bit identical when gust is 0/omitted, and drifts with gust = 1', () => {
    const run = (g?: number): Pose => {
      const sim = new GullSim(20);
      const o: Outside = { sea: 0.85, dusk: 0.6, rain: 0.6, water: () => 0, ...(g === undefined ? {} : { gust: g }) };
      const boat = { x: 20, z: 178, vx: 0, vz: 0 };
      for (let i = 0; i < 180; i++) sim.update(1 / 60, o, boat);
      const p: Pose = { x: 0, y: 0, z: 0, yaw: 0, pitch: 0, bank: 0, effort: 0, beat: 0, fold: 0, stand: 0 };
      return sim.pose(21, p);
    };
    const a = run(undefined);
    const b = run(0);
    expect(b).toEqual(a);
    // At sea=0.85, dusk=0.6, rain=0.6, followers may be airborne or resting; verify airborne drift in milder dusk/rain.
    const airRun = (g: number) => {
      const sim = new GullSim(20);
      const o: Outside = { sea: 0.5, dusk: 0.2, rain: 0.2, water: () => 0, gust: g };
      const boat = { x: 20, z: 178, vx: 4, vz: -2 };
      for (let i = 0; i < 120; i++) sim.update(1 / 60, o, boat);
      return sim.birds.map((bird) => bird.x + bird.z);
    };
    const g0 = airRun(0);
    const g1 = airRun(1);
    expect(g1.some((v, i) => Math.abs(v - g0[i]) > 1e-4)).toBe(true);
  });

  it('keeps Handling boat physics unaffected over 30 s of stormy sailing', () => {
    const h = new Handling(flatWater);
    h.place(L.START, 0.5);
    const ev = { slam: () => {}, hit: () => {} };
    for (let i = 0; i < 30 * 60; i++) {
      h.step(1 / 60, { throttle: 0.6, steer: 0.05, boost: false }, 0.85, ev, true);
    }
    expect(Number.isFinite(h.hull.position.x)).toBe(true);
    expect(Number.isFinite(h.hull.position.z)).toBe(true);
    expect(h.hull.health).toBeGreaterThan(0);
  });
});
