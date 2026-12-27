/**
 * The original's world effects Phase 6 left unwired (`examples/curbside-city/worldFx.ts`): downtown's searchlights
 * (pinned against the original's `planSearchlights` / `searchlightHeading` on the City, `tests/fixtures/
 * curbsideSearchlights1to1.json`), their beams, the midnight fireworks, and the park water (`mapParkWater`,
 * `tests/fixtures/curbsideParkWater1to1.json`; `WaterLook`), and the daytime flyovers (`Flyovers`).
 */
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { FIREWORKS_COLOURS, searchlightHeading, sprinklerAngle, sprinklerOn } from '../src/index';
import { getMapLotHeight, type MapLotDef } from '../src/kits/urban/index';
import { planCity, type PlanMap } from '../examples/curbside-city/cityPlan';
import { Fireworks, Flyovers, ParkSpray, flyoverPath, drawSearchlights, planParkWater, planSearchlights, type ParkWaterMap } from '../examples/curbside-city/worldFx';

const fixture = JSON.parse(readFileSync(resolve(__dirname, 'fixtures/curbsideSearchlights1to1.json'), 'utf8')) as {
  lights: { x: number; y: number; z: number; heading: number; phase: number }[];
  sweepTimes: number[];
  sweep: number[][];
};
const map = JSON.parse(readFileSync(resolve(__dirname, '../examples/public/assets/curbside/maps/city.json'), 'utf8'));
const plan = planCity(map as PlanMap);
const SHAPES = { disc: 0, search: 6 };

type Glow = { x: number; y: number; z: number; h: number; w: number; l: number; r: number; g: number; b: number; shape: number };
const recorder = () => {
  const out: Glow[] = [];
  return { out, addFlat: (x: number, y: number, z: number, h: number, w: number, l: number, r: number, g: number, b: number, shape: number) => { out.push({ x, y, z, h, w, l, r, g, b, shape }); } };
};

describe('searchlights (original world/searchlights.ts, render/look.ts)', () => {
  it('picks the original\'s six roofs, headings and phases on the City', () => {
    const lights = planSearchlights(plan.buildings, plan.looks);
    expect(lights.length).toBe(fixture.lights.length);
    expect(lights.length).toBe(6);
    lights.forEach((s, i) => {
      const o = fixture.lights[i];
      for (const k of ['x', 'y', 'z', 'heading', 'phase'] as const) expect(Math.abs(s[k] - o[k]), `${i}.${k}`).toBeLessThan(1e-9);
      fixture.sweepTimes.forEach((t, j) => expect(Math.abs(searchlightHeading(s, t) - fixture.sweep[i][j])).toBeLessThan(1e-9));
    });
  });

  it('puts the lamps on the roofs the port draws (taller than the map file downtown)', () => {
    const lights = planSearchlights(plan.buildings, plan.looks, (b) => getMapLotHeight(map.lots[b.lot] as MapLotDef));
    lights.forEach((s, i) => {
      expect(s.x).toBe(fixture.lights[i].x);
      expect(s.z).toBe(fixture.lights[i].z);
      expect(s.y).toBeGreaterThan(fixture.lights[i].y);
    });
  });

  it('draws a 16 × 60 m beam half a reach out along the sweep and the lamp\'s glare at night, nothing by day', () => {
    const lights = planSearchlights(plan.buildings, plan.looks);
    const day = recorder();
    drawSearchlights(day, SHAPES, lights, 10, 0.02);
    expect(day.out).toEqual([]);
    const night = recorder();
    drawSearchlights(night, SHAPES, lights, 10, 1);
    expect(night.out.length).toBe(12);
    const [beam, glare] = night.out;
    const h = searchlightHeading(lights[0], 10);
    expect(beam.shape).toBe(SHAPES.search);
    expect([beam.w, beam.l]).toEqual([16, 60]);
    expect(beam.x).toBeCloseTo(lights[0].x + Math.sin(h) * 30, 9);
    expect(beam.z).toBeCloseTo(lights[0].z + Math.cos(h) * 30, 9);
    expect(beam.y).toBeCloseTo(lights[0].y + 2, 9);
    expect([beam.r, beam.g, beam.b].map((v) => +v.toFixed(4))).toEqual([0.165, 0.186, 0.225]);
    expect(glare.shape).toBe(SHAPES.disc);
    expect([glare.r, glare.g, glare.b]).toEqual([1.2, 1.25, 1.35]);
  });
});

