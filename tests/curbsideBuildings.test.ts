import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import * as T from 'three/webgpu';
import { facadeKindNode, facadeWallOf, finishBuildings, finishFacadeMaterial, FACADE_FEATURE, FRIEZE, GROUND_FLOOR, layOutWalls, wallLayout } from '../src/kits/urban/index';
import { buildCityNeon } from '../examples/curbside-city/cityNeon';
import type { PlanBuilding } from '../examples/curbside-city/cityPlan';
import { applyStreetMaterials, surfaces } from '../examples/curbside-city/streetMaterials';
import type { CityMapFile } from '../src/kits/urban/index';
import { fx } from '../src/webgpu/core/shaderfx';
import { compileNodeMaterial } from './fixtures/nodeShaders';

const lot: PlanBuilding = { minX: -10, maxX: 10, minZ: -6, maxZ: 6, lot: 3, tint: 0, street: 0b0010, height: 14, district: 'downtown' };
const block = () => new T.BoxGeometry(20, 14, 12).translate(0, 7, 0);

afterEach(() => vi.unstubAllGlobals());

describe('Curbside building walls', () => {
  it('fits whole bays and floors, and leaves a low wall plain', () => {
    for (const kind of ['plaster', 'glass', 'brick'] as const) {
      for (const [w, h] of [[3.7, 6], [8.9, 13.4], [23.9, 18.3]]) {
        const l = wallLayout(w, h, kind);
        expect(l.bays * l.bay).toBeCloseTo(w);
        expect(l.bay).toBeGreaterThan(1.7);
        expect((h - GROUND_FLOOR - FRIEZE) / l.floors).toBeGreaterThan(1.5);
      }
      expect(wallLayout(12, 4.4, kind).floors).toBe(0);
    }
  });

  it.each([['indexed', block()], ['not indexed', block().toNonIndexed()]])('lays out every vertex of a wall alike (%s)', (_, geometry) => {
    expect(layOutWalls(geometry, 'glass', [lot])).toBe(4);
    const face = geometry.getAttribute('aFace'), normal = geometry.getAttribute('normal'), pos = geometry.getAttribute('position');
    const sides = new Map<string, { codes: Set<number>; along: Set<number> }>();
    for (let i = 0; i < face.count; i++) {
      if (Math.abs(normal.getY(i)) > 0.5) continue;
      const key = `${normal.getX(i)},${normal.getZ(i)}`;
      if (!sides.has(key)) sides.set(key, { codes: new Set(), along: new Set() });
      sides.get(key)!.codes.add(face.getW(i));
      sides.get(key)!.along.add(face.getX(i));
      expect(face.getZ(i)).toBe(14);
      // Bays count from the left as seen from outside.
      if (normal.getZ(i) === 1) expect(face.getX(i) > 0).toBe(pos.getX(i) > 0);
    }
    expect(sides.size).toBe(4);
    for (const [key, { codes, along }] of sides) {
      expect(codes.size).toBe(1);
      const layout = wallLayout(key.startsWith('0') || key.startsWith('-0') ? 20 : 12, 14, 'glass');
      expect([...along].sort((a, b) => a - b)).toEqual([0, layout.bays]);
      const [code] = codes;
      expect(Math.floor(code / 512)).toBe(layout.floors);
      expect(Math.floor(code / 256) % 2).toBe(key.startsWith('1') ? 1 : 0);
    }
  });

  it.each(['plaster', 'glass', 'brick'] as const)('compiles %s on both backends, under the features it had', (kind) => {
    for (const small of [true, false]) {
      const geometry = block();
      layOutWalls(geometry, kind, [lot]);
      geometry.setAttribute('color', new T.BufferAttribute(new Float32Array(geometry.getAttribute('position').count * 3).fill(0.5), 3));
      const m = new T.MeshStandardNodeMaterial({ vertexColors: true, map: new T.Texture(), emissiveMap: new T.Texture() });
      m.name = 'fe-city-brick-pbr-ao';
      fx(m).add({ id: 'living-windows', slots: { emissive: (p) => p } });
      fx(m).add({ id: 'crater', slots: { color: (p) => p } });
      finishFacadeMaterial(m, kind, small);
      finishFacadeMaterial(m, kind, small);
      expect(fx(m).ids()).toEqual([FACADE_FEATURE, 'crater']);
      expect([m.map, m.emissiveMap]).toEqual([null, null]);
      const scene = new T.Scene(), mesh = new T.Mesh(geometry, m);
      scene.add(mesh);
      applyStreetMaterials(scene, Object.fromEntries(surfaces.map((k) => [k, new T.Texture()])));
      for (const lang of ['glsl', 'wgsl'] as const) {
        expect(compileNodeMaterial(mesh, scene, new T.PerspectiveCamera(), lang).vertex).toMatch(/aFace/);
      }
    }
  });

  it('tells one shared finish where a front is wall and what it is built of', () => {
    const m = new T.MeshStandardNodeMaterial();
    expect(facadeWallOf(m)).toBeUndefined();
    finishFacadeMaterial(m, 'brick', false);
    expect(facadeWallOf(m)).toBeTruthy();
    expect(facadeKindNode()).toBe(facadeKindNode());
    m.dispose();
  });

  it('dresses the shipped City: every wall laid out, ledges packed near the camera only', () => {
    // The awnings' lettering is drawn on a canvas.
    const ctx = new Proxy({}, { get: () => () => ({ width: 1 }), set: () => true });
    vi.stubGlobal('document', { createElement: () => ({ getContext: () => ctx }) });
    const map = JSON.parse(readFileSync('examples/public/assets/curbside/maps/city.json', 'utf8')) as CityMapFile;
    const neon = buildCityNeon(map)!;
    const root = new T.Group();
    const m = new T.MeshStandardNodeMaterial();
    m.name = 'fe-city-glass-pbr-ao';
    root.add(new T.Mesh(block(), m), new T.Mesh(block(), new T.MeshStandardNodeMaterial()));
    expect(finishBuildings(root, neon.buildings, true)).toEqual({ plaster: 0, glass: 4, brick: 0 });
    const trim = neon.group.getObjectByName('curbside-building-trim') as T.InstancedMesh;
    for (const lang of ['glsl', 'wgsl'] as const) expect(compileNodeMaterial(trim, new T.Scene(), new T.PerspectiveCamera(), lang).fragment).toBeTruthy();
    neon.update(0, 0, 110);
    const phone = trim.count;
    neon.update(0, 0, 280);
    expect(phone).toBeGreaterThan(200);
    expect(trim.count).toBeGreaterThan(phone);
    // The phone's share of the triangle budget.
    expect(phone * 12).toBeLessThan(40_000);
    neon.dispose();
  });
});
