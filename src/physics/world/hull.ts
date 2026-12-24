/** Convex hulls with whole polygons for faces, and the mass of a solid made of triangles. */
import { square, type V3 } from './math';

export interface Hull {
  /** x, y, z per corner. */
  verts: Float64Array;
  /** Unit normal per face, and the corners of face f: `faceVerts[faceStart[f] … faceStart[f + 1]]`, counter-clockwise from outside. */
  normals: Float64Array;
  faceStart: Int32Array;
  faceVerts: Int32Array;
  /** Per edge: its two corners, the face on its left going from the first to the second, and the face on its right. */
  edges: Int32Array;
}

export interface SolidMass {
  volume: number;
  center: V3;
  /** About the centre for a density of 1: xx, yy, zz, xy, xz, yz. */
  inertia: [number, number, number, number, number, number];
}

const MAX_CORNERS = 64;

interface Tri {
  a: number;
  b: number;
  c: number;
  nx: number;
  ny: number;
  nz: number;
  d: number;
  alive: boolean;
}

/** The convex hull of some points. Throws when they are flat. */
export function convexHull(points: ArrayLike<number>): Hull {
  let p = distinct(points);
  let tris = triangles(p);
  const used = new Set<number>();
  for (const t of tris) used.add(t.a).add(t.b).add(t.c);
  if (used.size > MAX_CORNERS) {
    // Keep the corners furthest out in evenly spread directions.
    const keep = new Set<number>();
    const golden = 0.6180339887498949;
    for (let i = 0; i < MAX_CORNERS; i++) {
      const y = 1 - (2 * (i + 0.5)) / MAX_CORNERS, r = Math.sqrt(1 - y * y);
      // A square spiral stands in for the usual round one: no sine needed.
      const u = ((i * golden) % 1) * 4, side = Math.floor(u), f = (u - side) * 2 - 1;
      let x = side === 0 ? 1 : side === 1 ? -f : side === 2 ? -1 : f;
      let z = side === 0 ? f : side === 1 ? 1 : side === 2 ? -f : -1;
      const n = Math.sqrt(x * x + z * z);
      x *= r / n;
      z *= r / n;
      let best = -Infinity, at = 0;
      for (const v of used) {
        const s = x * p[v * 3] + y * p[v * 3 + 1] + z * p[v * 3 + 2];
        if (s > best) {
          best = s;
          at = v;
        }
      }
      keep.add(at);
    }
    p = Float64Array.from([...keep].sort((a, b) => a - b).flatMap((v) => [p[v * 3], p[v * 3 + 1], p[v * 3 + 2]]));
    tris = triangles(p);
  }
  return polygons(p, tris);
}

function distinct(points: ArrayLike<number>): Float64Array {
  if (points.length % 3 || points.length < 12) throw new RangeError('A convex shape needs at least four x, y, z corners');
  const out: number[] = [];
  let size = 0;
  for (let i = 0; i < points.length; i++) {
    if (!Number.isFinite(points[i])) throw new RangeError('Invalid convex corner');
    size = Math.max(size, Math.abs(points[i]));
  }
  const eps = square(size * 1e-6);
  for (let i = 0; i < points.length; i += 3) {
    let same = false;
    for (let j = 0; j < out.length && !same; j += 3) {
      const x = points[i] - out[j], y = points[i + 1] - out[j + 1], z = points[i + 2] - out[j + 2];
      same = x * x + y * y + z * z <= eps;
    }
    if (!same) out.push(points[i], points[i + 1], points[i + 2]);
  }
  return Float64Array.from(out);
}

