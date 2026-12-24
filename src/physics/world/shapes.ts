/** Turns a body's shapes into checked plain data, solids to collide with, a mass and points to float on. */
import { boxHull, convexHull, hullMass, type Hull, type SolidMass } from './hull';
import { rotate, toQ4, toV3, type Q4, type V3 } from './math';
import { heightTriangles, TriangleSet } from './mesh';
import type { PhysicsShape } from './types';

/** A checked shape: plain data that a snapshot can keep. */
export type ShapeDef = { offset: V3; rotation: Q4 } & (
  | { kind: 'box'; size: V3 }
  | { kind: 'sphere'; radius: number }
  | { kind: 'capsule'; radius: number; height: number }
  | { kind: 'convex'; points: Float64Array }
  | { kind: 'heightfield'; columns: number; rows: number; heights: Float64Array; size: [number, number] }
  | { kind: 'mesh'; vertices: Float64Array; indices: Int32Array }
);

const positive = (v: number, what: string): number => {
  if (!Number.isFinite(v) || !(v > 0)) throw new RangeError(`${what} must be more than 0`);
  return v;
};

export function shapeDef(s: PhysicsShape): ShapeDef {
  if (!s) throw new RangeError('A body needs a shape');
  const at = { offset: s.offset ? toV3(s.offset, 'shape offset') : ([0, 0, 0] as V3), rotation: toQ4(s.rotation) };
  switch (s.kind) {
    case 'box': {
      const size = toV3(s.size, 'box size');
      for (const v of size) positive(v, 'Box size');
      return { ...at, kind: 'box', size };
    }
    case 'sphere':
      return { ...at, kind: 'sphere', radius: positive(s.radius, 'Sphere radius') };
    case 'capsule':
      positive(s.radius, 'Capsule radius');
      if (!Number.isFinite(s.height) || !(s.height > s.radius * 2)) throw new RangeError('A capsule must be taller than it is wide; use a sphere');
      return { ...at, kind: 'capsule', radius: s.radius, height: s.height };
    case 'convex':
      // Only the hull's own corners are kept, so both backends get the same solid.
      return { ...at, kind: 'convex', points: convexHull(s.points).verts };
    case 'heightfield': {
      const { columns, rows } = s;
      if (!Number.isInteger(columns) || !Number.isInteger(rows) || columns < 2 || rows < 2 || s.heights.length !== columns * rows)
        throw new RangeError('A height field needs columns × rows heights, at least 2 × 2');
      const heights = Float64Array.from(s.heights);
      if (!heights.every(Number.isFinite)) throw new RangeError('Invalid height');
      return { ...at, kind: 'heightfield', columns, rows, heights, size: [positive(s.size[0], 'Field width'), positive(s.size[1], 'Field depth')] };
    }
    case 'mesh': {
      const vertices = Float64Array.from(s.vertices), indices = Int32Array.from(s.indices);
      if (!vertices.length || vertices.length % 3 || !indices.length || indices.length % 3) throw new RangeError('A mesh needs whole triangles');
      if (!vertices.every(Number.isFinite) || indices.some((i) => i < 0 || i * 3 >= vertices.length)) throw new RangeError('Invalid mesh');
      return { ...at, kind: 'mesh', vertices, indices };
    }
    default:
      throw new RangeError(`Unknown shape ${(s as { kind: string }).kind}`);
  }
}

export const SPHERE = 0;
export const CAPSULE = 1;
export const BOX = 2;
export const HULL = 3;
export const TRIANGLES = 4;

/** A shape in the body's frame, measured from its centre of mass, ready for the built-in solver. */
export interface Solid {
  type: number;
  /** Round shapes: a point (sphere) or two (capsule) with this radius. Otherwise 0. */
  radius: number;
  hull: Hull;
  /** Boxes: half the size. */
  half: V3;
  center: V3;
  /** Triangles in the shape's own frame, and where that frame sits. */
  set: TriangleSet | null;
  offset: V3;
  rotation: Q4;
  /** The thinnest way through it, m: how far it may move before it needs sweeping. */
  thin: number;
}

const NONE = new Int32Array(0);

