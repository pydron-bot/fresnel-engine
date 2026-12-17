/**
 * Curbside's world effects wired in 7.2.0 (`examples/curbside-city/curbsideWorldFx.ts`) and the engine planners under
 * them (`src/world/worldEffects.ts`), against the original's rules.
 */
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import * as THREE from 'three/webgpu';
import { FIREWORKS_COLOURS, Flyovers, flyoverAt, flyoverPath, mapSprinklers, planSearchlights, SPRINKLER_CYCLE } from '../src/index';
import { CurbsideFireworks, CurbsideFlyovers, CurbsideParkWater, CurbsideSearchlights, plazaFountains, type WorldFxSink } from '../examples/curbside-city/curbsideWorldFx';

function seeded(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

class Sink implements WorldFxSink {
  shells: number[][] = [];
  drops: { y: number; vy: number; life: number; add: number }[] = [];
  firework(x: number, y: number, z: number, r: number, g: number, b: number): void {
    this.shells.push([x, y, z, r, g, b]);
  }
  drop(_x: number, y: number, _z: number, _vx: number, vy: number, _vz: number, life: number, _r: number, _g: number, _b: number, add: number): void {
    this.drops.push({ y, vy, life, add });
  }
}

const city = JSON.parse(readFileSync(resolve(__dirname, '../examples/public/assets/curbside/maps/city.json'), 'utf8'));
const view = { minX: -60, maxX: 60, minZ: -40, maxZ: 40 };

describe('Fireworks', () => {
  it('uses the original six colours (pink, cyan, gold, violet, green, white)', () => {
    expect(FIREWORKS_COLOURS).toEqual([[1.0, 0.18, 0.55], [0.2, 0.85, 1.0], [1.0, 0.72, 0.2], [0.65, 0.3, 1.0], [0.3, 1.0, 0.45], [1.0, 0.95, 0.85]]);
  });

  it('sets off shells over downtown only around midnight, 14–22 m up, each with a flash and a glow on the road', () => {
    const fw = new CurbsideFireworks(seeded(3));
    const fx = new Sink();
    for (let i = 0; i < 600; i++) fw.update(0.05, 14, view, fx, 1);
    expect(fx.shells.length).toBe(0);
    for (let i = 0; i < 600; i++) fw.update(0.05, 0.1, view, fx, 1);
    // ~ (30 s / 0.7 s) shells in view at full level.
    expect(fx.shells.length).toBeGreaterThan(25);
    expect(fx.shells.length).toBeLessThan(65);
    for (const [, y] of fx.shells) expect(y).toBeGreaterThanOrEqual(14), expect(y).toBeLessThanOrEqual(22);
    const glows: number[] = [];
    const n = fw.glows({ addFlat: (_x, y) => glows.push(y) }, 0);
    expect(glows.length).toBe(n * 2);
    // Far from downtown: no shells, whatever the hour.
    const far = new Sink();
    for (let i = 0; i < 600; i++) fw.update(0.05, 0.1, { minX: 400, maxX: 500, minZ: 400, maxZ: 480 }, far, 1);
    expect(far.shells.length).toBe(0);
    // Under a low camera, always at least 5 m below it.
    const low = new Sink();
    for (let i = 0; i < 600; i++) fw.update(0.05, 0.1, view, low, 1, 19);
    expect(low.shells.length).toBeGreaterThan(0);
    for (const [, y] of low.shells) expect(y).toBeLessThanOrEqual(14);
  });
});

describe('Searchlights', () => {
  it('plans at most six on downtown roofs ≥ 9.5 m, 110 m apart, tallest first, the lamp 1.2 m over the drawn roof', () => {
    const b = (x: number, h: number, district = 'downtown', seed = 0.5) => ({ minX: x - 5, maxX: x + 5, minZ: -5, maxZ: 5, height: h, district, seed, roof: h * 1.55 });
    const s = planSearchlights([b(0, 12), b(50, 14), b(200, 10), b(400, 9), b(600, 20, 'arts'), b(800, 11)]);
    expect(s.map((q) => q.x)).toEqual([50, 800, 200]);
    expect(s[0].y).toBeCloseTo(14 * 1.55 + 1.2);
    expect(planSearchlights(Array.from({ length: 20 }, (_, i) => b(i * 200, 10))).length).toBe(6);
  });

  it('draws a beam and a lamp glow each at night, nothing by day, and one housing mesh', () => {
    const sl = new CurbsideSearchlights([{ minX: -5, maxX: 5, minZ: -5, maxZ: 5, height: 12, district: 'downtown', seed: 0.3 }]);
    expect(sl.mesh).toBeInstanceOf(THREE.Mesh);
    const calls: number[] = [];
    sl.glows({ addFlat: (...a) => calls.push(a[9]) }, 0, 10);
    expect(calls.length).toBe(0);
    sl.glows({ addFlat: (...a) => calls.push(a[9]) }, 1, 10);
    expect(calls.length).toBe(2);
  });
});

describe('Park water', () => {
  it('keeps one fountain per plaza, and seeds the sprinklers from the map', () => {
    const f = plazaFountains(city.surfaces, city.fountains);
    expect(f.length).toBeGreaterThan(0);
    expect(f.length).toBeLessThanOrEqual(city.fountains.length);
    const s = mapSprinklers(city.seed, city.sprinklers);
    expect(s.length).toBe(city.sprinklers.length);
    for (const q of s) expect(q.phase).toBeGreaterThanOrEqual(0), expect(q.phase).toBeLessThan(SPRINKLER_CYCLE);
    // facing = π/2 − heading.
    expect(s[0].facing).toBeCloseTo(Math.PI / 2 - city.sprinklers[0].heading);
  });

  it('sprinklers spray by day while dry, never at night or in the rain; drops land back on the ground', () => {
    const w = new CurbsideParkWater({ seed: 1, sprinklers: [{ x: 0, z: 0, heading: 0 }] }, seeded(5));
    const sView = { minX: -20, maxX: 20, minZ: -20, maxZ: 20 };
    const run = (night: number, rain: number) => {
      const fx = new Sink();
      for (let t = 0; t < 75; t += 0.05) w.update({ dt: 0.05, time: t, night, rain, view: sView, scale: 1 }, fx);
      return fx;
    };
    const day = run(0, 0);
    // 55 drops/s for 45 of the 75 s.
    expect(day.drops.length).toBeGreaterThan(55 * 40);
    expect(day.drops.length).toBeLessThan(55 * 50);
    for (const d of day.drops.slice(0, 50)) {
      const g = 9;
      expect(d.y + d.vy * d.life - (g * d.life * d.life) / 2).toBeCloseTo(0, 3);
    }
    expect(run(0.5, 0).drops.length).toBe(0);
    expect(run(0, 0.5).drops.length).toBe(0);
  });

  it('fountains play day and night, adding light at night', () => {
    const w = new CurbsideParkWater({ seed: 1, surfaces: [{ kind: 'plaza', poly: [[-10, -10], [10, -10], [10, 10], [-10, 10]] }], fountains: [{ x: 0, z: 0 }, { x: 2, z: 2 }] }, seeded(2));
    expect(w.fountains.length).toBe(1);
    const fx = new Sink();
    for (let t = 0; t < 2; t += 0.05) w.update({ dt: 0.05, time: t, night: 1, rain: 1, view, scale: 1 }, fx);
    expect(fx.drops.length).toBeGreaterThan(2 * (46 + 8 * 11) * 0.9);
    expect(fx.drops[0].add).toBeCloseTo(0.55);
  });
});

describe('Flyovers', () => {
  it('passes straight over its point, out to its reach and back, at its speed', () => {
    const p = flyoverPath('plane', 10, 20, 0.7);
    const at = flyoverAt(p, p.duration / 2, { x: 0, z: 0 });
    expect(at.x).toBeCloseTo(10);
    expect(at.z).toBeCloseTo(20);
    expect(p.duration).toBeCloseTo((2 * 260) / 48);
  });

  it('sends one over by day after 25 s, none at night, and publishes its shadow', () => {
    const night = new Flyovers(seeded(1));
    for (let t = 0; t < 300; t += 0.1) night.update(0.1, 23, 0, 0);
    expect(night.shadow.code).toBe(0);
    const u = { value: new THREE.Vector4() };
    const f = new CurbsideFlyovers('northridge', u, seeded(4));
    expect(f.flyovers.bombers).toBe(0.4);
    let seen = 0;
    for (let t = 0; t < 600; t += 0.1) {
      f.update(0.1, 12, 0, 0);
      if (u.value.w > 0) seen++;
    }
    expect(seen).toBeGreaterThan(0);
  });
});