describe('midnight fireworks (original render/fireworks.ts)', () => {
  const view = { minX: -40, maxX: 40, minZ: -40, maxZ: 40 };

  it('fires only between 23:30 and 00:45, over the show in view', () => {
    const bursts: number[][] = [];
    const fw = new Fireworks({ firework: (...a) => { bursts.push(a); } });
    for (let i = 0; i < 600; i++) fw.update(0.1, 12, view);
    expect(bursts.length).toBe(0);
    for (let i = 0; i < 600; i++) fw.update(0.1, 0, view);
    // ~ 60 s / 0.7 s at full strength
    expect(bursts.length).toBeGreaterThan(55);
    expect(bursts.length).toBeLessThan(120);
    for (const [x, y, z, r, g, b] of bursts) {
      expect(x * x + z * z).toBeLessThanOrEqual(150 * 150);
      expect(x).toBeGreaterThanOrEqual(-50); expect(x).toBeLessThanOrEqual(50);
      expect(y).toBeGreaterThanOrEqual(14); expect(y).toBeLessThanOrEqual(22);
      expect(FIREWORKS_COLOURS.some((c) => c[0] === r && c[1] === g && c[2] === b)).toBe(true);
    }
    // a view far from downtown sets nothing off
    const far = new Fireworks({ firework: () => { throw new Error('no burst out here'); } });
    for (let i = 0; i < 600; i++) far.update(0.1, 0, { minX: 400, maxX: 480, minZ: 400, maxZ: 480 });
  });

  it('flashes 9 m in the air and 22 m on the road, fading over 0.9 s, brighter on a wet road', () => {
    const seq = [0, 0.5, 0.5, 0.25, 0]; // fire, x = 0, z = 0, y = 16, first colour
    let k = 0;
    const fw = new Fireworks({ firework: () => {} }, () => seq[k++ % seq.length]);
    fw.update(0.016, 0, view);
    expect(fw.launched).toBe(1);
    const dry = recorder();
    fw.glows(dry, SHAPES, 0);
    expect(dry.out.length).toBe(2);
    const [air, road] = dry.out;
    expect([air.x, air.y, air.z, air.w]).toEqual([0, 16, 0, 9]);
    // (Over the paving, which hides what lies lower: it writes depth up to 0.095.)
    expect([road.y, road.w]).toEqual([0.11, 22]);
    expect(air.r).toBeCloseTo(FIREWORKS_COLOURS[0][0] * 1.4, 6);
    expect(road.r).toBeCloseTo(FIREWORKS_COLOURS[0][0] * 0.35, 6);
    const wet = recorder();
    fw.glows(wet, SHAPES, 1);
    expect(wet.out[1].r).toBeCloseTo(FIREWORKS_COLOURS[0][0] * 0.8, 6);
    fw.update(0.95, 12, view);
    const gone = recorder();
    fw.glows(gone, SHAPES, 0);
    expect(gone.out).toEqual([]);
  });

  it('uses the original\'s colours', () => {
    expect(FIREWORKS_COLOURS).toEqual([[1.0, 0.18, 0.55], [0.2, 0.85, 1.0], [1.0, 0.72, 0.2], [0.65, 0.3, 1.0], [0.3, 1.0, 0.45], [1.0, 0.95, 0.85]]);
  });
});

describe('park water (original world/parkWater.ts, render/waterLook.ts)', () => {
  const pw = JSON.parse(readFileSync(resolve(__dirname, 'fixtures/curbsideParkWater1to1.json'), 'utf8')) as {
    times: number[];
    fountains: { x: number; z: number; surface: number }[];
    sprinklers: { x: number; z: number; facing: number; phase: number; on: boolean[]; angle: number[] }[];
  };
  const plan = planParkWater(map as ParkWaterMap);

  it('keeps the original\'s fountains (one per plaza) and seeds the sprinklers as it does', () => {
    expect(plan.fountains).toEqual(pw.fountains);
    expect(plan.sprinklers.length).toBe(pw.sprinklers.length);
    plan.sprinklers.forEach((s, i) => {
      const o = pw.sprinklers[i];
      expect([s.x, s.z]).toEqual([o.x, o.z]);
      expect(Math.abs(s.facing - o.facing)).toBeLessThan(1e-12);
      expect(Math.abs(s.phase - o.phase)).toBeLessThan(1e-9);
      pw.times.forEach((t, j) => {
        expect(sprinklerOn(s.phase, t)).toBe(o.on[j]);
        expect(Math.abs(sprinklerAngle(s.facing, s.phase, t) - o.angle[j])).toBeLessThan(1e-9);
      });
    });
  });

  const recorder = () => {
    const out: { x: number; y: number; z: number; vy: number; life: number; gravity: number; additive: boolean; rgb: { r: number } }[] = [];
    return { out, emit: (o: { x: number; y: number; z: number; vy: number; life: number; gravity: number; additive: boolean; rgb: { r: number } }) => { out.push({ ...o, rgb: { ...o.rgb } }); } };
  };
  const around = (x: number, z: number) => ({ minX: x - 20, maxX: x + 20, minZ: z - 20, maxZ: z + 20 });

  it('a fountain in view throws its plume and rim jets (~134 drops a second at full scale); out of view, nothing', () => {
    const f = plan.fountains[0];
    const r = recorder();
    const spray = new ParkSpray([f], [], r);
    for (let i = 0; i < 60; i++) spray.update({ dt: 1 / 60, view: around(f.x, f.z), time: i / 60, night: 0, rain: 0, scale: 1 });
    expect(spray.drops).toBeGreaterThanOrEqual(125); // 45–46 plume + 8 × 10–11 rim (fractions carry to the next frame)
    expect(spray.drops).toBeLessThanOrEqual(134);
    // every drop lands: life is the rest of a ballistic flight back to the ground
    for (const d of r.out) if (d.gravity === -9) expect(d.y + d.vy * d.life - 4.5 * d.life * d.life).toBeCloseTo(0, 6);
    const far = new ParkSpray([f], [], recorder());
    for (let i = 0; i < 60; i++) far.update({ dt: 1 / 60, view: around(f.x + 500, f.z), time: i / 60, night: 0, rain: 0, scale: 1 });
    expect(far.drops).toBe(0);
  });

  it('white water by day, cyan and glowing at night; sprinklers only by day, dry, and while their cycle has them on', () => {
    const f = plan.fountains[0];
    const day = recorder(), night = recorder();
    new ParkSpray([f], [], day).update({ dt: 0.1, view: around(f.x, f.z), time: 0, night: 0, rain: 0, scale: 1 });
    new ParkSpray([f], [], night).update({ dt: 0.1, view: around(f.x, f.z), time: 0, night: 1, rain: 0, scale: 1 });
    expect(day.out.find((d) => d.rgb.r > 0.8 && !d.additive)).toBeTruthy();
    expect(night.out.filter((d) => d.gravity === -9).every((d) => d.additive && Math.abs(d.rgb.r - 0.56) < 1e-9)).toBe(true);
    const s = plan.sprinklers[0];
    const onAt = [0, 10, 20, 30, 40, 50, 60, 70].find((t) => sprinklerOn(s.phase, t))!;
    const offAt = [0, 10, 20, 30, 40, 50, 60, 70].find((t) => !sprinklerOn(s.phase, t))!;
    const run = (t: number, night: number, rain: number) => {
      const sp = new ParkSpray([], [s], recorder());
      sp.update({ dt: 0.5, view: around(s.x, s.z), time: t, night, rain, scale: 1 });
      return sp.drops;
    };
    expect(run(onAt, 0, 0)).toBe(27); // 55 drops a second
    expect(run(offAt, 0, 0)).toBe(0);
    expect(run(onAt, 0.5, 0)).toBe(0);
    expect(run(onAt, 0, 0.3)).toBe(0);
  });
});

