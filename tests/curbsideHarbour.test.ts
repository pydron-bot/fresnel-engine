import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { BoatFleet, BOAT_SPECS } from '../examples/curbside-city/boats';
import { Harbour, type HarbourInput, Helmsman, MOORINGS, pierHeight } from '../examples/curbside-city/harbour';
import { bakeMapField, islandBounds } from '../examples/curbside-city/island/islandGround';
import { coastDistance, sandDistance } from '../examples/curbside-city/island/islandField';
import { terrainSteps } from '../examples/curbside-city/island/terrain';
import { HULLS, moorings } from '../examples/curbside-city/resort/layout';
import { allAtOnce } from '../src/index';
import { WorldLift } from '../src/world/worldLift';
import { graphFromMap } from '../examples/curbside-city/island/islandMap';
import { planIslandLandmarks } from '../examples/curbside-city/island/islandModels';
import { planSeaGames } from '../examples/curbside-city/seaGames';
import { coastalSea } from '../examples/curbside-city/seaField';
import type { CityMapFile } from '../src/world/cityMap';

const load = (id: string, relief = false) => {
  const map = JSON.parse(readFileSync(`examples/public/assets/curbside/maps/${id}.json`, 'utf8')) as CityMapFile, graph = graphFromMap(map), field = bakeMapField(map, graph), clock = { t: 0 };
  const sea = coastalSea({ shoreAt: (x, z) => coastDistance(field, x, z), sandAt: (x, z) => sandDistance(field, x, z), quay: !!map.terrain?.sea, time: () => clock.t, chop: 0.8 });
  const input = { map, graph, sea, bounds: islandBounds(map, graph), boats: planIslandLandmarks(map).filter((p) => p.kind.startsWith('boat_')), spawn: map.places.spawn };
  if (relief) {
    const lift = new WorldLift(allAtOnce(terrainSteps(map, graph, field))!);
    Object.assign(input, { raised: (x: number, z: number) => (coastDistance(field, x, z) < 0 ? lift.height(x, z) - lift.ground(x, z) : 0), berths: moorings(map).map(({ model, x, z, rot }) => ({ x, z, rot, w: HULLS[model][0], d: HULLS[model][1] })) } satisfies Partial<HarbourInput>);
  }
  return { harbour: new Harbour(input), input: input as HarbourInput, clock, sea, field };
};

describe.each(['city', 'lowkey', 'palmera', 'sterling', 'testlake'])('the harbour of %s', (id) => {
  const { harbour, input, clock, sea } = load(id);

  it('has a boat of every kind, afloat, apart from each other, and the same ones every time', () => {
    expect(new Set(harbour.moorings.map((m) => m.kind)).size).toBe(5);
    expect(harbour.moorings.length).toBeLessThanOrEqual(MOORINGS);
    for (const m of harbour.moorings) expect(sea.depthAt(m.x, m.z)).toBeGreaterThan(BOAT_SPECS[m.kind].hull.draft);
    for (const m of harbour.moorings) expect(harbour.clearAhead(m.kind, m.x, m.z, m.yaw)).toBe(true);
    expect(new Harbour(input).moorings).toEqual(harbour.moorings);
  });

  it('finds ways by water that stay off land and piers', () => {
    const lanes = harbour.lanes(3);
    if (id !== 'testlake') expect(lanes.length).toBeGreaterThan(0);
    for (const way of lanes) for (let i = 1; i < way.length; i++) for (let k = 0; k <= 20; k++) {
      const x = way[i - 1].x + ((way[i].x - way[i - 1].x) * k) / 20, z = way[i - 1].z + ((way[i].z - way[i - 1].z) * k) / 20;
      expect(sea.depthAt(x, z)).toBeGreaterThan(1);
      expect(harbour.walls.resolveCircle(x, z, 3).hit).toBe(false);
    }
  });

  it('has room for a race and a rescue, every place of them reached by water', () => {
    const plan = planSeaGames(harbour);
    if (id === 'testlake' && !plan) return;
    expect(plan!.gates.length).toBeGreaterThanOrEqual(4);
    expect(Math.hypot(plan!.start.x - plan!.gates[0].x, plan!.start.z - plan!.gates[0].z)).toBeGreaterThan(22);
    for (const g of [...plan!.gates.slice(1), plan!.start, ...plan!.people]) expect(harbour.route(plan!.home.x, plan!.home.z, g.x, g.z).length).toBeGreaterThan(0);
  });

  it('keeps ten minutes of traffic moving, whole and on the map', () => {
    let worst = 0;
    const fleet = new BoatFleet(harbour.world(), { hit: (_, v) => { worst = Math.max(worst, v); } });
    for (const m of harbour.moorings) fleet.add(m.kind, m.x, m.z, m.yaw, { tied: true });
    const crew = harbour.lanes(3).map((way, i) => new Helmsman(fleet.add((['fishing', 'speedboat', 'rescue'] as const)[i], way[0].x, way[0].z, 0), way, [0.8, 0.5, 0.6][i])), gone = crew.map(() => 0), last = crew.map((c) => c.boat.hull.position.clone());
    for (let f = 0; f < 600 * 30; f++) {
      clock.t += 1 / 30;
      for (const c of crew) c.update(1 / 30, fleet);
      fleet.update(1 / 30);
      if (f % 300 === 0) crew.forEach((c, i) => {
        gone[i] += c.boat.hull.position.distanceTo(last[i]);
        last[i].copy(c.boat.hull.position);
        expect(sea.depthAt(last[i].x, last[i].z)).toBeGreaterThan(0.3);
      });
    }
    for (const g of gone) expect(g).toBeGreaterThan(500);
    expect(fleet.boats).toHaveLength(harbour.moorings.length + crew.length);
    for (const b of fleet.boats) expect(b.health, b.kind).toBeGreaterThan(b.spec.health * 0.5);
    harbour.moorings.forEach((m, i) => expect(Math.hypot(fleet.boats[i].hull.position.x - m.x, fleet.boats[i].hull.position.z - m.z), m.kind).toBeLessThan(4));
  });
});

