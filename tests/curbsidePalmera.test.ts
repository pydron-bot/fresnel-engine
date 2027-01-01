import { readFileSync, statSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { Frustum, Group, Matrix4, MeshBasicMaterial, PerspectiveCamera, Vector3, type InstancedBufferGeometry, type Mesh } from 'three/webgpu';
import type { CityMapFile } from '../src/world/cityMap';
import { allAtOnce } from '../src/core/steps';
import { CollisionWorld } from '../src/physics/collision';
import { RoadGraph, WorldLift, buildSidewalkNetwork } from '../src/kits/urban/index';
import { planFoliage } from '../examples/curbside-city/foliage/plan';
import { pavedAt, pavingOf, planPaving } from '../examples/curbside-city/island/coastGround';
import { bakeMapField, islandGroundSteps } from '../examples/curbside-city/island/islandGround';
import { graphFromMap } from '../examples/curbside-city/island/islandMap';
import { BRIDGE_WALL } from '../examples/curbside-city/island/islandBuoys';
import { coastDistance } from '../examples/curbside-city/island/islandField';
import { ROAD_GRADE, bakeTerrain } from '../examples/curbside-city/island/terrain';
import { straight, type ParkSolid } from '../examples/curbside-city/parkLayout';
import { PLACES } from '../examples/curbside-city/places';
import { buildLot } from '../examples/curbside-city/resort/deco';
import { CANAL_ROUND, STAGE, TOWERS, WHEEL, beachBack, moorings, resortScenes, resortSolids, waterline } from '../examples/curbside-city/resort/layout';
import { FarTown, buildResort, buildResortSteps } from '../examples/curbside-city/resort/index';
import { Mesher } from '../examples/curbside-city/resort/mesher';
import { bridges, decks, onWalk, quaySteps, quays, skyway } from '../examples/curbside-city/resort/shore';
import { createFarWoods, treesTo } from '../examples/curbside-city/island/mountainLand';
import { FAR_CROWNS } from '../examples/curbside-city/tierSizes';
import type { PlaceKitContext } from '../examples/curbside-city/places/types';
import { parseMapFile } from '../examples/curbside-city/workshop/mapFile';

const base = 'examples/public/assets/curbside/';
const text = readFileSync(`${base}maps/palmera.json`, 'utf8'), map = JSON.parse(text) as CityMapFile;
const graph = graphFromMap(map), field = bakeMapField(map, graph), land = bakeTerrain(map, graph, field)!, lift = new WorldLift(land);
const scenes = resortScenes(map), pieces = scenes.flatMap((s) => s.pieces), boats = moorings(map);
type Box = { x: number; z: number; w: number; d: number; rot: number };
const corners = (b: Box): [number, number][] => [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([u, v]) => { const c = Math.cos(b.rot), s = Math.sin(b.rot); return [b.x + (u * b.w * c + v * b.d * s) / 2, b.z + (-u * b.w * s + v * b.d * c) / 2]; });
/** Whether two turned boxes overlap, by the lines that could part them. */
const overlap = (p: Box, q: Box): boolean => {
  const a = corners(p), b = corners(q);
  for (const box of [a, b]) for (let i = 0; i < 2; i++) {
    const nx = box[i + 1][1] - box[i][1], nz = box[i][0] - box[i + 1][0], on = (c: [number, number][]) => c.map(([x, z]) => x * nx + z * nz), u = on(a), v = on(b);
    if (Math.max(...u) < Math.min(...v) || Math.max(...v) < Math.min(...u)) return false;
  }
  return true;
};
const SIZE = { Yacht: [6.4, 27], Cruiser: [4.2, 14], Sloop: [3.1, 10.5], Launch: [2.2, 7.4] } as const;

describe('Palmera', () => {
  it('lays its shore a piece at a time while they drive there, and the same paving as at once', () => {
    // A clock on which every look is another 5 ms: each place that would rest, does.
    let t = 0;
    const clock = vi.spyOn(performance, 'now').mockImplementation(() => (t += 5));
    const mine = { ...field };
    try {
      let rests = 0;
      const steps = islandGroundSteps(map, graph, 'phone', null, mine, lift);
      let step = steps.next();
      for (; !step.done; step = steps.next()) rests++;
      step.value.dispose();
      expect(rests).toBeGreaterThan(100);
    } finally { clock.mockRestore(); }
    expect(pavingOf(map, mine)).toEqual(planPaving(map, field));
    // Turned back half way: nothing of it is kept.
    const given = { ...field }, half = islandGroundSteps(map, graph, 'phone', null, given, lift);
    for (let i = 0; i < 3; i++) half.next();
    half.return(undefined as never);
    expect(pavingOf(map, given)).toEqual(planPaving(map, field));
  }, 60_000);

  it('reads as a map file with nothing to report, its sea and its bridges’ rise with it', () => {
    const { map: read, problems } = parseMapFile(text);
    expect(problems).toEqual([]);
    expect(read!.terrain).toEqual(map.terrain);
    expect(map.terrain!.sea).toBe(true);
    expect(map.terrain!.spans!.filter((s) => s.rise).length).toBeGreaterThanOrEqual(7);
  });

  it('meets the sea three ways: a beach to walk down, a quay to look over, a hill above', () => {
    for (const z of [-300, -100, 150, 260]) {
      expect(lift.height(waterline(z) - 6, z), `sea at ${z}`).toBeLessThan(0.25);
      let before = lift.height(waterline(z), z);
      for (let x = waterline(z); x < beachBack(z); x += 4) { const h = lift.height(x, z); expect(Math.abs(h - before), `${x}, ${z}`).toBeLessThan(0.45); before = h; }
    }
    expect(lift.height(261, 120)).toBeCloseTo(1.6, 1);
    expect(lift.height(270, 120)).toBeLessThan(0.1);
    expect(lift.height(-46, 486)).toBeGreaterThan(50);
  });

  it('keeps its roads no steeper than a truck climbs, and lifts them over the canals', () => {
    graph.edges.forEach((E, e) => { for (let i = 1; i < E.xs.length; i++) expect(Math.abs(land.roads[e][i] - land.roads[e][i - 1]) / Math.max(0.01, E.cum[i] - E.cum[i - 1]), `road ${e}`).toBeLessThan(ROAD_GRADE + 0.004); });
    for (const s of map.terrain!.spans!.filter((q) => q.rise)) {
      const x = (s.from[0] + s.to[0]) / 2, z = (s.from[1] + s.to[1]) / 2;
      // Room for a launch under the middle of each.
      expect(lift.height(x, z) - lift.ground(x, z), s.id).toBeGreaterThan(3);
    }
  });

  it('builds a hotel, a villa or a hall on every lot, none a plain box, and a plainer one for far off', () => {
    let near = 0, far = 0, letters = 0;
    for (const lot of map.lots) {
      if (lot.kind === 'fire') continue;
      const a = new Mesher(), b = new Mesher(), built = buildLot(a, lot, true);
      buildLot(b, lot, false);
      expect(a.triangles, lot.id).toBeGreaterThan(150);
      expect(b.triangles, lot.id).toBeLessThan(a.triangles);
      for (const v of [a, b]) expect(v.position.every(Number.isFinite) && v.normal.every(Number.isFinite), lot.id).toBe(true);
      // Nothing leans over a neighbour or the road by more than an awning's reach; cars drive in under the casino's.
      const out = lot.sign === 'CASINO PALMERA' ? 17 : 7;
      const c = Math.cos(lot.rot ?? 0), n = Math.sin(lot.rot ?? 0);
      let wide = 0, deep = 0;
      for (let i = 0; i < a.position.length; i += 3) { const dx = a.position[i] - lot.x, dz = a.position[i + 2] - lot.z; wide = Math.max(wide, Math.abs(dx * c - dz * n)); deep = Math.max(deep, Math.abs(dx * n + dz * c)); }
      expect(wide, lot.id).toBeLessThan(lot.w / 2 + 4);
      expect(deep, lot.id).toBeLessThan(lot.d / 2 + out);
      near += a.triangles;
      far += b.triangles;
      letters += built.signs.length;
    }
    expect(near).toBeLessThan(230_000);
    expect(far).toBeLessThan(60_000);
    expect(letters).toBeGreaterThan(45);
  });

  it('draws the town far off in one draw: what the camera looks towards, less the blocks that stand near', () => {
    const m = new Mesher(), items = map.lots.map((l, i) => { const from = m.index.length; buildLot(m, l, false); return { from, block: i % 3 }; });
    const town = allAtOnce(FarTown.steps(m, items, new MeshBasicMaterial())), g = town.batch.mesh.geometry, eye = new Vector3(-88, 6, 144);
    const drawn = () => { const at = Array.from(g.index!.array.slice(0, g.drawRange.count)); return new Set(at); };
    const cornersOf = (i: number) => m.index.slice(items[i].from, items[i + 1]?.from);
    town.batch.view(null, eye);
    expect(g.drawRange.count).toBe(m.index.length);
    town.show(1, false);
    town.batch.view(null, eye);
    const without = drawn();
    items.forEach((o, i) => expect(cornersOf(i).every((v) => without.has(v) === (o.block !== 1)), `lot ${i}`).toBe(true));
    town.show(1, true);
    town.batch.view(null, eye);
    expect([...g.index!.array.slice(0, g.drawRange.count)]).toEqual(m.index);
    const camera = new PerspectiveCamera(70, 2.17, 0.1, 1200), frustum = new Frustum();
    camera.position.copy(eye);
    camera.updateMatrixWorld();
    town.batch.view(frustum.setFromProjectionMatrix(new Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse)), eye);
    const seen = drawn(), p = new Vector3();
    expect(seen.size).toBeLessThan(new Set(m.index).size * 0.7);
    for (const v of new Set(m.index)) if (frustum.containsPoint(p.fromArray(m.position, v * 3))) expect(seen.has(v)).toBe(true);
  });

  it.each(['phone', 'high'] as const)('stands every lot once, near the player or far off (%s)', (tier) => {
    // (Its models stay away: there is nowhere to load them from.)
    vi.stubGlobal('window', { location: { href: 'http://localhost/' } });
    vi.stubGlobal('fetch', () => new Promise(() => {}));
    const parent = new Group(), kit = buildResort({ parent, map, tier, lift, graph, field, authored: true } as unknown as PlaceKitContext)!, eye = new Vector3();
    const far = parent.getObjectByName('palmera-far') as Mesh, blocks: Mesh[] = [];
    parent.traverse((o) => { if (o.name.startsWith('palmera-block-')) blocks.push(o as Mesh); });
    const plain = map.lots.reduce((n, l) => { const m = new Mesher(); buildLot(m, l, false); return n + m.triangles; }, 0);
    for (const [x, z] of [[-30, -193], [-88, 144], [5000, 5000]]) {
      kit.update!(0, 0, x, z);
      for (const v of kit.views!) v.view(null, eye);
      const near = blocks.filter((b) => b.visible);
      expect(near.length > 0).toBe(x < 1000);
      expect(near.length).toBeLessThan(blocks.length);
      if (near.length) expect(far.geometry.drawRange.count / 3).toBeLessThan(plain);
      else expect(far.geometry.drawRange.count / 3).toBeGreaterThanOrEqual(plain);
      // Whatever stands within a phone's reach is there in full.
      for (const l of map.lots) if (Math.hypot(l.x - x, l.z - z) < 50) { const m = new Mesher(); if (buildLot(m, l, true), m.triangles) expect(near.some((b) => b.geometry.boundingSphere!.containsPoint(eye.set(m.position[0], m.position[1], m.position[2]))), l.id).toBe(true); }
    }
    kit.dispose();
    vi.unstubAllGlobals();
  });

  it('dresses its water’s edge, and rails what a car could leave by', () => {
    const solids: ParkSolid[] = [], shore = { map, graph, field, land: lift, detail: true }, m = new Mesher();
    expect(quays(m, shore).lamps.length).toBeGreaterThan(40);
    bridges(m, shore, solids);
    expect(skyway(m, shore, solids).piers.length).toBeGreaterThan(20);
    decks(m, shore, solids);
    expect(m.position.every(Number.isFinite)).toBe(true);
    expect(solids.length).toBeGreaterThan(14);
    for (const s of map.terrain!.spans!.filter((q) => q.rise)) {
      const dx = s.to[0] - s.from[0], dz = s.to[1] - s.from[1], l = Math.hypot(dx, dz), x = (s.from[0] + s.to[0]) / 2, z = (s.from[1] + s.to[1]) / 2;
      for (const side of [-1, 1]) { const px = x - (dz / l) * side * (s.width / 2 - 0.45), pz = z + (dx / l) * side * (s.width / 2 - 0.45); expect(solids.some((b) => overlap(b, { x: px, z: pz, w: 0.6, d: 0.6, rot: 0 })), `${s.id} ${side}`).toBe(true); }
    }
  });

  it('has a floor under its bridges’ pavements, over the water and out of the sea’s way', () => {
    const m = new Mesher(), p = m.position;
    bridges(m, { map, graph, field, land: lift, detail: false }, []);
    /** The highest thing that looks up at (x, z), under the road's paving, against the land as drawn there. */
    const floorAt = (x: number, z: number): number => {
      let top = -Infinity;
      for (let t = 0; t < m.index.length; t += 3) {
        const [a, b, c] = [0, 1, 2].map((k) => m.index[t + k] * 3);
        if (m.normal[a + 1] < 0.9) continue;
        const D = (p[b + 2] - p[c + 2]) * (p[a] - p[c]) + (p[c] - p[b]) * (p[a + 2] - p[c + 2]);
        if (Math.abs(D) < 1e-9) continue;
        const u = ((p[b + 2] - p[c + 2]) * (x - p[c]) + (p[c] - p[b]) * (z - p[c + 2])) / D, v = ((p[c + 2] - p[a + 2]) * (x - p[c]) + (p[a] - p[c]) * (z - p[c + 2])) / D;
        const y = u * p[a + 1] + v * p[b + 1] + (1 - u - v) * p[c + 1];
        if (u >= -1e-6 && v >= -1e-6 && u + v <= 1 + 1e-6 && y < 0.03) top = Math.max(top, y);
      }
      return top;
    };
    let over = 0;
    for (const s of map.terrain!.spans!.filter((q) => q.rise)) {
      const dx = s.to[0] - s.from[0], dz = s.to[1] - s.from[1], l = Math.hypot(dx, dz), wall = s.width / 2 - BRIDGE_WALL;
      for (let d = 0.5; d < l; d += 1.5) for (let out = -wall + 0.05; out < wall; out += 0.9) {
        const x = s.from[0] + (dx * d - dz * out) / l, z = s.from[1] + (dz * d + dx * out) / l, floor = floorAt(x, z);
        over++;
        // Under the paving (3 cm over the land), and not so far that the sea comes between.
        if (floor < -0.2) expect.fail(`${s.id}: ${floor} at ${x.toFixed(1)}, ${z.toFixed(1)}`);
      }
    }
    expect(over).toBeGreaterThan(4000);
  });

  it('holds a car on the Skyway all the way over the water', () => {
    const solids: ParkSolid[] = [], P = { x: 0, z: 0, tx: 0, tz: 1 };
    skyway(new Mesher(), { map, graph, field, land: lift, detail: false }, solids);
    const world = new CollisionWorld();
    solids.forEach((s, i) => world.addOrientedBox(`${i}`, s.x, s.z, s.w, s.d, s.rot, 'solid', s.h));
    let sides = 0;
    graph.edges.forEach((E, e) => {
      if (E.kind !== 'causeway') return;
      for (let s = 12; s < E.length - 12; s += 3) {
        graph.centre(e, s, P);
        // Nothing in its lanes.
        expect(world.queryRadius(P.x, P.z, E.width / 2 - 0.9), `${s.toFixed()} m along road ${e}`).toEqual([]);
        for (const side of [-1, 1]) {
          const out = side * (E.width / 2 + 0.2), x = P.x - P.tz * out, z = P.z + P.tx * out;
          if (coastDistance(field, x, z) > -8) continue;
          sides++;
          expect(world.queryRadius(x, z, 0.3).length, `${x.toFixed()}, ${z.toFixed()}`).toBeGreaterThan(0);
        }
      }
    });
    expect(sides).toBeGreaterThan(400);
  });

  it('has a floor under every meter of the Skyway: its road is painted, and the sea would be drawn over it', () => {
    for (const detail of [true, false]) {
      const m = new Mesher(), P = m.position, near = new Map<string, number[][]>();
      skyway(m, { map, graph, field, land: lift, detail }, []);
      // What looks up, as it is drawn (wound that way round, not only its normal), by the ten meters it lies in.
      for (let t = 0; t < m.index.length; t += 3) {
        const f = [0, 1, 2].flatMap((k) => { const i = m.index[t + k] * 3; return [P[i], P[i + 1], P[i + 2]]; });
        if ((f[5] - f[2]) * (f[6] - f[0]) - (f[3] - f[0]) * (f[8] - f[2]) <= 1e-6) continue;
        const x = [f[0], f[3], f[6]], z = [f[2], f[5], f[8]];
        for (let a = Math.floor(Math.min(...x) / 10); a <= Math.max(...x) / 10; a++) for (let b = Math.floor(Math.min(...z) / 10); b <= Math.max(...z) / 10; b++) near.set(`${a},${b}`, [...(near.get(`${a},${b}`) ?? []), f]);
      }
      /** How far the floor lies under the land as drawn, with its corners on the land and straight between them. */
      const under = (x: number, z: number): number => {
        let best = Infinity;
        for (const f of near.get(`${Math.floor(x / 10)},${Math.floor(z / 10)}`) ?? []) {
          const D = (f[5] - f[8]) * (f[0] - f[6]) + (f[6] - f[3]) * (f[2] - f[8]), u = ((f[5] - f[8]) * (x - f[6]) + (f[6] - f[3]) * (z - f[8])) / D, v = ((f[8] - f[2]) * (x - f[6]) + (f[0] - f[6]) * (z - f[8])) / D, w = 1 - u - v;
          if (Math.min(u, v, w) < -1e-4) continue;
          const y = [0, 3, 6].map((k) => f[k + 1] + lift.height(f[k], f[k + 2])), down = lift.height(x, z) - (u * y[0] + v * y[1] + w * y[2]);
          // The parapets' tops look up too.
          if (down > -0.5) best = Math.min(best, down);
        }
        return best;
      };
      const open: string[] = [], pose = { x: 0, z: 0, tx: 0, tz: 1 };
      let looked = 0;
      graph.edges.forEach((E, e) => {
        if (E.kind !== 'causeway') return;
        for (let s = 0; s <= E.length; s += 1) for (const u of [-0.49, -0.25, 0, 0.25, 0.49]) {
          graph.centre(e, s, pose);
          const x = pose.x - pose.tz * u * E.width, z = pose.z + pose.tx * u * E.width;
          looked++;
          const d = under(x, z);
          // Under the paving (3 cm over the land), and not so far that the sea comes between.
          if (!(d > -0.02 && d < 0.45)) open.push(`${x | 0},${z | 0}: ${d.toFixed(2)}`);
        }
      });
      expect(looked).toBeGreaterThan(9000);
      expect(open).toEqual([]);
    }
  });

  it('knows what is paved with what: tiles, a wave on the Parade, boards by the sea, lawns', () => {
    const { kind } = planPaving(map, field), seen = new Set(kind);
    expect(seen.size).toBeGreaterThanOrEqual(5);
  });

  it('stands its pieces off the roads, the lots and each other, on the level, with nothing under them', () => {
    const wrong = new Set<string>(), solids = scenes.flatMap((s) => s.pieces.map((p) => ({ p, blocks: resortSolids([{ ...s, pieces: [p] }]) }))), hit = { edge: 0, s: 0, lateral: 0, dist: 0, node: -1 };
    expect(pieces.length).toBeGreaterThan(55);
    const spots = [map.places!.spawn, ...Object.values(PLACES.palmera.spawns), ...(map as unknown as { parking: { x: number; z: number }[] }).parking, ...map.content!.payphones ?? [], ...(map.content as unknown as { packages: { x: number; z: number }[] }).packages] as { x: number; z: number }[];
    solids.forEach(({ p, blocks }, i) => {
      const name = `${p.model} at ${p.x.toFixed()}, ${p.z.toFixed()}`;
      for (const b of blocks) {
        for (const [x, z] of corners(b)) if (graph.nearest(x, z, 20, hit) && hit.dist < graph.edges[hit.edge].width / 2 && graph.edges[hit.edge].access !== 'pedestrian') wrong.add(`${name} stands in a road`);
        for (const l of map.lots) if (overlap(b, { x: l.x, z: l.z, w: l.w, d: l.d, rot: l.rot ?? 0 })) wrong.add(`${name} stands in ${l.id}`);
        for (const q of map.props ?? []) if (overlap(b, { x: q.x, z: q.z, w: 0.5, d: 0.5, rot: 0 })) wrong.add(`${name} stands on a ${q.kind}`);
        for (const s of spots) if (overlap(b, { x: s.x, z: s.z, w: 1.2, d: 1.2, rot: 0 })) wrong.add(`${name} stands on ${s.x}, ${s.z}`);
        for (const other of solids.slice(0, i)) if (other.p !== p) for (const c of other.blocks) if (overlap(b, c)) wrong.add(`${name} stands in the ${other.p.model}`);
        const hs = corners(b).map(([x, z]) => lift.height(x, z));
        if (Math.max(...hs) - Math.min(...hs) > 0.6) wrong.add(`${name} stands on a slope`);
      }
    });
    expect([...wrong]).toEqual([]);
    // The wheel turns clear of the deck and inside its edges.
    expect(WHEEL.hub - WHEEL.radius).toBeGreaterThan(3.5);
    for (const s of [-1, 1]) expect(lift.height(WHEEL.x, WHEEL.z + s * WHEEL.radius)).toBeGreaterThan(4);
  });

  it('moors its boats afloat, clear of the jetties, the walls and each other, and leaves the canal’s lane open', () => {
    expect(boats.length).toBeGreaterThan(50);
    const hulls = boats.map((b) => ({ x: b.x, z: b.z, w: SIZE[b.model][0], d: SIZE[b.model][1], rot: b.rot })), decksHere = map.piers!.map((p) => ({ x: p.x + (Math.sin(p.rot ?? 0) * p.length) / 2, z: p.z + (Math.cos(p.rot ?? 0) * p.length) / 2, w: p.width, d: p.length, rot: p.rot ?? 0 }));
    hulls.forEach((h, i) => {
      for (const [x, z] of corners(h)) expect(lift.ground(x, z), `${boats[i].model} at ${h.x}, ${h.z}`).toBeLessThan(0.3);
      for (const other of [...hulls.slice(0, i), ...decksHere]) expect(overlap(h, other), `${boats[i].model} at ${h.x.toFixed(1)}, ${h.z.toFixed(1)}`).toBe(false);
      for (let k = 0; k < CANAL_ROUND.length; k++) { const a = CANAL_ROUND[k], b = CANAL_ROUND[(k + 1) % CANAL_ROUND.length]; expect(overlap(h, { x: (a[0] + b[0]) / 2, z: (a[1] + b[1]) / 2, w: 2.4, d: Math.hypot(b[0] - a[0], b[1] - a[1]), rot: Math.atan2(b[0] - a[0], b[1] - a[1]) })).toBe(false); }
    });
  });

  it('gives the beach its towers, its stage and beds that leave them room', () => {
    const beds = map.props!.filter((p) => p.kind === 'beach_lounger');
    expect(beds.length).toBeGreaterThan(200);
    for (const z of TOWERS) { const x = beachBack(z) - 11; expect(coastDistance(field, x, z), `tower ${z}`).toBeGreaterThan(20); for (const b of beds) expect(Math.hypot(b.x - x, b.z - z)).toBeGreaterThan(4); }
    for (const b of beds) expect(Math.hypot(b.x - STAGE.x, b.z - STAGE.z)).toBeGreaterThan(9);
  });

  it('is green: palms by the hundred, a garden that is a jungle, and no trunk in a road', () => {
    const paving = pavingOf(map, field), paved = (x: number, z: number) => pavedAt(paving, field, x, z) || onWalk({ field, land: lift }, x, z);
    const props = map.props ?? [], plan = planFoliage(PLACES.palmera.foliage!, { map, props, graph, field, forest: null, land: lift, own: { stands: resortSolids(scenes), paved } }), count = new Map<string, number>();
    for (const p of plan.plants) count.set(p.kind, (count.get(p.kind) ?? 0) + 1);
    const palms = ['palm', 'palmTall', 'fanPalm'].reduce((n, k) => n + (count.get(k) ?? 0), 0);
    expect(palms).toBeGreaterThan(700);
    for (const k of ['tropical', 'flowerShrub', 'agave', 'fern']) expect(count.get(k) ?? 0, k).toBeGreaterThan(60);
    for (const t of plan.solids) if (graph.onRoad(t.x, t.z)) throw Error(`a trunk in the road at ${t.x}, ${t.z}`);
    expect(plan.coverKinds.length).toBeGreaterThan(2);
    // The trees by the shop doors stand in their tubs.
    const tubs = props.filter((p) => p.kind === 'planter');
    expect(tubs.length).toBeGreaterThan(40);
    for (const t of tubs) expect(plan.plants.find((p) => p.x === t.x && p.z === t.z)?.y, `${t.x}, ${t.z}`).toBeGreaterThan(0.5);
    // Nothing grows out of the tiles or the quays' walks but what is planted along a wall.
    const byWall = (x: number, z: number) => map.lots.some((l) => overlap({ ...l, w: l.w + 3, d: l.d + 3 }, { x, z, w: 0.1, d: 0.1, rot: 0 }));
    for (const p of plan.plants) if (['tropical', 'shrub', 'agave', 'flowerShrub'].includes(p.kind) && paved(p.x, p.z) && !byWall(p.x, p.z)) throw Error(`${p.kind} on the paving at ${p.x}, ${p.z}`);
    for (let x = -200; x < 240; x += 24) for (let z = -420; z < 300; z += 24) for (const p of plan.cover!(x, z, 24, 1)) if (paved(p.x, p.z)) throw Error(`${p.kind} on the paving at ${p.x}, ${p.z}`);
    const garden = plan.plants.filter((p) => p.x > -81 && p.x < 7 && p.z > -293 && p.z < -187);
    expect(garden.length).toBeGreaterThan(400);
  });

  it('draws of the trees far off only those the camera looks towards, and all of those', () => {
    const plan = planFoliage(PLACES.palmera.foliage!, { map, props: map.props ?? [], graph, field, forest: null, land: lift, own: { stands: resortSolids(scenes) } });
    treesTo.value = 100;
    const woods = createFarWoods(plan.plants, 'summer', FAR_CROWNS.phone)!, g = woods.mesh.geometry as InstancedBufferGeometry, placed = () => { const a = g.attributes.aPlace.array; return new Set(Array.from({ length: g.instanceCount }, (_, i) => `${a[i * 4]},${a[i * 4 + 1]}`)); };
    const all = [...placed()].map((k) => k.split(',').map(Number)), camera = new PerspectiveCamera(70, 2.17, 0.1, 1200), frustum = new Frustum();
    expect(all.length).toBeGreaterThan(700);
    // Along Coral Avenue both ways, from the overlook with the town at its feet, and out toward the bay.
    for (const [x, z, turn, most] of [[-88, 144, 0, 0.65], [-88, 144, Math.PI, 0.65], [-46, 486, 0.3, 0.9], [16, -300, -1.4, 0.4]]) {
      camera.position.set(x, 6, z);
      camera.rotation.set(-0.14, turn, 0, 'YXZ');
      camera.updateMatrixWorld();
      woods.view(frustum.setFromProjectionMatrix(new Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse)), camera.position);
      const kept = placed();
      expect(kept.size).toBeLessThan(all.length * most);
      for (const [px, pz] of all) if (Math.hypot(px - x, pz - z) > 105 && frustum.containsPoint(new Vector3(px, 3, pz))) expect(kept.has(`${px},${pz}`), `${px}, ${pz}`).toBe(true);
    }
    woods.view(null, camera.position);
    expect(placed().size).toBe(all.length);
    woods.dispose();
  });

  it('ships the kit in under 700 KB, every piece it places modelled and shaded', async () => {
    const file = `${base}resort.glb`;
    expect(statSync(file).size).toBeLessThan(700 * 1024);
    const { scene } = await new GLTFLoader().parseAsync(Uint8Array.from(readFileSync(file)).buffer, '');
    const triangles = new Map<string, number>();
    for (const name of new Set([...pieces.map((p) => p.model), ...boats.map((b) => b.model), 'FerrisWheel', 'FerrisCar', 'CarouselTurn', 'SwingTurn', 'CruiseShip', 'Figure', 'Sunbather', 'Dog', 'Surfboard'])) {
      const mesh = scene.getObjectByName(name) as Mesh | undefined;
      expect(mesh?.isMesh, name).toBe(true);
      expect(mesh!.geometry.attributes.color.itemSize).toBe(4);
      triangles.set(name, mesh!.geometry.index!.count / 3);
    }
    for (const s of scenes) expect(s.pieces.reduce((n, p) => n + triangles.get(p.model)!, 0), s.id).toBeLessThan(12_000);
  });

  it('has its telephones, jobs, races, frenzies and night runs on ground a car can get to', () => {
    const c = map.content as unknown as { payphones: { x: number; z: number }[]; races: { points: [number, number][] }[]; jobs: unknown[]; packages: { x: number; z: number }[]; frenzies: { x: number; z: number }[] }, hit = { edge: 0, s: 0, lateral: 0, dist: 0, node: -1 };
    for (const p of [...c.payphones, ...c.frenzies]) { expect(graph.nearest(p.x, p.z, 40, hit), `${p.x}, ${p.z}`).toBeTruthy(); expect(hit.dist).toBeLessThan(22); }
    for (const r of c.races) for (const [x, z] of r.points) expect(graph.onRoad(x, z), `${x}, ${z}`).toBe(true);
    for (const r of PLACES.palmera.afterHours.routes) for (const [x, z] of [r.start!, ...r.gates]) expect(graph.onRoad(x, z), `${r.name}: ${x}, ${z}`).toBe(true);
    for (const p of c.packages) expect(coastDistance(field, p.x, p.z) > 0 || lift.height(p.x, p.z) > 1, `${p.x}, ${p.z}`).toBe(true);
    expect(c.jobs).toHaveLength(3);
    expect(c.races).toHaveLength(4);
    expect(c.packages).toHaveLength(24);
  });

  it('shows every surface to the side it faces: decks from above, bridges from the water', () => {
    const shore = { map, graph, field, land: lift, detail: true }, made: [string, (m: Mesher) => void][] = [['quays', (m) => { quays(m, shore); }], ['bridges', (m) => bridges(m, shore, [])], ['skyway', (m) => { skyway(m, shore, []); }], ['decks', (m) => decks(m, shore, [])]];
    for (const kind of ['motel', 'shop', 'tower', 'house']) { const lot = map.lots.find((l) => l.kind === kind); if (lot) made.push([kind, (m) => { buildLot(m, lot, true); }]); }
    for (const [name, make] of made) {
      const m = new Mesher();
      make(m);
      let away = 0;
      for (let t = 0; t < m.index.length; t += 3) {
        const [a, b, c] = [0, 1, 2].map((k) => m.index[t + k] * 3), p = m.position, n = m.normal, u = [0, 1, 2].map((k) => p[b + k] - p[a + k]), v = [0, 1, 2].map((k) => p[c + k] - p[a + k]);
        const g = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
        if (g[0] * (n[a] + n[b] + n[c]) + g[1] * (n[a + 1] + n[b + 1] + n[c + 1]) + g[2] * (n[a + 2] + n[b + 2] + n[c + 2]) < -1e-6) away++;
      }
      expect(m.triangles, name).toBeGreaterThan(100);
      expect(away, name).toBe(0);
      // Cut into squares, nothing is lost and each piece stays in its own.
      const parts = m.split(300);
      expect(parts.reduce((n, q) => n + q.triangles, 0), name).toBe(m.triangles);
      for (const q of parts) expect(Math.max(...q.position.filter((_, i) => i % 3 === 0)) - Math.min(...q.position.filter((_, i) => i % 3 === 0)), name).toBeLessThan(360);
    }
  });

  it('is built in short pieces while they drive there: no long shore, no whole town at once', () => {
    vi.stubGlobal('window', { location: { href: 'http://localhost/' } });
    vi.stubGlobal('fetch', () => new Promise(() => {}));
    // What a piece costs is how often it asks how high the land is, and how many corners it puts into meshes.
    let asked = 0;
    const counting = { height: (x: number, z: number) => { asked++; return lift.height(x, z); }, ground: (x: number, z: number) => lift.ground(x, z) };
    const m = new Mesher(), shore = quaySteps(m, { map, graph, field, land: counting, detail: true }), most: number[] = [];
    for (let step = shore.next(); ; step = shore.next()) { most.push(asked); asked = 0; if (step.done) { expect(step.value.lamps.length).toBeGreaterThan(40); break; } }
    expect(most.length).toBeGreaterThan(15);
    expect(Math.max(...most)).toBeLessThan(2500);
    const whole = new Mesher();
    quays(whole, { map, graph, field, land: lift, detail: true });
    expect(m.position).toEqual(whole.position);
    expect(m.index).toEqual(whole.index);
    const count = new Map<string, number>(), parent = new Group(), steps = buildResortSteps({ parent, map, tier: 'high', lift, graph, field, authored: true } as unknown as PlaceKitContext);
    let step = steps.next();
    for (; !step.done; step = steps.next()) count.set(step.value, (count.get(step.value) ?? 0) + 1);
    expect(count.get('palmera: the town from afar')).toBeGreaterThan(15);
    for (const name of ['quays', 'bridges', 'skyway', 'decks']) expect(count.get(`palmera: ${name}`), name).toBeGreaterThan(4);
    step.value!.dispose();
    vi.unstubAllGlobals();
  });

  it('keeps cars out of the café street and the palm walk, and people in them', () => {
    const { nodes, edges } = map.roads, cars = RoadGraph.fromNetwork(nodes, edges);
    const between = (roads: RoadGraph['edges'], x: number, z: number) => roads.filter((e) => { const a = cars.nodes[e.from], b = cars.nodes[e.to]; return Math.abs((a.x + b.x) / 2 - x) < 16 && Math.abs((a.z + b.z) / 2 - z) < 3; }).length;
    for (const z of [-180, 180]) { expect(between(cars.shut, -132, z)).toBeGreaterThan(0); expect(between(cars.edges, -132, z)).toBe(0); }
    // People walk along them all the same.
    const walks = buildSidewalkNetwork(cars);
    expect(walks.segments.some((s) => cars.shut.some((e) => e.from === s.a && e.to === s.b))).toBe(true);
  });
});