function triangles(p: Float64Array): Tri[] {
  const n = p.length / 3;
  let size = 0;
  for (const v of p) size = Math.max(size, Math.abs(v));
  const eps = size * 1e-7;
  const make = (a: number, b: number, c: number): Tri => {
    const ux = p[b * 3] - p[a * 3], uy = p[b * 3 + 1] - p[a * 3 + 1], uz = p[b * 3 + 2] - p[a * 3 + 2];
    const vx = p[c * 3] - p[a * 3], vy = p[c * 3 + 1] - p[a * 3 + 1], vz = p[c * 3 + 2] - p[a * 3 + 2];
    let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    const l = Math.sqrt(nx * nx + ny * ny + nz * nz) || 1;
    nx /= l;
    ny /= l;
    nz /= l;
    return { a, b, c, nx, ny, nz, d: nx * p[a * 3] + ny * p[a * 3 + 1] + nz * p[a * 3 + 2], alive: true };
  };
  const above = (t: Tri, v: number): number => t.nx * p[v * 3] + t.ny * p[v * 3 + 1] + t.nz * p[v * 3 + 2] - t.d;
  // The first four corners: two far apart, the furthest from their line, the furthest from that plane.
  let i0 = 0, i1 = 0, i2 = -1, i3 = -1, best = -1;
  for (let i = 1; i < n; i++) if (p[i * 3] < p[i0 * 3]) i0 = i;
  const far = (from: number, to: number): number => square(p[from * 3] - p[to * 3]) + square(p[from * 3 + 1] - p[to * 3 + 1]) + square(p[from * 3 + 2] - p[to * 3 + 2]);
  for (let i = 0; i < n; i++) if (far(i0, i) > far(i0, i1)) i1 = i;
  for (let i = 0; i < n; i++) {
    const ux = p[i1 * 3] - p[i0 * 3], uy = p[i1 * 3 + 1] - p[i0 * 3 + 1], uz = p[i1 * 3 + 2] - p[i0 * 3 + 2];
    const vx = p[i * 3] - p[i0 * 3], vy = p[i * 3 + 1] - p[i0 * 3 + 1], vz = p[i * 3 + 2] - p[i0 * 3 + 2];
    const s = square(uy * vz - uz * vy) + square(uz * vx - ux * vz) + square(ux * vy - uy * vx);
    if (s > best) {
      best = s;
      i2 = i;
    }
  }
  const base = make(i0, i1, i2);
  best = 0;
  for (let i = 0; i < n; i++) {
    const s = Math.abs(above(base, i));
    if (s > best) {
      best = s;
      i3 = i;
    }
  }
  if (i3 < 0 || best <= eps * 10) throw new RangeError('A convex shape needs corners that are not all in one plane');
  if (above(base, i3) > 0) [i1, i2] = [i2, i1];
  let tris = [make(i0, i1, i2), make(i0, i3, i1), make(i1, i3, i2), make(i2, i3, i0)];
  const open = new Map<number, [number, number]>();
  for (let v = 0; v < n; v++) {
    if (v === i0 || v === i1 || v === i2 || v === i3) continue;
    let seen = false;
    for (const t of tris) {
      t.alive = above(t, v) <= eps;
      if (!t.alive) seen = true;
    }
    if (!seen) continue;
    // The rim of what the corner sees: edges whose other side stays.
    open.clear();
    for (const t of tris) {
      if (t.alive) continue;
      for (const [a, b] of [[t.a, t.b], [t.b, t.c], [t.c, t.a]] as [number, number][]) {
        if (!open.delete(b * n + a)) open.set(a * n + b, [a, b]);
      }
    }
    tris = tris.filter((t) => t.alive);
    for (const [a, b] of open.values()) tris.push(make(a, b, v));
  }
  return tris;
}

/** Joins triangles in one plane into polygons. */
function polygons(p: Float64Array, tris: Tri[]): Hull {
  const n = p.length / 3;
  const owner = new Map<number, number>();
  tris.forEach((t, i) => {
    owner.set(t.a * n + t.b, i);
    owner.set(t.b * n + t.c, i);
    owner.set(t.c * n + t.a, i);
  });
  const face = new Int32Array(tris.length).fill(-1);
  const normals: number[] = [];
  const loops: number[][] = [];
  for (let i = 0; i < tris.length; i++) {
    if (face[i] >= 0) continue;
    // The largest triangle still free gives the best normal, so start from it.
    let seed = -1, area = -1;
    for (let j = 0; j < tris.length; j++) {
      if (face[j] >= 0) continue;
      const t = tris[j];
      const ux = p[t.b * 3] - p[t.a * 3], uy = p[t.b * 3 + 1] - p[t.a * 3 + 1], uz = p[t.b * 3 + 2] - p[t.a * 3 + 2];
      const vx = p[t.c * 3] - p[t.a * 3], vy = p[t.c * 3 + 1] - p[t.a * 3 + 1], vz = p[t.c * 3 + 2] - p[t.a * 3 + 2];
      const s = square(uy * vz - uz * vy) + square(uz * vx - ux * vz) + square(ux * vy - uy * vx);
      if (s > area) {
        area = s;
        seed = j;
      }
    }
    if (seed !== i) i--;
    const id = loops.length, s = tris[seed];
    const next = new Map<number, number>();
    const stack = [seed];
    face[seed] = id;
    while (stack.length) {
      const t = tris[stack.pop()!];
      for (const [a, b] of [[t.a, t.b], [t.b, t.c], [t.c, t.a]] as [number, number][]) {
        const j = owner.get(b * n + a)!;
        const o = tris[j];
        if (face[j] === id) continue;
        if (face[j] < 0 && o.nx * s.nx + o.ny * s.ny + o.nz * s.nz > 1 - 1e-5) {
          face[j] = id;
          stack.push(j);
        }
      }
    }
    for (let j = 0; j < tris.length; j++) {
      if (face[j] !== id) continue;
      const t = tris[j];
      for (const [a, b] of [[t.a, t.b], [t.b, t.c], [t.c, t.a]] as [number, number][])
        if (face[owner.get(b * n + a)!] !== id) next.set(a, b);
    }
    const loop: number[] = [];
    const first = next.keys().next().value as number;
    for (let v = first; loop.length <= next.size; ) {
      loop.push(v);
      v = next.get(v)!;
      if (v === first) break;
    }
    loops.push(loop);
    normals.push(s.nx, s.ny, s.nz);
  }
  // Drop corners no polygon uses, so the first corner of every list is a real one.
  const map = new Int32Array(n).fill(-1);
  const verts: number[] = [];
  for (const loop of loops)
    for (const v of loop)
      if (map[v] < 0) {
        map[v] = verts.length / 3;
        verts.push(p[v * 3], p[v * 3 + 1], p[v * 3 + 2]);
      }
  return assemble(verts, normals, loops.map((l) => l.map((v) => map[v])));
}

