import { describe, expect, it, vi } from 'vitest';
import { CurbsideStorm, localStormMode, stormGrip, windForce } from '../examples/curbside-city/localStorm';
import { CurbsideWeather, type WeatherDriven } from '../examples/curbside-city/curbsidePhase6';
import { weatherPixelRatioCaps } from '../examples/curbside-city/roadmapWeather';

const route = (query: string) => localStormMode(new URLSearchParams(query));
const origin = { x: -4, z: -14 };
const storm = (query = '?tornado=1', start = origin) =>
  new CurbsideStorm(new URLSearchParams(query), true, route(query) === 'tornado', start);

describe('Curbside local storms', () => {
  it('leaves existing weather modes, benchmarks and standard launches alone', () => {
    for (const query of [
      '',
      '?rain=storm',
      '?storm=0',
      '?storm=1&bay=1',
      '?tornado=1&afterhours=1',
      '?storm=1&roadmap=1',
      '?storm=1&bench',
    ])
      expect(route(query)).toBeNull();
    expect(route('?tornado=1&storm=1')).toBe('tornado');
    expect(route('?storm=1')).toBe('storm');
    expect(weatherPixelRatioCaps('?storm=1')).toEqual({ phone: 1.2 });
    expect(weatherPixelRatioCaps('?tornado=1&weatherQuality=full')).toBeUndefined();
  });
  it('approaches the starting boulevard from ahead, sweeps it with wind and follows with rain, wet roads, then drying', () => {
    const s = storm();
    const { front: f, sample: w } = s;
    expect(f.lightning).toBe(false);
    expect(f.quality).toBe('phone');
    expect(f.tornado.z - origin.z).toBeLessThan(-100);
    expect(w.rain).toBe(0);
    expect(stormGrip(w).grip).toBe(1);
    const car = { vx: 0, vy: 0, vz: 0, yawRate: 0, heading: Math.PI, airborne: false };
    windForce(car, w, 1 / 60);
    expect(car.vx).toBe(0);
    for (let i = 0; i < 11 * 30; i++) s.step(1 / 30, origin.x, origin.z);
    expect(w.tornado).toBeGreaterThan(0.7);
    expect(Math.hypot(w.windX, w.windZ)).toBeGreaterThan(35);
    windForce(car, w, 1 / 60);
    const impulse = Math.hypot(car.vx, car.vz);
    expect(impulse).toBeGreaterThan(0);
    expect(impulse).toBeLessThan(0.3);
    expect(Math.abs(car.yawRate)).toBeLessThan(0.01);
    for (let i = 0; i < 7 * 30; i++) s.step(1 / 30, origin.x, origin.z);
    expect(w.rain).toBeGreaterThan(0.9);
    expect(stormGrip(w).grip).toBeLessThan(0.82);
    expect(s.road(400, 400).wetness).toBe(0);
    for (let i = 0; i < 6 * 30; i++) s.step(1 / 30, origin.x, origin.z);
    expect(w.rain).toBe(0);
    expect(w.wetness).toBeGreaterThan(0.7);
    for (let i = 0; i < 22 * 30; i++) s.step(1 / 30, origin.x, origin.z);
    expect(w.wetness).toBe(0);
    s.dispose();
  });
  it('keeps the track in world space across spawns and matches across fixed step sizes', () => {
    const a = storm(),
      b = storm('?tornado=1', { x: origin.x + 180, z: origin.z - 75 });
    for (let i = 0; i < 540; i++) {
      a.step(1 / 30, origin.x, origin.z);
      b.step(1 / 60, origin.x + 180, origin.z - 75);
      b.step(1 / 60, origin.x + 180, origin.z - 75);
      if (i % 60 === 0) {
        expect(a.front.center.x + 180).toBeCloseTo(b.front.center.x, 6);
        expect(a.front.center.z - 75).toBeCloseTo(b.front.center.z, 6);
        expect(a.sample.rain).toBeCloseTo(b.sample.rain, 6);
      }
    }
    const old = a.front.center.clone();
    a.step(0, 400, 400);
    expect(a.front.center.equals(old)).toBe(true);
    expect(a.sample.rain).toBe(0);
    expect(a.road(origin.x, origin.z).rain).toBeGreaterThan(0.9);
    a.dispose();
    b.dispose();
  });
  it('sends local snow to the weather meshes without overwriting the saved cycle or stacking the loose-ground penalty', () => {
    const s = storm('?storm=1&rain=snow');
    s.step(18, origin.x, origin.z);
    const w = s.sample;
    expect(w.rain).toBe(0);
    expect(w.snow).toBeGreaterThan(0.9);
    expect(s.front.tornado.intensity).toBe(0);
    expect(stormGrip(w).grip).toBeLessThan(0.7);
    const base = { grip: 0.6, top: 0.9 };
    expect(stormGrip(w, base)).toEqual(base);
    const cycle = new CurbsideWeather('city');
    cycle.force('storm', true);
    const old = cycle.save();
    const sys: WeatherDriven = { drive: vi.fn(), mode: 'clear' };
    cycle.drive(sys, w);
    expect(sys.mode).toBe('snow');
    expect(sys.drive).toHaveBeenCalledWith({ rain: 0, wetness: 0, snow: w.snow, cover: w.cover });
    expect(cycle.save()).toEqual(old);
    s.dispose();
  });
});
