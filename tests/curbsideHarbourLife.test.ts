/** Who sails on Curbside's water by themselves, who comes when somebody is in need, and the lake among the hills. */
import { readFileSync } from 'node:fs';
import { Scene } from 'three/webgpu';
import { describe, expect, it } from 'vitest';
import { BOAT_SPECS } from '../examples/curbside-city/boats';
import { CurbsideBoats } from '../examples/curbside-city/curbsideBoats';
import { bakeMapField, islandBounds } from '../examples/curbside-city/island/islandGround';
import { coastDistance, sandDistance } from '../examples/curbside-city/island/islandField';
import { graphFromMap } from '../examples/curbside-city/island/islandMap';
import { pierHeight } from '../examples/curbside-city/harbour';
import { coastalSea, lakeOf, lakeShore } from '../examples/curbside-city/seaField';
import { placeFor } from '../examples/curbside-city/places/index';
import type { CityMapFile } from '../src/world/cityMap';

const load = (id: string): CityMapFile => JSON.parse(readFileSync(`examples/public/assets/curbside/maps/${id}.json`, 'utf8')) as CityMapFile;
function water(id: string, traffic: number) {
  let t = 0;
  const map = load(id), graph = graphFromMap(map), lake = id === 'northpass' ? lakeOf(map) : null, field = lake ? null : bakeMapField(map, graph), hits: number[] = [], side = placeFor(id as 'northpass').waterside?.(map, graph);
  const sea = coastalSea({ shoreAt: lake ? lakeShore(lake) : (x, z) => coastDistance(field!, x, z), sandAt: field ? (x, z) => sandDistance(field, x, z) : undefined, quay: !!map.terrain?.sea, time: () => t, chop: lake ? 0.02 : 0.4 });
  const boats = new CurbsideBoats({ scene: new Scene(), harbour: { map: { piers: [...(map.piers ?? []), ...(side?.piers ?? [])] as never }, ...(side?.solids && { solids: side.solids }), graph, sea, bounds: islandBounds(map, graph), boats: [], spawn: map.places.spawn }, traffic, range: 400, shadows: false, record: { bestRace: () => undefined, rescued: () => false }, events: { hit: (_, v) => void hits.push(v) } });
  const step = (dt = 1 / 60): void => {
    t += dt;
    boats.step(dt);
  };
  return { boats, sea, step, hits };
}

describe('Mirror Lake', () => {
  it('is found by its shape, and no river is', () => {
    expect(lakeOf(load('northridge'))).toBeNull();
    const lake = lakeOf(load('northpass'))!, shore = lakeShore(lake);
    expect(shore(-400, 100)).toBeLessThan(-60);
    expect(shore(108, 330)).toBeGreaterThan(100);
    // The outlet, below the lake, and the Silver Fork above it.
    expect(shore(-900, 380)).toBeGreaterThan(100);
    expect(shore(400, -600)).toBeGreaterThan(100);
  });
  it('has boats at its shore, traffic, a race and a rescue, all of it on the lake', () => {
    const { boats, sea, step } = water('northpass', 4);
    expect(boats.harbour.moorings.length).toBeGreaterThanOrEqual(4);
    expect(boats.race).not.toBeNull();
    expect(boats.rescue).not.toBeNull();
    // Beside the jetties, not in the canoes.
    const piers = placeFor('northpass').waterside!(load('northpass'), graphFromMap(load('northpass'))).piers;
    expect(piers.length).toBe(4);
    expect(pierHeight(piers, -326, 245)).toBe(0.39);
    expect(boats.harbour.moorings.filter((m) => piers.some((p) => Math.hypot(m.x - p.x, m.z - p.z) < 20)).length).toBeGreaterThanOrEqual(3);
    const sailing = boats.fleet.boats.filter((b) => !boats.free.includes(b));
    expect(sailing.map((b) => b.kind)).toContain('sail');
    for (let i = 0; i < 60 * 120; i++) {
      step();
      if (i % 30 === 0) for (const b of boats.fleet.boats) expect(sea.depthAt(b.hull.position.x, b.hull.position.z), b.kind).toBeGreaterThan(0.2);
    }
  });
});

