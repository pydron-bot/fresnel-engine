import { expect, it } from 'vitest';
import { StreetClouds, skylineStrip } from '../examples/curbside-city/coastalSky';
import { CLOUD_PRESETS } from '../src/webgpu/sky/clouds';

it('integrates wind without jumping at a gust, a pause, or a change of frame rate', () => {
  const a = new StreetClouds('sterling');
  const b = new StreetClouds('sterling');
  a.update(1, 12, 0, 3, -2);
  for (let i = 0; i < 4; i++) b.update(0.25, 12, 0, 3, -2);
  expect(a.plane.toArray()).toEqual(b.plane.toArray());
  b.update(0, 12, 0, -8, 5);
  expect(b.plane.toArray()).toEqual(a.plane.toArray());
  b.update(0.5, 12, 0, -8, 5);
  expect(b.plane.toArray().slice(0, 2)).toEqual([1, -0.5]);
});

it('transitions between regional fair skies, sunset and a common storm', () => {
  const port = new StreetClouds('sterling');
  const city = new StreetClouds('city');
  port.update(0, 12, 0, 0, 0);
  city.update(0, 12, 0, 0, 0);
  expect(port.shape.w).toEqual(CLOUD_PRESETS['Layered stratus'].cloudType);
  expect(port.shape.x).toBeLessThan(city.shape.x);
  port.update(0, 18.5, 0, 0, 0);
  expect(port.shape.z).toBeCloseTo(CLOUD_PRESETS['Dramatic sunset'].cloudSilver);
  for (const field of [port, city]) {
    field.update(0, 15, 2, 0, 0);
    expect(field.shape.y).toBeCloseTo(CLOUD_PRESETS['Towering thunderheads'].cloudDensity);
    expect(field.plane.z * field.plane.w).toBeCloseTo(2.05);
  }
});

it('packs a deterministic skyline and reserves chimney lights for the port', () => {
  const port = skylineStrip('sterling').image.data!;
  expect(port.byteLength).toBe(4096);
  expect(port).toEqual(skylineStrip('sterling').image.data!);
  const beacon = (v: number, i: number) => i % 4 === 2 && v > 0;
  expect(port.some(beacon)).toBe(true);
  expect(skylineStrip('city').image.data!.some(beacon)).toBe(false);
});
