/** A game's own meshes broken (`src/experimental/fracture/broken.ts`): open ones, kept ones, and a little in each frame. */
import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { allAtOnce } from '../src/core/steps';
import { breakModel, packBroken, pieceMesh, sliceModel, unpackBroken, type BreakModelOptions, type BrokenModel } from '../src/experimental/fracture/broken';
import { meshArrays } from '../src/experimental/fracture/meshArrays';
import { InFrames } from '../src/experimental/fracture/inFrames';
import { openEdges, solidOf, volumeOf, type MeshArrays } from '../src/experimental/fracture/solid';

const mesh = (g: THREE.BufferGeometry): MeshArrays => ({ position: g.attributes.position.array, normal: g.attributes.normal?.array, uv: g.attributes.uv?.array, index: g.index?.array });
const broken = (m: MeshArrays, o: BreakModelOptions = { pieces: 10 }) => allAtOnce(breakModel(m, o));
const whole = (b: BrokenModel) => b.pieces.reduce((n, p) => n + p.volume, 0);
/** A crate as many models have it: nobody sees the bottom, so it has none. */
const bottomless = (): MeshArrays => {
  const g = new THREE.BoxGeometry(1, 1, 1), index = Array.from(g.index!.array);
  index.splice(18, 6);
  return { ...mesh(g), index };
};

