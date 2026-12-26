import { readFileSync } from 'node:fs';
import * as THREE from 'three/webgpu';
import { describe, expect, it } from 'vitest';
import { BEACON, DistantLights, DistantTraffic, distantMap, LIGHTHOUSE, planDistantLights, Rooftops } from '../examples/curbside-city/distantLights';
import { graphFromMap } from '../examples/curbside-city/island/islandMap';
import { bakeRelief } from '../examples/curbside-city/island/relief';
import { bakeMapField } from '../examples/curbside-city/island/islandGround';
import { coastDistance } from '../examples/curbside-city/island/islandField';
import { getMapLotHeight } from '../src/kits/urban/index';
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

  it('hides what stands behind a building, and nothing that stands over it, beside it or before it', () => {
    const roofs = new Rooftops([{ x: 0, z: 0, w: 20, d: 12, h: 10 }, { x: 100, z: 0, rot: Math.PI / 4, w: 30, d: 8, h: 30 }]);
    const eye = { x: 0, y: 4, z: -200 };
    expect(roofs.sees(eye, 0, 5, 20)).toBe(false);
    expect(roofs.sees(eye, 0, 14, 20)).toBe(true);
    expect(roofs.sees(eye, 24, 5, 20)).toBe(true);
    expect(roofs.sees(eye, 0, 5, -20)).toBe(true);
    // From the air, over it.
    expect(roofs.sees({ x: 0, y: 150, z: -200 }, 0, 5, 40)).toBe(true);
    // A window: from its own side, and from behind the house.
    expect(roofs.sees(eye, 3, 3, -6.4)).toBe(true);
    expect(roofs.sees({ x: 0, y: 4, z: 200 }, 3, 3, -6.4)).toBe(false);
    expect(new Rooftops([]).sees(eye, 0, 5, 20)).toBe(true);
  });

  it('leaves no unbroken bar of light on the shore of a town seen from the sea', () => {
    for (const id of ['city', 'lowkey', 'palmera', 'sterling']) {
      const map = file(id), graph = graphFromMap(map), field = bakeMapField(map, graph);
      const heightOf = id === 'city' ? (i: number) => getMapLotHeight(map.lots[i] as never) : undefined;
      const lamps = lampHeads((map.props ?? []).filter((p) => p.kind === 'streetlamp'));
      const { lights } = planDistantLights({ map: distantMap(map), lamps, heightOf });
      const roofs = new Rooftops(distantMap(map).lots, heightOf);
      const pixel = (2 * Math.tan(Math.PI / 6)) / 720, round = Math.round((2 * Math.PI) / pixel);
      const xs = graph.nodes.map((n) => n.x), zs = graph.nodes.map((n) => n.z);
      const bars = { all: 0, seen: 0 };
      for (let x = Math.min(...xs) - 300; x < Math.max(...xs) + 300; x += 110) for (let z = Math.min(...zs) - 300; z < Math.max(...zs) + 300; z += 110) {
        const out = -coastDistance(field, x, z), eye = { x, y: 5, z };
        if (out < 60 || out > 400) continue;
        for (const which of ['all', 'seen'] as const) {
          // All of them added up, as it was once; and as they are drawn, where the brightest counts.
          const row = new Float32Array(round);
          for (const l of lights) {
            const dx = l.x - x, dz = l.z - z, d = Math.hypot(dx, dz);
            if (d < 100 || Math.abs(l.y - 5) > 0.02 * d || (which === 'seen' && !roofs.sees(eye, l.x, l.y, l.z))) continue;
            const small = l.size / d / (1.6 * pixel), r = 0.88 * Math.max(1, small), at = (Math.atan2(dx, dz) + Math.PI) / pixel;
            for (let q = Math.ceil(at - r); q < at + r; q++) {
              const o = (q + round) % round, far = l.r * Math.exp(-d / 2600);
              row[o] = which === 'all' ? row[o] + far : Math.max(row[o], far * Math.min(1, small));
            }
          }
          let run = 0;
          for (let q = 0; q < 2 * round; q++) bars[which] = Math.max(bars[which], (run = row[q % round] > 1.05 ? run + 1 : 0));
        }
      }
      // Pixels in a picture 720 high.
      expect(bars.seen, id).toBeLessThan(16);
      if (id === 'city') expect(bars.all).toBeGreaterThan(100);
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
