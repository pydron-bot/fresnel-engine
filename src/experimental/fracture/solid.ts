/**
 * A closed mesh as numbers, and the one operation breaking it is made of: keep what lies behind a plane, and close it.
 * No scene, no three: arrays in, arrays out.
 *
 * The way to break a mesh (a Voronoi cell is the mesh cut by the plane half way to every other seed; the cut is
 * closed by triangulating its outline; what falls apart is told by what hangs together) is three-pinata's:
 * https://github.com/dgreenheck/three-pinata, MIT License, Copyright (c) 2023 Daniel Greenheck (`ASSETS_CREDITS.md`).
 */
import { allAtOnce, type Steps } from '../../core/steps';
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
  /** For each triangle: which one of the mesh it is, or a part of; -1 where it was made by a cut. */
  from: number[];
}

export const emptySolid = (): Solid => ({ points: [], corners: [], normals: [], uvs: [], from: [] });

/** Points are joined in cells of this part of the mesh's size, and across the side of a cell where they are nearer than {@link BESIDE} of it. */
const SAME = 1e-5;
const BESIDE = 0.3;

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

/** A mesh as a game has it. */
export interface MeshArrays {
  position: ArrayLike<number>;
  /** Left out: each triangle's own. */
  normal?: ArrayLike<number> | null;
  uv?: ArrayLike<number> | null;
  index?: ArrayLike<number> | null;
  /** Red, green, blue (0 to 1) of each point. Each triangle keeps one colour, its first corner's. */
  color?: ArrayLike<number> | null;
  /** For each triangle: 1 on the inside of something broken before. */
  inside?: ArrayLike<number> | null;
}

/** Triangles looked at in one step. */
const LOOK = 700;

/** A mesh's arrays as a {@link Solid}: points in the same place are joined, and triangles with two corners in one place left out. */
export function* solidOf(mesh: MeshArrays): Steps<Solid> {
  const { position, normal, uv, index } = mesh, s = emptySolid(), at = new Map<number, number>(), lo = [Infinity, Infinity, Infinity];
  for (let i = 0; i < position.length; i++) if (position[i] < lo[i % 3]) lo[i % 3] = position[i];
  const same = sizeOf(position) * SAME || 1, wide = 2 ** 17, total = position.length / 3, cell = [0, 0, 0], to = [0, 0, 0];
  const point = (i: number): number => {
    const x = position[i * 3], y = position[i * 3 + 1], z = position[i * 3 + 2];
    for (let k = 0; k < 3; k++) {
      const v = (position[i * 3 + k] - lo[k]) / same, off = v - (cell[k] = Math.round(v));
      // By the side of its cell: the same point may have come to lie in the next one.
      to[k] = off > 0.5 - BESIDE ? 1 : off < BESIDE - 0.5 ? -1 : 0;
    }
    const key = (cell[0] * wide + cell[1]) * wide + cell[2];
    let p = at.get(key);
    for (let n = 1; p === undefined && n < 8; n++) {
      if ((n & 1 && !to[0]) || (n & 2 && !to[1]) || (n & 4 && !to[2])) continue;
      const q = at.get(key + ((n & 1 ? to[0] * wide : 0) + (n & 2 ? to[1] : 0)) * wide + (n & 4 ? to[2] : 0));
      if (q !== undefined && Math.max(Math.abs(s.points[q * 3] - x), Math.abs(s.points[q * 3 + 1] - y), Math.abs(s.points[q * 3 + 2] - z)) < BESIDE * same) at.set(key, (p = q)); // (Its cell is that point's from now on, so that every copy goes there.)
    }
    if (p === undefined) {
      at.set(key, (p = s.points.length / 3));
      s.points.push(x, y, z);
    }
    return p;
  };
  const count = index ? index.length : position.length / 3, own = [0, 0, 0];
  for (let i = 0; i + 2 < count; i += 3) {
    if (i % (LOOK * 3) === LOOK * 3 - 3) yield 'the mesh';
    const f = index ? index[i] : i, g = index ? index[i + 1] : i + 1, h = index ? index[i + 2] : i + 2;
    if (!(f < total && g < total && h < total)) continue;
    const a = point(f), b = point(g), c = point(h);
    if (a === b || b === c || c === a) continue;
    s.corners.push(a, b, c);
    s.from.push(i / 3);
    if (!normal) flat(position, f * 3, g * 3, h * 3, own);
    for (const v of [f, g, h]) {
      if (normal) s.normals.push(normal[v * 3], normal[v * 3 + 1], normal[v * 3 + 2]);
      else s.normals.push(own[0], own[1], own[2]);
      s.uvs.push(uv ? uv[v * 2] : 0, uv ? uv[v * 2 + 1] : 0);
    }
  }
  return s;
}

