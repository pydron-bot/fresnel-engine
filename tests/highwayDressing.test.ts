import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import * as THREE from 'three/webgpu';
import type { CityMapFile } from '../src/kits/urban/index';
import { graphFromMap } from '../examples/curbside-city/island/islandMap';
import { bakeMapField, islandBounds } from '../examples/curbside-city/island/islandGround';
import { forestIsland, scatterForest } from '../examples/curbside-city/island/forest';
import { buildPavingGeometry, markHighwayJunctions } from '../examples/curbside-city/island/islandPaving';
import { bakeRelief } from '../examples/curbside-city/island/relief';
import { BARRIER_OUT, createHighwayDressing, cutAt, highwaySolids, liftForest, planHighway } from '../examples/curbside-city/island/highwayDressing';

const load = (id: string) => JSON.parse(readFileSync(resolve(__dirname, `../examples/public/assets/curbside/maps/${id}.json`), 'utf8')) as CityMapFile;

describe("Northridge's highway roadside", () => {
  const map = load('northridge');
  const g = graphFromMap(map);
  const relief = bakeRelief(map.surfaces.map((s) => ({ kind: s.kind, poly: Float32Array.from(s.poly.flat()) })));
  const plan = planHighway(map, g, relief);
  const solids = highwaySolids(plan, g);
  /** Is (x, z) within `gap` of any barrier or cut? */
  const hit = (x: number, z: number, gap: number) => solids.some((b) => {
    if (b.shape !== 'box') return false;
    const dx = x - b.x, dz = z - b.z, c = Math.cos(b.heading), s = Math.sin(b.heading);
    return Math.abs(dx * c - dz * s) < b.hx + gap && Math.abs(dx * s + dz * c) < b.hz + gap;
  });

  it('has rail, cable and cuts, on highways only, the same every load', () => {
    expect(plan.barriers.some((b) => b.type === 'rail')).toBe(true);
    expect(plan.barriers.some((b) => b.type === 'cable')).toBe(true);
    expect(plan.cuts.length).toBeGreaterThan(8);
    for (const r of [...plan.barriers, ...plan.cuts]) expect(g.edges[r.edge].kind).toBe('highway');
    expect(planHighway(map, g, relief)).toEqual(plan);
  });

  it('leaves every road, and the verge people walk, clear', () => {
    const P = { x: 0, z: 0, tx: 0, tz: 1 };
    g.edges.forEach((E, e) => {
      const outs = E.kind === 'highway' ? [0, E.width / 2, E.width / 2 + 1.55] : [0, E.width / 2];
      for (let s = 0; s <= E.length; s += 4) {
        g.centre(e, s, P);
        for (const out of outs) for (const side of [-1, 1]) {
          expect(hit(P.x - P.tz * out * side, P.z + P.tx * out * side, 0.4), `edge ${e} at ${s}`).toBe(false);
        }
      }
    });
    expect(BARRIER_OUT).toBeGreaterThan(2.2);
  });

  it('blocks no home, driveway, parked car, pickup or prop', () => {
    for (const l of [...map.lots, ...(map.pads ?? [])]) expect(hit(l.x, l.z, 1)).toBe(false);
    for (const p of (map as unknown as { parking: Array<{ x: number; z: number }> }).parking) expect(hit(p.x, p.z, 1)).toBe(false);
    for (const p of (map as unknown as { content: { packages: Array<{ x: number; z: number }> } }).content.packages) expect(hit(p.x, p.z, 1)).toBe(false);
    for (const p of map.props ?? []) if (p.kind !== 'delineator') expect(hit(p.x, p.z, 0.5), p.kind).toBe(false);
  });

  it('carries the forest up onto the cuts, and leaves the rest where it was', () => {
    const forest = scatterForest(forestIsland(map, g, islandBounds(map, g)), bakeMapField(map, g), relief, map.seed)!;
    const before = forest.trees.count;
    liftForest(forest, plan, g);
    let lifted = 0;
    for (let i = 0; i < forest.trees.count; i++) {
      const c = cutAt(plan, g, forest.trees.x[i], forest.trees.z[i]);
      if (!c) continue;
      expect(c.out).toBeGreaterThan(6);
      expect(Math.abs(forest.trees.y[i] - c.height + 0.25)).toBeLessThan(0.6);
      lifted++;
    }
    expect(lifted).toBeGreaterThan(100);
    expect(Math.abs(forest.trees.count - before)).toBeLessThan(600);
  });

  it('draws in few triangles, finite, the shoulder facing up', () => {
    const d = createHighwayDressing(g, plan, true);
    let tris = 0;
    for (const o of d.group.children) {
      const geo = (o as THREE.Mesh).geometry;
      expect(Array.from(geo.attributes.position.array).every(Number.isFinite)).toBe(true);
      tris += (geo.index?.count ?? geo.attributes.position.count) / 3;
    }
    expect(tris).toBeLessThan(45000);
    const verge = (d.group.getObjectByName('highway-verge') as THREE.Mesh).geometry;
    const v = [0, 1, 2].map((k) => new THREE.Vector3().fromBufferAttribute(verge.attributes.position as THREE.BufferAttribute, verge.index!.getX(k)));
    expect(v[1].sub(v[0]).cross(v[2].sub(v[0])).y).toBeGreaterThan(0);
    d.dispose();
  });

  it('lays no verge over a bridge or through a tunnel, where there is no land beside the road', () => {
    const E = plan.roads.map((e) => g.edges[e]).reduce((a, b) => (b.length > a.length ? b : a)), i = Math.floor(E.xs.length / 2), j = i + 14;
    const from: [number, number] = [E.xs[i], E.zs[i]], to: [number, number] = [E.xs[j], E.zs[j]], long = Math.hypot(to[0] - from[0], to[1] - from[1]);
    const sides = (spans?: { id: string; from: [number, number]; to: [number, number]; width: number }[]) => {
      const d = createHighwayDressing(g, plan, false, spans), geo = (d.group.getObjectByName('highway-verge') as THREE.Mesh).geometry, p = geo.attributes.position, mid = new THREE.Vector3();
      let near = 0;
      for (let t = 0; t < geo.index!.count; t += 3) {
        mid.set(0, 0, 0);
        for (let k = 0; k < 3; k++) mid.add(new THREE.Vector3().fromBufferAttribute(p as THREE.BufferAttribute, geo.index!.getX(t + k)));
        mid.divideScalar(3);
        const dx = mid.x - from[0], dz = mid.z - from[1], ux = (to[0] - from[0]) / long, uz = (to[1] - from[1]) / long, along = dx * ux + dz * uz;
        // (The road bends a little: what flanks its ends may lean past them.)
        if (along > 3 && along < long - 3 && Math.abs(dx * uz - dz * ux) < E.width / 2 + 6) near++;
      }
      d.dispose();
      return near;
    };
    expect(sides()).toBeGreaterThan(4);
    expect(sides([{ id: 'bridge', from, to, width: E.width + 20 }])).toBe(0);
  });

  it("marks the highway's own junctions, not the town's, and changes nothing else in the paving", () => {
    const a = buildPavingGeometry(g, map.pads ?? [], false);
    const b = buildPavingGeometry(g, map.pads ?? [], false);
    markHighwayJunctions(b, g);
    expect([b.pos, b.a0, b.a1, b.a3]).toEqual([a.pos, a.a0, a.a1, a.a3]);
    const marked = (x: number, z: number) => {
      for (let i = 0; i < b.pos.length / 3; i++) if (b.a0[i * 4] === 1 && Math.hypot(b.pos[i * 3] - x, b.pos[i * 3 + 2] - z) < 1e-3) return b.a2[i * 4];
      return -1;
    };
    expect(marked(28, -355)).toBe(1);
    expect(marked(0, 60)).toBe(0);
  });

  it('a map without highways has none of it', () => {
    const low = load('lowkey');
    expect(planHighway(low, graphFromMap(low), null)).toEqual({ roads: [], barriers: [], cuts: [] });
  });
});
