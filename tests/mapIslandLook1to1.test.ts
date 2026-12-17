/**
 * The original's map look, ported 1:1 (`examples/curbside-city/island/`), pinned to the original run headlessly
 * (`tests/fixtures/curbsideIslandLook1to1.json`: the original's `world/mapIsland.ts`, `render/island/islandPaving.ts`,
 * `render/island/islandBuildings.ts`, `world/islandField.ts` + `countryGround.ts` and `world/islandWorld.ts`'s dressing,
 * mountain foot and forest, bundled with esbuild against its source and fed the four shipped maps).
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import * as THREE from 'three/webgpu';
import type { CityMapFile } from '../src/kits/urban/index';
import { graphFromMap } from '../examples/curbside-city/island/islandMap';
import { Builder, K_CONCRETE, ROAD_WORDS, buildDecks, buildPavingGeometry } from '../examples/curbside-city/island/islandPaving';
import { planIslandBuildings } from '../examples/curbside-city/island/islandBuildings';
import { bakeMapField, islandBounds } from '../examples/curbside-city/island/islandGround';
import { RURAL, ruralAt } from '../examples/curbside-city/island/islandField';
import { planIslandLandmarks } from '../examples/curbside-city/island/islandModels';
import { FOREST_KINDS, UNDER_KINDS, dressMountainFoot, forestIsland, scatterForest } from '../examples/curbside-city/island/forest';
import { bakeRelief } from '../examples/curbside-city/island/relief';

const ROOT = resolve(__dirname, '..');
const fixture = JSON.parse(readFileSync(resolve(ROOT, 'tests/fixtures/curbsideIslandLook1to1.json'), 'utf8'));
const load = (id: string): CityMapFile => JSON.parse(readFileSync(resolve(ROOT, id === 'city' ? 'examples/curbside-city/maps/city.json' : `examples/public/assets/curbside/maps/${id}.json`), 'utf8'));
const MAPS = ['lowkey', 'testlake', 'northridge', 'city'] as const;
const sum = (a: ArrayLike<number>, stride = 1, k = 0) => { let s = 0; for (let i = k; i < a.length; i += stride) s += a[i]; return s; };
const close = (got: number, exp: number, rel = 1e-5) => expect(Math.abs(got - exp)).toBeLessThanOrEqual(Math.max(1e-3, Math.abs(exp) * rel));

describe('Curbside island look 1:1 vs the original', () => {
  for (const id of MAPS) {
    const map = load(id);
    const exp = fixture[id];
    const g = graphFromMap(map);

    it(`${id}: the road graph (node discs, edge lengths) is the original's`, () => {
      expect(g.nodes.map((n) => +n.radius.toFixed(4))).toEqual(exp.nodeRadii);
      g.edges.forEach((e, i) => close(e.length, exp.edgeLengths[i], 1e-6));
    });

    it(`${id}: the paving (roads, junctions, sidewalks, pads; markings' coordinates) is the original's`, () => {
      const b = buildPavingGeometry(g, map.pads ?? [], g.cityStreets);
      const p = exp.paving;
      expect(b.pos.length / 3).toBe(p.verts);
      expect(b.layers.flat().length / 3).toBe(p.tris);
      close(sum(b.pos, 3, 0), p.sumX);
      close(sum(b.pos, 3, 2), p.sumZ);
      for (let k = 0; k < 4; k++) {
        close(sum(b.a0, 4, k), p.aSurf[k]);
        close(sum(b.a1, 4, k), p.aRoad[k]);
        close(sum(b.a2, 4, k), p.aStops[k]);
        close(sum(b.a3, 4, k), p.aMarks[k]);
      }
      expect([0, 1, 2, 3, 4, 5].map((k) => b.a0.filter((v, i) => i % 4 === 0 && v === k).length)).toEqual(p.kinds);
    });

    it(`${id}: the island buildings (walls, roofs, piers, rooftop units, signs) are the original's`, () => {
      const country = map.surfaces.some((s) => ['woods', 'meadow', 'gravel', 'dirt', 'mountain', 'gorge'].includes(s.kind));
      const plan = planIslandBuildings(map, country);
      const col = new THREE.Color();
      const rows = (list: typeof plan.boxes) => list.map((b) => {
        const w = col.set(b.wall).toArray();
        const r = col.set(b.roof).toArray();
        return [b.x, b.y, b.z, b.w, b.h, b.d, b.kind, b.seed, b.hip ?? 0, b.solar ?? 0, ...w, ...r].map((v) => +(+v).toFixed(4));
      });
      const cmp = (got: number[][], want: number[][]) => {
        expect(got.length).toBe(want.length);
        got.forEach((row, i) => row.forEach((v, k) => expect(Math.abs(v - want[i][k])).toBeLessThan(2e-3)));
      };
      cmp(rows(plan.boxes), exp.walls);
      cmp(rows(plan.gables), exp.roofs);
      expect(plan.signs.length).toBe(exp.signs);
    });

    it(`${id}: the ground's field (coast, sand, the country's grounds stamped) is the original's`, () => {
      const f = bakeMapField(map, g);
      const e = exp.field;
      expect([f.minX, f.minZ, f.cell, f.cols, f.rows]).toEqual([e.minX, e.minZ, e.cell, e.cols, e.rows]);
      close(sum(f.coast), e.coastSum, 1e-4);
      close(sum(f.sand), e.sandSum, 1e-4);
      expect(f.rural ? Array.from({ length: 8 }, (_, k) => f.rural!.filter((v) => v === k).length) : null).toEqual(e.rural);
    });

    it(`${id}: the moored boats, lighthouse, firehouse and police sign stand where the original's do`, () => {
      const want = exp.landmarks.filter((l: unknown[]) => ['boat_cruiser', 'boat_skiff', 'lighthouse', 'fire_station', 'police_sign'].includes(l[0] as string));
      const got = planIslandLandmarks(map);
      expect(got.map((p) => p.kind).sort()).toEqual(want.map((l: unknown[]) => l[0]).sort());
      for (const w of want) {
        const m = got.find((p) => p.kind === w[0] && Math.hypot(p.x - w[1], p.z - w[2]) < 1e-3);
        expect(m, `${w[0]} at ${w[1]}, ${w[2]}`).toBeDefined();
        // The lighthouse turns seaward by the coast field's slope (the port's: the outline's exact distance).
        if (w[0] !== 'lighthouse') expect(Math.abs(m!.heading - w[4])).toBeLessThan(1e-3);
        expect(Math.abs(m!.scale - w[5])).toBeLessThan(1e-3);
      }
    });
  }

  it("northridge: the mountains' foot (cliffs, talus, crags) and the forest are the original's", () => {
    const map = load('northridge');
    const g = graphFromMap(map);
    const shapes = map.surfaces.map((s) => ({ kind: s.kind, poly: Float32Array.from(s.poly.flat()) }));
    const decks = g.edges.filter((E) => E.deck && E.access === 'open');
    const relief = bakeRelief(shapes, (x, z) => decks.some((E) => E.xs.some((ex, i) => Math.hypot(ex - x, E.zs[i] - z) < E.width / 2 + 0.5)))!;
    const bounds = islandBounds(map, g);
    const foot = dressMountainFoot(relief, bounds, (map.props ?? []).filter((p) => p.kind === 'tunnel_portal' || p.kind === 'mine_entrance'));
    const want = fixture.northridge.landmarks.filter((l: unknown[]) => ['cliff_face', 'cliff_face_b', 'talus', 'crag'].includes(l[0] as string));
    expect(foot.length).toBe(want.length);
    foot.forEach((p, i) => {
      expect(p.kind).toBe(want[i][0]);
      [p.x, p.z, p.y, p.heading, p.sx, p.sy, p.sz].forEach((v, k) => expect(Math.abs(v - want[i][k + 1])).toBeLessThan(2e-3));
    });
    // The forest: the original keeps clear of its clutter and power poles too (placed at load, not in the map file):
    // the port's scatter, from the map's own props, lands within a few per cent of its counts, kind by kind.
    const forest = scatterForest(forestIsland(map, g, bounds), bakeMapField(map, g), relief, map.seed)!;
    const counts: Record<string, number> = {};
    for (let i = 0; i < forest.trees.count; i++) counts[FOREST_KINDS[forest.trees.kind[i]]] = (counts[FOREST_KINDS[forest.trees.kind[i]]] ?? 0) + 1;
    for (let i = 0; i < forest.under.count; i++) counts[UNDER_KINDS[forest.under.kind[i]]] = (counts[UNDER_KINDS[forest.under.kind[i]]] ?? 0) + 1;
    const e = fixture.northridge.forest;
    expect(Math.abs(forest.trees.count - e.trees) / e.trees).toBeLessThan(0.04);
    expect(Math.abs(forest.under.count - e.under) / e.under).toBeLessThan(0.04);
    for (const [k, n] of Object.entries(e.kinds as Record<string, number>)) expect(Math.abs((counts[k] ?? 0) - n), k).toBeLessThanOrEqual(Math.max(12, n * 0.08));
  });

  describe('the side-by-side spots', () => {
    it('lowkey-houses (−395, 72): the lot builds a Key West cottage with a pitched shingle roof and solar panels; the motel behind', () => {
      const map = load('lowkey');
      const plan = planIslandBuildings(map, false);
      const lot = map.lots.find((l) => Math.hypot(l.x + 398.31, l.z - 74.2) < 0.01)!;
      const walls = plan.boxes.find((b) => b.x === lot.x && b.z === lot.z)!;
      expect(walls.kind).toBe(0);
      expect(walls.wall).toBe('#d9c2ef');
      const roof = plan.gables.find((b) => b.x === lot.x && b.z === lot.z)!;
      expect(roof.h).toBeGreaterThan(1.6);
      expect(roof.seed).toBeGreaterThan(0.5);
      expect(roof.solar).toBe(1);
      expect(roof.roof).toBe('#7e5a44');
      const motel = map.lots.find((l) => l.kind === 'motel')!;
      expect(plan.boxes.find((b) => b.x === motel.x && b.z === motel.z)!.kind).toBe(2);
    });

    it('lowkey-town (−51, −10): the boulevard (24 m, a 4 m grass median, two lanes each way) with its crossings and sidewalks', () => {
      const g = graphFromMap(load('lowkey'));
      const hit = g.nearest(-51, -10, 40, { edge: 0, s: 0, lateral: 0, dist: 0, node: -1 })!;
      const E = g.edges[hit.edge];
      expect([E.kind, E.width, E.median, E.lanes]).toEqual(['boulevard', 24, 4, 2]);
      const b = buildPavingGeometry(g, [], false);
      const walks = b.a0.filter((v, i) => i % 4 === 0 && v === 2).length;
      expect(walks).toBe(fixture.lowkey.paving.kinds[2]);
    });

    it('lowkey-slips (237, −161): piers of deck and posts only (no slabs), the boats moored in the slips', () => {
      const map = load('lowkey');
      const plan = planIslandBuildings(map, false);
      // Within the shot (the slips' water between the piers), nothing but the piers' wood.
      const near = plan.boxes.filter((b) => Math.hypot(b.x - 237, b.z + 161) < 18);
      expect(near.length).toBeGreaterThan(4);
      expect(near.every((b) => b.kind === 6)).toBe(true);
      expect(new Set(near.map((b) => b.wall))).toEqual(new Set(['#9a7656', '#6e5440']));
      const boats = planIslandLandmarks(map).filter((p) => p.kind.startsWith('boat_') && Math.hypot(p.x - 237, p.z + 161) < 40);
      expect(boats.length).toBeGreaterThanOrEqual(2);
    });

    it('northridge-farm (−330, 600): packed dirt under the barn and silo', () => {
      const map = load('northridge');
      const f = bakeMapField(map, graphFromMap(map));
      expect(ruralAt(f, -330, 600)).toBe(RURAL.dirt);
      expect((map.props ?? []).filter((p) => Math.hypot(p.x + 330, p.z - 600) < 20).map((p) => p.kind).sort()).toEqual(['barn', 'silo']);
    });

    it("northridge-ski (−939, 135): the mountain's cliff faces beside the lodge", () => {
      const map = load('northridge');
      const g = graphFromMap(map);
      const relief = bakeRelief(map.surfaces.map((s) => ({ kind: s.kind, poly: Float32Array.from(s.poly.flat()) })))!;
      const foot = dressMountainFoot(relief, islandBounds(map, g));
      expect(foot.filter((p) => p.kind.startsWith('cliff_face') && Math.hypot(p.x + 939, p.z - 135) < 45).length).toBeGreaterThan(0);
    });

    it('city-noon-downtown (0, 32): STOP and BUS painted on the lanes, stop lines, the car park beside', () => {
      const map = load('city');
      const g = graphFromMap(map);
      const b = buildPavingGeometry(g, [], true);
      // The street through the spot (its road vertices carry the edge in aMarks.w).
      const e = g.nearest(0, 32, 20, { edge: 0, s: 0, lateral: 0, dist: 0, node: -1 })!.edge;
      const words = new Set<string>();
      for (let i = 0; i < b.pos.length / 3; i++) {
        if (b.a0[i * 4] !== 0 || b.a3[i * 4 + 3] !== e % 4096) continue;
        for (const code of [b.a3[i * 4 + 2] % 64, Math.floor(b.a3[i * 4 + 2] / 64)]) {
          const word = Math.floor(code / 6) - 1;
          if (word >= 0) words.add(ROAD_WORDS[word]);
        }
        expect(b.a2[i * 4] > 0 || b.a2[i * 4 + 1] > 0).toBe(true);
      }
      expect([...words].sort()).toEqual(['BUS', 'STOP']);
      expect(map.surfaces.some((s) => s.kind === 'carpark' && s.poly.some(([x, z]) => Math.hypot(x + 30, z - 32) < 40))).toBe(true);
    });

    it('testlake-lake (75, 75): the bridge drawn with its edge lines and concrete parapets', () => {
      const g = graphFromMap(load('testlake'));
      const b = new Builder();
      buildDecks(b, g);
      const concrete = b.a0.filter((v, i) => i % 4 === 0 && v === K_CONCRETE).length;
      expect(concrete).toBeGreaterThan(100);
      expect(g.raised.length).toBe(2);
    });
  });
});
