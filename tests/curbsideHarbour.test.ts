import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { BoatFleet, BOAT_SPECS } from '../examples/curbside-city/boats';
import { Harbour, type HarbourInput, Helmsman, MOORINGS, pierHeight, piersOf } from '../examples/curbside-city/harbour';
import { bakeMapField, islandBounds } from '../examples/curbside-city/island/islandGround';
import { coastDistance, sandDistance } from '../examples/curbside-city/island/islandField';
import { terrainSteps } from '../examples/curbside-city/island/terrain';
import { allAtOnce } from '../src/index';
import { WorldLift } from '../src/world/worldLift';
import { DECK_TOP } from '../examples/curbside-city/island/islandBuildings';
import { graphFromMap } from '../examples/curbside-city/island/islandMap';
import { planIslandLandmarks } from '../examples/curbside-city/island/islandModels';
import { placeFor } from '../examples/curbside-city/places/index';
import { decks } from '../examples/curbside-city/resort/shore';
import { Mesher } from '../examples/curbside-city/resort/mesher';
import { planSeaGames } from '../examples/curbside-city/seaGames';
import { coastalSea } from '../examples/curbside-city/seaField';
import type { CityMapFile } from '../src/world/cityMap';

const load = (id: string, relief = false) => {
  const map = JSON.parse(readFileSync(`examples/public/assets/curbside/maps/${id}.json`, 'utf8')) as CityMapFile, graph = graphFromMap(map), field = bakeMapField(map, graph), clock = { t: 0 };
  const sea = coastalSea({ shoreAt: (x, z) => coastDistance(field, x, z), sandAt: (x, z) => sandDistance(field, x, z), quay: !!map.terrain?.sea, time: () => clock.t, chop: 0.8 });
  let ground = (_x: number, _z: number): number => 0;
  const input = { map, graph, sea, bounds: islandBounds(map, graph), boats: planIslandLandmarks(map).filter((p) => p.kind.startsWith('boat_')), spawn: map.places.spawn };
  if (relief) {
    const lift = new WorldLift(allAtOnce(terrainSteps(map, graph, field))!);
    ground = (x, z) => lift.ground(x, z);
    Object.assign(input, { raised: (x: number, z: number) => (coastDistance(field, x, z) < 0 ? lift.height(x, z) - lift.ground(x, z) : 0), solids: placeFor('palmera').waterside!(map, graph).solids } satisfies Partial<HarbourInput>);
  }
  return { harbour: new Harbour(input), input: input as HarbourInput, clock, sea, map, graph, field, ground };
};

