import { describe, it, expect } from 'vitest';
import { keys, sizes, titles, readMarks, scatter } from '../examples/studio/decals/document';
import { buildDecalBasis, clipMeshesToDecalBox } from '../src/experimental/decals/clip';
import { BoxGeometry, Mesh, PlaneGeometry } from 'three/webgpu';

const image = 'data:image/webp;base64,AAAA';
const atlas = { id: 'studio', cols: 6, rows: 4, entries: keys.map((id, i) => ({ id, col: i % 6, row: Math.floor(i / 6) })), albedo: image };
const mark = { id: 'a', kind: keys[0], normal: [0, 0, 1], position: [0, 0, 0], size: [1, 1, 0.2] };
const file = { version: 1, atlas, decals: [mark] };

describe('World decals', () => {
  it('keeps 24 distinct starter cells, one per named choice', () => {
    const { entries } = readMarks(file).atlas;
    expect(new Set(entries.map(e => e.id)).size).toBe(24);
    expect(new Set(entries.map(e => e.col + 6 * e.row)).size).toBe(24);
    expect(titles).toHaveLength(24);
    expect(sizes).toHaveLength(24);
  });
  it('accepts custom embedded art alongside the built-ins', () => {
    const draft = { ...file, images: [{ id: 'mine', albedo: image }], decals: [...file.decals, { ...mark, id: 'b', kind: 'mine' }] };
    const result = readMarks(JSON.parse(JSON.stringify(draft)));
    expect(result.images?.[0].albedo).toBe(image);
    expect(result.decals[1].kind).toBe('mine');
  });
  it('refuses external images in any slot, invalid settings and missing art', () => {
    for (const key of ['albedo','roughness','normal']) {
      expect(() => readMarks({ ...file, atlas: { ...atlas, [key]: 'https://example.invalid/a.png' } })).toThrow();
    }
    expect(() => readMarks({ ...file, images: [{ id: keys[1], albedo: image }] })).toThrow();
    expect(() => readMarks({ ...file, decals: [{ ...mark, wear: 'bad' }] })).toThrow();
    expect(() => readMarks({ ...file, decals: [{ ...mark, kind: 'missing' }] })).toThrow();
  });
  it('produces the same five surface offsets for the same seed and scales them with the stamp', () => {
    expect(scatter(0, 1)).toHaveLength(5);
    expect(scatter(0, 1)).toEqual(scatter(0, 1));
    expect(scatter(2, 1)).not.toEqual(scatter(0, 1));
    expect(scatter(2, 2).map(m => m.x)).toEqual(scatter(2, 1).map(m => m.x * 2));
  });
  it('clips the same file to a wall and ground and keeps its basis on the plane', () => {
    const wall = new Mesh(new PlaneGeometry(6,6));
    const floor = new Mesh(new BoxGeometry(6,1,6));
    floor.position.y = -0.5;
    for (const [surface, normal] of [[wall, [0,0,1]], [floor, [0,1,0]]] as const) {
      const [placed] = readMarks({ ...file, decals: [{ ...mark, normal, angle: 0.7 }] }).decals;
      const {right,up,outNormal} = buildDecalBasis(placed);
      expect(right.dot(outNormal)).toBeCloseTo(0);
      expect(up.dot(outNormal)).toBeCloseTo(0);
      expect(clipMeshesToDecalBox([surface],placed).triangleCount).toBeGreaterThan(0);
    }
  });
});
