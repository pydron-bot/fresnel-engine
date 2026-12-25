/**
 * 6.10.1: Curbside's map edges, bridges and crossings as the original's. The fixture
 * (`tests/fixtures/curbsideEdge1to1.json`) is the original's own output, run headless from its sources: every map's
 * buoys (`world/islandDressing.ts` via `buildIslandWorld`), its linked roads (`game/crossing.ts` `crossingRoads`, with
 * `pointIn` at the arrival and the cut, `onRoad` there) and the mist's ramp (`mistAt`).
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { RoadGraph as EngineGraph, type CityMapFile } from '../src/kits/urban/index';
import { graphFromMap } from '../examples/curbside-city/island/islandMap';
import { bakeMapField } from '../examples/curbside-city/island/islandGround';
import { coastDistance, landAt } from '../examples/curbside-city/island/islandField';
import { planIslandBuoys } from '../examples/curbside-city/island/islandBuoys';
import { RAW_SKY_TIERS, gradeInverseTable, lowViewFar } from '../examples/curbside-city/island/sky';
import { CURBSIDE_GRADE_TUNING } from '../examples/curbside-city/curbsideLook';
import { evalAgxGradeCpu, packAgxGradeUniforms } from '../src/index';
import { SHAPE_STEP, withCausewayShapeNodes } from '../examples/curbside-city/bridges';
import {
  ARRIVE_AT, CROSS_AT, HANDOFF_KEY, crossingRoads, mistAt, onRoad, pointIn, readHandoff, starsAfterCrossing, type CrossingRoad, type HandoffStores,
} from '../examples/curbside-city/crossing';
import { Crossing, waitingHandoff, type CrossingDeps, type CrossingPlayer } from '../examples/curbside-city/crossingRuntime';
import type { CrossingMist } from '../examples/curbside-city/crossingMist';

const ROOT = resolve(__dirname, '..');
const fixture = JSON.parse(readFileSync(resolve(ROOT, 'tests/fixtures/curbsideEdge1to1.json'), 'utf8'));
const load = (id: string): CityMapFile => JSON.parse(readFileSync(resolve(ROOT, `examples/public/assets/curbside/maps/${id}.json`), 'utf8'));
const MAPS = ['city', 'lowkey', 'northridge', 'testlake'] as const;
const roadsOf = (id: string): CrossingRoad[] => {
  const map = load(id);
  return crossingRoads({ id, roads: map.roads as unknown as { nodes: Array<{ link?: string }> } }, graphFromMap(map));
};

describe('the City ends at a shore, the sea all round it (6.10.1)', () => {
  const map = load('city');
  const g = graphFromMap(map);
  const f = bakeMapField(map, g);

  it('its land is its own surfaces (±530 m), all of it a city ground; past them the sea, out to the open sea', () => {
    expect(landAt(f, 0, 0)).toBe(true);
    expect(landAt(f, 520, -520)).toBe(true);
    expect(f.urban).not.toBeNull();
    const c = (x: number, z: number) => Math.floor((x - f.minX) / f.cell) + Math.floor((z - f.minZ) / f.cell) * f.cols;
    for (const [x, z] of [[0, 0], [-400, 300], [500, 500]]) expect(f.urban![c(x, z)]).toBeGreaterThan(0);
    for (const [x, z] of [[560, 0], [0, -570], [-575, 200]]) expect(landAt(f, x, z)).toBe(false);
    // Off the field: the open sea (islandField's −100), not land.
    expect(coastDistance(f, 3000, 0)).toBe(-100);
    // The bridge runs out over the water from the shore at x = 530.
    expect(coastDistance(f, 700, 40)).toBeLessThan(-100 + 1e-3 + 200);
    expect(landAt(f, 700, 40)).toBe(false);
  });

  it('the low views see to just past the fog (the original: fog done by 340 m, far plane 400 m)', () => {
    expect(lowViewFar(340)).toBeGreaterThan(340);
    expect(lowViewFar(340)).toBeLessThanOrEqual(400);
    expect(lowViewFar(150)).toBeGreaterThan(150);
    expect(lowViewFar(150)).toBeLessThan(240);
  });
});

describe("the sky: the original's dome, raw on the handheld tiers (6.10.1)", () => {
  it('on the tiers standing for the original\'s handheld renderer the grade is undone over the sky: the original\'s colours reach the screen', () => {
    expect(RAW_SKY_TIERS).toEqual({ phone: true, low: true, medium: true, high: false, ultra: false });
    const n = 16;
    const lut = gradeInverseTable(CURBSIDE_GRADE_TUNING, n);
    const packed = packAgxGradeUniforms({ ...CURBSIDE_GRADE_TUNING, exposure: 1 });
    const g: [number, number, number] = [0, 0, 0];
    // Trilinear in the table's gamma, as the GPU samples it.
    const sample = (c: number[]) => {
      const u = c.map((v) => Math.min(1, Math.max(0, v)) ** (1 / 2.2) * (n - 1));
      const i0 = u.map((v) => Math.min(n - 2, Math.floor(v)));
      const t = u.map((v, k) => v - i0[k]);
      const out = [0, 0, 0];
      for (let dz = 0; dz < 2; dz++) for (let dy = 0; dy < 2; dy++) for (let dx = 0; dx < 2; dx++) {
        const w = (dx ? t[0] : 1 - t[0]) * (dy ? t[1] : 1 - t[1]) * (dz ? t[2] : 1 - t[2]);
        const o = (((i0[2] + dz) * n + i0[1] + dy) * n + i0[0] + dx) * 4;
        for (let k = 0; k < 3; k++) out[k] += lut[o + k] * w;
      }
      return out;
    };
    const srgb = (v: number) => 255 * (v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055);
    // The day zenith, the noon fog (the horizon), half way between, the night zenith, the dusk band.
    for (const c of [[0.07, 0.24, 0.62], [0.425, 0.552, 0.723], [0.25, 0.4, 0.67], [0.004, 0.008, 0.03], [0.6, 0.35, 0.25]]) {
      const x = sample(c);
      evalAgxGradeCpu(x[0], x[1], x[2], packed, g);
      for (let k = 0; k < 3; k++) expect(Math.abs(srgb(g[k]) - srgb(c[k])), `${c} channel ${k}`).toBeLessThan(10);
    }
  });
});

describe("the bridges: the original's buoys, its curve in the engine's road graph (6.10.1)", () => {
  for (const id of MAPS) {
    it(`${id}: the buoys float where the original's do`, () => {
      const map = load(id);
      const g = graphFromMap(map);
      const got = planIslandBuoys(g, bakeMapField(map, g), (map.piers ?? []) as unknown as Parameters<typeof planIslandBuoys>[2]);
      const want: number[][] = fixture[id].buoys;
      expect(got.length).toBe(want.length);
      got.forEach((b, i) => {
        expect(b.kind).toBe('buoy');
        expect(Math.hypot(b.x - want[i][0], b.z - want[i][1])).toBeLessThan(1e-3);
      });
    });
  }

  for (const [id, edgeIds] of [['city', ['bridge']], ['lowkey', ['e9', 'e10']]] as const) {
    it(`${id}: each causeway is a chain of short straight pieces on the drawn curve, end to end, drivable by traffic`, () => {
      const map = load(id);
      const island = graphFromMap(map);
      const roads = withCausewayShapeNodes(map);
      const engine = EngineGraph.fromNetwork(roads.nodes, roads.edges);
      // The other roads are as the file has them, in the same order; the shape nodes come after the file's.
      expect(roads.nodes.slice(0, map.roads.nodes.length)).toEqual(map.roads.nodes);
      for (const eid of edgeIds) {
        const k = (map.roads.edges as unknown as Array<{ id?: string }>).findIndex((e) => e.id === eid);
        const E = island.edges[k];
        const file = map.roads.edges[k] as { a: string; b: string; width: number };
        // Walk the chain from a to b through the engine graph.
        const ids = roads.nodes.map((n) => n.id);
        let at = ids.indexOf(file.a);
        const end = ids.indexOf(file.b);
        let prev = -1;
        let pieces = 0;
        let lastDir: [number, number] | null = null;
        const hit = { edge: 0, s: 0, lateral: 0, dist: 0, node: -1 };
        while (at !== end) {
          const outs = (engine.outgoing.get(at) ?? []).filter((e) => e.to !== prev && (roads.nodes[e.to]?.id.startsWith(`${eid}~`) || e.to === end));
          expect(outs.length, `${eid}: one way on from ${roads.nodes[at].id}`).toBe(1);
          const e = outs[0];
          expect(e.length).toBeLessThan(SHAPE_STEP * 1.5);
          // Straight on, near enough: traffic doesn't brake for a corner (traffic.ts: dot < 0.86).
          if (lastDir) expect(lastDir[0] * e.dx + lastDir[1] * e.dz).toBeGreaterThan(0.86);
          lastDir = [e.dx, e.dz];
          // Each piece's middle and its lanes (2.6 m off) are on the drawn road.
          const a = engine.nodes[e.from], b = engine.nodes[e.to];
          for (const t of [0, 0.25, 0.5, 0.75, 1]) {
            for (const off of [-2.6, 2.6]) {
              const x = a.x + (b.x - a.x) * t - e.dz * off, z = a.z + (b.z - a.z) * t + e.dx * off;
              const h = island.nearest(x, z, 30, hit);
              expect(h, `${eid} piece ${pieces} at ${t}`).not.toBeNull();
              expect(h!.dist).toBeLessThan(file.width / 2);
            }
          }
          prev = at;
          at = e.to;
          pieces++;
        }
        expect(pieces).toBe(Math.max(1, Math.round(E.length / SHAPE_STEP)));
        // Both ways: the way back is the same chain.
        expect(engine.edges.filter((e) => roads.nodes[e.from]?.id.startsWith(`${eid}~`) || roads.nodes[e.to]?.id.startsWith(`${eid}~`)).length).toBe(pieces * 2);
      }
    });
  }

  it('maps without a curved causeway keep their roads as they are', () => {
    for (const id of ['northridge', 'testlake']) {
      const map = load(id);
      expect(withCausewayShapeNodes(map)).toBe(map.roads);
    }
  });
});

describe('the crossing between maps (6.10.1, 1:1 game/crossing.ts)', () => {
  for (const id of MAPS) {
    it(`${id}: its linked roads, their run-on, arrival and cut are the original's`, () => {
      // (Its Northridge had no Northpass to go on to: that road was shut.)
      const got = roadsOf(id).filter((r) => r.to !== 'northpass');
      const want = fixture[id].roads;
      expect(got.length).toBe(want.length);
      got.forEach((r, i) => {
        const w = want[i];
        expect([r.to, r.node, r.edge, r.width, r.bridge, r.xs.length]).toEqual([w.to, w.node, w.edge, w.width, w.bridge, w.n]);
        expect(r.runOn).toBeCloseTo(w.runOn, 3);
        expect(r.ds[0]).toBeCloseTo(w.d0, 2);
        expect(Math.hypot(r.xs[0] - w.end[0], r.zs[0] - w.end[1])).toBeLessThan(1e-3);
        const p = pointIn(r, ARRIVE_AT, 2);
        expect(Math.hypot(p.x - w.arrive[0], p.z - w.arrive[1])).toBeLessThan(0.02);
        expect(p.heading).toBeCloseTo(w.arrive[2], 3);
        const q = pointIn(r, CROSS_AT, 0);
        expect(Math.hypot(q.x - w.cross[0], q.z - w.cross[1])).toBeLessThan(0.02);
        expect(onRoad(r, q.x, q.z, { d: 0, lateral: 0, ox: 0, oz: 0 })!.d).toBeCloseTo(w.onRoadD, 1);
      });
    });
  }

  it("the City's bridge goes to Low Key; Low Key's two go to the City and to Northridge; Northridge's pass road back, and its road north to Northpass", () => {
    expect(roadsOf('city').map((r) => [r.to, r.bridge])).toEqual([['lowkey', true]]);
    expect(roadsOf('lowkey').map((r) => [r.to, r.bridge])).toEqual([['city', true], ['northridge', true]]);
    expect(roadsOf('northridge').map((r) => [r.to, r.bridge])).toEqual([['lowkey', false], ['northpass', false]]);
    expect(roadsOf('testlake')).toEqual([]);
  });

  it('the mist thickens toward the cut as the original\'s', () => {
    expect([150, 140, 120, 85, 50, 30, 0].map((d) => +mistAt(d).toFixed(4))).toEqual(fixture.mist);
    expect([0, 1, 2, 5].map(starsAfterCrossing)).toEqual([0, 1, 1, 4]);
  });

  /** A world for the runtime: the player driving along `road` inward of the cut, a mist that records itself. */
  function harness(world: string, roads: CrossingRoad[], over: Partial<CrossingDeps> = {}) {
    const mem = new Map<string, string>();
    const store = { getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => void mem.set(k, v), removeItem: (k: string) => void mem.delete(k) };
    const stores: HandoffStores = { session: store, local: null };
    const log = { left: [] as string[], placed: [] as Array<[number, number, number, number]>, cards: [] as Array<string | null>, notices: [] as string[], mist: [] as number[], took: [] as unknown[], restored: [] as number[] };
    const me = { driving: true, x: 0, z: 0, heading: 0, speed: 20 };
    const mist = {
      set: (l: number) => void log.mist.push(l),
      setNight: () => {},
      card: (s: string | null, n = '') => void log.cards.push(s === null ? null : `${s}|${n}`),
    } as unknown as CrossingMist;
    const deps: CrossingDeps = {
      world, roads, mist, stores,
      name: (w) => ({ city: 'THE CITY', lowkey: 'LOW KEY', northridge: 'NORTHRIDGE' })[w] ?? w,
      player: (out: CrossingPlayer) => Object.assign(out, me),
      carry: () => ({ car: { archetype: 'sports', paint: 0x2563eb, health: 70, maxHealth: 100, burning: false, speed: me.speed }, health: 80, armour: 20, stars: 3, nitro: 0.4, hour: 18.5, weather: 'rain' }),
      night: () => 0.2,
      playing: () => true,
      busy: () => false,
      place: (x, z, h, s) => void log.placed.push([x, z, h, s]),
      takeCar: (c) => void log.took.push(c),
      restore: (_h, stars) => void log.restored.push(stars),
      leave: (to) => void log.left.push(to),
      notice: (t) => void log.notices.push(t),
      ...over,
    };
    return { deps, me, log, stores, mem };
  }

  it("driving the City's bridge to its end: the mist, LEAVING THE CITY / LOW KEY, then the reload into Low Key", () => {
    const roads = roadsOf('city');
    const h = harness('city', roads);
    const c = new Crossing(h.deps);
    // Out along the bridge from 150 m short of the cut to 20 m short: the mist thickens, then the crossing.
    for (let d = 150; d >= 20; d -= 5) {
      Object.assign(h.me, pointIn(roads[0], d, 1.5));
      h.me.heading += Math.PI;
      c.update(1 / 30);
    }
    // Clear out at 150 m and 145 m, thickening from 140 m in, solid by the cut.
    expect(Math.max(...h.log.mist.slice(0, 3))).toBeLessThan(1e-6);
    for (let i = 3; i < h.log.mist.length - 1; i++) expect(h.log.mist[i]).toBeGreaterThanOrEqual(h.log.mist[i - 1]);
    expect(h.log.cards).toEqual(['LEAVING THE CITY|LOW KEY']);
    for (let i = 0; i < 30; i++) c.update(1 / 30);
    expect(h.log.left).toEqual(['lowkey']);
    const rec = JSON.parse(h.mem.get(HANDOFF_KEY)!);
    expect([rec.from, rec.to, rec.toName, rec.fromName, rec.stars, rec.weather, rec.car.archetype]).toEqual(['city', 'lowkey', 'LOW KEY', 'THE CITY', 3, 'rain', 'sports']);

    // ...and on Low Key: out of the mist on its bridge back to the City, ARRIVE_AT in, a star down.
    const lk = roadsOf('lowkey');
    const arrival = waitingHandoff('lowkey', h.stores, (a) => a === 'sports');
    expect(arrival).not.toBeNull();
    expect(h.mem.has(HANDOFF_KEY)).toBe(false);
    const a = harness('lowkey', lk);
    const there = new Crossing(a.deps);
    expect(there.arrive(arrival!)).toBe(true);
    const back = lk.find((r) => r.to === 'city')!;
    const spot = pointIn(back, ARRIVE_AT, rec.lateral);
    expect(a.log.placed.length).toBe(1);
    const [x, z, heading, speed] = a.log.placed[0];
    expect(Math.hypot(x - spot.x, z - spot.z)).toBeLessThan(1e-6);
    expect(heading).toBeCloseTo(spot.heading + rec.turn, 6);
    expect(speed).toBeCloseTo(20, 3);
    expect((a.log.took[0] as { archetype: string }).archetype).toBe('sports');
    expect(a.log.restored).toEqual([2]);
    expect(a.log.cards[0]).toBe('LEAVING THE CITY|LOW KEY');
    // The mist holds, then thins as they drive in.
    for (let i = 0; i < 90; i++) there.update(1 / 30);
    expect(a.log.cards).toContain(null);
    expect(there.busy).toBe(false);
  });

  it('mid-job the mist turns them round: no reload, they come out heading back in', () => {
    const roads = roadsOf('lowkey');
    const toCity = roads.find((r) => r.to === 'city')!;
    const h = harness('lowkey', roads, { busy: () => true });
    const c = new Crossing(h.deps);
    for (let d = 100; d >= 25; d -= 5) {
      Object.assign(h.me, pointIn(toCity, d, 0));
      h.me.heading += Math.PI;
      c.update(1 / 30);
    }
    expect(h.log.left).toEqual([]);
    expect(h.log.notices.some((n) => n.includes('CAN WAIT'))).toBe(true);
    expect(h.log.notices).toContain('THE MIST TURNS YOU BACK');
    const [x, z, heading] = h.log.placed[0];
    const spot = pointIn(toCity, ARRIVE_AT, 0);
    expect(Math.hypot(x - spot.x, z - spot.z)).toBeLessThan(0.5);
    // Heading inward (back onto the island).
    expect(Math.cos(heading - spot.heading)).toBeGreaterThan(0.8);
  });

  it('a stale, foreign or broken hand-off boots as usual', () => {
    const now = Date.now();
    const rec = { v: 1, at: now, from: 'city', to: 'lowkey', car: null };
    const known = { archetype: () => true };
    expect(readHandoff(JSON.stringify(rec), 'lowkey', now, known)).not.toBeNull();
    expect(readHandoff(JSON.stringify(rec), 'city', now, known)).toBeNull();
    expect(readHandoff(JSON.stringify({ ...rec, at: now - 120_000 }), 'lowkey', now, known)).toBeNull();
    expect(readHandoff('{not json', 'lowkey', now, known)).toBeNull();
    expect(readHandoff(JSON.stringify({ ...rec, weather: 'hail' }), 'lowkey', now, known)!.weather).toBe('clear');
  });
});