/** The solids of some shapes with their frame moved so that `com` is its origin. */
export function solidOf(d: ShapeDef, com: V3): Solid {
  const offset: V3 = [d.offset[0] - com[0], d.offset[1] - com[1], d.offset[2] - com[2]];
  const place = (h: Hull): Hull => {
    const verts = new Float64Array(h.verts.length), normals = new Float64Array(h.normals.length);
    for (let i = 0; i < verts.length; i += 3) {
      rotate(d.rotation, 0, h.verts[i], h.verts[i + 1], h.verts[i + 2], verts, i);
      for (let k = 0; k < 3; k++) verts[i + k] += offset[k];
    }
    for (let i = 0; i < normals.length; i += 3) rotate(d.rotation, 0, h.normals[i], h.normals[i + 1], h.normals[i + 2], normals, i);
    return { ...h, verts, normals };
  };
  const round = (verts: number[]): Hull => place({ verts: Float64Array.from(verts), normals: new Float64Array(0), faceStart: Int32Array.of(0), faceVerts: NONE, edges: NONE });
  const base = { radius: 0, half: [0, 0, 0] as V3, center: offset, set: null, offset, rotation: d.rotation };
  switch (d.kind) {
    case 'sphere':
      return { ...base, type: SPHERE, radius: d.radius, hull: round([0, 0, 0]), thin: d.radius };
    case 'capsule': {
      const h = d.height / 2 - d.radius;
      return { ...base, type: CAPSULE, radius: d.radius, hull: round([0, -h, 0, 0, h, 0]), thin: d.radius };
    }
    case 'box': {
      const half: V3 = [d.size[0] / 2, d.size[1] / 2, d.size[2] / 2];
      return { ...base, type: BOX, half, hull: place(boxHull(...half)), thin: Math.min(...half) };
    }
    case 'convex': {
      const hull = place(convexHull(d.points)), m = hullMass(hull);
      let thin = Infinity;
      for (let f = 0; f + 1 < hull.faceStart.length; f++) {
        const v = hull.faceVerts[hull.faceStart[f]] * 3;
        let s = 0;
        for (let k = 0; k < 3; k++) s += hull.normals[f * 3 + k] * (hull.verts[v + k] - m.center[k]);
        thin = Math.min(thin, s);
      }
      return { ...base, type: HULL, hull, center: m.center, thin };
    }
    default: {
      const set = triangleSet(d);
      return { ...base, type: TRIANGLES, hull: round([]), set, thin: 0 };
    }
  }
}

/** Triangle sets are large and never change, so bodies made from one definition share theirs. */
const sets = new WeakMap<object, TriangleSet>();
function triangleSet(d: ShapeDef & { kind: 'mesh' | 'heightfield' }): TriangleSet {
  const key = d.kind === 'mesh' ? d.indices : d.heights;
  let set = sets.get(key);
  if (!set) {
    set = d.kind === 'mesh' ? new TriangleSet(d.vertices, d.indices) : heightTriangles(d.columns, d.rows, d.heights, d.size[0], d.size[1]);
    sets.set(key, set);
  }
  return set;
}

export function shapeVolume(d: ShapeDef): SolidMass {
  switch (d.kind) {
    case 'box': {
      const [x, y, z] = d.size, v = x * y * z;
      return { volume: v, center: [0, 0, 0], inertia: [(v * (y * y + z * z)) / 12, (v * (x * x + z * z)) / 12, (v * (x * x + y * y)) / 12, 0, 0, 0] };
    }
    case 'sphere': {
      const v = (4 / 3) * Math.PI * d.radius * d.radius * d.radius, i = 0.4 * v * d.radius * d.radius;
      return { volume: v, center: [0, 0, 0], inertia: [i, i, i, 0, 0, 0] };
    }
    case 'capsule': {
      const r = d.radius, h = d.height - 2 * r, tube = Math.PI * r * r * h, ball = (4 / 3) * Math.PI * r * r * r;
      const across = tube * ((h * h) / 12 + (r * r) / 4) + ball * (0.4 * r * r + (h * h) / 4 + (3 / 8) * h * r);
      return { volume: tube + ball, center: [0, 0, 0], inertia: [across, tube * 0.5 * r * r + ball * 0.4 * r * r, across, 0, 0, 0] };
    }
    case 'convex':
      return hullMass(convexHull(d.points));
    default:
      return { volume: 0, center: [0, 0, 0], inertia: [0, 0, 0, 0, 0, 0] };
  }
}

/** The mass of a body: its volume, and for a density of 1 its centre and inertia about that. */
export function bodyMass(shapes: readonly ShapeDef[]): SolidMass {
  const parts = shapes.map((d) => {
    const m = shapeVolume(d), c: V3 = [0, 0, 0];
    rotate(d.rotation, 0, m.center[0], m.center[1], m.center[2], c, 0);
    for (let k = 0; k < 3; k++) c[k] += d.offset[k];
    // R·I·Rᵀ, column by column.
    const [xx, yy, zz, xy, xz, yz] = m.inertia, rows = [[xx, xy, xz], [xy, yy, yz], [xz, yz, zz]];
    const r: number[][] = [[], [], []];
    [[1, 0, 0], [0, 1, 0], [0, 0, 1]].forEach((e, k) => rotate(d.rotation, 0, e[0], e[1], e[2], r[k], 0));
    const at = (i: number, j: number): number => {
      let s = 0;
      for (let a = 0; a < 3; a++) for (let b = 0; b < 3; b++) s += r[a][i] * rows[a][b] * r[b][j];
      return s;
    };
    return { v: m.volume, c, i: [at(0, 0), at(1, 1), at(2, 2), at(0, 1), at(0, 2), at(1, 2)] };
  });
  const volume = parts.reduce((s, p) => s + p.v, 0);
  if (!(volume > 0)) return { volume: 0, center: [0, 0, 0], inertia: [0, 0, 0, 0, 0, 0] };
  const center: V3 = [0, 1, 2].map((k) => parts.reduce((s, p) => s + p.v * p.c[k], 0) / volume) as V3;
  const inertia: SolidMass['inertia'] = [0, 0, 0, 0, 0, 0];
  for (const p of parts) {
    const x = p.c[0] - center[0], y = p.c[1] - center[1], z = p.c[2] - center[2];
    const shift = [y * y + z * z, x * x + z * z, x * x + y * y, -x * y, -x * z, -y * z];
    for (let k = 0; k < 6; k++) inertia[k] += p.i[k] + p.v * shift[k];
  }
  return { volume, center, inertia };
}

