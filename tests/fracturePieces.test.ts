/** A mesh broken into pieces (`src/experimental/fracture/pieces.ts`). */
import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { allAtOnce } from '../src/core/steps';
import { breakSolid, type BreakOptions } from '../src/experimental/fracture/pieces';
import { boxCell, cutCell, inCell, type Cell, type Planes } from '../src/experimental/fracture/cell';
import { SeededRandom } from '../src/core/random';
import { behind, openEdges, partsOf, sizeOf, solidOf, volumeOf, type Solid } from '../src/experimental/fracture/solid';

const solid = (g: THREE.BufferGeometry): Solid => allAtOnce(solidOf({ position: g.attributes.position.array, normal: g.attributes.normal.array, uv: g.attributes.uv?.array, index: g.index?.array }));
const crate = () => solid(new THREE.BoxGeometry(1, 1, 1));
const broken = (s: Solid, o: BreakOptions) => allAtOnce(breakSolid(s, o));
const sum = (pieces: Solid[]) => pieces.reduce((n, p) => n + volumeOf(p), 0);

describe('a mesh broken into pieces', () => {
  for (const [name, make] of Object.entries({ crate, ball: () => solid(new THREE.SphereGeometry(0.5, 20, 14)), ring: () => solid(new THREE.TorusGeometry(0.5, 0.2, 10, 20)) })) {
    it(`${name}: every piece is closed, none is empty, and together they are the whole`, () => {
      const s = make();
      for (const seed of [1, 2, 3]) {
        const pieces = broken(s, { pieces: 20, seed });
        expect(pieces.length).toBeGreaterThanOrEqual(15);
        for (const p of pieces) {
          expect(openEdges(p)).toBe(0);
          expect(volumeOf(p)).toBeGreaterThan(0);
          expect([...p.points, ...p.normals, ...p.uvs].every(Number.isFinite)).toBe(true);
        }
        expect(sum(pieces) / volumeOf(s)).toBeCloseTo(1, 4);
      }
    });
  }

  it('the same seed gives the same pieces, another one others', () => {
    expect(broken(crate(), { pieces: 12, seed: 7 })).toEqual(broken(crate(), { pieces: 12, seed: 7 }));
    expect(broken(crate(), { pieces: 12, seed: 7 })).not.toEqual(broken(crate(), { pieces: 12, seed: 8 }));
  });

  it('is smaller where it was hit', () => {
    const pieces = broken(crate(), { pieces: 40, impact: [0.5, 0.5, 0.5], radius: 0.4 });
    const near: number[] = [], far: number[] = [];
    for (const p of pieces) {
      const c = [0, 1, 2].map((k) => p.points.filter((_, i) => i % 3 === k).reduce((a, b) => a + b, 0) / (p.points.length / 3));
      (Math.hypot(...c.map((v) => v - 0.5)) < 0.45 ? near : far).push(volumeOf(p));
    }
    const mean = (a: number[]) => a.reduce((x, y) => x + y, 0) / a.length;
    expect(near.length).toBeGreaterThan(far.length);
    expect(mean(near)).toBeLessThan(mean(far) / 4);
  });

  it('a pane breaks straight through', () => {
    const pane = solid(new THREE.BoxGeometry(1, 1.5, 0.02));
    const pieces = broken(pane, { pieces: 25, through: 'thin', impact: [0.1, 0.2, 0] });
    expect(sum(pieces)).toBeCloseTo(0.03, 6);
    for (const p of pieces) {
      const z = p.points.filter((_, i) => i % 3 === 2);
      expect(Math.max(...z) - Math.min(...z)).toBeCloseTo(0.02, 6);
    }
  });

  it('a piece breaks again', () => {
    const piece = broken(crate(), { pieces: 5 })[0], again = broken(piece, { pieces: 6, seed: 3 });
    expect(again.length).toBeGreaterThan(3);
    for (const p of again) expect(openEdges(p)).toBe(0);
    expect(sum(again)).toBeCloseTo(volumeOf(piece), 6);
    expect(sizeOf(again[0].points)).toBeLessThan(sizeOf(piece.points));
  });

  it('knows its new faces: they are flat, face outwards and have a place in the texture', () => {
    for (const p of broken(crate(), { pieces: 8 })) {
      expect(p.from).toHaveLength(p.corners.length / 3);
      expect(p.from.includes(-1)).toBe(true);
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(p.corners.flatMap((c) => p.points.slice(c * 3, c * 3 + 3)), 3));
      const t = new THREE.Triangle(), n = new THREE.Vector3();
      for (let i = 0; i < p.from.length; i++) {
        if (p.from[i] >= 0) continue;
        t.setFromAttributeAndIndices(g.attributes.position, i * 3, i * 3 + 1, i * 3 + 2);
        if (t.getArea() < 1e-6) continue;
        expect(t.getNormal(n).dot(new THREE.Vector3(...p.normals.slice(i * 9, i * 9 + 3)))).toBeCloseTo(1, 3);
      }
    }
  });

  it('cut in one go is what it is cut plane by plane', () => {
    for (const make of [crate, () => solid(new THREE.TorusKnotGeometry(0.5, 0.18, 60, 8))]) {
      const s = make(), lo = [-1, -1, -1], hi = [1, 1, 1], random = new SeededRandom(5);
      for (let n = 0; n < 60; n++) {
        let cell: Cell | null = boxCell(lo, hi), slow = s;
        const planes: Planes = [];
        for (let k = 0; cell && k < 6; k++) {
          const v = new THREE.Vector3(random.range(-1, 1), random.range(-1, 1), random.range(-1, 1)).normalize(), d = random.range(0, 0.5);
          planes.push(v.x, v.y, v.z, d);
          cell = cutCell(cell, planes, k);
          slow = behind(slow, v.x, v.y, v.z, d, 1e-9);
        }
        const fast = allAtOnce(inCell(s, cell!, planes))!;
        expect(openEdges(fast)).toBe(0);
        expect(volumeOf(fast)).toBeCloseTo(volumeOf(slow), 9);
        expect(partsOf(fast)).toHaveLength(partsOf(slow).length);
      }
    }
  });

  it('a hollow inside a piece stays hollow', () => {
    const inner = new THREE.BoxGeometry(0.2, 0.2, 0.2).scale(-1, 1, 1), outer = new THREE.BoxGeometry(1, 1, 1);
    const flat = (name: string) => [outer, inner].flatMap((g) => [...g.toNonIndexed().attributes[name].array]);
    const s = allAtOnce(solidOf({ position: flat('position'), normal: flat('normal'), uv: flat('uv') }));
    expect(openEdges(s)).toBe(0);
    expect(volumeOf(s)).toBeCloseTo(0.992, 6);
    for (const pieces of [1, 2, 12]) expect(sum(broken(s, { pieces, seed: 4 }))).toBeCloseTo(0.992, 6);
  });

  it('is done in many small steps, none of them the whole work', () => {
    const steps = breakSolid(solid(new THREE.TorusKnotGeometry(0.5, 0.18, 125, 10)), { pieces: 30 });
    let n = 0;
    while (!steps.next().done) n++;
    expect(n).toBeGreaterThan(60);
  });

  it('refuses a number of pieces that makes no sense', () => {
    for (const pieces of [0, 1.5, 501, NaN]) expect(() => broken(crate(), { pieces })).toThrow(RangeError);
  });

  it('hit at a corner, at a side or from outside, no piece is there twice', () => {
    const s = crate();
    for (const impact of [[0.5, 0.5, 0.5], [0.5, 0, 0], [-0.5, -0.5, 0.2], [3, 0.2, 0], [1, 5, -9], [NaN, 0, 0]] as [number, number, number][]) for (const radius of [0, 0.05, 0.4, 2]) for (const seed of [1, 2]) {
      const pieces = broken(s, { pieces: 24, impact, radius, seed }), at = `${impact} radius ${radius} seed ${seed}`;
      expect(sum(pieces), at).toBeCloseTo(1, 4);
      expect(pieces.length, at).toBeGreaterThan(15);
      for (const p of pieces) expect(openEdges(p), at).toBe(0);
    }
  });

  it('a plate with many holes is cut in many steps', () => {
    const shape = new THREE.Shape([new THREE.Vector2(0, 0), new THREE.Vector2(8, 0), new THREE.Vector2(8, 8), new THREE.Vector2(0, 8)]);
    for (let x = 0; x < 8; x++) for (let y = 0; y < 8; y++) shape.holes.push(new THREE.Path().absarc(x + 0.5, y + 0.5, 0.25, 0, Math.PI * 2, true));
    const s = solid(new THREE.ExtrudeGeometry(shape, { depth: 0.4, bevelEnabled: false, curveSegments: 6 })), half = [0, 0, 1, 0.2], steps = inCell(s, cutCell(boxCell([-1, -1, -1], [9, 9, 9]), half, 0)!, half);
    let n = 0, r = steps.next();
    for (; !r.done; r = steps.next()) n++;
    expect(n).toBeGreaterThan(5);
    expect(openEdges(r.value!)).toBe(0);
    expect(volumeOf(r.value!)).toBeCloseTo(volumeOf(s) / 2, 4);
  });
});