describe('a model broken', () => {
  it('its pieces are closed, round their own middle, and in their boxes', () => {
    const b = broken(mesh(new THREE.TorusKnotGeometry(0.5, 0.18, 60, 8)), { pieces: 12 });
    expect(b.how).toBe('mesh');
    expect(b.why).toBe('');
    const v = new THREE.Vector3(), turn = new THREE.Quaternion();
    b.pieces.forEach((p, i) => {
      const s = allAtOnce(solidOf(pieceMesh(b, i)));
      expect(openEdges(s)).toBe(0);
      expect(volumeOf(s)).toBeCloseTo(p.volume, 5);
      turn.fromArray(p.turn).invert();
      expect(turn.length()).toBeCloseTo(1, 6);
      for (let k = p.first * 9; k < (p.first + p.count) * 9; k += 3) {
        v.fromArray(b.position, k).applyQuaternion(turn);
        for (const [j, a] of v.toArray().entries()) expect(Math.abs(a)).toBeLessThanOrEqual(p.size[j] / 2 + 1e-5);
      }
    });
  });

  it('the box of a long piece lies along it', () => {
    const g = new THREE.BoxGeometry(2, 0.1, 0.2).rotateZ(0.6).rotateY(0.4);
    const [p] = broken(mesh(g), { pieces: 1 }).pieces;
    expect([...p.size].sort((a, b) => a - b).map((s) => +s.toFixed(3))).toEqual([0.1, 0.2, 2]);
  });

  it('fills holes', () => {
    const b = broken(bottomless());
    expect(b.how).toBe('mesh');
    expect(b.why).toContain('holes');
    expect(whole(b)).toBeCloseTo(1, 6);
  });

  it('breaks the hull or the box of what stays open or flat, and says so', () => {
    // Every other triangle of a ball missing, a sheet, and a cloud of loose triangles.
    const ball = new THREE.SphereGeometry(0.5, 16, 12), sieve = { ...mesh(ball), index: Array.from(ball.index!.array).filter((_, i) => Math.floor(i / 3) % 2) };
    const hull = broken(sieve);
    expect(['hull', 'mesh']).toContain(hull.how);
    expect(hull.why).not.toBe('');
    expect(hull.pieces.length).toBeGreaterThan(5);
    const sheet = broken(mesh(new THREE.PlaneGeometry(1, 2)));
    expect(sheet.how).toBe('box');
    expect(sheet.why).toContain('not closed');
    expect(whole(sheet)).toBeCloseTo(0.04, 3);
    const loose = Array.from({ length: 90 }, (_, i) => Math.sin(i * i * 1.3));
    for (const open of ['hull', 'box'] as const) {
      const b = broken({ position: loose }, { pieces: 8, open });
      expect(whole(b)).toBeGreaterThan(0.5);
      for (let i = 0; i < b.pieces.length; i++) expect(openEdges(allAtOnce(solidOf(pieceMesh(b, i))))).toBe(0);
    }
  });

  it('never throws for what a mesh is like', () => {
    for (const position of [[], [0, 0, 0], [0, 0, 0, 0, 0, 0, 0, 0, 0], [1, 1, 1, 1, 1, 1, 1, 1, 1, 2, 2, 2, 2, 2, 2, 3, 3, 3], Array(27).fill(NaN), [0, 0, 0, 1, 0, 0, 0, 1, 0]]) {
      const b = broken({ position });
      expect(b.position.every(Number.isFinite)).toBe(true);
      expect(b.why).not.toBe('');
    }
    expect(broken({ position: [] }).pieces).toEqual([]);
  });

  it('turns round what is inside out', () => {
    const g = new THREE.BoxGeometry(1, 1, 1), index = Array.from(g.index!.array).reverse();
    expect(whole(broken({ ...mesh(g), index }))).toBeCloseTo(1, 6);
  });

  it('keeps colours, and gives a new face those of its piece', () => {
    const g = new THREE.BoxGeometry(1, 1, 1), color = new Float32Array(72).map((_, i) => (i % 3 ? 0 : 1));
    const b = broken({ ...mesh(g), color }, { pieces: 20 });
    expect(b.color).toHaveLength(b.inside.length * 3);
    for (let i = 0; i < b.inside.length; i++) expect([...b.color!.subarray(i * 3, i * 3 + 3)]).toEqual([255, 0, 0]);
    expect(b.inside.includes(1) && b.inside.includes(0)).toBe(true);
  });

  it('a model of many parts can stay in as many pieces as asked for', () => {
    const planks = [0, 1, 2, 3, 4].map((i) => new THREE.BoxGeometry(2, 0.1, 0.1).translate(0, i * 0.2, 0).toNonIndexed());
    const m: MeshArrays = { position: planks.flatMap((g) => [...g.attributes.position.array]) };
    expect(broken(m, { pieces: 6 }).pieces.length).toBeGreaterThan(9);
    const few = broken(m, { pieces: 6, apart: false });
    expect(few.pieces.length).toBeLessThanOrEqual(6);
    expect(whole(few)).toBeCloseTo(0.1, 6);
  });

  it('takes an object of many meshes, where they are and in their colours', () => {
    const root = new THREE.Group(), red = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshStandardMaterial({ color: 0xff0000 })), blue = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1).toNonIndexed(), new THREE.MeshStandardMaterial({ color: 0x0000ff }));
    root.position.set(5, 0, 0);
    blue.position.x = 3;
    blue.scale.set(-2, 1, 1);
    root.add(red, blue);
    const b = broken(meshArrays(root), { pieces: 1 });
    expect(b.why).toBe('');
    expect(b.pieces.map((p) => [Math.round(p.center[0]), +p.volume.toFixed(5)])).toEqual([[0, 1], [3, 2]]);
    expect([...b.color!.subarray(0, 3), ...b.color!.subarray(-3)]).toEqual([255, 0, 0, 0, 0, 255]);
    const g = new THREE.BoxGeometry(1, 1, 1), small = g.clone();
    small.setAttribute('position', new THREE.BufferAttribute(Int16Array.from(g.attributes.position.array, (v) => Math.round(v * 32767)), 3, true));
    expect(whole(broken(meshArrays(small), { pieces: 3 }))).toBeCloseTo(1, 3);
  });

  it('is cut in two', () => {
    const b = allAtOnce(sliceModel(mesh(new THREE.BoxGeometry(1, 1, 1)), [0, 2, 0], 0.5));
    expect(b.pieces.map((p) => +p.volume.toFixed(5))).toEqual([0.75, 0.25]);
    // Along a side, past it, and through its corners.
    const crate = mesh(new THREE.BoxGeometry(1, 1, 1));
    for (const [n, d, sides] of [[[1, 0, 0], 0.5, 1], [[1, 0, 0], 3, 1], [[1, 0, 0], -3, 1], [[1, 1, 0], 0, 2], [[1, 1, 1], 0, 2]] as const) {
      const cut = allAtOnce(sliceModel(crate, n, d));
      expect(cut.pieces).toHaveLength(sides);
      expect(whole(cut)).toBeCloseTo(1, 6);
      for (let i = 0; i < sides; i++) expect(openEdges(allAtOnce(solidOf(pieceMesh(cut, i))))).toBe(0);
    }
    expect(() => allAtOnce(sliceModel(crate, [0, 0, 0], 1))).toThrow(RangeError);
  });

  it('is cut anywhere, also a hair beside its side', () => {
    const crate = mesh(new THREE.BoxGeometry(1, 1, 1));
    for (const d of [0.4999999, 0.5, 0.5000001, 0.50001, 0.52, 3]) for (const side of [1, -1]) {
      const cut = allAtOnce(sliceModel(crate, [1, 0, 0], d * side));
      expect(whole(cut), `${d * side}`).toBeCloseTo(1, 5);
      expect(cut.pieces.length).toBeGreaterThan(0);
    }
  });

  it('closes an edge that has a point on one side only', () => {
    // An L, one long edge of it split in one of its two faces.
    const l = new THREE.Shape([[0, 0], [2, 0], [2, 1], [1, 1], [1, 2], [0, 2]].map(([x, y]) => new THREE.Vector2(x, y)));
    const p = [...new THREE.ExtrudeGeometry(l, { depth: 1, bevelEnabled: false }).toNonIndexed().attributes.position.array], corner = (i: number) => p.slice(i, i + 3);
    const t = Array.from({ length: p.length / 9 }, (_, i) => i * 9).find((i) => [0, 3, 6].every((k) => p[i + k + 2] === 0) && [0, 3, 6].filter((k) => p[i + k + 1] === 0).length === 2)!;
    const k = [0, 3, 6].find((c) => p[t + c + 1] === 0 && p[t + ((c + 3) % 9) + 1] === 0)!, a = corner(t + k), b = corner(t + ((k + 3) % 9)), c = corner(t + ((k + 6) % 9)), m = a.map((v, i) => (v + b[i]) / 2);
    p.splice(t, 9, ...a, ...m, ...c, ...m, ...b, ...c);
    expect(openEdges(allAtOnce(solidOf({ position: p })))).toBeGreaterThan(0);
    const l12 = broken({ position: p }, { pieces: 12 });
    expect(l12.how).toBe('mesh');
    expect(whole(l12)).toBeCloseTo(3, 5);
    for (let i = 0; i < l12.pieces.length; i++) expect(openEdges(allAtOnce(solidOf(pieceMesh(l12, i))))).toBe(0);
  });

  it('gives each triangle the colour of its own material', () => {
    const paints = [0xff0000, 0x00ff00, 0x0000ff, 0xffff00, 0x00ffff, 0xff00ff], crate = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), paints.map((color) => new THREE.MeshStandardMaterial({ color })));
    const b = broken(meshArrays(crate), { pieces: 1 }), seen = new Map<string, number>();
    expect(whole(b)).toBeCloseTo(1, 6);
    for (let t = 0; t < b.inside.length; t++) {
      const n = Array.from(b.normal.subarray(t * 9, t * 9 + 3), (x) => Math.round(x)), side = Math.abs(n[0]) ? (n[0] > 0 ? 0 : 1) : Math.abs(n[1]) ? (n[1] > 0 ? 2 : 3) : n[2] > 0 ? 4 : 5;
      expect(new THREE.Color().setRGB(...(Array.from(b.color!.subarray(t * 3, t * 3 + 3), (x) => x / 255) as [number, number, number])).getHex()).toBe(paints[side]);
      seen.set(`${side}`, 1);
    }
    expect(seen.size).toBe(6);
  });

  it('breaks into as few pieces as fit into so many triangles', () => {
    const vase = mesh(new THREE.TorusGeometry(0.5, 0.2, 16, 40)), all = broken(vase, { pieces: 24 }), few = broken(vase, { pieces: 24, triangles: 2600 });
    expect(all.inside.length).toBeGreaterThan(2600);
    expect(few.inside.length).toBeLessThanOrEqual(2600);
    expect(few.pieces.length).toBeGreaterThan(1);
    expect(few.why).toBe('');
    expect(whole(few)).toBeCloseTo(whole(all), 5);
    expect(broken(vase, { pieces: 24, triangles: 100 }).why).toContain('triangles');
  });

  it('the box of a crate without a corner lies on one of its faces', () => {
    const cut = allAtOnce(sliceModel(mesh(new THREE.BoxGeometry(1, 1, 1)), [1, 1, 1], 0.45)), turn = new THREE.Quaternion().fromArray(cut.pieces.reduce((a, b) => (a.volume > b.volume ? a : b)).turn);
    for (const axis of [[1, 0, 0], [0, 1, 0], [0, 0, 1]]) {
      const v = new THREE.Vector3(...axis).applyQuaternion(turn);
      expect(Math.max(...v.toArray().map(Math.abs))).toBeGreaterThan(0.999);
    }
  });

  it('is kept, and comes back the same', () => {
    const g = new THREE.BoxGeometry(1, 1, 1);
    for (const color of [null, new Float32Array(72).fill(0.5)]) {
      const b = broken({ ...bottomless(), color }), back = unpackBroken(packBroken(b));
      expect({ ...back, pieces: 0 }).toEqual({ ...b, pieces: 0 });
      back.pieces.forEach((p, i) => {
        expect([p.first, p.count]).toEqual([b.pieces[i].first, b.pieces[i].count]);
        expect(p.volume).toBeCloseTo(b.pieces[i].volume, 6);
      });
    }
    const packed = packBroken(broken(mesh(g)));
    for (const wrong of [new ArrayBuffer(0), new ArrayBuffer(200), packed.slice(0, 100), packed.slice(0, packed.byteLength - 4)]) expect(() => unpackBroken(wrong)).toThrow('Not a broken model');
  });

  it('a little in each frame gives the same as all at once', async () => {
    const m = mesh(new THREE.SphereGeometry(0.5, 20, 14)), work = new InFrames();
    let clock = 0, frames = 0, got: BrokenModel | null = null;
    void work.add(breakModel(m, { pieces: 15, seed: 3 })).then((b) => (got = b));
    const bad = work.add((function* (): Generator<string, void, void> { yield 'one'; throw Error('no'); })());
    // Each look at the clock is half a millisecond: two steps a frame.
    while (work.waiting) {
      work.frame(1, () => (clock += 0.5));
      frames++;
    }
    await expect(bad).rejects.toThrow('no');
    expect(frames).toBeGreaterThan(10);
    expect(got).toEqual(broken(m, { pieces: 15, seed: 3 }));
  });
});
