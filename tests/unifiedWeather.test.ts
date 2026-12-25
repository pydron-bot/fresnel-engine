import { it, expect, describe } from 'vitest';
import * as THREE from 'three/webgpu';
import { StormCapture } from '../src/webgpu/sky/stormCapture';
import { StormBudget } from '../src/webgpu/sky/stormBudget';
import { StormFront } from '../src/webgpu/sky/stormFront';
import { WeatherSystem } from '../src/vfx/weather';

describe('Weather on a moving front', () => {
  it('uses a fixed simulation while adapting pixel count, ray steps and relighting cadence', () => {
    const f = new StormFront({ quality: 'phone' });
    const b = f.budget;
    const initial = f.cells[0].growth;
    for (let i = 0; i < 200; i++) b.sample(44, 11);
    expect(b.scale).toBe(1);
    for (let i = 0; i < 120; i++) b.sample(44);
    f.advance(0);
    expect(b.scale).toBe(0.56);
    expect(f.stepScale.value).toBe(0.58);
    expect(b.lightingInterval).toBe(0.6);
    expect(f.cells[0].growth).toBe(initial);
    for (let i = 0; i < 540; i++) b.sample(16, 8);
    expect(b.scale).toBe(1);
    expect(b.samples).toBe(1);
    expect(b.lightingInterval).toBe(0);
    f.dispose();
  });
  it('recovers in three steps even after a long overload at the detail floor', () => {
    const b = new StormBudget();
    for (let i = 0; i < 3600; i++) b.sample(55);
    expect(b.scale).toBe(0.56);
    for (const scale of [0.69, 0.83, 1]) {
      for (let i = 0; i < 175; i++) b.sample(12);
      expect(b.scale).toBe(scale);
    }
    for (let i = 0; i < 3600; i++) b.sample(12);
    for (let i = 0; i < 33; i++) b.sample(55);
    expect(b.scale).toBe(0.83);
  });
  it('ignores hidden tabs and one-off stalls', () => {
    const b = new StormBudget();
    for (let i = 0; i < 300; i++) b.sample(1000);
    expect(b.scale).toBe(1);
    for (let i = 0; i < 300; i++) b.sample(i % 3 === 0 ? 40 : i % 3 === 1 ? 16 : 1000);
    expect(b.scale).toBe(1);
  });
  it('keeps snow separate, records the actual track and invalidates future footprints when seeking', () => {
    const f = new StormFront({ quality: 'phone' });
    const r = f.cells[0],
      x = f.center.x + r.rainX * 5000,
      z = f.center.z + r.rainZ * 5000;
    f.snowFraction = 1;
    f.advance(0);
    expect(f.rainAt(x, z)).toBe(0);
    const a = f.weatherAt(x, z);
    expect(a.snow).toBeGreaterThan(0.7);
    expect(a.wetness).toBe(0);
    f.center.x += 10000;
    f.advance(0.6);
    expect(f.weatherAt(x, z, f.ground, a)).toBe(a);
    expect(a.snow).toBe(0);
    expect(a.cover).toBeGreaterThan(0.7);
    expect(a.wetness).toBe(0);
    f.time = 0;
    f.advance(0);
    expect(f.weatherAt(x, z).cover).toBe(0);
    f.weather = { rain: 0.5, snow: 0.5 };
    f.advance(0.1);
    const wet = f.weatherAt(x + 10000, z);
    expect(wet.rain).toBeGreaterThan(0.2);
    expect(wet.snow).toBeCloseTo(wet.rain);
    f.dispose();
  });
  it('links light, local gusts, and tornado forces to the same cell', () => {
    const f = new StormFront({ quality: 'phone' });
    f.tornado.enabled = true;
    f.wind = 0;
    f.advance(0);
    const t = f.tornado;
    const wind = f.weatherAt(t.x + t.radius, t.z);
    expect(wind.tornado).toBeGreaterThan(0.5);
    expect(Math.hypot(wind.windX, wind.windZ)).toBeGreaterThan(25);
    expect(f.weatherAt(t.x + 10000, t.z).windX).toBe(0);
    expect(f.weatherAt(f.center.x, f.center.z).cloudShadow).toBeGreaterThan(0);
    f.solarDirection.set(0, -1, 0);
    expect(f.weatherAt(f.center.x, f.center.z).cloudShadow).toBe(0);
    f.dispose();
  });
  it('reuses packed lighting during camera motion and empties the capture after detaching', () => {
    const f = new StormFront({ quality: 'phone' }),
      capture = new StormCapture();
    const sun = new THREE.Vector3(0, 1, 0),
      eye = new THREE.Vector3();
    expect(capture.update(f, eye, sun)).toBe(true);
    const atlas = (capture as unknown as { field: THREE.Data3DTexture }).field;
    const version = atlas.version;
    const data = atlas.image.data as Uint8Array;
    for (let i = 0; i < 3; i++) {
      expect(data.slice(i * 32000, (i + 1) * 32000).some((v, j) => j % 4 === 0 && v > 50)).toBe(true);
    }
    expect(capture.update(f, eye.set(5, 6, 7), sun)).toBe(false);
    expect(atlas.version).toBe(version);
    expect(capture.camera.value.equals(eye)).toBe(true);
    f.regenerate('supercell', 23);
    capture.update(f, eye, sun);
    expect(atlas.version).toBeGreaterThan(version);
    expect(capture.update(undefined, eye, sun)).toBe(true);
    expect(capture.active.value).toBe(0);
    capture.dispose();
    f.dispose();
  });
  it('never teleports drops when the wind changes after a long drive', () => {
    const w = new WeatherSystem(new THREE.Scene(), 3, 3);
    const pos = new THREE.Vector3();
    w.drive({ rain: 1, snow: 0, wetness: 1, cover: 0 });
    for (let i = 0; i < 2000; i++) w.update(0.05, pos, 1, 2);
    const p = (w as unknown as { rainPositions: Float32Array }).rainPositions;
    const x = p[0];
    w.update(0, pos, 20, 1);
    expect(p[0]).toBe(x);
    w.update(0.01, pos, 20, 1);
    expect((p[0] - x + 44) % 44).toBeCloseTo(0.28, 3);
    w.dispose();
  });
  it('rains in the same places each time, whatever else drew random numbers before', () => {
    const drops = () => {
      Math.random();
      const w = new WeatherSystem(new THREE.Scene(), 40, 40);
      w.drive({ rain: 1, snow: 1, wetness: 1, cover: 1 });
      w.update(0.05, new THREE.Vector3(3, 2, 1));
      const { rainPositions, snowPositions } = w as unknown as Record<string, Float32Array>;
      w.dispose();
      return [...rainPositions, ...snowPositions];
    };
    const once = drops();
    expect(new Set(once).size).toBeGreaterThan(100);
    expect(drops()).toEqual(once);
  });
});
