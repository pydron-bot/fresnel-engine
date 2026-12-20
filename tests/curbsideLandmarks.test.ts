import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { Box3, type Mesh } from 'three/webgpu';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { RoadGraph } from '../src/ai/roadGraph';
import type { CityMapFile } from '../src/world/cityMap';
import { CurbsideDocument } from '../examples/studio/curbsideDocument';
import { plantedDistrict } from '../examples/curbside-city/districtPlanting';
import { districtPlanting, districtSites, postPosition } from '../examples/curbside-city/districtLandmarks';

const root = 'examples/public/assets/curbside/';
describe('district landmarks', () => {
  it('bakes four original grounded spans, high clearance over the street and bounded foliage', async () => {
    const file = readFileSync(root + 'landmarks.glb');
    expect(file.length).toBeLessThanOrEqual(224 * 1024);
    const { scene } = await new GLTFLoader().parseAsync(Uint8Array.from(file).buffer, '');
    const spans: Record<string, number> = { City: 8.74, Key: 12.74, Ridge: 8.74, Lake: 12.74 };
    const names = [...Object.keys(spans), 'Heath', 'Rushes', 'Yucca'];
    expect(scene.children.map((o) => o.name).sort()).toEqual(names.sort());
    for (const root of scene.children) {
      const mesh = root as Mesh;
      const geometry = mesh.geometry;
      const p = geometry.getAttribute('position');
      const half = spans[mesh.name];
      const box = new Box3().setFromObject(mesh, true);
      expect(Math.abs(box.min.y)).toBeLessThan(0.04);
      expect(geometry.getAttribute('color').count).toBe(p.count);
      expect((geometry.index?.count ?? p.count) / 3).toBeLessThan(half ? 850 : 140);
      if (half) {
        expect(box.max.y).toBeGreaterThan(8);
        for (let i = 0; i < p.count; i++) {
          if (p.getY(i) < 4.5) expect(Math.abs(Math.abs(p.getX(i)) - half)).toBeLessThan(0.47);
        }
      }
    }
  });
  for (const id of ['city', 'testlake', 'lowkey', 'northridge'] as const) {
    it('opens ' + id + ' in Studio and places the added greenery clear of streets and buildings', () => {
      const original = readFileSync(root + 'maps/' + id + '.json', 'utf8');
      const doc = new CurbsideDocument(original);
      const additions = plantedDistrict(id);
      const originalCount = id === 'testlake' ? 37 : doc.map.props.length;
      doc.edit(map => map.props.push(...additions));
      const map = new CurbsideDocument(doc.export()).map;
      const placed = map.props.slice(originalCount);
      expect(placed.length).toBeGreaterThan(80);
      const graph = RoadGraph.fromNetwork(map.roads.nodes, map.roads.edges);
      const hits = placed.filter(({ x, z }) => {
        if (map.lots.some(lot => {
          const c = Math.cos(lot.rot || 0), sn = Math.sin(lot.rot || 0);
          const dx = x - lot.x, dz = z - lot.z;
          return Math.abs(dx * c - dz * sn) < lot.w / 2 + .5 && Math.abs(dz * c + dx * sn) < lot.d / 2 + .5;
        })) return true;
        return graph.edges.some(edge => {
          const a = graph.nodes[edge.from];
          const dx = x - a.x, dz = z - a.z;
          const d = Math.min(edge.length, Math.max(0, dx * edge.dx + dz * edge.dz));
          return Math.hypot(dx - d * edge.dx, dz - d * edge.dz) < edge.roadWidth / 2 + .51;
        });
      });
      expect(hits).toEqual([]);
    });
    it('keeps ' + id + ' posts clear of drivable lanes, street props and lots', () => {
      const map: CityMapFile = JSON.parse(readFileSync(root + 'maps/' + id + '.json', 'utf8'));
      const graph = RoadGraph.fromNetwork(map.roads.nodes, map.roads.edges);
      for (const site of districtSites[id]) {
        for (const s of [-1, 1]) {
          const { x, z } = postPosition(id, site, s);
          let clearance = Infinity;
          for (const edge of graph.edges) {
            const a = graph.nodes[edge.from];
            const dx = x - a.x, dz = z - a.z;
            const d = Math.min(edge.length, Math.max(0, dx * edge.dx + dz * edge.dz));
            clearance = Math.min(clearance, Math.hypot(dx - d * edge.dx, dz - d * edge.dz) - edge.roadWidth / 2);
          }
          expect(clearance, site.label).toBeGreaterThan(0.47);
          expect(map.props?.some(p => Math.hypot(x - p.x, z - p.z) < 1.5)).toBe(false);
          expect(map.lots.some(lot => {
            const c = Math.cos(lot.rot || 0), sn = Math.sin(lot.rot || 0);
            const dx = x - lot.x, dz = z - lot.z;
            return Math.abs(dx * c - dz * sn) < lot.w / 2 + .5 && Math.abs(dz * c + dx * sn) < lot.d / 2 + .5;
          })).toBe(false);
        }
      }
      expect(districtPlanting(id)).toEqual(districtPlanting(id));
    });
  }
  it('clears both Test Lake bridge approaches', () => {
    const beach = districtPlanting('testlake').filter(p => p.z > 25);
    expect(beach.length).toBeGreaterThan(90);
    for (const p of beach) expect(Math.abs(p.x - 75)).toBeGreaterThan(9);
  });
});
