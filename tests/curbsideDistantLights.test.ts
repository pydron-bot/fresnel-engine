import { readFileSync } from 'node:fs';
import * as THREE from 'three/webgpu';
import { describe, expect, it } from 'vitest';
import { BEACON, DistantLights, DistantTraffic, distantMap, LIGHTHOUSE, planDistantLights } from '../examples/curbside-city/distantLights';
import { graphFromMap } from '../examples/curbside-city/island/islandMap';
import { bakeRelief } from '../examples/curbside-city/island/relief';
import { lampHeads } from '../src/world/lampField';
import type { CityMapFile } from '../src/kits/urban/index';
import { compileNodeMaterial } from './fixtures/nodeShaders';

const file = (id: string) => JSON.parse(readFileSync(`examples/public/assets/curbside/maps/${id}.json`, 'utf8')) as CityMapFile;
const planOf = (id: string) => {
  const map = file(id);
  const lamps = lampHeads((map.props ?? []).filter((p) => p.kind === 'streetlamp'));
  const relief = bakeRelief(map.surfaces.map((s) => ({ kind: s.kind, poly: Float32Array.from(s.poly.flat()) })));
  return { map, lamps, input: { map: distantMap(map), lamps, relief } };
};

describe('distant lights', () => {
  it('light every lamp, some windows and what the roads out lead to, the same each time', () => {
    for (const id of ['lowkey', 'northridge', 'city', 'testlake']) {
      const { map, lamps, input } = planOf(id);
      const plan = planDistantLights(input);
      expect(planDistantLights(input)).toEqual(plan);
      expect(plan.lights.length).toBeGreaterThan(lamps.length / 2 + map.lots.length * 0.4);
      expect(plan.lights.length).toBeLessThan(9000);
      for (const l of plan.lights) expect([l.x, l.y, l.z, l.r, l.g, l.b, l.size].every(Number.isFinite)).toBe(true);
      expect(plan.outlines.length > 0).toBe(id !== 'testlake');
    }
  });

  it('sets the City beyond Low Key’s western causeway, and masts on Northridge’s mountains', () => {
    const low = planDistantLights(planOf('lowkey').input);
    expect(low.outlines.filter((o) => o.taper === 0).every((o) => o.x < -1800)).toBe(true);
    expect(low.lights.some((l) => l.kind === LIGHTHOUSE)).toBe(true);
    const ridge = planDistantLights(planOf('northridge').input);
    expect(ridge.lights.filter((l) => l.kind === BEACON && l.y > 60).length).toBeGreaterThanOrEqual(3);
  });

  it('keeps the traffic on open roads, the right way along one-way streets', () => {
    for (const id of ['city', 'northridge']) {
      const graph = graphFromMap(file(id));
      const traffic = new DistantTraffic(graph, 60, 7);
      expect(traffic.cars.length).toBeGreaterThan(20);
      for (let t = 0; t < 2400; t++) traffic.step(0.1);
      traffic.cars.forEach((c, i) => {
        const e = graph.edges[c.edge];
        expect(e.access).toBe('open');
        if (e.oneway) expect(c.back).toBe(e.oneway === 1 ? 0 : 1);
        const p = traffic.at(i);
        const hit = graph.nearest(p.x, p.z, 40, { edge: -1, s: 0, lateral: 0, dist: 0, node: -1 }, p.y);
        expect(hit?.dist).toBeLessThan(e.width);
      });
    }
  });

  it('compiles for both backends, and draws only in a low view with the air clear, the lights only at night', () => {
    const { map, input } = planOf('lowkey');
    const lights = new DistantLights(input, graphFromMap(map), true);
    const scene = new THREE.Scene().add(lights.group);
    const camera = new THREE.PerspectiveCamera(60, 16 / 9, 0.1, 160);
    camera.position.set(0, 4, 0);
    for (const mesh of lights.group.children) for (const b of ['wgsl', 'glsl'] as const) expect(compileNodeMaterial(mesh, scene, camera, b).vertex.length).toBeGreaterThan(100);
    const [quads, outlines] = lights.group.children;
    lights.update(0.1, camera, new THREE.Fog(0x140f2a, 46, 150), 1, true, 480);
    expect([lights.group.visible, quads.visible, outlines.visible]).toEqual([true, true, true]);
    lights.update(0.1, camera, new THREE.Fog(0xa2c4ea, 140, 390), 0, true, 480);
    expect([lights.group.visible, quads.visible]).toEqual([true, false]);
    lights.update(0.1, camera, new THREE.Fog(0x140f2a, 46, 150), 1, false, 480);
    expect(lights.group.visible).toBe(false);
    lights.update(0.1, camera, new THREE.Fog(0x140f2a, 10, 60), 1, true, 480);
    expect(lights.group.visible).toBe(false);
    lights.dispose();
  });
});
