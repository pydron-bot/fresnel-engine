/**
 * Curbside's places as one country: every link's two ends are one road, the stretch between them, and what goes over
 * with the player (`examples/curbside-city/travel/`).
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import * as THREE from 'three/webgpu';
import { GameCameraRig } from '../src/core/camera';
import { RoadGraph, TrafficSystem, WorldLift, type CityMapFile } from '../src/kits/urban/index';
import { CURBSIDE_COUNTRY_TRAFFIC } from '../examples/curbside-city/trafficProfile';
import { CurbsideCameraRig } from '../examples/curbside-city/curbsideCamera';
import { graphFromMap } from '../examples/curbside-city/island/islandMap';
import { bakeMapField } from '../examples/curbside-city/island/islandGround';
import { forestSolids } from '../examples/curbside-city/island/forest';
import { highwaySolids, planHighway } from '../examples/curbside-city/island/highwayDressing';
import { planClosedRoadBarriers } from '../examples/curbside-city/island/islandModels';
import { ROAD_GRADE, bakeTerrain } from '../examples/curbside-city/island/terrain';
import { landAt } from '../examples/curbside-city/island/islandField';
import { crossingRoads, pointIn, type CrossingRoad } from '../examples/curbside-city/crossing';
import { Crossing, gateOf, type CrossingDeps, type CrossingPlayer, type Gate, type RoadAhead } from '../examples/curbside-city/crossingRuntime';
import type { CrossingMist } from '../examples/curbside-city/crossingMist';
import { planMapPowerLines } from '../examples/curbside-city/island/powerLines';
import { planMapClutter } from '../examples/curbside-city/island/islandClutter';
import { curbsideRampsFor, type RampMapSource } from '../examples/curbside-city/ramps';
import { withFlameTrees } from '../examples/curbside-city/islandFlameTrees';
import { LINKS, clearOfLinks, linksOf, withLinks } from '../examples/curbside-city/travel/links';
import { clearRoom, moveTraffic, moved, plain, restorePlain } from '../examples/curbside-city/travel/carry';
import { Midnight } from '../examples/curbside-city/travel/midnight';
import { mostForTwo, roomFor, roomForTwo } from '../examples/curbside-city/travel/room';
import { FOG_FROM, COME_IN_AT, HAND_OVER_FROM, LONGEST_ROAD, STEP, STEP_BACK_AT, fogAt, onWayOut, roadAhead, stepBack, stillOut, wayOut } from '../examples/curbside-city/travel/stretch';

const load = (id: string): CityMapFile => JSON.parse(readFileSync(resolve(__dirname, `../examples/public/assets/curbside/maps/${id}.json`), 'utf8'));
const MAPS = [...new Set(LINKS.flatMap((l) => l.ends.map((e) => e.map)))];
const maps = new Map(MAPS.map((id) => [id, withLinks(load(id))]));
const roads = new Map<string, CrossingRoad[]>(MAPS.map((id) => {
  const map = maps.get(id)!;
  return [id, crossingRoads({ id, roads: map.roads as never }, graphFromMap(map))];
}));

describe('the links between places', () => {
  it.each(LINKS.map((l) => [`${l.ends[0].map} and ${l.ends[1].map}`, l] as const))('%s: one road, running the same way on both sides', (_n, link) => {
    const [a, b] = link.ends;
    const out = gateOf(roads.get(a.map)!, b.map, -60)!;
    const back = gateOf(roads.get(b.map)!, a.map, -60)!;
    expect(out).not.toBeNull();
    expect(back).not.toBeNull();
    // Driving out of the one is driving in at the other.
    expect(out.dx * back.dx + out.dz * back.dz).toBeLessThan(-0.9999);
    // Straight for as far as anyone is on it, and seen from it: the player can be put anywhere along it.
    for (const [from, to] of [[a.map, b.map], [b.map, a.map]]) {
      const road = roads.get(from)!.find((r) => r.to === to)!;
      const end = Math.min(road.runOn, 246);
      for (const d of [-end, STEP_BACK_AT - 40, STEP_BACK_AT, -60, 0]) {
        const p = pointIn(road, d, 0);
        const q = pointIn(road, -60, 0);
        expect(Math.cos(p.heading - q.heading), `${from} at ${d}`).toBeGreaterThan(0.9999);
        const along = (p.x - q.x) * Math.sin(q.heading) + (p.z - q.z) * Math.cos(q.heading);
        expect(Math.abs(along - (d + 60)), `${from} at ${d}`).toBeLessThan(0.05);
      }
      // Room past the point where the road starts to repeat, as far as the widest view (132 m).
      expect(road.runOn, from).toBeGreaterThanOrEqual(-STEP_BACK_AT + 132);
    }
  });

  it("keeps the file's own data, and its other roads", () => {
    for (const id of MAPS) {
      const raw = load(id);
      const text = JSON.stringify(raw);
      const map = withLinks(raw);
      expect(JSON.stringify(raw)).toBe(text);
      const laid = new Set(linksOf(id).flatMap((l) => (l.end.road ? [l.end.road.id] : [])));
      const opened = new Set(linksOf(id).flatMap((l) => l.end.opens ?? []));
      const others = (m: CityMapFile) => (m.roads.edges as readonly { id?: string; access?: string }[]).filter((e) => !laid.has(e.id ?? '')).map((e) => (opened.has(e.id ?? '') ? { ...e, access: 'opened' } : e));
      expect(others(map)).toEqual(others(raw));
      for (const e of map.roads.edges as readonly { id?: string; access?: string }[]) if (opened.has(e.id ?? '') || laid.has(e.id ?? '')) expect(e.access, e.id).toBeUndefined();
      // Junctions keep their numbers: missions, spawns and the graph's own fixtures count on them.
      expect(map.roads.nodes.slice(0, raw.roads.nodes.length).map((n) => n.id)).toEqual(raw.roads.nodes.map((n) => n.id));
    }
  });

  it('goes over the water, clear of the land, on the coast', () => {
    for (const [from, to] of [['city', 'sterling'], ['sterling', 'city'], ['lowkey', 'northridge'], ['sterling', 'palmera'], ['palmera', 'sterling'], ['palmera', 'lowkey'], ['lowkey', 'palmera']]) {
      const map = maps.get(from)!;
      const field = bakeMapField(map, graphFromMap(map));
      const road = roads.get(from)!.find((r) => r.to === to)!;
      for (let d = -road.runOn; d <= 60; d += 10) {
        const p = pointIn(road, d, 0);
        expect(landAt(field, p.x, p.z), `${from} at ${d}`).toBe(false);
      }
    }
  });

  it.each(MAPS)('%s: nothing solid stands on a road out, nor what stood along a road that is gone', (id) => {
    const map = maps.get(id)!;
    const graph = graphFromMap(map);
    const solids = [
      ...forestSolids(null, map.props ?? []),
      ...planClosedRoadBarriers(graph).solids.map((b) => ({ x: b.x, z: b.z })),
      ...highwaySolids(planHighway(map, graph, null), graph),
    ];
    const onRoad: string[] = [];
    for (const road of roads.get(id)!) {
      const end = road.ds[road.ds.length - 1];
      for (let d = -200; d < end - 20; d += 2) {
        const p = pointIn(road, d, 0);
        for (const s of solids) if (!(Math.hypot(s.x - p.x, s.z - p.z) > road.width / 2 - 0.5)) onRoad.push(`to ${road.to}, ${d} m from the cut, at ${s.x}, ${s.z}`);
      }
    }
    expect(onRoad).toEqual([]);
  });

  it('a road laid again leaves none of its old rails behind, and every other road keeps its own', () => {
    const before = load('northridge').props!, after = maps.get('northridge')!.props!;
    const rails = (list: typeof before) => list.filter((p) => p.kind === 'guard_rail');
    // (The old pass road wound round this corner; the new one passes it by.)
    const corner = (p: { x: number; z: number }) => p.z > 800 && p.z < 960 && Math.abs(p.x) < 120;
    expect(rails(before).filter(corner).length).toBeGreaterThan(90);
    expect(rails(after).filter(corner)).toEqual([]);
    // Everything taken away stood by the old road or on the new one, and nothing but road furniture and one mailbox.
    const kept = new Set(after.map((p) => JSON.stringify(p)));
    const gone = before.filter((p) => !kept.has(JSON.stringify(p)));
    for (const p of gone) expect(p.z > 700 && p.x > -120 && p.x < 130, `${p.kind} at ${p.x}, ${p.z}`).toBe(true);
    for (const p of gone) expect(['guard_rail', 'delineator', 'welcome_sign', 'deer_sign', 'mailbox_row', 'mailbox_rural']).toContain(p.kind);
  });

  it.each(['city', 'lowkey', 'northridge', 'sterling', 'northpass'] as const)('%s: the yards keep what stood in them, only the new junctions get their signs', (id) => {
    const made = load(id);
    const linked = withLinks(made);
    const [g0, g1] = [graphFromMap(made), graphFromMap(linked)];
    const [f0, f1] = [bakeMapField(made, g0), bakeMapField(linked, g1)];
    const [p0, p1] = [planMapPowerLines(made, g0, f0), planMapPowerLines(linked, g1, f1)];
    const before = planMapClutter(made, g0, f0, p0.poles, p0.solids);
    const off = clearOfLinks(id);
    const after = planMapClutter(made, g0, f0, p1.poles, p1.solids, g1).filter((c) => off(c.x, c.z));
    const at = (c: { kind: string; x: number; z: number }) => `${c.kind} ${c.x.toFixed(2)} ${c.z.toFixed(2)}`;
    const there = new Set(after.map(at));
    const gone = before.filter((c) => !there.has(at(c)));
    expect(gone.filter((c) => !c.kind.endsWith('_sign')), id).toEqual([]);
    expect(gone.length, id).toBeLessThanOrEqual(4);
    expect(after.length - before.length, id).toBeLessThanOrEqual(4);
  });

  it('no stunt ramp of the map as it was made stands on a road laid later', () => {
    for (const id of ['city', 'lowkey', 'northridge', 'sterling', 'northpass'] as const) {
      const off = clearOfLinks(id);
      expect(curbsideRampsFor(load(id) as unknown as RampMapSource).filter((r) => !off(r.x, r.z)), id).toEqual([]);
    }
  });

  it('keeps animals and events off the way out, and leaves the rest of the map to them', () => {
    const road = roads.get('northpass')![0];
    for (const d of [-200, -60, 0, 100, 150]) for (const side of [-3.2, 0, 3.2]) { const p = pointIn(road, d, side); expect(onWayOut([road], p.x, p.z), `${d}, ${side}`).toBe(true); }
    for (const [d, side] of [[-60, 14], [40, -14], [240, 0]]) { const p = pointIn(road, d, 0); expect(onWayOut([road], p.x + side, p.z), `${d}, ${side}`).toBe(false); }
  });

  it('is level where Northpass and Northridge share it, and no steeper than a road before', () => {
    const map = maps.get('northpass')!, graph = graphFromMap(map), land = bakeTerrain(map, graph)!, lift = new WorldLift(land);
    const road = roads.get('northpass')![0], at = (d: number) => { const p = pointIn(road, d, 0); return lift.height(p.x, p.z); };
    for (let d = -road.runOn; d <= 0; d += 4) expect(Math.abs(at(d) - at(COME_IN_AT)), `at ${d}`).toBeLessThan(0.5);
    for (let d = 0; d < FOG_FROM; d += 4) expect(Math.abs(at(d + 4) - at(d)) / 4, `at ${d}`).toBeLessThan(ROAD_GRADE + 0.02);
    // Room beside it (it runs along z there): no hill in the way of the view from behind the car.
    for (let d = -200; d < 0; d += 8) for (const side of [-12, 12]) { const p = pointIn(road, d, 0); expect(lift.height(p.x + side, p.z) - at(d), `at ${d}`).toBeLessThan(1.5); }
  });

  it("Low Key's flame trees are the same ones", () => {
    const made = load('lowkey');
    const linked = withLinks(made);
    const flames = (map: CityMapFile) =>
      withFlameTrees(map as unknown as Parameters<typeof withFlameTrees>[0], map.props ?? []).filter((p) => p.kind === 'flame_tree').map((p) => `${p.x} ${p.z}`);
    expect(flames(made).length).toBeGreaterThan(0);
    expect(flames(linked)).toEqual(flames(made));
  });

  it('a map with no links comes back as it was; a link to a junction that is not there is an error', () => {
    const lake = load('testlake');
    expect(withLinks(lake)).toBe(lake);
    expect(() => withLinks(load('sterling'), [{ ends: [{ map: 'sterling', end: 'x', road: { id: 'x', from: 'nowhere', via: [], at: [0, 0], style: 'causeway', width: 18, speed: 17 } }, { map: 'city', end: 'y' }] }])).toThrow(/nowhere/);
  });
});

describe('the stretch between', () => {
  it('fog thickens on the way out and is the same at the same distance on both sides', () => {
    expect(fogAt(FOG_FROM)).toBe(0);
    let last = 0;
    for (let d = FOG_FROM; d > -120; d -= 5) {
      expect(fogAt(d)).toBeGreaterThanOrEqual(last);
      last = fogAt(d);
    }
    expect(fogAt(HAND_OVER_FROM)).toBe(1);
    expect(fogAt(COME_IN_AT)).toBe(1);
  });

  it('goes back a step that looks the same when the far side is not ready', () => {
    expect(stepBack(STEP_BACK_AT + 1)).toBe(0);
    expect(stepBack(STEP_BACK_AT - 1)).toBe(STEP);
    // The buoys alternate sides every 48 m.
    expect(STEP % 96).toBe(0);
    expect(STEP_BACK_AT + STEP).toBeLessThan(HAND_OVER_FROM);
  });

  it('leaves who was put elsewhere before the step back was taken', () => {
    const from = { x: -865, z: 207 };
    // The fastest car there is, and a slow frame.
    expect(stillOut(from, { x: from.x - 90 * 0.25, z: from.z })).toBe(true);
    expect(stillOut(from, { x: -488, z: 45 })).toBe(false);
  });

  it('gets the next place ready for someone going there, not for someone passing by', () => {
    const bridge = roads.get('city')!.find((r) => r.to === 'lowkey')!;
    const mouth = { x: bridge.xs.at(-1)!, z: bridge.zs.at(-1)! };
    const coming = (x: number, z: number, vx: number, vz: number) => wayOut(bridge, x, z, vx, vz).coming;
    // On it: out along it, or standing near its far end; not in the lane home.
    const p = pointIn(bridge, 150, 0), o = { x: -Math.sin(p.heading), z: -Math.cos(p.heading) };
    expect(coming(p.x, p.z, o.x * 20, o.z * 20)).toBe(true);
    expect(coming(p.x, p.z, 0, 0)).toBe(true);
    expect(coming(p.x, p.z, -o.x * 20, -o.z * 20)).toBe(false);
    expect(wayOut(bridge, p.x, p.z, 0, 0).left).toBeCloseTo(150, 0);
    // Down the street that leads onto it; not from too far, not the other way.
    expect(coming(mouth.x - 200, mouth.z, 20, 0)).toBe(true);
    expect(coming(mouth.x - 200, mouth.z, -20, 0)).toBe(false);
    expect(coming(mouth.x - 200, mouth.z, 0, 0)).toBe(false);
    expect(coming(mouth.x - 400, mouth.z, 20, 0)).toBe(false);
    // A street over, and along the front past its mouth.
    expect(coming(mouth.x - 200, mouth.z + 64, 20, 0)).toBe(false);
    for (let z = -400; z <= 500; z += 10) for (const v of [-20, 20]) expect(coming(mouth.x - 3, z, 0, v)).toBe(false);
  });

  /** The crossing of `map`, a car to drive about in, and what it asks of the place ahead. */
  function town(map: string, speed = 22, frames = (_step: number) => 1) {
    const me = { driving: true, x: 0, z: 0, heading: 0, speed };
    const t = { busy: false, begun: null as string | null, need: '', aside: 0, log: [] as string[] };
    /** `street` or `road` where the place was begun or changed. */
    const say = (what: string) => void (t.log.at(-1) !== what && t.log.push(what));
    const c = new Crossing({
      world: map, roads: roads.get(map)!, stores: { session: { getItem: () => null, setItem: () => {}, removeItem: () => {} }, local: null },
      mist: { set: () => {}, setNight: () => {}, card: () => {}, open: () => {}, patch: () => {}, colour: [1, 2, 3] } as unknown as CrossingMist,
      name: (w) => w, player: (q: CrossingPlayer) => Object.assign(q, me),
      carry: () => ({ car: null, health: 1, armour: 0, stars: 0, nitro: 0, hour: 1, weather: 'clear' }),
      night: () => 0, playing: () => true, busy: () => t.busy, place: () => {}, takeCar: () => {}, restore: () => {}, notice: () => {}, leave: () => {},
      road: {
        begun: () => t.begun,
        prepare: (to, need) => {
          if (to !== t.begun) say(`${to} from the ${need === 'street' ? 'street' : 'road'}`);
          t.begun = to;
          t.need = need;
        },
        rest: () => {
          if (t.need) t.aside++;
          t.need = '';
        },
        forget: () => {
          t.begun = null;
          t.need = '';
        },
        state: () => 'preparing', go: () => false,
      },
    });
    /** Along these points, in the right lane and not quite straight. */
    const drive = (pts: [number, number][]) => {
      let k = 0;
      for (let i = 0; i + 1 < pts.length; i++) {
        const [ax, az] = pts[i], [bx, bz] = pts[i + 1], len = Math.hypot(bx - ax, bz - az), n = Math.ceil(len / (speed / 30));
        if (len < 0.01) continue;
        const ox = (bx - ax) / len, oz = (bz - az) / len;
        for (let j = 0; j < n; j++) {
          const f = j / n, side = 3.2 + 0.25 * Math.sin(k++ / 20);
          Object.assign(me, { x: ax + (bx - ax) * f - oz * side, z: az + (bz - az) * f + ox * side, heading: Math.atan2(ox, oz) });
          // (The car goes on in steps of their own; more frames than one may show the same one.)
          for (let left = frames(k), all = left; left > 0; left--) c.update(1 / 30 / all);
        }
      }
    };
    /** By the map's own roads, over these nodes. */
    const graph = graphFromMap(maps.get(map)!);
    const over = (...nodes: number[]) => {
      for (let i = 0; i + 1 < nodes.length; i++) {
        const e = graph.edges.find((q) => (q.a === nodes[i] && q.b === nodes[i + 1]) || (q.b === nodes[i] && q.a === nodes[i + 1]))!;
        const pts = Array.from(e.xs, (x, k): [number, number] => [x, e.zs[k]]);
        drive(e.a === nodes[i] ? pts : pts.reverse());
      }
    };
    return { t, me, c, drive, over, graph };
  }

  it('nobody who drives along the City’s seafront sets another town going, and nothing got ready is thrown away there', () => {
    const { t, drive } = town('city');
    // Both ways round the corner between the two bridges.
    drive([[512, -300], [512, 512], [-100, 512]]);
    drive([[-100, 512], [512, 512], [512, -300]]);
    expect(t.log).toEqual([]);
    // Up to the bridge and over the first of it: the place at its other end.
    drive([[100, 64], [512, 64]]);
    expect(t.log).toEqual(['lowkey from the street']);
    expect(t.need).toBe('street');
    // With a job on, the bridge turns them back anyway.
    t.log.length = 0;
    t.begun = null;
    t.busy = true;
    drive([[100, 64], [512, 64]]);
    expect(t.log).toEqual([]);
  });

  it('frames in which the car has not moved, as on a fast screen, do not hide where they are going', () => {
    for (const frames of [() => 2, () => 4, (k: number) => (k % 9 ? 1 : 2)]) {
      const { t, me, c, drive } = town('city', 22, frames);
      drive([[100, 64], [512, 64]]);
      expect([t.log, t.need, t.aside]).toEqual([['lowkey from the street'], 'street', 0]);
      // Standing still there, they are going nowhere: it is put aside.
      for (let i = 0; i < 60; i++) c.update(1 / 60);
      expect([t.need, t.aside, me.x > 500]).toEqual(['', 1, true]);
    }
  });

  it('frames that come unevenly, and show the car a hair on or a step back, do not hide it either', () => {
    const { t, me, c } = town('city');
    // (Measured on a slow machine: now 2 mm in a frame, now one step back, now two on, a few times a second.)
    const step = 22 / 60, odd = [0, 0, 0, 0, 0, 0, 0, -0.995, 0, 0, 0, 0, 0, -2, 0, 0, 0, 1];
    let begunAt = Infinity;
    for (let i = 0; 100 + i * step < 500; i++) {
      Object.assign(me, { x: 100 + (i + odd[i % odd.length]) * step, z: 67.2, heading: Math.PI / 2 });
      c.update(1 / 60);
      if (t.begun && begunAt === Infinity) begunAt = me.x;
    }
    expect([t.log, t.need, t.aside]).toEqual([['lowkey from the street'], 'street', 0]);
    expect(roads.get('city')!.find((r) => r.to === 'lowkey')!.xs.at(-1)! - begunAt).toBeGreaterThan(280);
  });

  it('who turns off before the bridge has the place put aside at once, all along the front, and gone on with when they come back', () => {
    const { t, drive } = town('city');
    drive([[100, 64], [512, 64]]);
    expect(t.need).toBe('street');
    // Round the corner, along the front past the other bridge: never asked for again, and not thrown away.
    drive([[512, 64], [512, 76]]);
    expect([t.need, t.aside, t.begun]).toEqual(['', 1, 'lowkey']);
    drive([[512, 76], [512, 512], [300, 512]]);
    // (Once put aside and never again: it was not asked for in between.)
    expect([t.need, t.aside, t.begun, t.log]).toEqual(['', 1, 'lowkey', ['lowkey from the street']]);
    // Back up the street: the same place goes on, from the first moment.
    drive([[300, 64], [330, 64]]);
    expect(t.need).toBe('street');
    expect(t.log).toEqual(['lowkey from the street']);
  });

  it('Port Sterling: up and down its main street, which lies in line with a bridge, and every way through the town: one place is begun at most, and kept until they are on the other’s road', () => {
    const { t, drive } = town('sterling');
    const up: [number, number][] = [[-200, -95], [280, -95]], down: [number, number][] = [[280, -95], [-200, -95]];
    drive(up);
    expect(t.log).toEqual(['palmera from the street']);
    // Back, up the street that leads to the other bridge as far as its mouth, and round again.
    for (let i = 0; i < 3; i++) {
      drive(down);
      drive([[0, -95], [0, -200]]);
      drive([[0, -200], [0, -95]]);
      drive(up);
    }
    expect([t.log, t.begun]).toEqual([['palmera from the street'], 'palmera']);
    // Over that bridge for good: the City after all.
    drive([[0, -95], [0, -205]]);
    expect(t.begun).toBe('palmera');
    // (Begun at the end of the crossroads, not further out: every metre later is time in the fog.)
    drive([[0, -205], [0, -225]]);
    expect([t.log, t.begun]).toEqual([['palmera from the street', 'city from the road'], 'city']);
    drive([[0, -225], [0, -290], [-18, -390]]);
    expect([t.log, t.begun]).toEqual([['palmera from the street', 'city from the road'], 'city']);
  });

  it('Low Key: along the boulevard to either bridge in the west one place is begun, and never changed for the other in the street', () => {
    // (Its nodes: 1 and 0 on the boulevard, 8 and 26 the mouths of the roads to the City and to Palmera, 53 m apart.)
    const city = town('lowkey', 25);
    city.drive([[-24, -13]]);
    city.over(2, 1, 0, 8, 10);
    expect(city.t.log).toEqual(['city from the street']);
    // To Palmera by the same boulevard: whatever is begun in the street stays till they are on the other road.
    for (const way of [[2, 1, 0, 8, 26, 28], [2, 1, 0, 12, 26, 28], [13, 12, 26, 28]]) {
      const palmera = town('lowkey', 25);
      palmera.over(...way);
      expect(palmera.t.begun).toBe('palmera');
      expect(palmera.t.log.length, String(palmera.t.log)).toBeLessThanOrEqual(2);
      if (palmera.t.log.length === 2) expect(palmera.t.log[1]).toBe('palmera from the road');
    }
  });

  it('Low Key: what is begun stays while its road is still ahead in the street, and goes once it lies behind or they are on the other', () => {
    const out = roads.get('lowkey')!;
    const to = (x: number, z: number, vx: number, vz: number, begun: string | null) => roadAhead(out, x, z, vx * 20, vz * 20, begun, null).road?.to;
    // On the boulevard, 90 m before both mouths: straight on is the City.
    for (const x of [-300, -340, -380]) {
      const z = 22 - (x + 390) * 0.257;
      expect(to(x, z, -0.968, 0.25, null)).toBe('city');
      expect(to(x, z, -0.968, 0.25, 'palmera')).toBe('palmera');
      expect(to(x, z, -0.968, 0.25, 'northridge')).toBe('city');
    }
    const bridge = out.find((r) => r.to === 'city')!, p = pointIn(bridge, 260, 0);
    expect(to(p.x, p.z, -Math.sin(p.heading), -Math.cos(p.heading), 'palmera')).toBe('city');
    // Home again on the boulevard: neither.
    expect(to(-340, 9, 0.968, -0.25, 'palmera')).toBeUndefined();
  });

  it('on every map, by the shortest way from anywhere to a way out, no place is changed for another in the street', () => {
    for (const [map, out] of roads) {
      const { t, over, graph } = town(map, 25);
      for (const r of out) {
        // Every way in to the road's mouth from about a kilometre off (a tree of shortest ways, by its leaves).
        const far = new Map([[r.node, 0]]), next = new Map<number, number>(), open = [r.node];
        while (open.length) {
          open.sort((a, b) => far.get(a)! - far.get(b)!);
          const n = open.shift()!;
          for (const e of graph.nodes[n].edges) {
            const q = graph.edges[e], o = q.a === n ? q.b : q.a, d = far.get(n)! + q.length;
            if (d >= (far.get(o) ?? 1500)) continue;
            far.set(o, d);
            next.set(o, n);
            open.push(o);
          }
        }
        const inner = new Set(next.values());
        const starts = [...far.keys()].filter((n) => !inner.has(n) && !graph.nodes[n].linked);
        // (The City has hundreds: some of them.)
        for (const start of starts.filter((_, i) => i % Math.ceil(starts.length / 12) === 0)) {
          t.log.length = 0;
          t.begun = null;
          const way = [start];
          while (way.at(-1) !== r.node) way.push(next.get(way.at(-1)!)!);
          over(...way);
          expect(t.begun, `${map} to ${r.to} from ${start}`).toBe(r.to);
          expect(t.log.slice(1).filter((l) => l.endsWith('street')), `${map} to ${r.to} from ${start}: ${t.log}`).toEqual([]);
        }
      }
    }
  }, 60_000);

  it('where a road out stands alone it is got ready from further off: Northridge’s and Northpass’s', () => {
    const at = (map: string, to: string, from: number) => {
      const out = roads.get(map)!, r = out.find((q) => q.to === to)!, n = r.xs.length - 1;
      const len = Math.hypot(r.xs[n - 1] - r.xs[n], r.zs[n - 1] - r.zs[n]), ox = (r.xs[n - 1] - r.xs[n]) / len, oz = (r.zs[n - 1] - r.zs[n]) / len;
      return roadAhead(out, r.xs[n] - ox * from + 40 * oz, r.zs[n] - oz * from - 40 * ox, ox * 20, oz * 20, null, null).road?.to;
    };
    expect(at('northridge', 'lowkey', 450)).toBe('lowkey');
    expect(at('northridge', 'northpass', 450)).toBe('northpass');
    expect(at('northpass', 'northridge', 450)).toBe('northridge');
    // Just before such a mouth there is hardly anything left to turn off to: from there on also its shaders.
    const before = (map: string, to: string) => {
      const out = roads.get(map)!, r = out.find((q) => q.to === to)!, n = r.xs.length - 1, len = Math.hypot(r.xs[n - 1] - r.xs[n], r.zs[n - 1] - r.zs[n]);
      const ox = (r.xs[n - 1] - r.xs[n]) / len, oz = (r.zs[n - 1] - r.zs[n]) / len;
      return roadAhead(out, r.xs[n] - ox * 180, r.zs[n] - oz * 180, ox * 20, oz * 20, null, null).sure;
    };
    expect(before('northridge', 'lowkey')).toBe(true);
    expect(before('city', 'lowkey')).toBe(false);
    // Not where another way out is near.
    expect(at('city', 'lowkey', 450)).toBeUndefined();
    expect(at('city', 'lowkey', 250)).toBeUndefined();
  });
});

