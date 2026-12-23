import { describe, expect, it } from 'vitest';
import { CurbsideWeather } from '../examples/curbside-city/curbsidePhase6';
import { windForce } from '../examples/curbside-city/localStorm';
import { PassingStorm, wetGrip } from '../examples/curbside-city/passingStorm';

const DT = 1 / 20;
const make = (map = 'city') => ({ w: new CurbsideWeather(map, () => 0.5), s: new PassingStorm(() => 0.5) });
const run = ({ w, s }: ReturnType<typeof make>, seconds: number, each?: (t: number) => void) => {
  for (let i = 0; i < seconds / DT; i++) {
    w.step(DT);
    s.step(DT, w.cycle, w.mode, 0, 0);
    each?.(i * DT);
  }
};

describe('a storm passing over', () => {
  it('shows its cloud, then blows, then rains, then leaves the streets to dry', () => {
    const k = make();
    k.w.passFront(60);
    let bank = 0, blew = 0, rained = 0, stopped = 0, dried = 0, windiest = 0;
    let last = { ...k.s.here }, jump = 0;
    run(k, 240, (t) => {
      const h = k.s.here;
      if (!bank && k.s.bank.much > 0.5) bank = t;
      const wind = Math.hypot(h.windX, h.windZ);
      windiest = Math.max(windiest, wind);
      if (!blew && wind > 4) blew = t;
      if (!rained && h.rain > 0.1) rained = t;
      if (rained && !stopped && h.rain < 0.01) stopped = t;
      if (stopped && !dried && h.wetness === 0) dried = t;
      for (const f of ['rain', 'wetness', 'cloud'] as const) jump = Math.max(jump, Math.abs(h[f] - last[f]));
      last = { ...h };
    });
    expect(bank).toBeGreaterThan(0);
    expect(blew).toBeGreaterThan(bank);
    expect(rained).toBeGreaterThan(blew);
    expect(stopped).toBeGreaterThan(rained + 40);
    expect(dried).toBeGreaterThan(stopped + 50);
    expect(dried).toBeLessThan(stopped + 90);
    expect(windiest).toBeLessThan(25);
    expect(jump).toBeLessThan(0.05);
  });

  it('wets one street before the next', () => {
    const k = make();
    k.w.passFront();
    run(k, 22);
    expect(k.s.road(0, 0).wetness).toBeGreaterThan(0.2);
    expect(k.s.road(400, 150).wetness).toBe(0);
    expect(wetGrip(k.s.road(400, 150))).toBeUndefined();
    expect(wetGrip(k.s.road(0, 0))!.grip).toBeLessThan(0.96);
    expect(wetGrip({ ...k.s.here, wetness: 1, cover: 0 })!.grip).toBeCloseTo(0.78);
  });

  it('thunders in the hardest showers only, after the flash, without a strobe', () => {
    const k = make();
    k.w.passFront(100);
    const flashes: number[] = [], claps: { t: number; d: number }[] = [];
    let was = 0;
    run(k, 140, (t) => {
      if (k.s.flash > 0.01 && was <= 0.01) flashes.push(t);
      was = k.s.flash;
      const d = k.s.clap();
      if (d !== null) claps.push({ t, d });
    });
    expect(flashes.length).toBeGreaterThan(2);
    expect(claps.length).toBe(flashes.length);
    expect(claps[0].t - flashes[0]).toBeCloseTo(claps[0].d / 343, 0);
    for (let i = 1; i < flashes.length; i++) expect(flashes[i] - flashes[i - 1]).toBeGreaterThan(8);

    const light = make();
    light.w.passFront(100);
    light.w.cycle.restore({ ...light.w.save(), target: 0.6 });
    run(light, 140, () => expect(light.s.flash).toBe(0));
    expect(light.s.clap()).toBeNull();
  });

  it('is everywhere, and just what the cycle says, when somebody chose it or it was falling at the start', () => {
    const k = make();
    for (const mode of ['rain', 'storm', 'snow', 'clear'] as const) {
      k.w.force(mode);
      run(k, 20, () => {
        expect(k.s.here.rain).toBe(k.w.rain);
        expect(k.s.here.wetness).toBe(k.w.wetness);
        expect(k.s.road(900, -900).rain).toBe(k.w.rain);
      });
    }
    const loaded = make();
    loaded.w.restore({ raining: true, rain: 0.8, wetness: 0.9, target: 0.8, timer: 30, snowing: false, snow: 0, cover: 0 });
    run(loaded, 5);
    expect(loaded.s.here.rain).toBeCloseTo(0.8);
    expect(loaded.s.here.wetness).toBeGreaterThan(0.85);
    // Its end does come over as an edge.
    run(loaded, 38);
    expect(loaded.w.rain).toBeLessThan(0.3);
    expect(loaded.s.here.rain).toBeCloseTo(0.8);
    run(loaded, 20);
    expect(loaded.s.here.rain).toBe(0);
  });

  it('brings snow to Northridge, and it lies', () => {
    const k = make('northridge');
    k.w.cycle.set(true, 70, true);
    run(k, 80);
    expect(k.s.here.snow).toBeGreaterThan(0.5);
    expect(k.s.here.rain).toBe(0);
    expect(k.s.here.cover).toBeGreaterThan(0.4);
  });

  it('leans on a moving car, no more', () => {
    const car = { vx: 0, vy: 0, vz: 20, yawRate: 0, heading: 0, airborne: false };
    const w = { windX: 20, windY: 0, windZ: 0, tornado: 0 };
    for (let i = 0; i < 60; i++) windForce(car, w, 1 / 60);
    expect(car.vx).toBeGreaterThan(0.5);
    expect(car.vx).toBeLessThan(2);
    const parked = { ...car, vx: 0, vz: 0 };
    windForce(parked, w, 1 / 60);
    expect(parked.vx).toBe(0);
  });
});
