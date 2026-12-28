import { buildStreetHouse } from '../src/experimental/buildings/street';
import { townBlocks } from '../src/experimental/townBlocks';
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

it('leads uphill past fuel and lodging to connected shops and homes on buildable lots', () => {
  const site = survey(land);
  for (let seed = 0; seed < 200; seed++) {
    const { spine, streets, lots } = townBlocks(site, seed);
    expect(spine[0].a).toEqual(site.entry);
    expect(spine.at(-1)!.b.z).toBeGreaterThan(420);
    expect(lots.length).toBeGreaterThan(40);
    expect(lots.slice(0, 2).map((l) => l.recipe.kind)).toEqual(['fuel', 'motel']);
    const reached = new Set([site.entry]);
    for (const s of streets) {
      if (!reached.has(s.a) || s.grade > 0.075 || s.cut > 1.25) throw Error('Bad link ' + seed);
      reached.add(s.b);
    }
    for (const l of lots) {
      if (!streets.includes(l.street)) throw Error('Missing driveway');
      const dx = l.access.x - l.x,
        dz = l.access.z - l.z;
      if (
        Math.abs(Math.atan2(dx, -dz) - l.turn) > 1e-6 &&
        Math.abs(Math.atan2(dx, -dz) + Math.PI * 2 - l.turn) > 1e-6
      )
        throw Error('Backwards house');
      if (
        lots.some(
          (m) => l !== m && Math.abs(m.x - l.x) < m.halfX + l.halfX && Math.abs(m.z - l.z) < m.halfZ + l.halfZ,
        )
      )
        throw Error('Overlapping lots');
      for (const { a, b, width } of streets) {
        if (
          Math.min(a.x, b.x) - width / 2 < l.x + l.halfX &&
          Math.max(a.x, b.x) + width / 2 > l.x - l.halfX &&
          Math.min(a.z, b.z) - width / 2 < l.z + l.halfZ &&
          Math.max(a.z, b.z) + width / 2 > l.z - l.halfZ
        )
          throw Error('Road through ' + l.recipe.kind + ' ' + seed);
      }
    }
  }
});

it('fits the actual buildings including fuel pumps and porches in the three study layouts', () => {
  const site = survey(land);
  for (const seed of [4, 17, 39]) {
    const plan = townBlocks(site, seed);
    expect(plan).toEqual(townBlocks(site, seed));
    console.log(seed, plan.streets.length, plan.lots.length);
    for (const lot of plan.lots) {
      const parcel = buildStreetHouse(lot.recipe);
      for (const face of parcel.levels[0])
        for (const [x, , z] of face.p) {
          const dx = Math.abs(x * Math.cos(lot.turn) + z * Math.sin(lot.turn));
          const dz = Math.abs(z * Math.cos(lot.turn) - x * Math.sin(lot.turn));
          if (dx > lot.halfX || dz > lot.halfZ)
            throw Error([seed, lot.recipe.kind, dx, dz, lot.halfX, lot.halfZ].join(' '));
        }
    }
  }
});