describe('midnight on the way', () => {
  it('counts each midnight once, whoever looks first', () => {
    const m = new Midnight(22.6);
    expect(m.passed(23.98)).toBe(false);
    // The clock moved on, and the place is left before its next step: that look counts the day, the step no second one.
    expect(m.passed(0.01)).toBe(true);
    expect(m.passed(0.01)).toBe(false);
    expect(m.passed(0.05)).toBe(false);
  });
  it('is not a clock set by hand or on arrival', () => {
    const m = new Midnight(23.9);
    m.set(0.2);
    expect(m.passed(0.21)).toBe(false);
    m.set(23.5);
    expect(m.passed(6)).toBe(false);
  });
  it('is counted before the save is handed over', () => {
    const game = readFileSync(resolve(__dirname, '../examples/curbside-city/game.ts'), 'utf8');
    const store = game.slice(game.indexOf('  function store(): void {'), game.indexOf('  function carryTo('));
    expect(store.indexOf('countDay()')).toBeGreaterThan(0);
    expect(store.indexOf('countDay()')).toBeLessThan(store.indexOf('flushStorySave()'));
  });
});

describe('what goes over', () => {
  it('carries numbers and switches, never the next map\'s own objects', () => {
    const car = { x: 1, vx: 12, airborne: false, body: { radius: 1 }, archetype: 'taxi', spin: NaN };
    const kept = plain(car, ['x']);
    expect(kept).toEqual({ vx: 12, airborne: false });
    const other = { x: 9, vx: 0, airborne: true, body: { radius: 2 }, archetype: 'van', spin: 0 };
    restorePlain(other, { ...kept, unknown: 3, archetype: 4 });
    expect(other).toEqual({ x: 9, vx: 12, airborne: false, body: { radius: 2 }, archetype: 'van', spin: 0 });
  });

  it('takes the nearest cars on the same stretch', () => {
    const cars = [{ x: 400, z: 0, n: 'far' }, { x: 60, z: 0, n: 'b' }, { x: 10, z: 0, n: 'a' }];
    expect(moved(cars, 0, 0, 1000, -5)).toEqual([{ x: 1010, z: -5, n: 'a' }, { x: 1060, z: -5, n: 'b' }]);
    expect(moved(cars, 0, 0, 0, 0, 1)).toHaveLength(1);
  });

  it('a full road goes on around the player: every car with them, and none where they come out', () => {
    const map = maps.get('northridge')!;
    const graph = RoadGraph.fromNetwork(map.roads.nodes as never, map.roads.edges as never);
    const traffic = new TrafficSystem(new THREE.Scene(), graph, 90, () => 0, { seed: 3, profile: CURBSIDE_COUNTRY_TRAFFIC });
    const road = roads.get('northridge')!.find((r) => r.to === 'northpass')!;
    const cars = traffic.agents.filter((a) => !a.away && !a.parked && !a.emergency && !a.isPolice).slice(0, 24);
    // Nose to tail both ways, with a gap for the player in the way out.
    const on = cars.filter((a, i) => {
      const out = i % 2 === 0, d = -112 + (Math.floor(i / 2) + 1) * 12, p = pointIn(road, d, out ? 2.6 : -2.6);
      return traffic.shift(a, p.x, p.z, p.heading + (out ? Math.PI : 0), 18);
    });
    expect(on.length).toBeGreaterThan(16);
    const me = pointIn(road, -112, 2.6), to = pointIn(road, -112 + STEP, 2.6), was = new Map(on.map((a) => [a, { x: a.x, z: a.z }]));
    moveTraffic(traffic, me.x, me.z, to.x - me.x, to.z - me.z);
    for (const a of traffic.agents) if (!a.away && !a.parked) expect(Math.hypot(a.x - to.x, a.z - to.z), `car ${a.id}`).toBeGreaterThan(9);
    const with_ = on.filter((a) => Math.hypot(a.x - was.get(a)!.x - (to.x - me.x), a.z - was.get(a)!.z - (to.z - me.z)) < 2);
    expect(with_.length).toBeGreaterThan(on.length * 0.8);
    clearRoom(traffic, to.x, to.z);
    for (const a of traffic.agents) if (!a.away && !a.parked) expect(Math.hypot(a.x - to.x, a.z - to.z)).toBeGreaterThan(30);
  });

  it('two places at once only where there is memory for them', () => {
    const MB = 1048576;
    expect(roomFor(150 * MB, 2, true)).toBe(false);
    expect(roomFor(150 * MB, 8, true)).toBe(true);
    expect(roomFor(150 * MB, null, true)).toBe(true);
    expect(roomFor(300 * MB, null, true)).toBe(false);
    expect(roomFor(700 * MB, 8, false)).toBe(true);
    expect(mostForTwo(4, true)).toBeLessThan(mostForTwo(4, false));
    // The device counts, not the picture: an iPhone on High once had a computer's room, and iOS closed the game.
    const on = (tier: string, mb: number, isPhone: boolean, isIPad = false) => roomForTwo({ tier, renderer: { info: { memory: { total: mb * MB } } } } as never, { isPhone, isIPad });
    const says = (gb: number | undefined) => vi.stubGlobal('navigator', { deviceMemory: gb });
    says(8);
    expect([on('phone', 150, true), on('high', 150, true), on('high', 400, true), on('ultra', 400, true)]).toEqual([true, true, false, false]);
    // An iPhone doesn't say: one town at a time, however small. It closed the page twice on the second crossing.
    says(undefined);
    expect([on('phone', 150, true), on('phone', 20, true), on('high', 150, true)]).toEqual([false, false, false]);
    // (A computer that doesn't say, on its lowest picture, has room.)
    expect(on('low', 150, false)).toBe(true);
    expect([on('medium', 400, false, true), on('medium', 700, false, true), on('high', 700, false)]).toEqual([true, false, true]);
    vi.unstubAllGlobals();
  });
});

