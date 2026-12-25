import { existsSync, readFileSync, statSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import type { Mesh } from 'three/webgpu';
import type { CityMapFile } from '../src/world/cityMap';
import { WorldLift } from '../src/kits/urban/index';
import { createVehicleState } from '../src/kits/vehicles/index';
import { planFoliage } from '../examples/curbside-city/foliage/plan';
import { bakeMapField } from '../examples/curbside-city/island/islandGround';
import { graphFromMap } from '../examples/curbside-city/island/islandMap';
import { ROAD_GRADE, alongSpan, bakeTerrain, cliffWalls, hillPull, roughHeight } from '../examples/curbside-city/island/terrain';
import { FALLS, hillOver, parkScenes, parkSolids, straight } from '../examples/curbside-city/parkLayout';
import { cliff, hillMesh } from '../examples/curbside-city/park';
import { placesOf } from '../examples/curbside-city/placeLife';
import { PLACES } from '../examples/curbside-city/places';
import { VEHICLE_SPECS } from '../examples/curbside-city/vehicles';
import { mapExtent, parseMapFile } from '../examples/curbside-city/workshop/mapFile';

const base = 'examples/public/assets/curbside/';
const text = readFileSync(`${base}maps/northpass.json`, 'utf8'), map = JSON.parse(text) as CityMapFile;
const graph = graphFromMap(map), land = bakeTerrain(map, graph)!, lift = new WorldLift(land);
const scenes = parkScenes(map, graph), solids = parkSolids(scenes), hill = hillOver(map, land)!;
const pieces = scenes.flatMap((s) => s.pieces);
const span = (id: string) => map.terrain!.spans!.find((s) => s.id === id)!;
const inside = (poly: [number, number][], x: number, z: number) => poly.reduce((c, [ax, az], i) => { const [bx, bz] = poly[(i + 1) % poly.length]; return (az > z) !== (bz > z) && x < ((bx - ax) * (z - az)) / (bz - az) + ax ? !c : c; }, false);
/** Points along every road, with its own height there. */
const eachRoad = (f: (x: number, z: number, y: number, edge: number, i: number) => void) => graph.edges.forEach((E, e) => { for (let i = 0; i < E.xs.length; i++) f(E.xs[i], E.zs[i], land.roads[e][i], e, i); });

describe('Northpass', () => {
  it('reads as a map file with nothing to report, terrain and all', () => {
    const { map: read, problems } = parseMapFile(text);
    expect(problems).toEqual([]);
    expect(read!.terrain).toEqual(map.terrain);
    const e = mapExtent(read!);
    expect(e.maxX - e.minX).toBeGreaterThan(1900);
    for (const [bad, why] of [[{ heights: [1] }, 'heights'], [{ cell: 2 }, 'cell'], [{ spans: [{ id: 'x' }] }, 'span'], [{ yards: [{ x: 1 }] }, 'yard']] as const) {
      expect(parseMapFile(JSON.stringify({ ...map, terrain: { ...map.terrain, ...bad } })).problems.join()).toContain(why);
    }
  });

  it('has relief to speak of: a deep gorge, a high lookout, peaks over all', () => {
    const [lake, tower] = [lift.height(-400, 80), lift.height(752, 14)];
    expect(tower - lake).toBeGreaterThan(120);
    expect(land.heights.reduce((a, b) => Math.max(a, b))).toBeGreaterThan(400);
    const arch = span('arch-bridge'), x = (arch.from[0] + arch.to[0]) / 2, z = (arch.from[1] + arch.to[1]) / 2;
    expect(lift.height(x, z) - lift.ground(x, z)).toBeGreaterThan(25);
    expect(FALLS.top - FALLS.foot).toBeGreaterThan(45);
  });

  it('keeps its roads no steeper than a truck climbs, level across, and at one height where they meet', () => {
    graph.edges.forEach((E, e) => {
      for (let i = 1; i < E.xs.length; i++) expect(Math.abs(land.roads[e][i] - land.roads[e][i - 1]) / Math.max(0.01, E.cum[i] - E.cum[i - 1]), `road ${e}`).toBeLessThan(ROAD_GRADE + 0.004);
    });
    eachRoad((x, z, y, e, i) => {
      const E = graph.edges[e];
      if (i === 0 || i === E.xs.length - 1) return;
      expect(Math.abs(lift.height(x, z) - y), `${x}, ${z}`).toBeLessThan(0.75);
      const l = Math.hypot(E.xs[i + 1] - E.xs[i - 1], E.zs[i + 1] - E.zs[i - 1]), nx = (E.zs[i + 1] - E.zs[i - 1]) / l, nz = -(E.xs[i + 1] - E.xs[i - 1]) / l, half = E.width / 2 - 0.5;
      expect(Math.abs(lift.height(x + nx * half, z + nz * half) - lift.height(x - nx * half, z - nz * half)) / E.width, `${x}, ${z}`).toBeLessThan(0.14);
    });
  });

  it('floats the lake level, with its road and lodge above it', () => {
    for (const [x, z] of [[-400, 80], [-300, 100], [-600, 100], [-250, 0]]) expect(lift.ground(x, z)).toBeCloseTo(20, 1);
    eachRoad((x, z) => { if (Math.hypot(x + 400, z - 80) < 420) { const wet = map.surfaces.some((s) => s.id === 'lake' && inside(s.poly as [number, number][], x, z)); expect(wet, `${x}, ${z}`).toBe(false); if (Math.hypot(x + 400, z - 80) < 330) expect(lift.height(x, z)).toBeGreaterThan(20.3); } });
    expect(lift.height(-326, 300)).toBeGreaterThan(20.6);
  });

  it('never puts a cliff’s wall on a road, or shuts one in', () => {
    const walls = cliffWalls(land, graph, map.terrain!.spans);
    expect(walls.length).toBeGreaterThan(100);
    eachRoad((x, z, _y, e) => {
      const half = graph.edges[e].width / 2 - 1.2;
      for (const w of walls) if (x + half > w.minX && x - half < w.maxX && z + half > w.minZ && z - half < w.maxZ && Math.hypot(Math.max(w.minX - x, 0, x - w.maxX), Math.max(w.minZ - z, 0, z - w.maxZ)) < half) throw Error(`a wall on the road at ${x}, ${z}`);
    });
  });

  it('pulls a car back down a hill, on its wheels only', () => {
    const slope = { slope: () => 0.1 }, car = createVehicleState(0, 0, 0);
    car.vz = 10;
    hillPull(car, slope, 1, false);
    expect(car.vz).toBeLessThan(9.8);
    const flying = createVehicleState(0, 0, 0);
    flying.vz = 10;
    flying.airborne = true;
    hillPull(flying, slope, 1, false);
    expect(flying.vz).toBe(10);
    const parked = createVehicleState(0, 0, 0);
    hillPull(parked, slope, 1, false);
    expect(parked.vz).toBe(0);
    // Every car still climbs the steepest road.
    for (const s of Object.values(VEHICLE_SPECS)) expect(s.accel).toBeGreaterThan(9.81 * ROAD_GRADE * 0.55 * 1.5);
  });

  it('lays the hill back over the tunnel, clear of the road', () => {
    const t = span('pass-tunnel'), at = (k: number, side: number): [number, number] => {
      const dx = t.to[0] - t.from[0], dz = t.to[1] - t.from[1], l = Math.hypot(dx, dz);
      return [t.from[0] + dx * k + (dz / l) * side, t.from[1] + dz * k - (dx / l) * side];
    };
    for (let k = 0.02; k < 1; k += 0.07) for (const side of [-5, 0, 5]) expect(hill.over(...at(k, side)), `${k} ${side}`).toBeGreaterThan(9.4);
    const mid = at(0.5, 0);
    expect(lift.height(...mid) + hill.over(...mid)).toBeCloseTo(roughHeight(map.terrain!, ...mid), 0);
    expect(hill.over(300, 330)).toBe(0);
    expect(alongSpan(t, ...mid).t).toBeCloseTo(0.5);
  });

  it('stands its buildings off the roads, off each other and on dry, level ground', () => {
    const over = new Set(['Arch', 'Covered', 'Bore', 'Portal']), blocks = solids.filter((b) => !pieces.some((p) => over.has(p.model) && Math.hypot(p.x - b.x, p.z - b.z) < 80));
    const wrong = new Set<string>();
    let n = 0;
    for (const p of pieces) if (!over.has(p.model)) n++;
    expect(n).toBeGreaterThan(80);
    for (const s of scenes) for (const p of s.pieces) {
      if (over.has(p.model) || (p.y ?? 0) > 0.5) continue;
      for (const b of parkSolids([{ ...s, pieces: [p] }])) for (const [u, v] of [[-1, -1], [1, -1], [1, 1], [-1, 1], [0, 0]]) {
        const x = b.x + (Math.cos(b.rot) * u * b.w + Math.sin(b.rot) * v * b.d) / 2, z = b.z + (-Math.sin(b.rot) * u * b.w + Math.cos(b.rot) * v * b.d) / 2;
        if (graph.onRoad(x, z)) wrong.add(`${p.model} at ${p.x}, ${p.z} stands in the road`);
        for (const l of map.lots) if (Math.abs((x - l.x) * Math.cos(l.rot) - (z - l.z) * Math.sin(l.rot)) < l.w / 2 && Math.abs((x - l.x) * Math.sin(l.rot) + (z - l.z) * Math.cos(l.rot)) < l.d / 2) wrong.add(`${p.model} at ${p.x}, ${p.z} stands in the lot at ${l.x}, ${l.z}`);
      }
    }
    for (const [model, reach] of [['Lodge', 20], ['Mill', 18], ['Lookout', 5], ['Cabin0', 3], ['Cabin1', 3], ['Springs', 8]] as const) for (const p of pieces.filter((q) => q.model === model)) {
      const hs = [0, 1, 2, 3, 4, 5].map((k) => lift.height(p.x + Math.cos(k * 1.047) * reach, p.z + Math.sin(k * 1.047) * reach * 0.5));
      expect(Math.max(...hs) - Math.min(...hs), `${model} at ${p.x}, ${p.z}`).toBeLessThan(1.6);
    }
    // Nothing anyone parks, wakes or answers a telephone in.
    const spots = [map.places.spawn, ...Object.values(PLACES.northpass.spawns), ...(map as { parking?: { x: number; z: number }[] }).parking ?? [], ...map.content!.payphones ?? [], ...(map.content as unknown as { packages: { x: number; z: number }[] }).packages] as { x: number; z: number }[];
    for (const b of blocks) for (const q of straight(b)) for (const s of spots) if (Math.abs(q.x - s.x) < q.w / 2 + 0.6 && Math.abs(q.z - s.z) < q.d / 2 + 0.6) wrong.add(`something at ${b.x}, ${b.z} stands on ${s.x}, ${s.z}`);
    expect([...wrong]).toEqual([]);
  });

  it('keeps cars on its bridges and in its tunnel', () => {
    for (const [id, half] of [['arch-bridge', 5], ['covered-bridge', 3.75], ['pass-tunnel', 5.5]] as const) {
      const s = span(id), rot = Math.atan2(s.to[0] - s.from[0], s.to[1] - s.from[1]);
      const blocks = solids.flatMap((b) => [...straight(b)]).filter((b) => { const a = alongSpan(s, b.x, b.z); return a.t > -0.05 && a.t < 1.05 && Math.abs(a.side) < 12; });
      const hit = (x: number, z: number) => blocks.some((b) => Math.abs(x - b.x) < b.w / 2 && Math.abs(z - b.z) < b.d / 2);
      for (let k = 0.05; k < 0.95; k += 0.01) for (const side of [-1, 1]) {
        const at = (off: number): [number, number] => [s.from[0] + (s.to[0] - s.from[0]) * k + Math.cos(rot) * off * side, s.from[1] + (s.to[1] - s.from[1]) * k - Math.sin(rot) * off * side];
        expect(hit(...at(half - 0.6)), `${id} ${k}`).toBe(false);
        let shut = false;
        for (let off = half - 0.5; off < half + 3; off += 0.1) shut ||= hit(...at(off));
        expect(shut, `${id} is open at ${k.toFixed(2)}, side ${side}`).toBe(true);
      }
    }
  });

  // Planted once for the tests that walk among them.
  const site = { map, props: map.props ?? [], graph, field: bakeMapField(map, graph), forest: null, land: lift, own: { stands: solids, over: hill.over } };
  const planted = planFoliage(PLACES.northpass.foliage!, site);

  it('grows a forest of its own on every ground it names, none of it on a cliff or a peak', () => {
    const plan = planted, count = new Map<string, number>();
    for (const p of plan.plants) count.set(p.kind, (count.get(p.kind) ?? 0) + 1);
    expect(plan.plants.length).toBeGreaterThan(25_000);
    for (const k of ['cedar', 'firTall', 'birch', 'aspen', 'larch', 'maple', 'snag', 'fern', 'fallenLog', 'boulderRound']) expect(count.get(k) ?? 0, k).toBeGreaterThan(30);
    for (const p of plan.plants) if (p.kind === 'fir' || p.kind === 'spruce') {
      const h = lift.height(p.x, p.z);
      if (h > 240) throw Error(`a ${p.kind} at ${h.toFixed(0)} m`);
    }
    // On the hill over the tunnel, not in the bore.
    const up = plan.plants.filter((p) => p.y > 0.4);
    expect(up.length).toBeGreaterThan(20);
    for (const p of up) expect(p.y).toBeCloseTo(hill.over(p.x, p.z), 3);
  });

  it('has paths its hikers can walk, clear of trees, walls and buildings, and posts for its rangers', () => {
    const trunks = new Map<string, typeof planted.solids>(), square = (v: number) => Math.floor(v / 8);
    for (const t of planted.solids) { const k = `${square(t.x)},${square(t.z)}`; trunks.set(k, [...(trunks.get(k) ?? []), t]); }
    const around = [-1, 0, 1].flatMap((i) => [-1, 0, 1].map((j) => [i, j]));
    const walls = cliffWalls(land, graph, map.terrain!.spans), blocks = solids.flatMap((b) => [...straight(b)]);
    const wrong = new Set<string>(), check = (x: number, z: number, r: number, what: string) => {
      if (around.some(([i, j]) => trunks.get(`${square(x) + i},${square(z) + j}`)?.some((s) => Math.hypot(s.x - x, s.z - z) < (s.shape === 'circle' ? s.r : 0.4) + r))) wrong.add(`${what}: a tree`);
      if (walls.some((w) => x > w.minX - r && x < w.maxX + r && z > w.minZ - r && z < w.maxZ + r)) wrong.add(`${what}: a cliff at ${x.toFixed()}, ${z.toFixed()}`);
      if (blocks.some((b) => Math.abs(b.x - x) < b.w / 2 + r && Math.abs(b.z - z) < b.d / 2 + r)) wrong.add(`${what}: a building at ${x.toFixed()}, ${z.toFixed()}`);
      if (site.props.some((p) => Math.hypot(p.x - x, p.z - z) < 0.5 + r)) wrong.add(`${what}: a prop at ${x.toFixed()}, ${z.toFixed()}`);
      if (map.surfaces.some((s) => s.kind === 'water' && inside(s.poly as [number, number][], x, z))) wrong.add(`${what}: water at ${x.toFixed()}, ${z.toFixed()}`);
    };
    const places = placesOf(map as unknown as Parameters<typeof placesOf>[0], 'northpass'), walks = places.filter((p) => p.kind === 'trail');
    expect(walks.length).toBeGreaterThanOrEqual(16);
    for (const w of walks) for (let i = 1; i < w.way!.length; i++) for (let k = 0; k < 1; k += 0.2) check(w.way![i - 1][0] + (w.way![i][0] - w.way![i - 1][0]) * k, w.way![i - 1][1] + (w.way![i][1] - w.way![i - 1][1]) * k, 0.45, `the walk from ${w.way![0].map(Math.round)}`);
    for (const p of places.filter((q) => q.kind === 'ranger')) { check(p.x, p.z, 0.35, `the ranger at ${p.x}, ${p.z}`); if (graph.onRoad(p.x, p.z)) wrong.add(`the ranger at ${p.x}, ${p.z}: a road`); }
    expect([...wrong]).toEqual([]);
  });

  it('faces the rock of the falls and of the tunnel’s hill to the open air, and meets the land beside the falls', () => {
    const rockface = cliff(lift), { position, normal } = rockface.attributes, COLS = 34;
    const out = (i: number) => normal.getX(i) * FALLS.dx + normal.getZ(i) * FALLS.dz;
    let shelf = 0, wall = 0;
    for (let i = 0; i < position.count; i++) if (i < COLS * 4) shelf += normal.getY(i) / (COLS * 4); else if (i >= COLS * 6) wall += out(i) / (position.count - COLS * 6);
    expect(shelf).toBeGreaterThan(0.6);
    expect(wall).toBeGreaterThan(0.6);
    for (const c of [0, 6, 27, 33]) for (let r = 0; r < 5; r++) expect(Math.abs(position.getY(r * COLS + c))).toBeLessThan(2.5);
    for (const g of hillMesh(hill, lift)) expect(Array.from({ length: g.attributes.normal.count }, (_, i) => g.attributes.normal.getY(i)).every((y) => y > -0.05)).toBe(true);
  });

  it('ships the whole kit in under 700 KB, every piece it places modelled and shaded', async () => {
    const file = `${base}park.glb`;
    expect(existsSync(file)).toBe(true);
    expect(statSync(file).size).toBeLessThan(700 * 1024);
    const { scene } = await new GLTFLoader().parseAsync(Uint8Array.from(readFileSync(file)).buffer, '');
    scene.updateMatrixWorld(true);
    const triangles = new Map<string, number>();
    for (const name of new Set(pieces.map((p) => p.model))) {
      const mesh = scene.getObjectByName(name) as Mesh | undefined;
      expect(mesh?.isMesh, name).toBe(true);
      const { position, color } = mesh!.geometry.attributes;
      expect(color.itemSize).toBe(4);
      expect(color.count).toBe(position.count);
      expect(new Set(Array.from({ length: color.count }, (_, i) => Math.round(color.getX(i) * 255))).size, name).toBeGreaterThan(6);
      triangles.set(name, (mesh!.geometry.index!.count / 3) * (mesh!.userData.half ? 2 : 1));
    }
    // No spot in the park has more than this of it within its reach.
    for (const s of scenes) expect(s.pieces.reduce((n, p) => n + triangles.get(p.model)!, 0), s.id).toBeLessThan(26_000);
  });

  it('has its telephones, jobs, races and frenzies on ground a car can get to', () => {
    const c = map.content as unknown as { payphones: { x: number; z: number }[]; races: { points: [number, number][] }[]; jobs: unknown[]; packages: unknown[]; frenzies: { x: number; z: number }[] };
    const hit = { edge: 0, s: 0, lateral: 0, dist: 0, node: -1 };
    for (const p of [...c.payphones, ...c.frenzies]) { expect(graph.nearest(p.x, p.z, 40, hit), `${p.x}, ${p.z}`).toBeTruthy(); expect(hit.dist).toBeLessThan(20); }
    for (const r of c.races) for (const [x, z] of r.points) expect(graph.onRoad(x, z), `${x}, ${z}`).toBe(true);
    expect(c.jobs).toHaveLength(3);
    expect(c.races).toHaveLength(3);
    expect(c.packages.length).toBeGreaterThanOrEqual(20);
  });
});
