/**
 * What of a closed mesh lies in one convex cell, made in one go: the old surface is cut once by the cell's few planes, and
 * each new face is made once, at the end. (three-pinata, whose idea the cells are, closes the mesh after every plane and
 * cuts those faces again by the next: `solid.ts` has the notice.)
 *
 * Which of the cell's corners lie in the mesh is not measured but follows from where the surface crosses the cell's edges,
 * so that all faces agree. Where rounding still leaves them at odds, `inCell` says so and `behind` does it plane by plane.
 */
import type { Steps } from '../../core/steps';
import { along, type Next } from './outline';
import { addFace, emptySolid, openEdges, type Solid } from './solid';

/** A convex cell: its corners, and its faces with their planes (counter-clockwise from outside). */
export interface Cell {
  points: number[];
  faces: { plane: number; loop: number[] }[];
}

/** nx, ny, nz (of length 1) and d of each plane n·p = d; the cell lies behind it. */
export type Planes = number[];

/** A box somewhat larger than `lo`..`hi`: its sides, planes below 0, never touch the mesh. */
export function boxCell(lo: readonly number[], hi: readonly number[]): Cell {
  const more = 0.05 * Math.max(...hi.map((h, k) => h - lo[k])) || 1, points: number[] = [];
  for (let i = 0; i < 8; i++) for (let k = 0; k < 3; k++) points.push((i >> k) & 1 ? hi[k] + more : lo[k] - more);
  const loops = [[0, 4, 6, 2], [1, 3, 7, 5], [0, 1, 5, 4], [2, 6, 7, 3], [0, 2, 3, 1], [4, 5, 7, 6]];
  return { points, faces: loops.map((loop, i) => ({ plane: -1 - i, loop })) };
}

/** The furthest of its corners from a point. */
export function reach({ points: p }: Cell, x: number, y: number, z: number): number {
  let most = 0;
  for (let i = 0; i < p.length; i += 3) most = Math.max(most, (p[i] - x) ** 2 + (p[i + 1] - y) ** 2 + (p[i + 2] - z) ** 2);
  return Math.sqrt(most);
}

/** The cell behind one more plane; itself where that takes nothing off, null where nothing is left. */
export function cutCell(cell: Cell, planes: Planes, plane: number): Cell | null {
  const { points: p } = cell, count = p.length / 3, q = plane * 4;
  const off = new Float64Array(count);
  let front = false, back = false;
  for (let i = 0; i < count; i++) {
    off[i] = p[i * 3] * planes[q] + p[i * 3 + 1] * planes[q + 1] + p[i * 3 + 2] * planes[q + 2] - planes[q + 3];
    if (off[i] > 0) front = true;
    else back = true;
  }
  if (!front) return cell;
  if (!back) return null;
  const out: Cell = { points: [], faces: [] }, moved = new Int32Array(count).fill(-1), cut = new Map<number, number>(), cap = new Map<number, number>();
  const keep = (i: number): number => {
    if (moved[i] < 0) {
      moved[i] = out.points.length / 3;
      out.points.push(p[i * 3], p[i * 3 + 1], p[i * 3 + 2]);
    }
    return moved[i];
  };
  const cross = (a: number, b: number): number => {
    if (a > b) [a, b] = [b, a];
    let i = cut.get(a * count + b);
    if (i === undefined) {
      const t = off[a] / (off[a] - off[b]);
      cut.set(a * count + b, (i = out.points.length / 3));
      for (let k = 0; k < 3; k++) out.points.push(p[a * 3 + k] + (p[b * 3 + k] - p[a * 3 + k]) * t);
    }
    return i;
  };
  for (const { plane: of, loop } of cell.faces) {
    const l: number[] = [];
    let from = -1, to = -1;
    for (let i = 0; i < loop.length; i++) {
      const a = loop[i], b = loop[(i + 1) % loop.length];
      if (off[a] <= 0) l.push(keep(a));
      if (off[a] <= 0 !== off[b] <= 0) {
        const c = cross(a, b);
        l.push(c);
        if (off[a] <= 0) from = c;
        else to = c;
      }
    }
    if (from >= 0) cap.set(to, from);
    if (l.length > 2) out.faces.push({ plane: of, loop: l });
  }
  const loop: number[] = [];
  for (let [i] = cap.keys(), n = cap.size; n > 0 && i !== undefined; n--) {
    loop.push(i);
    i = cap.get(i)!;
  }
  out.faces.push({ plane, loop });
  return out;
}

