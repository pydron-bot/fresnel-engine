/**
 * A closed mesh as numbers, and the one operation breaking it is made of: keep what lies behind a plane, and close it.
 * No scene, no three: arrays in, arrays out.
 *
 * The way to break a mesh (a Voronoi cell is the mesh cut by the plane half way to every other seed; the cut is
 * closed by triangulating its outline; what falls apart is told by what hangs together) is three-pinata's:
 * https://github.com/dgreenheck/three-pinata, MIT License, Copyright (c) 2023 Daniel Greenheck (`ASSETS_CREDITS.md`).
 */
import { along, fill, outlines, type Next } from './outline';

/**
 * Points, each once, and triangles over them. What belongs to a corner and not to a point (normal, uv) is kept by
 * corner: a crate has eight points and 36 corners.
 */
export interface Solid {
  /** x, y, z of each point. */
  points: number[];
  /** Three points to a triangle, counter-clockwise from outside. */
  corners: number[];
  /** x, y, z and u, v of each corner. */
  normals: number[];
  uvs: number[];
  /** For each triangle: 1 where it was made by a cut, 0 on the old surface. */
  inside: number[];
}

export const emptySolid = (): Solid => ({ points: [], corners: [], normals: [], uvs: [], inside: [] });

/** Points nearer than this part of the mesh's size are one point; and nearer than this to a plane, on it. */
const SAME = 1e-5;

export function sizeOf(points: ArrayLike<number>): number {
  let most = 0;
  for (let k = 0; k < 3; k++) {
    let lo = Infinity, hi = -Infinity;
    for (let i = k; i < points.length; i += 3) {
      lo = Math.min(lo, points[i]);
      hi = Math.max(hi, points[i]);
    }
    most = Math.max(most, hi - lo);
  }
  return most;
}

/** A mesh's arrays as a {@link Solid}: points in the same place are joined, triangles without an area left out. */
export function solidOf(position: ArrayLike<number>, normal: ArrayLike<number>, uv?: ArrayLike<number> | null, index?: ArrayLike<number> | null): Solid {
  const s = emptySolid(), at = new Map<string, number>(), same = sizeOf(position) * SAME || 1;
  const point = (i: number): number => {
    const x = position[i * 3], y = position[i * 3 + 1], z = position[i * 3 + 2];
    const key = `${Math.round(x / same)},${Math.round(y / same)},${Math.round(z / same)}`;
    let p = at.get(key);
    if (p === undefined) {
      at.set(key, (p = s.points.length / 3));
      s.points.push(x, y, z);
    }
    return p;
  };
  const count = index ? index.length : position.length / 3;
  for (let i = 0; i + 2 < count; i += 3) {
    const from = [0, 1, 2].map((k) => (index ? index[i + k] : i + k)), [a, b, c] = from.map(point);
    if (a === b || b === c || c === a) continue;
    s.corners.push(a, b, c);
    s.inside.push(0);
    for (const f of from) {
      s.normals.push(normal[f * 3], normal[f * 3 + 1], normal[f * 3 + 2]);
      s.uvs.push(uv ? uv[f * 2] : 0, uv ? uv[f * 2 + 1] : 0);
    }
  }
  return s;
}

/** Sides of triangles with nothing on the other side of them: 0 in a closed mesh. */
export function openEdges(s: Solid): number {
  const n = s.points.length / 3, net = new Map<number, number>();
  for (let i = 0; i < s.corners.length; i += 3) {
    for (let k = 0; k < 3; k++) {
      const a = s.corners[i + k], b = s.corners[i + ((k + 1) % 3)], key = a < b ? a * n + b : b * n + a;
      net.set(key, (net.get(key) ?? 0) + (a < b ? 1 : -1));
    }
  }
  let open = 0;
  for (const v of net.values()) open += Math.abs(v);
  return open;
}

/** What it encloses (of a closed mesh; negative where it is inside out). */
export function volumeOf({ points: p, corners }: Solid): number {
  let six = 0;
  for (let i = 0; i < corners.length; i += 3) {
    const a = corners[i] * 3, b = corners[i + 1] * 3, c = corners[i + 2] * 3;
    six += p[a] * (p[b + 1] * p[c + 2] - p[b + 2] * p[c + 1]) + p[a + 1] * (p[b + 2] * p[c] - p[b] * p[c + 2]) + p[a + 2] * (p[b] * p[c + 1] - p[b + 1] * p[c]);
  }
  return six / 6;
}

