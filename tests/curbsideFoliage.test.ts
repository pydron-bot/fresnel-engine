import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { FOLIAGE_KINDS } from '../src/webgpu/index';
import { editedFoliage, groundAt, planFoliage, type FoliagePlan, type FoliageSite } from '../examples/curbside-city/foliage/plan';
import { bakeMapField, islandBounds } from '../examples/curbside-city/island/islandGround';
import { forestIsland, forestSolids, scatterForest } from '../examples/curbside-city/island/forest';
import { graphFromMap } from '../examples/curbside-city/island/islandMap';
import { bakeRelief } from '../examples/curbside-city/island/relief';
import { plantedDistrict } from '../examples/curbside-city/districtPlanting';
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

  it('leaves no plant of the old models beside the new ones', () => {
    // Every kind some place has grown anew: where a map or its district's planting has it, it is grown there too.
    const plants = new Set(PLACE_IDS.flatMap((id) => Object.keys(PLACES[id].foliage!.standIns)));
    for (const id of PLACE_IDS) {
      const old = [...load(id).props ?? [], ...plantedDistrict(id)].map((p) => p.kind).filter((k) => plants.has(k) && !(k in PLACES[id].foliage!.standIns));
      expect([...new Set(old)], id).toEqual([]);
    }
  });

  it('keeps its trunks off the bays, parked cars, telephones and jobs', () => {
    for (const id of PLACE_IDS) {
      const { site: { map }, plan } = planted(id), { places, content } = load(id), { parking = [] } = map;
      const bays = [places.spawn, places.police, places.fire, places.hospital].flatMap((p) => (p ? [p, ...(p as { bays?: typeof p[] }).bays ?? []] : []));
      for (const spot of [...bays, ...places.sprays ?? [], ...parking, ...content?.payphones ?? []]) {
        for (const s of plan.solids) if (Math.hypot(s.x - spot.x, s.z - spot.z) < 2.6) throw new Error(`${id}: something grows at ${s.x}, ${s.z}, where a car or a person has to be`);
      }
    }
  });

  it('plants beds with a hedge round them, woods inside an outline and palms down a median', () => {
    const { site } = planted('lowkey'), at = { x: 0, z: 0, tx: 0, tz: 1 };
    const bed = [[600, 600], [612, 600], [612, 608], [600, 608]] as const, wood = [[-900, 600], [-700, 600], [-700, 760], [-900, 760]] as const;
    const plan = planFoliage({
      season: 'spring', standIns: {},
      beds: [{ outline: bed, every: 1, mix: [['flowers', 1]], tints: [0xff0000], hedge: 0.8 }],
      woods: [{ where: { inside: [wood] }, every: 8, mix: [['fir', 1]], under: { every: 9, mix: [['fallenLog', 1], ['boulderTall', 1]] } }],
      rows: [{ roads: ['boulevard', 'street', 'causeway', 'highway'], every: 12, back: -1, mix: [['palmTall', 1]], tall: [9, 9] }],
    }, site);
    const of = (...kinds: string[]) => plan.plants.filter((p) => kinds.includes(p.kind));
    expect(of('flowers').length).toBeGreaterThan(60);
    for (const p of of('flowers')) { expect(p.x > 600 && p.x < 612 && p.z > 600 && p.z < 608).toBe(true); expect(p.tint).toBe(0xff0000); }
    // Its hedge is drawn where its colliders are, along each side.
    expect(plan.solids.filter((s) => s.shape === 'box' && s.x >= 600)).toHaveLength(4);
    for (const h of of('hedge')) expect(Math.min(Math.abs(h.x - 600), Math.abs(h.x - 612), Math.abs(h.z - 600), Math.abs(h.z - 608))).toBeLessThan(1e-6);
    expect(of('hedge').reduce((run, h) => run + h.scale, 0)).toBeCloseTo(40, 5);
    expect(of('fir').length).toBeGreaterThan(200);
    for (const p of of('fir', 'fallenLog', 'boulderTall')) expect(p.x > -900 && p.x < -700 && p.z > 600 && p.z < 760).toBe(true);
    // Down the middle of roads that have one, and only there.
    const medians = site.graph.edges.filter((e) => e.median >= 1.5);
    for (const p of of('palmTall')) {
      expect(medians.some((e) => { const n = site.graph.edges.indexOf(e); for (let s = 0; s <= e.length; s += 0.5) { site.graph.centre(n, s, at); if (Math.hypot(at.x - p.x, at.z - p.z) < 0.4) return true; } return false; }), `${p.x}, ${p.z}`).toBe(true);
    }
    expect(of('palmTall').length).toBeGreaterThan(20);
  });

  it('lays logs and hedges the way their colliders lie', () => {
    const size = (kind: 'fallenLog' | 'hedge') => { const g = FOLIAGE_KINDS[kind].build(0); g.computeBoundingBox(); const b = g.boundingBox!; return [(b.max.x - b.min.x) / 2, (b.max.z - b.min.z) / 2]; };
    const [across, along] = size('fallenLog'), [run, deep] = size('hedge');
    expect(along).toBeGreaterThan(across * 2);
    expect(along).toBeCloseTo(FOLIAGE_KINDS.fallenLog.radius, 0);
    expect(run).toBeGreaterThan(0.45); expect(run).toBeLessThan(0.75);
    expect(deep).toBeLessThan(0.75);
  });

  it('plants nothing of its own on a map someone edited', () => {
    for (const id of PLACE_IDS) {
      const { site, plan } = planted(id), edited = planFoliage(editedFoliage(PLACES[id].foliage!), site);
      // Woods that go by the map's own grounds follow the edit; no others are left.
      if (PLACES[id].foliage!.wild) expect(edited.solids, id).toEqual(plan.solids);
      else expect(edited.solids, id).toEqual([]);
      expect(edited.plants.length, id).toBeLessThanOrEqual(plan.plants.length);
      expect(edited.cover!(0, 0, 32, 1), id).toEqual(plan.cover!(0, 0, 32, 1));
    }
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
        if (h && !(h.dist > site.graph.edges[h.edge].width / 2)) throw new Error(`${id}: something grows in the road at ${g.x}, ${g.z}`);
      }
      if (id !== 'city') continue;
      for (const s of site.map.surfaces.filter((q) => q.kind === 'park' && q.poly.length === 4)) {
        const cx = (s.poly[0][0] + s.poly[2][0]) / 2, cz = (s.poly[0][1] + s.poly[2][1]) / 2;
        for (const g of grown) if (Math.hypot(g.x - cx, g.z - cz) < 5.6) throw new Error(`grass on the bed at ${cx}, ${cz}`);
      }
    }
  });
});