function flat(p: ArrayLike<number>, a: number, b: number, c: number, out: number[]): void {
  const ux = p[b] - p[a], uy = p[b + 1] - p[a + 1], uz = p[b + 2] - p[a + 2], vx = p[c] - p[a], vy = p[c + 1] - p[a + 1], vz = p[c + 2] - p[a + 2];
  const x = uy * vz - uz * vy, y = uz * vx - ux * vz, z = ux * vy - uy * vx, l = Math.hypot(x, y, z) || 1;
  out[0] = x / l, out[1] = y / l, out[2] = z / l;
}

/** Sides of triangles with nothing on the other side of them: 0 in a closed mesh. */
export function* openSides(s: Solid): Steps<number> {
  const n = s.points.length / 3, net = new Map<number, number>();
  let open = 0;
  for (let i = 0; i < s.corners.length; i += 3) {
    if (i % (LOOK * 3) === LOOK * 3 - 3) yield 'its sides';
    for (let k = 0; k < 3; k++) {
      const a = s.corners[i + k], b = s.corners[i + ((k + 1) % 3)], key = a < b ? a * n + b : b * n + a, was = net.get(key) ?? 0, is = was + (a < b ? 1 : -1);
      open += Math.abs(is) - Math.abs(was);
      net.set(key, is);
    }
  }
  return open;
}

export const openEdges = (s: Solid): number => allAtOnce(openSides(s));

/** What it encloses (of a closed mesh; negative where it is inside out). */
export function volumeOf({ points: p, corners }: Pick<Solid, 'points' | 'corners'>): number {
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
  const { points, corners, normals, uvs, from } = s, count = points.length / 3;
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
      out.from.push(from[i / 3]);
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
  if (next.size) allAtOnce(addFace(s, next, nx, ny, nz, uvScale));
}

/** A new inside face with this normal over closed outlines (each edge from a point to its next, counter-clockwise from in front). */
export function* addFace(s: Solid, next: Next, nx: number, ny: number, nz: number, uvScale: number): Steps<void> {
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
  for (const t of yield* fill(outlines(next, X, Y), X, Y)) {
    corners.push(t);
    s.normals.push(nx, ny, nz);
    s.uvs.push(X[t] / uvScale, Y[t] / uvScale);
  }
  while (s.from.length < corners.length / 3) s.from.push(-1);
}

/**
 * Fills the holes of a mesh that isn't closed: a crate without a bottom gets one. Each hole flat, in the plane it lies in
 * best. A side split at a point that its neighbour doesn't have leaves a hole that is a line: triangles without an area
 * close that. How many there were; it may still be open afterwards (`openSides`).
 */
export function* mend(s: Solid): Steps<number> {
  const { points: p, corners } = s, n = p.length / 3, net = new Map<number, number>();
  for (let i = 0; i < corners.length; i += 3) {
    for (let k = 0; k < 3; k++) {
      const a = corners[i + k], b = corners[i + ((k + 1) % 3)], key = a < b ? a * n + b : b * n + a;
      net.set(key, (net.get(key) ?? 0) + (a < b ? 1 : -1));
    }
  }
  const next: Next = new Map();
  for (const [key, times] of net) {
    const lo = Math.floor(key / n), hi = key % n;
    for (let i = Math.abs(times); i > 0; i--) times > 0 ? along(next, hi, lo) : along(next, lo, hi);
  }
  let holes = 0;
  // Along the edges until a point comes a second time: that much is one hole.
  for (const start of next.keys()) {
    while (next.get(start)!.length) {
      const way = [start], at = new Map([[start, 0]]);
      for (let a = start; ; ) {
        const b = next.get(a)?.pop();
        if (b === undefined) break;
        const back = at.get(b);
        if (back === undefined) {
          at.set(b, way.length);
          way.push((a = b));
          continue;
        }
        const loop = way.splice(back + 1);
        loop.unshift(b);
        for (const q of loop) if (q !== b) at.delete(q);
        if (loop.length > 2) {
          let x = 0, y = 0, z = 0, round = 0;
          for (let i = 0; i < loop.length; i++) {
            const u = loop[i] * 3, v = loop[(i + 1) % loop.length] * 3;
            round += Math.hypot(p[u] - p[v], p[u + 1] - p[v + 1], p[u + 2] - p[v + 2]);
            x += (p[u + 1] - p[v + 1]) * (p[u + 2] + p[v + 2]);
            y += (p[u + 2] - p[v + 2]) * (p[u] + p[v]);
            z += (p[u] - p[v]) * (p[u + 1] + p[v + 1]);
          }
          const l = Math.hypot(x, y, z);
          const one: Next = new Map(loop.map((q, i) => [q, [loop[(i + 1) % loop.length]]]));
          if (l > round * round * 1e-7) yield* addFace(s, one, x / l, y / l, z / l, 1);
          else seam(s, loop);
          holes++;
          yield 'a hole';
        }
        a = b;
        if (!way.length) break;
      }
    }
  }
  return holes;
}

