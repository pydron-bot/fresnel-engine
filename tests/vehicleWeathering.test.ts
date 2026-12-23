import { weatherPlayerCar } from '../examples/curbside-city/coachwork';
import { describe, expect, it } from 'vitest';
import * as THREE from 'three/webgpu';
import {
  VehicleWeathering,
  createWeatheringState,
  groundMud,
  stepWeathering,
  wiperAngle,
  type WeatheringInput,
} from '../examples/curbside-city/vehicleWeathering';

const base: WeatheringInput = { dt: 0.05, speed: 15, offroad: 0, rain: 0, wetness: 0, reduceMotion: false };
const run = (s: ReturnType<typeof createWeatheringState>, i: Partial<WeatheringInput>, sec: number) => {
  for (let t = 0; t < sec / 0.05; t++) stepWeathering(s, { ...base, ...i });
  return s;
};

describe('vehicle weathering', () => {
  it('fits forward glass and wheel arches only to known Blender bodies', () => {
    const group = new THREE.Group();
    expect(weatherPlayerCar(group, 'scooter')).toBeNull();
    for (const id of [
      'sedan',
      'sports',
      'pickup',
      'police_suv',
      'van',
      'police',
      'limo',
      'compact',
      'wagon',
      'muscle',
      'taxi',
    ]) {
      const kit = weatherPlayerCar(group, id)!;
      kit.update({ ...base, rain: 1 });
      const p = kit.mesh.geometry.getAttribute('position');
      for (let v = p.count - 8; v < p.count; v++) expect(p.getZ(v)).toBeGreaterThan(0);
      kit.dispose();
    }
    expect(group.children).toHaveLength(0);
  });
  it('accumulates mud faster offroad and wetter, and persists when stopped', () => {
    const dry = run(createWeatheringState(), { offroad: 1 }, 20);
    const wet = run(createWeatheringState(), { offroad: 1, wetness: 1 }, 20);
    expect(wet.mud).toBeGreaterThan(dry.mud);
    expect(dry.mud).toBeGreaterThan(0.05);
    const m = dry.mud;
    run(dry, { speed: 0 }, 10);
    expect(dry.mud).toBe(m);
  });
  it('rain rinses dirt; paved driving does not grow mud', () => {
    const s = run(createWeatheringState(), { offroad: 1 }, 40);
    const d = s.dirt;
    run(s, { speed: 0, rain: 1 }, 30);
    expect(s.dirt).toBeLessThan(d);
    expect(run(createWeatheringState(), {}, 20).mud).toBe(0);
  });
  it('wipers sweep in rain, park when dry, and hold still under reduced motion', () => {
    const s = run(createWeatheringState(), { rain: 1 }, 2);
    expect(s.wiper).toBeGreaterThan(0);
    run(s, { rain: 0 }, 30);
    expect(s.wiper).toBe(0);
    expect(run(createWeatheringState(), { rain: 1, reduceMotion: true }, 3).wiper).toBe(0);
    expect(wiperAngle(0)).toBe(0);
    expect(wiperAngle(Math.PI)).toBeGreaterThan(0.9);
  });
  it('paused and huge dt never jump state; values stay clamped', () => {
    const s = createWeatheringState();
    stepWeathering(s, { ...base, offroad: 1, paused: true });
    expect(s.time).toBe(0);
    for (let i = 0; i < 2000; i++) stepWeathering(s, { ...base, dt: 5, offroad: 1, wetness: 1 });
    expect(s.mud).toBeLessThanOrEqual(1);
    expect(s.dirt).toBeLessThanOrEqual(1);
  });
  it('maps surfaces to mud', () => {
    expect(groundMud(0)).toBe(0);
    expect(groundMud(2)).toBe(1);
    expect(groundMud(null, true)).toBeGreaterThan(0);
  });
  it('is one mesh, attaches, updates in place, and disposes', () => {
    const w = new VehicleWeathering();
    const group = new THREE.Group();
    w.attach(group);
    expect(group.children).toEqual([w.mesh]);
    const verts = w.mesh.geometry.getAttribute('position').count;
    for (let i = 0; i < 100; i++) w.update({ ...base, offroad: 1, rain: 1 });
    expect(w.mesh.geometry.getAttribute('position').count).toBe(verts);
    expect(w.mesh.geometry.getAttribute('color').getW(16)).toBeGreaterThan(0.1); // first arch pad
    expect(w.update(base, false)).toBe(false);
    expect(w.mesh.visible).toBe(false);
    w.rebuild({ halfWidth: 1.2 });
    w.dispose();
    expect(group.children.length).toBe(0);
    expect(w.update(base)).toBe(false);
    w.dispose();
  });
});
