import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { BoatFleet, BOAT_SPECS } from '../examples/curbside-city/boats';
import { Harbour, Helmsman, MOORINGS, pierHeight, piersOf } from '../examples/curbside-city/harbour';
import { bakeMapField, islandBounds } from '../examples/curbside-city/island/islandGround';
import { coastDistance, sandDistance } from '../examples/curbside-city/island/islandField';
import { DECK_TOP } from '../examples/curbside-city/island/islandBuildings';
import { graphFromMap } from '../examples/curbside-city/island/islandMap';
import { planIslandLandmarks } from '../examples/curbside-city/island/islandModels';
import { placeFor } from '../examples/curbside-city/places/index';
import { decks } from '../examples/curbside-city/resort/shore';
import { Mesher } from '../examples/curbside-city/resort/mesher';
import { planSeaGames } from '../examples/curbside-city/seaGames';
import { coastalSea } from '../examples/curbside-city/seaField';
import type { CityMapFile } from '../src/world/cityMap';

const load = (id: string) => {
  const map = JSON.parse(readFileSync(`examples/public/assets/curbside/maps/${id}.json`, 'utf8')) as CityMapFile, graph = graphFromMap(map), field = bakeMapField(map, graph), clock = { t: 0 };
  const sea = coastalSea({ shoreAt: (x, z) => coastDistance(field, x, z), sandAt: (x, z) => sandDistance(field, x, z), quay: !!map.terrain?.sea, time: () => clock.t, chop: 0.8 });
  const input = { map, graph, sea, bounds: islandBounds(map, graph), boats: planIslandLandmarks(map).filter((p) => p.kind.startsWith('boat_')), spawn: map.places.spawn };
  return { harbour: new Harbour(input), input, clock, sea, map, graph, field };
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

describe('whoever stands on a pier stands on its planks', () => {
  const middle = (p: { x: number; z: number; rot: number; length: number }): [number, number] => [p.x + Math.sin(p.rot) * p.length * 0.6, p.z + Math.cos(p.rot) * p.length * 0.6];
  it.each(['lowkey', 'sterling'] as const)('in %s, where the map builder draws them', (id) => {
    const { map } = load(id), piers = piersOf(map, placeFor(id).buildings.deck);
    expect(placeFor(id).buildings.kit).toBeFalsy();
    expect(piers.length).toBeGreaterThan(4);
    for (const p of piers) expect(pierHeight(piers, ...middle(p))).toBe(DECK_TOP);
  });
  it('on Northpass’s jetties, by their model’s own planks', () => {
    const map = JSON.parse(readFileSync('examples/public/assets/curbside/maps/northpass.json', 'utf8')) as CityMapFile, piers = placeFor('northpass').waterside!(map, graphFromMap(map)).piers;
    // `box(0, .34, …, 3.2, .1, …)` in curbside_park.py: its middle and how thick it is.
    const [, y, thick] = /for i in range\(38\):\s+box\(0, ([\d.]+), [^,]+, [\d.]+, ([\d.]+)/.exec(readFileSync('scripts/blender/curbside_park.py', 'utf8'))!;
    expect(piers.length).toBe(4);
    for (const p of piers) expect(pierHeight(piers, ...middle(p))).toBeCloseTo(+y + +thick / 2, 6);
  });
  it('in Palmera, where the resort’s kit draws them', () => {
    const { map, graph, field } = load('palmera'), m = new Mesher(), piers = piersOf(map, placeFor('palmera').buildings.deck);
    decks(m, { map, graph, field, land: { height: () => 0, ground: () => -3 } as never, detail: true }, []);
    // The planks: what faces up along both edges of each deck.
    let planks = 0;
    for (const p of piers) {
      const s = Math.sin(p.rot), c = Math.cos(p.rot), stood = pierHeight(piers, ...middle(p));
      for (let i = 0; i < m.normal.length / 3; i++) {
        if (m.normal[i * 3 + 1] < 0.99) continue;
        const x = m.position[i * 3] - p.x, z = m.position[i * 3 + 2] - p.z, along = x * s + z * c, out = x * c - z * s;
        if (Math.abs(Math.abs(out) - p.width / 2) > 1e-6 || along < -1e-6 || along > p.length + 1e-6) continue;
        planks++;
        expect(m.position[i * 3 + 1]).toBeCloseTo(stood, 6);
      }
    }
    expect(planks).toBeGreaterThan(piers.length * 3);
  });
});