/** Closes a hole that is a line. The faces have no area, so any normal across them does. */
function seam(s: Solid, loop: readonly number[]): void {
  const { points: p } = s, a = loop[0] * 3;
  let far = 0, x = 0, y = 0, z = 0;
  for (const q of loop) {
    const dx = p[q * 3] - p[a], dy = p[q * 3 + 1] - p[a + 1], dz = p[q * 3 + 2] - p[a + 2], l = Math.hypot(dx, dy, dz);
    if (l > far) (far = l), (x = dx / l), (y = dy / l), (z = dz / l);
  }
  const l = Math.hypot(x, y), across = l > 0.1 ? [y / l, -x / l, 0] : [1, 0, 0];
  for (let i = 1; i + 1 < loop.length; i++) {
    s.corners.push(loop[0], loop[i], loop[i + 1]);
    s.normals.push(...across, ...across, ...across);
    s.uvs.push(0, 0, 0, 0, 0, 0);
    s.from.push(-1);
  }
}

/**
 * Its parts that hang together, each a solid of its own, with no point that isn't used. A hollow inside one (a surface
 * inside out) stays with it. Not `apart`: all of it as one. None of nothing.
 */
export function partsOf(s: Solid, apart = true): Solid[] {
  const { points, corners, normals, uvs, from } = s, n = points.length / 3, find = apart ? joined(s) : () => 0, roots = new Set<number>();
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
    to.from.push(from[i / 3]);
  };
  for (let i = 0; i < corners.length; i += 3) add(parts.get(find(corners[i]))!, i);
  const all = [...parts.values()].map((solid) => ({ solid, size: volumeOf(solid) })), least = 1e-9 * Math.max(...all.map((p) => p.size)), full = all.filter((p) => p.size > 0).sort((a, b) => a.size - b.size), hollow = all.filter((p) => p.size < -least);
  if (!full.length || !hollow.length) return all.map((p) => p.solid);
  // Told before any of them is joined: each hollow goes to the smallest part it lies in.
  const homes = hollow.map(({ solid: { points: p }, size }) => (full.find((o) => o.size > -size && holds(o.solid, p[0], p[1], p[2])) ?? full[full.length - 1]).solid);
  for (const [i, { solid }] of hollow.entries()) {
    const to = homes[i], first = to.points.length / 3;
    for (const p of solid.points) to.points.push(p);
    for (const c of solid.corners) to.corners.push(c + first);
    for (const v of solid.normals) to.normals.push(v);
    for (const v of solid.uvs) to.uvs.push(v);
    for (const v of solid.from) to.from.push(v);
  }
  return all.filter((p) => !hollow.includes(p)).map((p) => p.solid);
}

/** For each point, one that stands for all it hangs together with. */
function joined({ points, corners }: Solid): (i: number) => number {
  const root = new Int32Array(points.length / 3);
  for (let i = 0; i < root.length; i++) root[i] = i;
  const find = (i: number): number => {
    while (root[i] !== i) i = root[i] = root[root[i]];
    return i;
  };
  for (let i = 0; i < corners.length; i += 3) {
    const a = find(corners[i]);
    root[find(corners[i + 1])] = a;
    root[find(corners[i + 2])] = a;
  }
  return find;
}

/** The triangles of each part that hangs together, and what it encloses. */
export function shells(s: Solid): { triangles: number[]; volume: number }[] {
  const find = joined(s), parts = new Map<number, number[]>();
  for (let i = 0; i < s.corners.length; i += 3) {
    const r = find(s.corners[i]), on = parts.get(r);
    if (on) on.push(i / 3);
    else parts.set(r, [i / 3]);
  }
  return [...parts.values()].map((triangles) => ({ triangles, volume: volumeOf({ points: s.points, corners: triangles.flatMap((t) => s.corners.slice(t * 3, t * 3 + 3)) }) }));
}

/** Is the point in the closed mesh, or in these triangles of it: how often its surface goes round it. */
export function holds({ points: p, corners }: Solid, x: number, y: number, z: number, only?: readonly number[]): boolean {
  let round = 0;
  for (let t = 0, n = only ? only.length : corners.length / 3; t < n; t++) {
    const i = (only ? only[t] : t) * 3;
    const a = corners[i] * 3, b = corners[i + 1] * 3, c = corners[i + 2] * 3;
    const ax = p[a] - x, ay = p[a + 1] - y, az = p[a + 2] - z, bx = p[b] - x, by = p[b + 1] - y, bz = p[b + 2] - z, cx = p[c] - x, cy = p[c + 1] - y, cz = p[c + 2] - z;
    const la = Math.sqrt(ax * ax + ay * ay + az * az), lb = Math.sqrt(bx * bx + by * by + bz * bz), lc = Math.sqrt(cx * cx + cy * cy + cz * cz);
    const det = ax * (by * cz - bz * cy) + ay * (bz * cx - bx * cz) + az * (bx * cy - by * cx);
    round += Math.atan2(det, la * lb * lc + (ax * bx + ay * by + az * bz) * lc + (bx * cx + by * cy + bz * cz) * la + (cx * ax + cy * ay + cz * az) * lb);
  }
  return round > Math.PI;
}
