import { expect, it } from 'vitest';
import { Vector3 } from 'three/webgpu';
import { attenuation, arrival, duration, gust, route, scatter, survivor, WIND } from '../examples/storm-trials/squall';
import { Weather } from '../examples/storm-trials/weather';
import { TIERS } from '../external/storm-rescue/src/tiers';
import { shelterAt } from '../external/storm-rescue/src/layout';

it('leaves shelter and receives the same gust eight metres downwind one second later', () => {
  const a = route(0),
    b = route(duration);
  expect(shelterAt(a.x, a.z)).toBeLessThan(shelterAt(b.x, b.z));
  const t = arrival(-30, 262);
  expect(gust(t, -30, 262)).toBe(1);
  expect(gust(t + 1, -30 + 8 * WIND.x, 262 + 8 * WIND.z)).toBeCloseTo(1);
  expect(gust(t, -30 + 8 * WIND.x, 262 + 8 * WIND.z)).toBeLessThan(0.3);
  expect(arrival(a.x, a.z)).toBeGreaterThan(t);
});
it('protects the centre and stops brightening drops beyond the jacket', () => {
  for (let i = 0; i <= 32; i++) expect(scatter(i, 0, 32)).toBe(0);
  expect(scatter(10, 1, 32)).toBe(1);
  expect(scatter(10, 5, 32)).toBe(0);
  expect(scatter(12, 1, 10)).toBe(0);
});
it.each([TIERS.phone, TIERS.high])('keeps $name particle geometry identical when the lamp catches spray', (tier) => {
  const eye = new Vector3().copy(route(3));
  const dir = new Vector3(survivor.x, 0.5, survivor.z).sub(eye);
  const range = dir.length();
  dir.normalize();
  const fx = new Weather(tier.rain, tier.spray);
  fx.update(3, eye, dir, range, true, false);
  const before = fx.position.array.slice();
  expect(fx.lit).toBe(0);
  fx.update(3, eye, dir, range, true, true);
  expect(fx.lit).toBeGreaterThan(0);
  expect(fx.count).toBe(tier.rain + tier.spray);
  expect(fx.position.array.every((n, i) => n === before[i])).toBe(true);
  fx.update(3, eye, dir, range, false, true);
  expect(fx.position.array.some((n, i) => n !== before[i])).toBe(true);
  fx.dispose();
});

it('feathers the spray on both sides and lowers the contrast of distant rain', () => {
  expect(scatter(10, 0.3, 32)).toBeLessThan(scatter(10, 1, 32));
  expect(scatter(10, 1, 32)).toBeGreaterThan(scatter(10, 2.5, 32));
  expect(attenuation(20, 32)).toBeLessThan(attenuation(10, 32));
  expect(attenuation(10, 50)).toBeLessThan(0.2);
});
