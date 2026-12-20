import { describe, expect, it } from 'vitest';
import { StormModel } from '../src/webgpu/sky/stormModel';

describe('interacting storm cells', () => {
  it('seeks without stepping or retaining history, including backwards through the loop', () => {
    const model = new StormModel(18);
    const frame = structuredClone(model.sample(13.5));
    model.sample(37, 0, 2);
    model.sample(1e8, 1, 3);
    expect(model.sample(13.5 - StormModel.period)).toEqual(frame);
    expect(new StormModel(18).sample(13.5 + StormModel.period)).toEqual(frame);
    expect(new StormModel(19).sample(13.5)).not.toEqual(frame);
  });

  it('grows and dissipates each cell while keeping a mature cloud in view', () => {
    for (const seed of [0, 18, 4294967295]) {
      const model = new StormModel(seed);
      const high = [0, 0, 0],
        low = [1, 1, 1];
      expect(model.sample(0)[0].growth).toBeGreaterThan(0.9);
      let weakestFront = 1;
      let reach = 0;
      for (let t = 0; t < StormModel.period; t += 0.5) {
        const cells = model.sample(t, 0.8, 3);
        weakestFront = Math.min(weakestFront, Math.max(...cells.map((c) => c.growth)));
        cells.forEach((c, i) => {
          high[i] = Math.max(high[i], c.growth);
          low[i] = Math.min(low[i], c.growth);
          reach = Math.max(reach, Math.abs(c.x) + c.size * 0.5);
        });
      }
      expect(Math.min(...high)).toBeGreaterThan(0.86);
      expect(low).toEqual([0, 0, 0]);
      expect(weakestFront).toBeGreaterThan(0.7);
      expect(reach).toBeLessThan(0.95);
    }
  });

  it('advects outflow into a growing neighbour and then suppresses its growth through competition', () => {
    const model = new StormModel(18);
    const calm = { ...model.sample(4, 0.8, 0)[2] };
    const windy = { ...model.sample(4, 0.8, 1)[2] };
    expect(windy.phase).toBe(calm.phase);
    expect(windy.lift).toBeGreaterThan(calm.lift);
    expect(windy.growth).toBeGreaterThan(calm.growth);
    // Stronger wind moves the source's gust front past the neighbour earlier.
    const late = { ...model.sample(10, 0.8, 3)[2] };
    const still = model.sample(10, 0.8, 0)[2];
    expect(late.depletion).toBeGreaterThan(still.depletion);
    expect(late.lift).toBeLessThan(still.lift);
    expect(late.growth).toBeLessThan(still.growth);
  });

  it('delays rainfall until the updraft develops and confines discharges to wet towers', () => {
    const model = new StormModel(18);
    const pulses = [0, 0, 0];
    let maxDryFlash = 0,
      maxFlash = 0;
    const flashing = [false, false, false];
    for (let k = 0; k < StormModel.period * 20; k++) {
      model.sample(k / 20).forEach((cell, i) => {
        maxFlash = Math.max(maxFlash, cell.flash);
        if (!cell.rain) maxDryFlash = Math.max(maxDryFlash, cell.flash);
        if (!flashing[i] && cell.flash > 0) pulses[i]++;
        flashing[i] = cell.flash > 0;
      });
    }
    expect(pulses).toEqual([4, 4, 4]);
    expect(maxFlash).toBeGreaterThan(0.75);
    expect(maxDryFlash).toBe(0);
    expect(model.sample(10)[2]).toMatchObject({ rain: 0 });
    expect(model.sample(30)[2].rain).toBeGreaterThan(0.5);
    for (const c of model.sample(0, 0))
      expect(c).toMatchObject({ rain: 0, growth: 0, flash: 0, lift: 0, depletion: 0 });
  });

  it('matches the wind-displaced shaft footprint on the ground and blends overlap within [0,1]', () => {
    const model = new StormModel(18);
    const c = model.sample(0)[0];
    expect(c.rainX).toBeGreaterThan(c.x);
    expect(model.rainAt(c.rainX, c.rainZ)).toBeCloseTo(c.rain);
    expect(model.rainAt(c.rainX + c.rainRadius * 0.575, c.rainZ)).toBeCloseTo(c.rain * 0.5);
    expect(model.rainAt(c.rainX + c.rainRadius, c.rainZ)).toBeCloseTo(0);
    expect(model.rainAt(3, -2)).toBe(0);
    const [a, , b] = model.sample(20.5, 1, 3);
    const fraction = a.rainRadius / (a.rainRadius + b.rainRadius);
    const x = a.rainX + (b.rainX - a.rainX) * fraction,
      z = a.rainZ + (b.rainZ - a.rainZ) * fraction;
    const edge = (Math.hypot(x - a.rainX, z - a.rainZ) / a.rainRadius - 0.15) / 0.85;
    expect(edge).toBeGreaterThan(0);
    expect(edge).toBeLessThan(1);
    const weight = 1 - edge * edge * (3 - 2 * edge);
    expect(model.rainAt(x, z)).toBeCloseTo(1 - (1 - a.rain * weight) * (1 - b.rain * weight));
  });
});