describe('the view, when the road goes on elsewhere', () => {
  // The two views are of one camera, as in the game; only the one in use is updated.
  const drive = (view: 'chase' | 'overhead') => {
    const camera = new THREE.PerspectiveCamera(58, 16 / 9, 0.1, 900);
    const overhead = new CurbsideCameraRig(camera), chase = new GameCameraRig(camera);
    overhead.snapTo(0, 0);
    chase.yaw = Math.PI;
    const car = new THREE.Vector3();
    const frame = () => {
      car.z += 40 / 60;
      if (view === 'chase') chase.update(1 / 60, { position: car, yaw: 0, speed: 40 }, 0, 0, 0);
      else overhead.update(1 / 60, car.x, car.z, 0, 40);
      return camera.position.clone().sub(car);
    };
    for (let i = 0; i < 600; i++) frame();
    const before = frame();
    car.x -= 30;
    car.z -= 96;
    overhead.carryOn(overhead.carry(), -30, -96);
    chase.carryOn(chase, -30, -96);
    return { before, after: frame() };
  };

  it.each(['chase', 'overhead'] as const)('%s: the camera is where it was from the car, in the very next frame', (view) => {
    const { before, after } = drive(view);
    expect(before.length()).toBeGreaterThan(5);
    expect(after.distanceTo(before)).toBeLessThan(0.2);
  });
});