/**
 * What of `s` lies behind the plane n·p = d (`nx, ny, nz` of length 1), closed where it was cut. The new faces have the
 * plane's normal, and uvs in units of `uvScale` across it. `near`: as near as this to the plane counts as on it.
 */
export function behind(s: Solid, nx: number, ny: number, nz: number, d: number, near: number, uvScale = 1): Solid {
  const { points, corners, normals, uvs, inside } = s, count = points.length / 3;
  const off = new Float64Array(count);
  let front = false, back = false;
  for (let i = 0; i < count; i++) {
    const o = points[i * 3] * nx + points[i * 3 + 1] * ny + points[i * 3 + 2] * nz - d;
    off[i] = Math.abs(o) <= near ? 0 : o;
    if (off[i] > 0) front = true;
    else if (off[i] < 0) back = true;
  }
  if (!back) return emptySolid();
  if (!front) return s;
  const out = emptySolid(), moved = new Int32Array(count).fill(-1), cut = new Map<number, number>(), onPlane: boolean[] = [];
  const keep = (p: number): number => {
    if (moved[p] >= 0) return moved[p];
    onPlane.push(off[p] === 0);
    out.points.push(points[p * 3], points[p * 3 + 1], points[p * 3 + 2]);
    return (moved[p] = out.points.length / 3 - 1);
  };
  /** Where the edge a-b meets the plane: one point for both triangles beside it. */
  const cross = (a: number, b: number): number => {
    if (a > b) [a, b] = [b, a];
    const key = a * count + b;
    let p = cut.get(key);
    if (p === undefined) {
      const t = off[a] / (off[a] - off[b]);
      cut.set(key, (p = out.points.length / 3));
      onPlane.push(true);
      for (let k = 0; k < 3; k++) out.points.push(points[a * 3 + k] + (points[b * 3 + k] - points[a * 3 + k]) * t);
    }
    return p;
  };
  // One clipped triangle: its points, and each corner's normal and uv (3 + 2).
  const at: number[] = [], has: number[][] = [];
  const corner = (c: number): number[] => [normals[c * 3], normals[c * 3 + 1], normals[c * 3 + 2], uvs[c * 2], uvs[c * 2 + 1]];
  for (let i = 0; i < corners.length; i += 3) {
    const o0 = off[corners[i]], o1 = off[corners[i + 1]], o2 = off[corners[i + 2]];
    if (o0 >= 0 && o1 >= 0 && o2 >= 0) {
      // In the plane itself: part of what is behind only where it faces out of it.
      if (o0 || o1 || o2 || facing(points, corners, i, nx, ny, nz) < 0) continue;
    }
    at.length = has.length = 0;
    for (let k = 0; k < 3; k++) {
      const c = i + k, e = i + ((k + 1) % 3), a = corners[c], b = corners[e];
      if (off[a] <= 0) {
        at.push(keep(a));
        has.push(corner(c));
      }
      if (off[a] * off[b] < 0) {
        const t = off[a] / (off[a] - off[b]), p = corner(c), q = corner(e);
        at.push(cross(a, b));
        const m = p.map((v, j) => v + (q[j] - v) * t), l = Math.hypot(m[0], m[1], m[2]) || 1;
        has.push([m[0] / l, m[1] / l, m[2] / l, m[3], m[4]]);
      }
    }
    for (let k = 1; k + 1 < at.length; k++) {
      out.corners.push(at[0], at[k], at[k + 1]);
      out.inside.push(inside[i / 3]);
      for (const h of [has[0], has[k], has[k + 1]]) {
        out.normals.push(h[0], h[1], h[2]);
        out.uvs.push(h[3], h[4]);
      }
    }
  }
  close(out, onPlane, nx, ny, nz, uvScale);
  return out;
}

function facing(p: number[], corners: number[], i: number, nx: number, ny: number, nz: number): number {
  const a = corners[i] * 3, b = corners[i + 1] * 3, c = corners[i + 2] * 3;
  const ux = p[b] - p[a], uy = p[b + 1] - p[a + 1], uz = p[b + 2] - p[a + 2], vx = p[c] - p[a], vy = p[c + 1] - p[a + 1], vz = p[c + 2] - p[a + 2];
  return (uy * vz - uz * vy) * nx + (uz * vx - ux * vz) * ny + (ux * vy - uy * vx) * nz;
}