describe('the traffic', () => {
  it('stays out of its own way on Test Lake for ten minutes', () => {
    const { boats, step, hits } = water('testlake', 4);
    expect(boats.fleet.boats.length - boats.harbour.moorings.length).toBe(1);
    for (let i = 0; i < 60 * 600; i++) step();
    // A touch at a mooring, never a blow that costs anything.
    for (const v of hits) expect(v).toBeLessThan(3.5);
    for (const b of boats.fleet.boats) expect(b.health).toBe(b.spec.health);
  });
  it('has an angler who stops to fish and goes on again', () => {
    const { boats, step } = water('lowkey', 1), b = boats.fleet.boats.find((x) => !boats.free.includes(x))!;
    expect(b.kind).toBe('fishing');
    let still = 0, longest = 0, moved = 0;
    const from = b.hull.position.clone();
    for (let i = 0; i < 60 * 600; i++) {
      step();
      still = Math.abs(b.hull.speed) < 0.5 ? still + 1 / 60 : 0;
      longest = Math.max(longest, still);
      moved = Math.max(moved, b.hull.position.distanceTo(from));
    }
    expect(longest).toBeGreaterThan(20);
    expect(longest).toBeLessThan(60);
    expect(moved).toBeGreaterThan(100);
  });
});

describe('the coastguard', () => {
  const far = (b: CurbsideBoats) => ({ x: b.race!.gates[2].x, z: b.race!.gates[2].z, speed: 0 });
  it('comes for somebody adrift out at sea, lies alongside and has a place ashore for them', () => {
    const { boats, step } = water('lowkey', 0), n = boats.fleet.boats.length, who = far(boats);
    let taken = -1;
    for (let i = 0; i < 60 * 120 && taken < 0; i++) {
      if (boats.lookOut(1 / 60, who, true)) taken = i / 60;
      step();
      if (i === 60 * 10) expect(boats.fleet.boats.length).toBe(n);
    }
    expect(taken).toBeGreaterThan(14);
    const guard = boats.fleet.boats[n].hull.position, to = boats.ashore(who, (x, z) => boats.harbour.input.sea.depthAt(x, z) < 0)!;
    expect(boats.fleet.boats[n].kind).toBe('rescue');
    expect(Math.hypot(guard.x - who.x, guard.z - who.z)).toBeLessThan(12);
    expect(to).not.toBeNull();
    expect(boats.inHull(to.x, to.z)).toBe(false);
  });
  it('doesn’t take somebody who swims on, nor come for a bather, and goes home again', () => {
    const { boats, step } = water('lowkey', 0), n = boats.fleet.boats.length, who = far(boats), m = boats.harbour.moorings[0];
    for (let i = 0; i < 60 * 30; i++) {
      expect(boats.lookOut(1 / 60, { x: m.x, z: m.z, speed: 0 }, true)).toBe(boats.harbour.input.sea.depthAt(m.x, m.z) > 8);
      step();
    }
    expect(boats.fleet.boats.length).toBe(n);
    for (let i = 0; i < 60 * 60; i++) {
      expect(boats.lookOut(1 / 60, { ...who, speed: 1 }, true)).toBe(false);
      step();
    }
    expect(boats.fleet.boats.length).toBe(n + 1);
    // Aboard something, or ashore: it sails away and doesn't just vanish.
    boats.lookOut(1 / 60, who, false);
    expect(boats.fleet.boats.length).toBe(n + 1);
    boats.lookOut(1 / 60, null, false);
    expect(boats.fleet.boats.length).toBe(n);
  });
});

it('boats to take are those nobody is in', () => {
  const { boats } = water('lowkey', 3);
  expect(boats.free.length).toBe(boats.harbour.moorings.length);
  boats.board(boats.free[0] as never);
  expect(boats.free.length).toBe(boats.harbour.moorings.length - 1);
});

it('Palmera’s marina: our boats lie clear of the yachts its kit moors, and leave', () => {
  const { boats, step } = water('palmera', 4), side = placeFor('palmera').waterside!(load('palmera'), graphFromMap(load('palmera')));
  expect(side.solids!.length).toBeGreaterThan(10);
  const { harbour } = boats, touch = { nx: 0, nz: 0, depth: 0 };
  expect(harbour.moorings.length).toBeGreaterThanOrEqual(5);
  for (const m of harbour.moorings) for (const k of [-0.45, -0.2, 0, 0.2, 0.45]) {
    const d = BOAT_SPECS[m.kind].hull.length * k;
    expect(harbour.solidAt(m.x + Math.sin(m.yaw) * d, m.z + Math.cos(m.yaw) * d, 0.5, touch), m.kind).toBe(false);
  }
  for (let i = 0; i < 60 * 120; i++) step();
  for (const b of boats.fleet.boats) expect(b.health, b.kind).toBeGreaterThan(b.spec.health * 0.9);
});
