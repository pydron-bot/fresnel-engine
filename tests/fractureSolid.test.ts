/** Cutting a closed mesh by planes (`src/experimental/fracture/solid.ts`): what comes out is closed, and nothing is lost. */
import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { allAtOnce } from '../src/core/steps';
import { behind, openEdges, partsOf, solidOf, volumeOf, type Solid } from '../src/experimental/fracture/solid';

const solid = (g: THREE.BufferGeometry): Solid => allAtOnce(solidOf({ position: g.attributes.position.array, normal: g.attributes.normal.array, uv: g.attributes.uv?.array, index: g.index?.array }));
const shapes = {
  crate: () => solid(new THREE.BoxGeometry(1, 1, 1, 2, 2, 2)),
  ball: () => solid(new THREE.SphereGeometry(0.5, 16, 12)),
  ring: () => solid(new THREE.TorusGeometry(0.5, 0.2, 10, 20)),
};
/** Directions and distances that repeat. */
const planes = (n: number): [number, number, number, number][] => Array.from({ length: n }, (_, i) => {
  const a = i * 2.4, y = 1 - (2 * i + 1) / n, r = Math.sqrt(1 - y * y);
  return [Math.cos(a) * r, y, Math.sin(a) * r, 0.3 * Math.sin(i * 1.7)];
});

describe('a mesh cut by a plane', () => {
  for (const [name, make] of Object.entries(shapes)) {
    it(`${name}: both sides are closed and add up to the whole`, () => {
      const s = make(), all = volumeOf(s);
      expect(openEdges(s)).toBe(0);
      expect(all).toBeGreaterThan(0);
      for (const [x, y, z, d] of planes(60)) {
        const a = behind(s, x, y, z, d, 1e-6), b = behind(s, -x, -y, -z, -d, 1e-6);
        expect(openEdges(a)).toBe(0);
        expect(openEdges(b)).toBe(0);
        expect(volumeOf(a) + volumeOf(b)).toBeCloseTo(all, 5);
      }
    });
  }

  it('through its own points and along its own faces', () => {
    const s = shapes.crate();
    for (const [n, d, part] of [[[1, 0, 0], 0, 0.5], [[1, 0, 0], 0.5, 1], [[1, 0, 0], -0.5, 0], [[Math.SQRT1_2, Math.SQRT1_2, 0], 0, 0.5]] as const) {
      const a = behind(s, n[0], n[1], n[2], d, 1e-6);
      expect(openEdges(a)).toBe(0);
      expect(volumeOf(a)).toBeCloseTo(part, 6);
    }
  });

  it('a ring cut flat has a face with a hole, cut across it two faces, and a slab of it falls in two', () => {
    const s = shapes.ring(), flat = behind(s, 0, 0, 1, 0.03, 1e-6);
    expect(openEdges(flat)).toBe(0);
    expect(partsOf(flat)).toHaveLength(1);
    const slab = behind(behind(s, 0, 1, 0, 0.1, 1e-6), 0, -1, 0, 0.1, 1e-6), parts = partsOf(slab);
    expect(parts).toHaveLength(2);
    for (const p of parts) expect(openEdges(p)).toBe(0);
    expect(volumeOf(parts[0]) + volumeOf(parts[1])).toBeCloseTo(volumeOf(slab), 6);
  });

  it('cut again and again it stays closed', () => {
    for (const make of Object.values(shapes)) {
      let s = make();
      for (const [x, y, z] of planes(24)) {
        s = behind(s, x, y, z, 0.36, 1e-6);
        expect(openEdges(s)).toBe(0);
        expect(volumeOf(s)).toBeGreaterThan(0);
      }
    }
  });

  it('says that a mesh is open', () => {
    expect(openEdges(solid(new THREE.PlaneGeometry(1, 1)))).toBeGreaterThan(0);
  });

  it('a face with a hole in it is as large as the cut, no larger', () => {
    // A ring of 20 corners round and 10 across, cut through the middle: the area between two polygons.
    const flat = behind(shapes.ring(), 0, 0, 1, 0, 1e-6), a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
    let face = 0;
    for (let t = 0; t < flat.from.length; t++) {
      if (flat.from[t] >= 0) continue;
      [a, b, c].forEach((v, k) => v.fromArray(flat.points, flat.corners[t * 3 + k] * 3));
      face += b.sub(a).cross(c.sub(a)).length() / 2;
    }
    expect(face).toBeCloseTo(10 * Math.sin(Math.PI / 10) * (0.7 ** 2 - 0.3 ** 2), 5);
  });

  it('points that differ by rounding are one', () => {
    for (const noise of [1e-7, 1e-6]) for (const g of [new THREE.SphereGeometry(0.5, 24, 16), new THREE.TorusGeometry(0.5, 0.2, 12, 24), new THREE.BoxGeometry(1, 1, 1, 6, 6, 6)]) {
      const position = Float32Array.from(g.toNonIndexed().attributes.position.array, (x, i) => x + noise * Math.sin(i * 12.9898));
      expect(openEdges(allAtOnce(solidOf({ position }))), `${noise}`).toBe(0);
    }
  });

  it('two hollow boxes side by side keep each its own hollow', () => {
    const position = [[0, 1, 0.8], [1.05, 0.95, 0.5]].flatMap(([x, outer, inner]) => [new THREE.BoxGeometry(outer, outer, outer).translate(x, 0, 0), new THREE.BoxGeometry(inner, inner, inner).scale(-1, 1, 1).translate(x, 0, 0)]).flatMap((g) => [...g.toNonIndexed().attributes.position.array]);
    const parts = partsOf(allAtOnce(solidOf({ position }))).map((p) => volumeOf(p)).sort((x, y) => x - y);
    expect(parts).toHaveLength(2);
    expect(parts[0]).toBeCloseTo(1 - 0.8 ** 3, 5);
    expect(parts[1]).toBeCloseTo(0.95 ** 3 - 0.5 ** 3, 5);
    expect(partsOf({ ...shapes.crate(), corners: [], from: [] })).toEqual([]);
  });
});