describe('driving out of town and into the next', () => {
  /** The player on the City's bridge at `d` m from its cut, going out at 20 m/s; a next place in `state`. */
  function drive(state: ReturnType<RoadAhead['state']>, over: Partial<CrossingDeps> = {}) {
    const road = roads.get('city')!.find((r) => r.to === 'lowkey')!;
    const me = { driving: true, x: 0, z: 0, heading: 0, speed: 20 };
    const log = { prepared: [] as string[], needs: [] as string[], forgot: 0, went: [] as Gate[], left: [] as string[], cards: 0, levels: [] as number[], moved: [] as [number, number][], back: 0, open: [] as boolean[] };
    const at = (d: number, out = true) => {
      Object.assign(me, pointIn(road, d, 0));
      if (out) me.heading += Math.PI;
    };
    const ahead = { state, accept: true };
    const deps: CrossingDeps = {
      world: 'city', roads: roads.get('city')!, stores: { session: { getItem: () => null, setItem: () => {}, removeItem: () => {} }, local: null },
      mist: { set: (l: number) => void log.levels.push(l), setNight: () => {}, card: (t: string | null) => void (t !== null && log.cards++), open: (on: boolean) => void log.open.push(on), patch: () => {}, colour: [1, 2, 3] } as unknown as CrossingMist,
      name: (w) => w, player: (o: CrossingPlayer) => Object.assign(o, me),
      carry: () => ({ car: null, health: 1, armour: 0, stars: 3, nitro: 0, hour: 1, weather: 'clear' }),
      night: () => 0, playing: () => true, busy: () => false, place: (x, z, heading) => (log.back++, void Object.assign(me, { x, z, heading })), takeCar: () => {}, restore: () => {}, notice: () => {},
      leave: (to) => void log.left.push(to),
      move: (dx, dz) => {
        log.moved.push([dx, dz]);
        me.x += dx;
        me.z += dz;
      },
      road: {
        begun: () => log.prepared.at(-1) ?? null, prepare: (to, need) => (log.needs.push(need), void log.prepared.push(to)), rest: () => {}, forget: () => void log.forgot++, state: () => ahead.state,
        go: (_to, gate) => (ahead.accept ? (log.went.push(gate), true) : false),
      },
      ...over,
    };
    const c = new Crossing(deps);
    const to = (from: number, until: number, out = true) => {
      const step = (out ? -1 : 1) * (20 / 30);
      for (let d = from; out ? d >= until : d <= until; d += step) {
        at(d, out);
        c.update(1 / 30);
      }
    };
    return { c, log, to, at, me, road, ahead };
  }

  it('gets the next place ready on the way, and goes over out on the stretch: no card, no stop, all the stars', () => {
    const t = drive('ready');
    t.to(260, 5);
    expect(t.log.prepared[0]).toBe('lowkey');
    expect(t.log.went).toHaveLength(0);
    t.to(5, HAND_OVER_FROM - 1);
    expect(t.log.went.length).toBeGreaterThan(0);
    const g = t.log.went[0];
    const p = pointIn(t.road, HAND_OVER_FROM, 0);
    expect(Math.hypot(g.x - p.x, g.z - p.z)).toBeLessThan(1);
    expect(g.dx * Math.sin(p.heading) + g.dz * Math.cos(p.heading)).toBeCloseTo(-1, 5);
    expect(t.log.cards).toBe(0);
    expect(t.log.left).toHaveLength(0);
    expect(t.log.open.at(-1)).toBe(true);
    expect(t.c.air?.level).toBe(1);
  });

  it('a place not ready yet: the road goes on, then the old way when that takes too long', () => {
    const t = drive('preparing');
    t.at(-20);
    let steps = 0;
    const o = { x: Math.sin(t.me.heading), z: Math.cos(t.me.heading) };
    for (; steps < 6000 && t.log.cards === 0; steps++) {
      t.me.x += (o.x * 20) / 30;
      t.me.z += (o.z * 20) / 30;
      t.c.update(1 / 30);
    }
    expect(steps / 30).toBeGreaterThan(LONGEST_ROAD - 5);
    expect(steps / 30).toBeLessThan(LONGEST_ROAD + 5);
    // Needed soon, and once they have waited a while, now: never the other way round.
    expect(t.log.needs[0]).toBe('soon');
    expect(t.log.needs.lastIndexOf('soon')).toBeLessThan(t.log.needs.indexOf('now'));
    expect(t.log.moved.length).toBeGreaterThan(5);
    for (const [dx, dz] of t.log.moved) expect(Math.hypot(dx, dz)).toBeCloseTo(STEP, 3);
    expect(t.log.went).toHaveLength(0);
  });

  it('no room for two places, or a job on: as before', () => {
    const closed = drive('closed');
    closed.to(150, 20);
    expect(closed.log.cards).toBe(1);
    expect(closed.log.open.at(-1)).toBe(false);
    const busy = drive('ready', { busy: () => true });
    busy.to(150, 29);
    expect(busy.log.went).toHaveLength(0);
    expect(busy.log.cards).toBe(0);
    for (let i = 0; i < 90; i++) busy.c.update(1 / 30);
    expect(busy.log.back).toBe(1);
  });

  it('coming in: the fog thins, nothing sends them back, until they turn round on the road themselves', () => {
    const t = drive('ready');
    t.at(COME_IN_AT, false);
    t.c.goOn('lowkey');
    expect(t.log.levels.at(-1)).toBe(1);
    t.to(COME_IN_AT, 150, false);
    expect(t.log.went).toHaveLength(0);
    expect(t.log.cards).toBe(0);
    expect(t.log.levels.at(-1)).toBe(0);
    expect(t.log.prepared).toHaveLength(0);
    // Back the way they came, at once.
    t.at(COME_IN_AT, false);
    t.c.goOn('lowkey');
    t.to(-58, -57, false);
    t.to(-57, -70);
    expect(t.log.prepared).toContain('lowkey');
    expect(t.log.went.length).toBeGreaterThan(0);
  });

  it('stopping behind the bridge does not build the town they have just left; driving back to it does', () => {
    for (const [world, list] of roads) for (const road of list) {
      const me = { driving: true, x: 0, z: 0, heading: 0, speed: 0 }, begun: string[] = [];
      const c = new Crossing({
        world: world as never, roads: list, stores: { session: { getItem: () => null, setItem: () => {}, removeItem: () => {} }, local: null },
        mist: { set: () => {}, setNight: () => {}, card: () => {}, open: () => {}, patch: () => {}, colour: [1, 2, 3] } as unknown as CrossingMist,
        name: (w: string) => w, player: (o: object) => Object.assign(o, me), carry: () => ({}), night: () => 0, playing: () => true, busy: () => false,
        place: () => {}, takeCar: () => {}, restore: () => {}, leave: () => {}, notice: () => {},
        road: { begun: () => null, prepare: (to: string) => void begun.push(to), rest: () => {}, forget: () => {}, state: () => 'preparing', go: () => true },
      } as never);
      const at = (d: number, out = false): void => {
        const p = pointIn(road, d, 0);
        Object.assign(me, { x: p.x, z: p.z, heading: p.heading + (out ? Math.PI : 0) });
      };
      // Where the town had its player before play came over to it: the jump from there is no driving back.
      const inward = pointIn(road, COME_IN_AT, 0), way = [Math.sin(inward.heading), Math.cos(inward.heading)];
      Object.assign(me, { x: inward.x + way[0] * 900, z: inward.z + way[1] * 900 });
      for (let i = 0; i < 20; i++) c.update(1 / 30);
      begun.length = 0;
      at(COME_IN_AT);
      c.goOn(road.to);
      const end = Math.min(240, road.ds[road.ds.length - 1] - 30);
      for (let d = COME_IN_AT; d < end; d += 1) {
        at(d);
        c.update(1 / 30);
        if (Math.round(d) % 40 === 0) for (let i = 0; i < 60; i++) c.update(1 / 30);
        // Spun round by the rail, sliding on; and across the road.
        if (Math.round(d) % 50 === 0) for (let i = 0; i < 20; i++) {
          at(d += 0.5, true);
          c.update(1 / 30);
        }
        if (Math.round(d) % 70 === 0) for (const side of [1, 2, 3, 4, 3, 2, 1, 0, -1, -2, -3, -4, -3, -2, -1, 0]) {
          const p = pointIn(road, d, side * 1.5);
          Object.assign(me, { x: p.x, z: p.z, heading: p.heading + Math.PI / 2 });
          c.update(1 / 30);
        }
      }
      expect(begun.filter((to) => to === road.to), `${world} from ${road.to}`).toEqual([]);
      for (let d = end; d > 60; d -= 1) {
        at(d, true);
        c.update(1 / 30);
      }
      expect(begun, `${world} back to ${road.to}`).toContain(road.to);
      // Put on it with the nose out and left standing there, nobody drives anywhere; creeping back out they do.
      for (const speed of [0, 2]) {
        begun.length = 0;
        at(COME_IN_AT);
        c.goOn(road.to);
        for (let i = 0; i < 20; i++) c.update(1 / 30);
        for (let i = 0; i < 30 * 20; i++) {
          at(end - (i / 30) * speed, true);
          c.update(1 / 30);
        }
        if (speed) expect(begun, `${world} creeping back to ${road.to}`).toContain(road.to);
        else expect(begun.filter((to) => to === road.to), `${world} standing before ${road.to}`).toEqual([]);
      }
    }
  });

  it('lets the next place go when they are far from every way out', () => {
    const t = drive('preparing');
    t.me.x = -500;
    t.me.z = -400;
    t.c.update(1 / 30);
    t.c.update(1 / 30);
    expect(t.log.forgot).toBeGreaterThan(0);
  });

  it('keeps preparing palmera on lowkey’s bridge even with the city link cut nearby', () => {
    const lkRoads = roads.get('lowkey')!;
    const palmera = lkRoads.find((r) => r.to === 'palmera')!;
    const me = { driving: true, x: 0, z: 0, heading: 0, speed: 42 };
    const prepared: string[] = [];
    const c = new Crossing({
      world: 'lowkey', roads: lkRoads, stores: { session: { getItem: () => null, setItem: () => {}, removeItem: () => {} }, local: null },
      mist: { set: () => {}, setNight: () => {}, card: () => {}, open: () => {}, patch: () => {}, colour: [1, 2, 3] } as unknown as CrossingMist,
      name: (w) => w, player: (o: CrossingPlayer) => Object.assign(o, me),
      carry: () => ({ car: null, health: 1, armour: 0, stars: 0, nitro: 0, hour: 1, weather: 'clear' }),
      night: () => 0, playing: () => true, busy: () => false, place: () => {}, takeCar: () => {}, restore: () => {}, notice: () => {},
      leave: () => {},
      road: { begun: () => prepared.at(-1) ?? null, prepare: (to) => void prepared.push(to), rest: () => {}, forget: () => {}, state: () => 'preparing', go: () => false },
    });
    for (let d = 20; d >= -100; d -= 2) {
      Object.assign(me, pointIn(palmera, d, 0));
      me.heading += Math.PI;
      c.update(1 / 30);
    }
    expect(prepared.length).toBeGreaterThan(0);
    expect(new Set(prepared)).toEqual(new Set(['palmera']));
  });
});