/** Fills what is open in the plane: along every edge in it that has a triangle on one side only. */
function close(s: Solid, onPlane: readonly boolean[], nx: number, ny: number, nz: number, uvScale: number): void {
  const { points: p, corners } = s, n = p.length / 3, net = new Map<number, number>();
  for (let i = 0; i < corners.length; i += 3) {
    for (let k = 0; k < 3; k++) {
      const a = corners[i + k], b = corners[i + ((k + 1) % 3)];
      if (!onPlane[a] || !onPlane[b]) continue;
      const key = a < b ? a * n + b : b * n + a;
      net.set(key, (net.get(key) ?? 0) + (a < b ? 1 : -1));
    }
  }
  // The face goes along each of those the other way round.
  const next: Next = new Map();
  for (const [key, times] of net) {
    const lo = Math.floor(key / n), hi = key % n;
    for (let i = Math.abs(times); i > 0; i--) times > 0 ? along(next, hi, lo) : along(next, lo, hi);
  }
  if (next.size) addFace(s, next, nx, ny, nz, uvScale);
}

/** A new inside face with this normal over closed outlines (each edge from a point to its next, counter-clockwise from in front). */
export function addFace(s: Solid, next: Next, nx: number, ny: number, nz: number, uvScale: number): void {
  const { points: p, corners } = s, n = p.length / 3;
  // Two directions across the plane, u × v = n: counter-clockwise is seen from in front.
  const flat = Math.abs(nx) < 0.6 ? [1, 0, 0] : [0, 1, 0];
  let ux = flat[1] * nz - flat[2] * ny, uy = flat[2] * nx - flat[0] * nz, uz = flat[0] * ny - flat[1] * nx;
  const l = Math.hypot(ux, uy, uz);
  ux /= l, uy /= l, uz /= l;
  const vx = ny * uz - nz * uy, vy = nz * ux - nx * uz, vz = nx * uy - ny * ux;
  const X = new Float64Array(n), Y = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    X[i] = p[i * 3] * ux + p[i * 3 + 1] * uy + p[i * 3 + 2] * uz;
    Y[i] = p[i * 3] * vx + p[i * 3 + 1] * vy + p[i * 3 + 2] * vz;
  }
  for (const t of fill(outlines(next, X, Y), X, Y)) {
    corners.push(t);
    s.normals.push(nx, ny, nz);
    s.uvs.push(X[t] / uvScale, Y[t] / uvScale);
  }
  while (s.inside.length < corners.length / 3) s.inside.push(1);
}

/** Its parts that hang together, each a solid of its own, with no point that isn't used. A hollow inside one (a surface inside out) stays with it: with the largest. */
export function partsOf(s: Solid): Solid[] {
  const { points, corners, normals, uvs, inside } = s, n = points.length / 3, root = new Int32Array(n);
  for (let i = 0; i < n; i++) root[i] = i;
  const find = (i: number): number => {
    while (root[i] !== i) i = root[i] = root[root[i]];
    return i;
  };
  for (let i = 0; i < corners.length; i += 3) {
    const a = find(corners[i]);
    root[find(corners[i + 1])] = a;
    root[find(corners[i + 2])] = a;
  }
  const roots = new Set<number>();
  for (let i = 0; i < corners.length; i += 3) roots.add(find(corners[i]));
  const parts = new Map([...roots].map((r) => [r, emptySolid()])), moved = new Int32Array(n).fill(-1);
  const add = (to: Solid, i: number): void => {
    for (let c = i; c < i + 3; c++) {
      const p = corners[c];
      if (moved[p] < 0) {
        moved[p] = to.points.length / 3;
        to.points.push(points[p * 3], points[p * 3 + 1], points[p * 3 + 2]);
      }
      to.corners.push(moved[p]);
      to.normals.push(normals[c * 3], normals[c * 3 + 1], normals[c * 3 + 2]);
      to.uvs.push(uvs[c * 2], uvs[c * 2 + 1]);
    }
    to.inside.push(inside[i / 3]);
  };
  for (let i = 0; i < corners.length; i += 3) add(parts.get(find(corners[i]))!, i);
  const all = [...parts.values()].map((solid) => ({ solid, size: volumeOf(solid) })), largest = all.reduce((a, b) => (b.size > a.size ? b : a));
  const whole: Solid[] = [];
  for (const { solid, size } of all) {
    if (size >= 0 || largest.size <= 0) {
      whole.push(solid);
      continue;
    }
    const to = largest.solid, from = to.points.length / 3;
    for (const p of solid.points) to.points.push(p);
    for (const c of solid.corners) to.corners.push(c + from);
    for (const v of solid.normals) to.normals.push(v);
    for (const v of solid.uvs) to.uvs.push(v);
    for (const v of solid.inside) to.inside.push(v);
  }
  return whole;
}