it.each([['sterling', false], ['palmera', true]] as const)('the harbour of %s is found a piece at a time beside a running game, and is the same one', (id, relief) => {
  const { harbour } = load(id, relief), { raised } = harbour.input;
  // How often a piece asks for the height of what stands over the water: most of what the walls cost.
  let asked = 0, most = 0, pauses = 0;
  const steps = Harbour.steps(raised ? { ...harbour.input, raised: (x, z) => { asked++; return raised(x, z); } } : harbour.input);
  let s = steps.next();
  for (; !s.done; s = steps.next()) {
    pauses++;
    if (s.value === 'boats: the piers and bridges') most = Math.max(most, asked);
    asked = 0;
  }
  expect(pauses).toBeGreaterThan(8);
  expect(most).toBeLessThan(12000);
  if (relief) expect(most).toBeGreaterThan(0);
  expect(s.value.walls).toEqual(harbour.walls);
  expect(s.value.moorings).toEqual(harbour.moorings);
  expect(s.value.water).toEqual(harbour.water);
});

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

  it('brings a boat at full speed to a halt before the end of the sea, unhurt, and lets it turn round', () => {
    const { bounds: b } = input, told: number[] = [], hits: number[] = [];
    for (const [x, z, yaw] of [[b.minX + 90, (b.minZ + b.maxZ) / 2, -Math.PI / 2], [b.maxX - 90, (b.minZ + b.maxZ) / 2, Math.PI / 2], [(b.minX + b.maxX) / 2, b.minZ + 90, Math.PI], [(b.minX + b.maxX) / 2, b.maxZ - 90, 0]]) {
      // (Open water without the land: only the end of the map counts here.)
      const fleet = new BoatFleet({ sea: coastalSea({ shoreAt: () => -500, time: () => 0, chop: 0.3 }), solidAt: harbour.solidAt, outAt: harbour.outAt }, { turnedBack: () => void told.push(yaw), hit: (_, speed) => void hits.push(speed) });
      if (harbour.walls.resolveCircle(x, z, 12).hit) continue;
      const boat = fleet.add('speedboat', x, z, yaw);
      boat.manned = true;
      boat.input = { throttle: 1, steer: 0, boost: true };
      for (let i = 0; i < 60 * 14; i++) fleet.update(1 / 60);
      expect(boat.health).toBe(BOAT_SPECS.speedboat.health);
      expect(Math.hypot(boat.hull.velocity.x, boat.hull.velocity.z)).toBeLessThan(4);
      const far = Math.hypot(boat.hull.position.x - x, boat.hull.position.z - z);
      boat.input = { throttle: 1, steer: 1 };
      for (let i = 0; i < 60 * 5; i++) fleet.update(1 / 60);
      boat.input = { throttle: 1, steer: 0 };
      for (let i = 0; i < 60 * 3; i++) fleet.update(1 / 60);
      expect(boat.health).toBe(BOAT_SPECS.speedboat.health);
      expect(far).toBeGreaterThan(40);
    }
    expect(hits).toEqual([]);
    expect(told.length).toBeGreaterThan(0);
  });

  it('has room for a race and a rescue, every place of them reached by water', () => {
    const plan = planSeaGames(harbour);
    if (id === 'testlake' && !plan) return;
    expect(plan!.gates.length).toBeGreaterThanOrEqual(4);
    expect(Math.hypot(plan!.start.x - plan!.gates[0].x, plan!.start.z - plan!.gates[0].z)).toBeGreaterThan(22);
    for (const g of [...plan!.gates.slice(1), plan!.start, ...plan!.people]) expect(harbour.route(plan!.home.x, plan!.home.z, g.x, g.z).length).toBeGreaterThan(0);
  });

  // Ten minutes of traffic, a minute a test: the whole of it at once takes a slow machine longer than one test may.
  describe('keeps ten minutes of traffic moving, whole and on the map', () => {
    let worst = 0;
    const fleet = new BoatFleet(harbour.world(), { hit: (_, v) => { worst = Math.max(worst, v); } });
    for (const m of harbour.moorings) fleet.add(m.kind, m.x, m.z, m.yaw, { tied: true });
    const crew = harbour.lanes(3).map((way, i) => new Helmsman(fleet.add((['fishing', 'speedboat', 'rescue'] as const)[i], way[0].x, way[0].z, 0), way, [0.8, 0.5, 0.6][i])), gone = crew.map(() => 0), last = crew.map((c) => c.boat.hull.position.clone());
    let f = 0;
    for (let minute = 1; minute <= 10; minute++) it(`minute ${minute}`, () => {
      for (; f < minute * 60 * 30; f++) {
        clock.t += 1 / 30;
        for (const c of crew) c.update(1 / 30, fleet);
        fleet.update(1 / 30);
        if (f % 300 === 0) crew.forEach((c, i) => {
          gone[i] += c.boat.hull.position.distanceTo(last[i]);
          last[i].copy(c.boat.hull.position);
          expect(sea.depthAt(last[i].x, last[i].z)).toBeGreaterThan(0.3);
        });
      }
    });
    it('and all of them are well afterwards', () => {
      expect(f).toBe(600 * 30);
      for (const g of gone) expect(g).toBeGreaterThan(500);
      expect(fleet.boats).toHaveLength(harbour.moorings.length + crew.length);
      for (const b of fleet.boats) expect(b.health, b.kind).toBeGreaterThan(b.spec.health * 0.5);
      harbour.moorings.forEach((m, i) => expect(Math.hypot(fleet.boats[i].hull.position.x - m.x, fleet.boats[i].hull.position.z - m.z), m.kind).toBeLessThan(4));
    });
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
  const { harbour, input, field, ground } = load('palmera', true), raised = input.raised!, { x, z } = input.spawn;

  it('moors boats of every kind on the water and not in the air, clear of those that belong to the place, two of them near the start', () => {
    expect(new Set(harbour.moorings.map((m) => m.kind)).size).toBe(5);
    for (const m of harbour.moorings) {
      expect(raised(m.x, m.z)).toBeLessThan(0.8);
      expect(harbour.clearAhead(m.kind, m.x, m.z, m.yaw)).toBe(true);
      for (const o of input.solids!) expect(Math.hypot(o.x - m.x, o.z - m.z)).toBeGreaterThan((o.w + BOAT_SPECS[m.kind].hull.beam) / 2);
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

  it('has its sea at height 0, and a boat at full speed towards the high bridge is held back before it, unhurt', () => {
    let below = 0, tried = 0;
    const b = input.bounds;
    for (let px = b.minX; px < b.maxX; px += 9) for (let pz = b.minZ; pz < b.maxZ; pz += 9) if (coastDistance(field, px, pz) < -8) below = Math.max(below, Math.abs(ground(px, pz)));
    expect(below).toBeLessThan(0.05);
    for (const [px, pz, yaw] of [[-300, -450, Math.PI], [-330, -460, Math.PI], [-300, -650, 0]]) {
      if (harbour.walls.resolveCircle(px, pz, 6).hit || raised(px, pz) > 0.1) continue;
      tried++;
      const hits: number[] = [], told: boolean[] = [];
      const fleet = new BoatFleet(harbour.world(), { hit: (_, speed) => void hits.push(speed), turnedBack: (_, bridge) => void told.push(bridge) }), boat = fleet.add('speedboat', px, pz, yaw);
      boat.manned = true;
      boat.input = { throttle: 1, steer: 0, boost: true };
      for (let i = 0; i < 60 * 12; i++) fleet.update(1 / 60);
      expect(boat.health).toBe(BOAT_SPECS.speedboat.health);
      expect(hits.every((v) => v < 3)).toBe(true);
      expect(told).toEqual([true]);
      expect(raised(boat.hull.position.x, boat.hull.position.z)).toBeLessThan(0.1);
    }
    expect(tried).toBeGreaterThan(0);
  });

  it('still has its lanes, its race and its rescue', () => {
    expect(harbour.lanes(3).length).toBe(3);
    expect(planSeaGames(harbour)).not.toBeNull();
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
