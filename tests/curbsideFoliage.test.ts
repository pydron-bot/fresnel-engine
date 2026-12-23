import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { FOLIAGE_KINDS } from '../src/webgpu/index';
import { groundAt, planFoliage, type FoliagePlan, type FoliageSite } from '../examples/curbside-city/foliage/plan';
import { bakeMapField, islandBounds } from '../examples/curbside-city/island/islandGround';
import { forestIsland, forestSolids, scatterForest } from '../examples/curbside-city/island/forest';
import { graphFromMap } from '../examples/curbside-city/island/islandMap';
import { bakeRelief } from '../examples/curbside-city/island/relief';
import { PLACES, PLACE_IDS } from '../examples/curbside-city/places/index';
import type { CityMapFile } from '../src/kits/urban/index';

const load = (id: string) => JSON.parse(readFileSync(id === 'city' ? 'examples/curbside-city/maps/city.json' : `examples/public/assets/curbside/maps/${id}.json`, 'utf8')) as CityMapFile;
const cache = new Map<string, { site: FoliageSite; plan: FoliagePlan }>();
function planted(id: (typeof PLACE_IDS)[number]) {
  let c = cache.get(id);
  if (!c) {
    const map = load(id), graph = graphFromMap(map), field = bakeMapField(map, graph);
    const relief = field.rural ? bakeRelief(map.surfaces.map((s) => ({ kind: s.kind, poly: Float32Array.from(s.poly.flat()) }))) : null;
    const forest = scatterForest(forestIsland(map, graph, islandBounds(map, graph)), field, relief, map.seed);
    const site: FoliageSite = { map, props: map.props ?? [], graph, field, forest };
    cache.set(id, (c = { site, plan: planFoliage(PLACES[id].foliage!, site) }));
  }
  return c;
}

describe('what grows on Curbside’s maps', () => {
  it.each(PLACE_IDS)('%s: every plant it names stands where the map has it, and nothing stands in a road or a wall', (id) => {
    const { site, plan } = planted(id), spec = PLACES[id].foliage!;
    const named = site.props.filter((p) => p.kind in spec.standIns);
    named.forEach((p, i) => { expect([plan.plants[i].x, plan.plants[i].z]).toEqual([p.x, p.z]); });
    const hit = { edge: 0, s: 0, lateral: 0, dist: 0, node: -1 };
    for (const s of plan.solids) {
      const h = site.graph.nearest(s.x, s.z, 30, hit);
      if (h) expect(h.dist - site.graph.edges[h.edge].width / 2, `${id} ${s.x},${s.z}`).toBeGreaterThan(s.shape === 'circle' ? s.r - 0.1 : 0);
      for (const l of site.map.lots) {
        const dx = s.x - l.x, dz = s.z - l.z, c = Math.cos(l.rot), sn = Math.sin(l.rot);
        if (Math.abs(dx * c - dz * sn) < l.w / 2 && Math.abs(dx * sn + dz * c) < l.d / 2) throw new Error(`${id}: something grows inside the lot at ${l.x}, ${l.z}`);
      }
      expect(groundAt(site, s.x, s.z)).not.toBe('sea');
    }
    for (const p of plan.plants) if (!Number.isFinite(p.x + p.y + p.z + p.scale + p.turn) || p.scale <= 0) throw new Error(`${id}: a ${p.kind} is nowhere`);
  });

  it('is the same every time', () => {
    const { site, plan } = planted('sterling');
    const again = planFoliage(PLACES.sterling.foliage!, site);
    expect(again.plants).toEqual(plan.plants);
    expect(again.cover!(32, 64, 32, 1)).toEqual(plan.cover!(32, 64, 32, 1));
  });

  it('grows Northridge’s stands on the trunks its colliders have', () => {
    const { site, plan } = planted('northridge');
    const trunks = new Set(forestSolids(site.forest!, []).filter((s) => s.shape === 'circle').map((s) => `${s.x.toFixed(2)},${s.z.toFixed(2)}`));
    const trees = plan.plants.filter((p) => FOLIAGE_KINDS[p.kind].tree);
    expect(trees.length).toBeGreaterThan(20_000);
    const off = trees.filter((t) => !trunks.has(`${t.x.toFixed(2)},${t.z.toFixed(2)}`));
    expect(off.length).toBe(0);
  });

  it('covers lawns, and leaves roads, walls and the City’s park paths bare', () => {
    for (const id of PLACE_IDS) {
      const { site, plan } = planted(id), hit = { edge: 0, s: 0, lateral: 0, dist: 0, node: -1 };
      const start = load(id).places.spawn, grown: { x: number; z: number }[] = [];
      for (let z = -8; z < 8; z++) for (let x = -8; x < 8; x++) grown.push(...plan.cover!(Math.floor(start.x / 32 + x) * 32, Math.floor(start.z / 32 + z) * 32, 32, 1));
      expect(grown.length, id).toBeGreaterThan(200);
      for (const g of grown) {
        const h = site.graph.nearest(g.x, g.z, 24, hit);
        if (h) expect(h.dist, id).toBeGreaterThan(site.graph.edges[h.edge].width / 2);
      }
      if (id !== 'city') continue;
      for (const s of site.map.surfaces.filter((q) => q.kind === 'park' && q.poly.length === 4)) {
        const cx = (s.poly[0][0] + s.poly[2][0]) / 2, cz = (s.poly[0][1] + s.poly[2][1]) / 2;
        for (const g of grown) if (Math.hypot(g.x - cx, g.z - cz) < 5.6) throw new Error(`grass on the bed at ${cx}, ${cz}`);
      }
    }
  });
});