/** Numbers per float point: x, y, z, volume, then the three edges of the piece of the body it stands for. */
export const FLOAT_STRIDE = 13;

/**
 * Points a body floats on, in its own frame ({@link FLOAT_STRIDE} numbers each). A box is cut into 8 equal pieces;
 * other solids into up to 27 whose volumes are counted on a finer grid.
 */
export function floatPoints(shapes: readonly ShapeDef[]): Float64Array {
  const out: number[] = [];
  for (const d of shapes) {
    const add = (x: number, y: number, z: number, v: number, e: readonly number[]): void => {
      const p: V3 = [0, 0, 0];
      rotate(d.rotation, 0, x, y, z, p, 0);
      out.push(p[0] + d.offset[0], p[1] + d.offset[1], p[2] + d.offset[2], v);
      for (let k = 0; k < 3; k++) {
        rotate(d.rotation, 0, k === 0 ? e[0] : 0, k === 1 ? e[1] : 0, k === 2 ? e[2] : 0, p, 0);
        out.push(...p);
      }
    };
    if (d.kind === 'box') {
      const [x, y, z] = d.size, v = (x * y * z) / 8, s = [x / 2, y / 2, z / 2];
      for (let i = 0; i < 8; i++) add(i & 1 ? x / 4 : -x / 4, i & 2 ? y / 4 : -y / 4, i & 4 ? z / 4 : -z / 4, v, s);
      continue;
    }
    if (d.kind === 'mesh' || d.kind === 'heightfield') continue;
    const hull = d.kind === 'convex' ? convexHull(d.points) : null;
    const lo: V3 = [0, 0, 0], hi: V3 = [0, 0, 0];
    if (d.kind === 'convex') {
      for (let i = 0; i < d.points.length; i++) {
        lo[i % 3] = i < 3 ? d.points[i] : Math.min(lo[i % 3], d.points[i]);
        hi[i % 3] = i < 3 ? d.points[i] : Math.max(hi[i % 3], d.points[i]);
      }
    } else {
      const r = d.radius, h = d.kind === 'capsule' ? d.height / 2 : r;
      lo.splice(0, 3, -r, -h, -r);
      hi.splice(0, 3, r, h, r);
    }
    const inside = (x: number, y: number, z: number): boolean => {
      if (hull) {
        for (let f = 0; f + 1 < hull.faceStart.length; f++) {
          const v = hull.faceVerts[hull.faceStart[f]] * 3;
          if (hull.normals[f * 3] * (x - hull.verts[v]) + hull.normals[f * 3 + 1] * (y - hull.verts[v + 1]) + hull.normals[f * 3 + 2] * (z - hull.verts[v + 2]) > 0) return false;
        }
        return true;
      }
      const s = d.kind === 'capsule' ? d.height / 2 - d.radius : 0, r = d.kind === 'convex' ? 0 : d.radius;
      const up = y > s ? y - s : y < -s ? y + s : 0;
      return x * x + up * up + z * z <= r * r;
    };
    const cells = Array.from({ length: 27 }, () => [0, 0, 0, 0]);
    const step = [0, 1, 2].map((k) => (hi[k] - lo[k]) / 9);
    let total = 0;
    for (let i = 0; i < 729; i++) {
      const a = i % 9, b = ((i / 9) | 0) % 9, c = (i / 81) | 0;
      const x = lo[0] + (a + 0.5) * step[0], y = lo[1] + (b + 0.5) * step[1], z = lo[2] + (c + 0.5) * step[2];
      if (!inside(x, y, z)) continue;
      const cell = cells[((a / 3) | 0) + 3 * ((b / 3) | 0) + 9 * ((c / 3) | 0)];
      cell[0] += x;
      cell[1] += y;
      cell[2] += z;
      cell[3]++;
      total++;
    }
    const volume = shapeVolume(d).volume, size = step.map((s) => 3 * s);
    for (const [x, y, z, n] of cells) if (n) add(x / n, y / n, z / n, (volume * n) / total, size);
  }
  return Float64Array.from(out);
}