describe('a pier’s planks', () => {
  const piers = [{ x: 10, z: 5, rot: Math.PI / 2, width: 4, length: 20 }];
  it('carry whoever walks on them at the height they are drawn', () => {
    expect(pierHeight(piers, 20, 5)).toBe(0.75);
    expect(pierHeight(piers, 29.9, 6.9)).toBe(0.75);
    expect(pierHeight(piers, 20, 7.1)).toBe(0);
    expect(pierHeight(piers, 30.1, 5)).toBe(0);
    expect(pierHeight(piers, 8, 5)).toBe(0);
  });
  it('are reached by a step, not a wall', () => {
    let last = 0;
    for (let x = 7; x < 12; x += 0.05) {
      const y = pierHeight(piers, x, 5);
      expect(y - last).toBeGreaterThanOrEqual(-1e-9);
      expect(y - last).toBeLessThan(0.06);
      last = y;
    }
    expect(last).toBe(0.75);
  });
});

describe('the harbour of Palmera, whose piers and bridges stand high over the sea', () => {
  const { harbour, input, field } = load('palmera', true), raised = input.raised!, { x, z } = input.spawn;

  it('moors boats of every kind on the water and not in the air, clear of those that belong to the place, two of them near the start', () => {
    expect(new Set(harbour.moorings.map((m) => m.kind)).size).toBe(5);
    for (const m of harbour.moorings) {
      expect(raised(m.x, m.z)).toBeLessThan(0.8);
      expect(harbour.clearAhead(m.kind, m.x, m.z, m.yaw)).toBe(true);
      for (const o of input.berths!) expect(Math.hypot(o.x - m.x, o.z - m.z)).toBeGreaterThan((o.w + BOAT_SPECS[m.kind].hull.beam) / 2);
    }
    expect(harbour.moorings.filter((m) => Math.hypot(m.x - x, m.z - z) < 350).length).toBeGreaterThanOrEqual(2);
  });

  it('lets nobody sail to where the pleasure pier or the high bridge would lift them', () => {
    let high = 0;
    const b = input.bounds;
    for (let px = b.minX; px < b.maxX; px += 6) for (let pz = b.minZ; pz < b.maxZ; pz += 6) {
      // The edge of a quay reaches a step out over the water.
      if (raised(px, pz) < 1.2 || coastDistance(field, px, pz) > -2.5) continue;
      high++;
      expect(harbour.walls.resolveCircle(px, pz, 1).hit, `${px}, ${pz}`).toBe(true);
    }
    expect(high).toBeGreaterThan(50);
  });

  it('still has its lanes, its race and its rescue', () => {
    expect(harbour.lanes(3).length).toBe(3);
    expect(planSeaGames(harbour)).not.toBeNull();
  });
});
