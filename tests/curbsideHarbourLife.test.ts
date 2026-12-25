/** Who sails on Curbside's water by themselves, who comes when somebody is in need, and the lake among the hills. */
import { Scene } from 'three/webgpu';
import { describe, expect, it } from 'vitest';
import { BOAT_SPECS, type Boat } from '../examples/curbside-city/boats';
import { CurbsideBoats } from '../examples/curbside-city/curbsideBoats';
import { pierHeight } from '../examples/curbside-city/harbour';
import { lakeOf, lakeShore } from '../examples/curbside-city/seaField';
import { loadMap, watersOf } from './helpers/curbsideWaters';

function water(id: string, traffic: number, start = 0) {
  let t = start;
  const { sea, harbour, side } = watersOf(id, () => t), hits: { boat: Boat; speed: number }[] = [];
  const boats = new CurbsideBoats({ scene: new Scene(), harbour, traffic, range: 400, shadows: false, record: { bestRace: () => undefined, rescued: () => false }, events: { hit: (boat, speed) => void hits.push({ boat, speed }) } });
  const step = (dt = 1 / 60): void => {
    t += dt;
    boats.step(dt);
  };
  return { boats, sea, step, hits, side, sailing: boats.fleet.boats.filter((b) => !boats.free.includes(b)) };
}

describe('Mirror Lake', () => {
  it('is found by its shape, and no river is', () => {
    expect(lakeOf(loadMap('northridge'))).toBeNull();
    const lake = lakeOf(loadMap('northpass'))!, shore = lakeShore(lake);
    expect(shore(-400, 100)).toBeLessThan(-60);
    expect(shore(108, 330)).toBeGreaterThan(100);
    // The outlet, below the lake, and the Silver Fork above it.
    expect(shore(-900, 380)).toBeGreaterThan(100);
    expect(shore(400, -600)).toBeGreaterThan(100);
  });
  it('has boats at its shore, traffic, a race and a rescue, all of it on the lake', () => {
    const { boats, sea, step, side } = water('northpass', 4);
    expect(boats.harbour.moorings.length).toBeGreaterThanOrEqual(4);
    expect(boats.race).not.toBeNull();
    expect(boats.rescue).not.toBeNull();
    // Beside the jetties, not in the canoes.
    const piers = side!.piers;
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
  // As many as a phone has, and as many as a desktop.
  it.each(['city', 'lowkey', 'northpass', 'palmera', 'sterling', 'testlake'].flatMap((id) => [[id, 3], [id, 4]] as const))('gets about in %s for ten minutes, %i of them, and the angler stops to fish', (id, count) => {
    const { step, hits, sailing, sea } = water(id, count), of = new Map(sailing.map((b) => [b, { astern: 0, shallow: 0, still: 0, longest: 0, stops: 0, sailed: 0 }]));
    expect(sailing.length).toBe(id === 'testlake' ? 1 : count);
    expect(sailing[0].kind).toBe('fishing');
    for (let i = 0; i < 60 * 600; i++) {
      step();
      for (const [b, a] of of) {
        if (b.input.throttle < 0) a.astern += 1 / 60;
        if (sea.depthAt(b.hull.position.x, b.hull.position.z) < 1.5) a.shallow += 1 / 60;
        a.sailed += Math.abs(b.hull.speed) / 60;
        a.still = Math.abs(b.hull.speed) < 0.5 ? a.still + 1 / 60 : 0;
        a.longest = Math.max(a.longest, a.still);
        if (Math.abs(a.still - 20) < 1 / 120) {
          a.stops++;
          expect(sea.depthAt(b.hull.position.x, b.hull.position.z), 'where it fishes').toBeGreaterThan(2);
        }
      }
    }
    for (const [b, a] of of) {
      // Four keep out of each other's way less well where it is narrow.
      expect(b.health / b.spec.health, b.kind).toBeGreaterThan(count > 3 && id !== 'testlake' ? 0.97 : 0.9999);
      expect(a.astern, `${b.kind} astern`).toBeLessThan(75);
      expect(a.shallow, `${b.kind} in the shallows`).toBeLessThan(10);
      expect(a.sailed, b.kind).toBeGreaterThan(1000);
      expect(a.longest, b.kind).toBeLessThan(60);
      if (b.kind === 'fishing') expect(a.stops).toBeGreaterThan(2);
    }
    // A touch at a mooring, never a blow that costs anything.
    for (const h of hits) expect(h.speed).toBeLessThan(count > 3 && id !== 'testlake' ? 5 : 3.5);
  }, 60_000);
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
  const { boats, step, side } = water('palmera', 4);
  expect(side!.solids!.length).toBeGreaterThan(10);
  const { harbour } = boats, touch = { nx: 0, nz: 0, depth: 0 };
  expect(harbour.moorings.length).toBeGreaterThanOrEqual(5);
  for (const m of harbour.moorings) for (const k of [-0.45, -0.2, 0, 0.2, 0.45]) {
    const d = BOAT_SPECS[m.kind].hull.length * k;
    expect(harbour.solidAt(m.x + Math.sin(m.yaw) * d, m.z + Math.cos(m.yaw) * d, 0.5, touch), m.kind).toBe(false);
  }
  for (let i = 0; i < 60 * 120; i++) step();
  for (const b of boats.fleet.boats) expect(b.health, b.kind).toBeGreaterThan(b.spec.health * 0.9);
});