function assemble(verts: number[], normals: number[], loops: number[][]): Hull {
  const faceStart = new Int32Array(loops.length + 1);
  loops.forEach((l, i) => (faceStart[i + 1] = faceStart[i] + l.length));
  const n = verts.length / 3;
  const half = new Map<number, number>();
  const edges: number[] = [];
  loops.forEach((l, f) => l.forEach((a, i) => half.set(a * n + l[(i + 1) % l.length], f)));
  loops.forEach((l, f) =>
    l.forEach((a, i) => {
      const b = l[(i + 1) % l.length];
      if (a < b) edges.push(a, b, f, half.get(b * n + a) ?? f);
    }),
  );
  return { verts: Float64Array.from(verts), normals: Float64Array.from(normals), faceStart, faceVerts: Int32Array.from(loops.flat()), edges: Int32Array.from(edges) };
}

export function boxHull(hx: number, hy: number, hz: number): Hull {
  const verts: number[] = [];
  for (let i = 0; i < 8; i++) verts.push(i & 1 ? hx : -hx, i & 2 ? hy : -hy, i & 4 ? hz : -hz);
  // Faces +x −x +y −y +z −z: face 2a + (negative) belongs to axis a, which the box test relies on.
  return assemble(verts, [1, 0, 0, -1, 0, 0, 0, 1, 0, 0, -1, 0, 0, 0, 1, 0, 0, -1], [
    [1, 3, 7, 5], [0, 4, 6, 2], [2, 6, 7, 3], [0, 1, 5, 4], [4, 5, 7, 6], [0, 2, 3, 1],
  ]);
}

/** Volume, centre and inertia of a closed hull (Tonon's formulas over tetrahedra from its middle). */
export function hullMass(h: Hull): SolidMass {
  const v = h.verts, n = v.length / 3;
  let ox = 0, oy = 0, oz = 0;
  for (let i = 0; i < n; i++) {
    ox += v[i * 3] / n;
    oy += v[i * 3 + 1] / n;
    oz += v[i * 3 + 2] / n;
  }
  let volume = 0, cx = 0, cy = 0, cz = 0;
  let xx = 0, yy = 0, zz = 0, xy = 0, xz = 0, yz = 0;
  for (let f = 0; f + 1 < h.faceStart.length; f++) {
    for (let k = h.faceStart[f] + 1; k + 1 < h.faceStart[f + 1]; k++) {
      const a = h.faceVerts[h.faceStart[f]] * 3, b = h.faceVerts[k] * 3, c = h.faceVerts[k + 1] * 3;
      const ax = v[a] - ox, ay = v[a + 1] - oy, az = v[a + 2] - oz;
      const bx = v[b] - ox, by = v[b + 1] - oy, bz = v[b + 2] - oz;
      const dx = v[c] - ox, dy = v[c + 1] - oy, dz = v[c + 2] - oz;
      const det = ax * (by * dz - bz * dy) - ay * (bx * dz - bz * dx) + az * (bx * dy - by * dx);
      volume += det / 6;
      cx += (det / 24) * (ax + bx + dx);
      cy += (det / 24) * (ay + by + dy);
      cz += (det / 24) * (az + bz + dz);
      const s = det / 60, m = det / 120;
      const q = (p: number, r: number, t: number): number => s * (p * p + r * r + t * t + p * r + p * t + r * t);
      xx += q(ax, bx, dx);
      yy += q(ay, by, dy);
      zz += q(az, bz, dz);
      const x = (p: number, r: number, t: number, i: number, j: number, l: number): number =>
        m * (2 * (p * i + r * j + t * l) + p * j + p * l + r * i + r * l + t * i + t * j);
      xy += x(ax, bx, dx, ay, by, dy);
      xz += x(ax, bx, dx, az, bz, dz);
      yz += x(ay, by, dy, az, bz, dz);
    }
  }
  cx /= volume;
  cy /= volume;
  cz /= volume;
  xx -= volume * cx * cx;
  yy -= volume * cy * cy;
  zz -= volume * cz * cz;
  return {
    volume,
    center: [cx + ox, cy + oy, cz + oz],
    inertia: [yy + zz, xx + zz, xx + yy, -(xy - volume * cx * cy), -(xz - volume * cx * cz), -(yz - volume * cy * cz)],
  };
}
