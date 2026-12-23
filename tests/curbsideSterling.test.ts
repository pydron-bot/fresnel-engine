import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import type { Mesh } from 'three/webgpu';
import type { CityMapFile } from '../src/world/cityMap';
import { withCausewayShapeNodes } from '../examples/curbside-city/bridges';
import { planIslandBuildings } from '../examples/curbside-city/island/islandBuildings';
import { graphFromMap } from '../examples/curbside-city/island/islandMap';
import { cranes, dockSites, stacks } from '../examples/curbside-city/sterling';
import { readMap } from '../examples/curbside-city/workshop/roads';

const base = 'examples/public/assets/curbside/';
const port = readMap(readFileSync(base + 'maps/sterling.json', 'utf8'));
const map = port as unknown as CityMapFile;
describe('Port Sterling', () => {
  it('ships the full baked kit with bounded bytes and vertex shading', async () => {
    const bytes = readFileSync(base + 'harbor.glb');
    expect(bytes.byteLength).toBeLessThan(320 * 1024);
    const { scene } = await new GLTFLoader().parseAsync(Uint8Array.from(bytes).buffer, '');
    for (const name of [
      'Gantry',
      'Spreader',
      'Tower',
      'Freighter',
      'Dockhand',
      'Broom',
      'Parcel',
      ...Array.from({ length: 5 }, (_, i) => 'Ribs' + i),
      ...dockSites.map((s) => s[0]),
      'Box0',
      'Box1',
      'Box2',
      'Box3',
      'Box4',
    ]) {
      const geo = (scene.getObjectByName(name) as Mesh).geometry;
      expect(geo.hasAttribute('color')).toBe(true);
      expect(geo.index).toBeTruthy();
    }
  });
  it('keeps cargo and crane feet clear of the roads and maps curved traffic lanes', () => {
    const graph = graphFromMap(map);
    for (const [x, z] of [...cranes, ...stacks.map((s) => [s.x, s.z])]) {
      for (const dx of [-6, 6]) for (const dz of [-6, 6]) expect(graph.onRoad(x + dx, z + dz)).toBe(false);
    }
    for (const [name, x, z, w, d] of dockSites) {
      for (const dx of [-w / 2, w / 2 + (name === 'Delivery' ? 3 : 0)])
        for (const dz of [-d / 2, d / 2]) {
          expect(graph.onRoad(x + dx, z + dz)).toBe(false);
        }
      for (const l of map.lots)
        expect(Math.abs(x - l.x) > (w + l.w) / 2 || Math.abs(z - l.z) > (d + l.d) / 2).toBe(true);
    }
    expect(withCausewayShapeNodes(map).nodes.length).toBeGreaterThan(map.roads.nodes.length);
    expect(planIslandBuildings(map, false).signs.length).toBeGreaterThanOrEqual(28);
  });
});