/** What is left of one triangle: it stays whole until it is done. */
interface Polygon {
  /** Points, and x, y, z, u, v of each corner. */
  at: number[];
  has: number[];
  from: number;
}

/** Triangles cut in one step, and old triangles only looked at. */
const CUTS = 60;
const LOOKS = 4000;
/** So many planes are told apart in one number. */
const BITS = 30;

/**
 * What of `s` lies in the cell, closed: null where it can't be told (see above), an empty solid where nothing does.
 * `s` isn't changed.
 */
export function* inCell(s: Solid, cell: Cell, planes: Planes, uvScale = 1): Steps<Solid | null> {
  const real = cell.faces.filter((f) => f.plane >= 0).map((f) => f.plane);
  if (!real.length) return s;
  const { points, corners, normals, uvs, from } = s, count = points.length / 3, out = emptySolid(), p = out.points;
  // In front of which planes each old point lies.
  const beyond = new Int32Array(count);
  for (let j = 0; j < real.length && j < BITS; j++) {
    const q = real[j] * 4, nx = planes[q], ny = planes[q + 1], nz = planes[q + 2], d = planes[q + 3], bit = 1 << j;
    for (let i = 0, k = 0; i < count; i++, k += 3) if (points[k] * nx + points[k + 1] * ny + points[k + 2] * nz > d) beyond[i] |= bit;
  }
  if (count * real.length > LOOKS) yield 'sides';
  /** Of each new point, the one or two planes it was made by. */
  const one: number[] = [], two: number[] = [];
  const moved = new Map<number, number>(), cuts = new Map<number, number>();
  const keep = (a: number): number => {
    let i = moved.get(a);
    if (i === undefined) {
      moved.set(a, (i = p.length / 3));
      p.push(points[a * 3], points[a * 3 + 1], points[a * 3 + 2]);
      one.push(-1);
      two.push(-1);
    }
    return i;
  };
  let sound = true;
  const net = new Map<number, number>(), wide = 2 ** 25;
  let work = 0;
  for (let i = 0; i < corners.length; i += 3) {
    const a = beyond[corners[i]], b = beyond[corners[i + 1]], c = beyond[corners[i + 2]];
    work += 1 / LOOKS;
    if (a & b & c) continue;
    const by = a | b | c;
    work += by ? 1 / CUTS : 5 / LOOKS;
    if (work > 1) {
      work = 0;
      yield 'the old surface';
    }
    let poly: Polygon = { at: [], has: [], from: from[i / 3] };
    for (let k = i; k < i + 3; k++) {
      poly.at.push(keep(corners[k]));
      poly.has.push(normals[k * 3], normals[k * 3 + 1], normals[k * 3 + 2], uvs[k * 2], uvs[k * 2 + 1]);
    }
    for (let j = 0; j < real.length && poly.at.length; j++) if (j >= BITS || by & (1 << j)) poly = clip(poly, real[j]);
    const { at, has } = poly;
    for (let k = 1; k + 1 < at.length; k++) {
      out.corners.push(at[0], at[k], at[k + 1]);
      out.from.push(poly.from);
      for (const h of [0, k, k + 1]) {
        const x = has[h * 5], y = has[h * 5 + 1], z = has[h * 5 + 2], l = Math.sqrt(x * x + y * y + z * z) || 1;
        out.normals.push(x / l, y / l, z / l);
        out.uvs.push(has[h * 5 + 3], has[h * 5 + 4]);
      }
    }
    // Its sides that lie in a plane: open, unless the next triangle has the same one.
    if (by) for (let k = 0; k < at.length; k++) {
      const u = at[k], v = at[(k + 1) % at.length];
      if (one[u] < 0 || one[v] < 0) continue;
      const key = u < v ? u * wide + v : v * wide + u;
      net.set(key, (net.get(key) ?? 0) + (u < v ? 1 : -1));
    }
  }
  function clip(poly: Polygon, plane: number): Polygon {
    const { at, has } = poly, q = plane * 4, nx = planes[q], ny = planes[q + 1], nz = planes[q + 2], d = planes[q + 3], n = at.length;
    const off = at.map((i) => p[i * 3] * nx + p[i * 3 + 1] * ny + p[i * 3 + 2] * nz - d);
    if (off.every((o) => o <= 0)) return poly;
    const left: Polygon = { at: [], has: [], from: poly.from };
    for (let k = 0; k < n; k++) {
      const e = (k + 1) % n, a = at[k], b = at[e], o = off[k], r = off[e];
      if (o <= 0) {
        left.at.push(a);
        left.has.push(has[k * 5], has[k * 5 + 1], has[k * 5 + 2], has[k * 5 + 3], has[k * 5 + 4]);
      }
      if (o <= 0 === r <= 0) continue;
      const first = a < b, t = first ? o / (o - r) : r / (r - o), lo = first ? a : b, hi = first ? b : a, key = (lo * wide + hi) * 512 + plane;
      let i = cuts.get(key);
      if (i === undefined) {
        cuts.set(key, (i = p.length / 3));
        for (let j = 0; j < 3; j++) p.push(p[lo * 3 + j] + (p[hi * 3 + j] - p[lo * 3 + j]) * t);
        const shared = common(a, b);
        if (shared === -2) sound = false;
        one.push(plane);
        two.push(shared);
      }
      left.at.push(i);
      const w = first ? t : 1 - t;
      for (let j = 0; j < 5; j++) left.has.push(has[k * 5 + j] + (has[e * 5 + j] - has[k * 5 + j]) * w);
    }
    return left;
  }
  /** The plane both points lie in: -1 none, -2 more than one. */
  function common(a: number, b: number): number {
    const x = one[a] >= 0 && (one[a] === one[b] || one[a] === two[b]) ? one[a] : -1, y = two[a] >= 0 && (two[a] === one[b] || two[a] === two[b]) ? two[a] : -1;
    return x < 0 ? y : y < 0 ? x : -2;
  }
  if (!sound) return null;
  if (work > 0.5) yield 'the old surface';

  // Each plane's open edges, the other way round: the outline of its new face, as far as the old surface goes.
  const outline = new Map<number, Next>(real.map((r) => [r, new Map()]));
  const ends = new Map<number, Map<number, number>>(real.map((r) => [r, new Map()]));
  for (const [key, times] of net) {
    if (!times) continue;
    const lo = Math.floor(key / wide), hi = key % wide, plane = common(lo, hi);
    if (plane < 0 || Math.abs(times) > 1) return null;
    const [a, b] = times > 0 ? [hi, lo] : [lo, hi], end = ends.get(plane)!;
    along(outline.get(plane)!, a, b);
    end.set(a, (end.get(a) ?? 0) - 1);
    end.set(b, (end.get(b) ?? 0) + 1);
  }
  // Where it ends, it meets an edge of the cell, and goes on along that.
  const met = new Map<number, { i: number; into: boolean }[]>(), pair = (a: number, b: number): number => a * 512 + b;
  for (const [plane, end] of ends) {
    for (const [i, times] of end) {
      if (!times) continue;
      const other = one[i] === plane ? two[i] : one[i];
      if (other < 0 || Math.abs(times) > 1) return null;
      const key = pair(plane, other), on = met.get(key);
      if (on) on.push({ i, into: times > 0 });
      else met.set(key, [{ i, into: times > 0 }]);
    }
  }
  const beside = new Map<number, number>(), c = cell.points, n = c.length / 3;
  for (const f of cell.faces) f.loop.forEach((a, k) => beside.set(a * n + f.loop[(k + 1) % f.loop.length], f.plane));
  /** Is each corner of the cell in the mesh: 0 not known yet, 1 yes, -1 no. */
  const is = new Int8Array(n), bare: [number, number][] = [];
  const say = (a: number, v: number): void => {
    if (is[a] === -v) sound = false;
    is[a] = v;
  };
  const edges: { plane: number; other: number; a: number; b: number; on: { i: number; into: boolean }[] }[] = [];
  let used = 0;
  for (const { plane, loop } of cell.faces) {
    for (let k = 0; k < loop.length; k++) {
      const a = loop[k], b = loop[(k + 1) % loop.length], other = beside.get(b * n + a);
      if (other === undefined) return null;
      if (plane < 0 || other < 0) {
        // (On the box: outside.)
        say(a, -1);
        say(b, -1);
        continue;
      }
      if (plane > other) continue;
      const on = met.get(pair(plane, other)) ?? [], x = c[b * 3] - c[a * 3], y = c[b * 3 + 1] - c[a * 3 + 1], z = c[b * 3 + 2] - c[a * 3 + 2];
      const way = (i: number): number => p[i * 3] * x + p[i * 3 + 1] * y + p[i * 3 + 2] * z;
      on.sort((u, v) => way(u.i) - way(v.i));
      if (on.some((m, j) => j > 0 && m.into === on[j - 1].into)) return null;
      used += on.length;
      if (on.length) {
        say(a, on[0].into ? -1 : 1);
        say(b, on[on.length - 1].into ? 1 : -1);
      } else bare.push([a, b]);
      edges.push({ plane, other, a, b, on });
    }
  }
  let all = 0;
  for (const [key, on] of met) if (Math.floor(key / 512) < key % 512) all += on.length;
  if (!sound || used !== all) return null;
  // An edge the surface doesn't cross has both its corners on the same side.
  const spread = (): void => {
    for (let more = true; more; ) {
      more = false;
      for (const [a, b] of bare) {
        if (is[a] === is[b]) continue;
        if (is[a] && is[b]) return void (sound = false);
        is[a] = is[b] = is[a] || is[b];
        more = true;
      }
    }
  };
  spread();
  for (let i = 0; i < n; i++) {
    if (is[i]) continue;
    is[i] = holds(s, c[i * 3], c[i * 3 + 1], c[i * 3 + 2]) ? 1 : -1;
    spread();
  }
  if (!sound) return null;
  const put = new Int32Array(n).fill(-1), corner = (a: number): number => {
    if (put[a] < 0) {
      put[a] = p.length / 3;
      p.push(c[a * 3], c[a * 3 + 1], c[a * 3 + 2]);
    }
    return put[a];
  };
  for (const { plane, other, a, b, on } of edges) {
    let from = is[a] > 0 ? corner(a) : -1;
    const piece = (to: number): void => {
      along(outline.get(plane)!, from, to);
      along(outline.get(other)!, to, from);
    };
    for (const { i, into } of on) {
      if (!into) piece(i);
      from = i;
    }
    if (is[b] > 0) piece(corner(b));
  }
  let outer = 0;
  for (const [plane, next] of outline) {
    if (!next.size) continue;
    if ((outer += next.size) > CUTS) {
      outer = next.size;
      yield 'a new face';
    }
    addFace(out, next, planes[plane * 4], planes[plane * 4 + 1], planes[plane * 4 + 2], uvScale);
  }
  if (out.corners.length > CUTS * 6) yield 'a new face';
  return openEdges(out) ? null : out;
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