describe('flyovers (original render/flyovers.ts)', () => {
  const vec = () => { const v = { x: 0, y: 0, z: 0, w: 0, set(x: number, y: number, z: number, w: number) { Object.assign(v, { x, y, z, w }); return v; } }; return v; };

  it('sends the first one 25 s into the day, none at night, then one every 70–140 s', () => {
    const night = new Flyovers(vec());
    for (let i = 0; i < 400; i++) night.update(0.5, 22, 0, 0);
    expect(night.current).toBeNull();
    const u = vec();
    const f = new Flyovers(u, () => 0.5);
    let t = 0;
    while (!f.current && t < 60) { f.update(0.5, 12, 10, 20); t += 0.5; }
    expect(t).toBe(25);
    expect(f.current!.kind).toBe('plane'); // 0.5 < 0.75: a plane
    // it passes straight over (10, 20) ± the jitter (0 here), and publishes its shadow
    f.update(f.current!.duration / 2, 12, 10, 20);
    expect(u.w).toBe(1);
    expect(Math.hypot(u.x - 10, u.y - 20)).toBeLessThan(1e-9); // (x, z, heading, kind)
  });

  it('flies its path at the original\'s speeds and reaches, and clears the shadow when it\'s gone', () => {
    for (const [kind, speed, reach, code] of [['plane', 48, 260, 1], ['blimp', 7, 120, 2], ['bomber', 34, 220, 3]] as const) {
      const p = flyoverPath(kind, 5, -7, 1.1);
      expect(p.duration).toBeCloseTo((2 * reach) / speed, 12);
      expect(Math.hypot(p.x0 - 5, p.z0 + 7)).toBeCloseTo(reach, 9);
      const u = vec();
      const f = new Flyovers(u);
      f.sendNow(kind, 5, -7, 1.1);
      f.update(0, 12, 0, 0);
      expect([u.w, +u.x.toFixed(6), +u.y.toFixed(6), u.z]).toEqual([code, 5, -7, 1.1]);
      f.update(p.duration, 12, 0, 0);
      expect(f.current).toBeNull();
      expect(u.w).toBe(0);
    }
  });

  it('makes 40% of them the water-bomber when asked (Northridge)', () => {
    let n = 0, bombers = 0;
    let seed = 7;
    const rand = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    const f = new Flyovers(vec(), rand);
    f.bombers = 0.4;
    for (let i = 0; i < 200000 && n < 400; i++) {
      const was = f.current;
      f.update(1, 12, 0, 0);
      const now = f.current as ReturnType<typeof flyoverPath> | null;
      if (!was && now) { n++; if (now.kind === 'bomber') bombers++; }
    }
    expect(n).toBe(400);
    expect(bombers / n).toBeGreaterThan(0.33);
    expect(bombers / n).toBeLessThan(0.47);
  });
});
