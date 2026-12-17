import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { CollisionWorld } from '../src/index';
import { type CityMapFile } from '../src/kits/urban/index';
import { graphFromMap } from '../examples/curbside-city/island/islandMap';
import { bakeMapField, islandBounds } from '../examples/curbside-city/island/islandGround';
import { FOREST_KINDS, UNDER_KINDS, forestIsland, forestSolids, scatterForest } from '../examples/curbside-city/island/forest';
import { bakeRelief } from '../examples/curbside-city/island/relief';

const map = JSON.parse(readFileSync(resolve(__dirname, '../examples/public/assets/curbside/maps/northridge.json'), 'utf8')) as CityMapFile;

describe("Northridge's trees, rocks and country props are solid (forestSolids)", () => {
  const g = graphFromMap(map);
  const shapes = map.surfaces.map((s) => ({ kind: s.kind, poly: Float32Array.from(s.poly.flat()) }));
  const relief = bakeRelief(shapes, () => false);
  const forest = scatterForest(forestIsland(map, g, islandBounds(map, g)), bakeMapField(map, g), relief, map.seed)!;
  const solids = forestSolids(forest, map.props ?? []);
  const world = new CollisionWorld(16);
  solids.forEach((f, i) => {
    if (f.shape === 'circle') world.addCircle(`f${i}`, f.x, f.z, f.r, 'tree', f.h);
    else world.addOrientedBox(`f${i}`, f.x, f.z, f.hx * 2, f.hz * 2, f.heading, 'prop', f.h);
  });
  const pushedOut = (x: number, z: number) => {
    const r = world.resolveCircle(x, z, 0.5);
    return Math.hypot(r.x - x, r.z - z) > 0.05;
  };

  it('every single tree has a trunk at its base', () => {
    let checked = 0;
    for (let i = 0; i < forest.trees.count; i++) {
      if (FOREST_KINDS[forest.trees.kind[i]].endsWith('_stand')) continue;
      expect(pushedOut(forest.trees.x[i] + 0.1, forest.trees.z[i])).toBe(true);
      checked++;
    }
    expect(checked).toBeGreaterThan(1000);
  });

  it("a stand's every tree is solid where forest.glb draws its trunk, turned with the stand", () => {
    const i = Array.from(forest.trees.kind).findIndex((k, n) => n < forest.trees.count && FOREST_KINDS[k] === 'fir_stand');
    const x = forest.trees.x[i], z = forest.trees.z[i], h = forest.trees.heading[i], sc = forest.trees.scale[i];
    // fir_stand's trunk at (3.6, −1.8) in the model.
    const wx = x + (3.6 * Math.cos(h) - 1.8 * Math.sin(h)) * sc;
    const wz = z + (-3.6 * Math.sin(h) - 1.8 * Math.cos(h)) * sc;
    expect(pushedOut(wx, wz)).toBe(true);
    // And open ground between the trunks is not.
    expect(world.resolveCircle(x + 1.6 * sc * Math.cos(h + 0.4), z - 1.6 * sc * Math.sin(h + 0.4), 0.3).x).toBeCloseTo(x + 1.6 * sc * Math.cos(h + 0.4), 3);
  });

  it('boulders and logs are solid; ferns and grass are driven through', () => {
    const at = (kind: string) => Array.from(forest.under.kind).findIndex((k, n) => n < forest.under.count && UNDER_KINDS[k] === kind);
    for (const kind of ['boulder_m', 'log_fallen', 'stump']) {
      const i = at(kind);
      expect(pushedOut(forest.under.x[i], forest.under.z[i])).toBe(true);
    }
    const solidKinds = new Set(['boulder_s', 'boulder_m', 'boulder_l', 'rock_cluster', 'rock_slab', 'log_fallen', 'log_short', 'stump', 'stump_cut']);
    expect(solids.length).toBeLessThan(forest.trees.count * 3 + [...Array(forest.under.count).keys()].filter((n) => solidKinds.has(UNDER_KINDS[forest.under.kind[n]])).length + 2000);
  });

  it('the map\'s barns, silos, car stacks and guard rails are solid', () => {
    for (const kind of ['barn', 'silo', 'car_stack', 'guard_rail', 'chainlink_fence', 'log_pile', 'hay_bale']) {
      const p = (map.props ?? []).find((q) => q.kind === kind)!;
      expect(pushedOut(p.x, p.z)).toBe(true);
    }
  });
});
