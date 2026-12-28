import { survey } from '../examples/town-study/survey';
import { readFileSync } from 'node:fs';
import { beforeAll, expect, it } from 'vitest';
import { loadI44Route } from '../examples/night-drive/route/routeData';
import { exitLand } from '../examples/town-study/land';
import { along, townPlan, type Ground, type Junction } from '../src/experimental/townPlan';

let land: ReturnType<typeof exitLand>;
let g: Ground;
beforeAll(async () => {
  const read = (name: string) => readFileSync('examples/night-drive/route/data/' + name);
  const { service } = await loadI44Route({
    binUrl: 'data:application/octet-stream;base64,' + read('route.bin.gz').toString('base64'),
    manifest: JSON.parse(read('route.json').toString()),
    rawExits: JSON.parse(read('exits.json').toString()),
  });
  land = exitLand(service);
  g = land.ground;
});
it('starts at the surveyed exit with stable plans and different streets', () => {
  const plans = [4, 17, 39].map((seed) => townPlan(g, seed));
  expect(townPlan(g, 17)).toEqual(plans[1]);
  expect(new Set(plans.map((p) => JSON.stringify(p.streets))).size).toBe(3);
  for (const p of plans) {
    expect(p.streets[0].a).toEqual(g.entry);
    expect(p.streets.some((s) => !s.main)).toBe(true);
    console.log(
      p.seed,
      p.lots.length,
      p.streets.length,
      Math.max(...p.streets.map((s) => s.grade)),
      Math.max(...p.streets.map((s) => s.cut)),
    );
  }
});
it('keeps every street climbable, connected to the exit and clear of both ramps', () => {
  for (let seed = 0; seed < 200; seed++) {
    const { streets, lots } = townPlan(g, seed);
    const reached = new Set<Junction>([g.entry]);
    for (const s of streets) {
      expect(reached.has(s.a)).toBe(true);
      reached.add(s.b);
      expect(s.grade).toBeLessThanOrEqual(0.075);
      expect(s.cut).toBeLessThanOrEqual(1.25);
      for (let i = 1; i <= 16; i++) {
        const { x, z } = along(s.a, s.b, i / 16);
        if (z + s.width / 2 > 80 || z - s.width / 2 < g.margin(x))
          throw new Error('Street outside reserve ' + seed + ' at ' + x);
      }
    }
    expect(lots.length).toBeGreaterThan(10);
    for (const lot of lots) {
      expect(reached.has(lot.street.a)).toBe(true);
      const { a, b } = lot.street;
      expect(lot.access.z).toBeCloseTo(along(a, b, (lot.access.x - a.x) / (b.x - a.x)).z);
      for (const p of lot.corners) {
        if (p.z > 80 || p.z < g.margin(p.x)) throw new Error('Lot outside reserve ' + seed);
      }
      for (const other of lots) {
        if (other === lot) continue;
        const [l, r] = lot.corners,
          [u, v] = other.corners;
        if (l.x >= v.x || r.x <= u.x) continue;
        const depth = (c: typeof lot) => c.corners.map((p) => p.z);
        if (
          Math.min(...depth(lot)) < Math.max(...depth(other)) &&
          Math.max(...depth(lot)) > Math.min(...depth(other))
        )
          throw new Error('Overlapping lots ' + seed);
      }
    }
  }
});
it('refuses an impassable approach', () => {
  expect(() => townPlan({ ...g, height: () => g.entry.y + 30 }, 2)).toThrow(/climbable/);
});

it('registers the larger Exit 195 survey to the measured ground in the route', () => {
  const { height, local } = survey(land);
  const errors: number[] = [];
  for (let x = -320; x <= 320; x += 20)
    for (let z = -80; z <= 80; z += 8) {
      const p = local(land.road(x, z).position);
      errors.push(Math.abs(height(p.x, p.z) - g.height(x, z)));
    }
  errors.sort((a, b) => a - b);
  console.log(
    'registration median, p90',
    errors[Math.floor(errors.length / 2)],
    errors[Math.floor(errors.length * 0.9)],
  );
  expect(errors[Math.floor(errors.length / 2)]).toBeLessThan(0.25);
  expect(errors[Math.floor(errors.length * 0.9)]).toBeLessThan(0.6);
  expect(() => height(0, 2000)).toThrow(/survey/);
});
