/**
 * A closed mesh as numbers, and the one operation breaking it is made of: keep what lies behind a plane, and close it.
 * No scene, no three: arrays in, arrays out.
 *
 * The way to break a mesh (a Voronoi cell is the mesh cut by the plane half way to every other seed; the cut is
 * closed by triangulating its outline; what falls apart is told by what hangs together) is three-pinata's:
 * https://github.com/dgreenheck/three-pinata, MIT License, Copyright (c) 2023 Daniel Greenheck (`ASSETS_CREDITS.md`).
 */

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
  const next = new Map<number, number[]>();
  for (const [key, times] of net) {
    const lo = Math.floor(key / n), hi = key % n;
    for (let i = Math.abs(times); i > 0; i--) {
      const [a, b] = times > 0 ? [hi, lo] : [lo, hi];
      next.get(a)?.push(b) ?? next.set(a, [b]);
    }
  }
  if (!next.size) return;
  // Two directions across the plane, u × v = n: counter-clockwise is seen from in front.
  const flat = Math.abs(nx) < 0.6 ? [1, 0, 0] : [0, 1, 0];
  let ux = flat[1] * nz - flat[2] * ny, uy = flat[2] * nx - flat[0] * nz, uz = flat[0] * ny - flat[1] * nx;
  const l = Math.hypot(ux, uy, uz);
  ux /= l, uy /= l, uz /= l;
  const vx = ny * uz - nz * uy, vy = nz * ux - nx * uz, vz = nx * uy - ny * ux;
  const X = (i: number): number => p[i * 3] * ux + p[i * 3 + 1] * uy + p[i * 3 + 2] * uz;
  const Y = (i: number): number => p[i * 3] * vx + p[i * 3 + 1] * vy + p[i * 3 + 2] * vz;
  for (const t of fill(outlines(next, X, Y), X, Y)) {
    corners.push(t);
    s.normals.push(nx, ny, nz);
    s.uvs.push(X(t) / uvScale, Y(t) / uvScale);
  }
  while (s.inside.length < corners.length / 3) s.inside.push(1);
}

type Across = (i: number) => number;

/** The edges as closed outlines. Where two of them touch in a point, each keeps to its own side (the sharpest left turn). */
function outlines(next: Map<number, number[]>, X: Across, Y: Across): number[][] {
  const all: number[][] = [];
  for (const [start, ways] of next) {
    while (ways.length) {
      const loop = [start];
      let from = start, to = ways.pop()!;
      while (to !== start) {
        loop.push(to);
        const on = next.get(to);
        // (An open mesh: the outline ends here.)
        if (!on?.length) break;
        let best = on.length - 1;
        if (on.length > 1) {
          const back = Math.atan2(Y(from) - Y(to), X(from) - X(to));
          const turn = (b: number): number => (back - Math.atan2(Y(b) - Y(to), X(b) - X(to)) + 4 * Math.PI) % (2 * Math.PI) || 2 * Math.PI;
          for (let i = 0; i < on.length; i++) if (turn(on[i]) < turn(on[best])) best = i;
        }
        from = to;
        to = on.splice(best, 1)[0];
      }
      if (to === start && loop.length > 2) all.push(loop);
    }
  }
  return all;
}

const area = (loop: readonly number[], X: Across, Y: Across): number => loop.reduce((sum, a, i) => { const b = loop[(i + 1) % loop.length]; return sum + X(a) * Y(b) - X(b) * Y(a); }, 0) / 2;
const turn = (a: number, b: number, c: number, X: Across, Y: Across): number => (X(b) - X(a)) * (Y(c) - Y(a)) - (Y(b) - Y(a)) * (X(c) - X(a));

function within(x: number, y: number, loop: readonly number[], X: Across, Y: Across): boolean {
  let is = false;
  for (let i = 0, j = loop.length - 1; i < loop.length; j = i++) {
    const a = loop[i], b = loop[j];
    if (Y(a) > y !== Y(b) > y && x < ((X(b) - X(a)) * (y - Y(a))) / (Y(b) - Y(a)) + X(a)) is = !is;
  }
  return is;
}

/** Triangles, three points each, over all outlines: those that run clockwise are holes in the one round them. */
function fill(loops: readonly number[][], X: Across, Y: Across): number[] {
  const outer = loops.filter((l) => area(l, X, Y) > 0).map((loop) => ({ loop, size: area(loop, X, Y), holes: [] as number[][] })).sort((a, b) => a.size - b.size);
  for (const hole of loops) {
    if (area(hole, X, Y) >= 0) continue;
    const x = (X(hole[0]) + X(hole[1])) / 2, y = (Y(hole[0]) + Y(hole[1])) / 2;
    outer.find((o) => within(x, y, o.loop, X, Y))?.holes.push(hole);
  }
  const out: number[] = [];
  for (const { loop, holes } of outer) ears(holes.length ? bridged(loop, holes, X, Y) : loop.slice(), out, X, Y);
  return out;
}

/** One outline through all of them: from each hole's rightmost point across to the nearest that can be seen from it, and back. */
function bridged(loop: readonly number[], holes: number[][], X: Across, Y: Across): number[] {
  let all = loop.slice();
  const right = (h: number[]): number => h.reduce((best, p, i) => (X(p) > X(h[best]) ? i : best), 0);
  const waiting = holes.map((h) => ({ h, at: right(h) })).sort((a, b) => X(b.h[b.at]) - X(a.h[a.at]));
  for (const [i, { h, at }] of waiting.entries()) {
    const m = h[at], blocks = [all, ...waiting.slice(i).map((w) => w.h)];
    const near = all.map((p, k) => ({ p, k, far: (X(p) - X(m)) ** 2 + (Y(p) - Y(m)) ** 2 })).sort((a, b) => a.far - b.far);
    const opens = ({ p, k }: { p: number; k: number }): boolean => {
      const a = all[(k + all.length - 1) % all.length], b = all[(k + 1) % all.length];
      // Into the face from p, and through no edge on the way.
      const into = turn(a, p, b, X, Y) >= 0 ? turn(a, p, m, X, Y) > 0 && turn(p, b, m, X, Y) > 0 : !(turn(p, a, m, X, Y) >= 0 && turn(b, p, m, X, Y) >= 0);
      return into && blocks.every((o) => o.every((c, j) => { const e = o[(j + 1) % o.length]; return !crosses(m, p, c, e, X, Y); }));
    };
    const { k } = near.find(opens) ?? near[0];
    all = [...all.slice(0, k + 1), ...h.slice(at), ...h.slice(0, at + 1), ...all.slice(k)];
  }
  return all;
}

function crosses(a: number, b: number, c: number, d: number, X: Across, Y: Across): boolean {
  if (a === c || a === d || b === c || b === d) return false;
  return turn(a, b, c, X, Y) * turn(a, b, d, X, Y) <= 0 && turn(c, d, a, X, Y) * turn(c, d, b, X, Y) <= 0;
}

/** Cuts one corner after the other off the outline. Every point of it is used, also one in a straight line: the neighbours have it too. */
function ears(loop: number[], out: number[], X: Across, Y: Across): void {
  while (loop.length > 3) {
    let best = -1, most = -Infinity;
    for (let i = 0; i < loop.length; i++) {
      const a = loop[(i + loop.length - 1) % loop.length], b = loop[i], c = loop[(i + 1) % loop.length], t = turn(a, b, c, X, Y);
      if (t <= 0) continue;
      const free = loop.every((q) => q === a || q === b || q === c || turn(a, b, q, X, Y) < 0 || turn(b, c, q, X, Y) < 0 || turn(c, a, q, X, Y) < 0);
      if (!free) continue;
      // The roundest first: slivers make poor light and poor cuts.
      const long = Math.max((X(a) - X(b)) ** 2 + (Y(a) - Y(b)) ** 2, (X(b) - X(c)) ** 2 + (Y(b) - Y(c)) ** 2, (X(c) - X(a)) ** 2 + (Y(c) - Y(a)) ** 2);
      if (t / long > most) [best, most] = [i, t / long];
    }
    // (Only points in one line are left, or an outline that crosses itself: closed all the same.)
    if (best < 0) best = loop.reduce((m, _, i) => (Math.abs(turnAt(loop, i, X, Y)) < Math.abs(turnAt(loop, m, X, Y)) ? i : m), 0);
    out.push(loop[(best + loop.length - 1) % loop.length], loop[best], loop[(best + 1) % loop.length]);
    loop.splice(best, 1);
  }
  out.push(...loop);
}
const turnAt = (loop: readonly number[], i: number, X: Across, Y: Across): number => turn(loop[(i + loop.length - 1) % loop.length], loop[i], loop[(i + 1) % loop.length], X, Y);

/** Its parts that hang together, each a solid of its own. */
export function partsOf(s: Solid): Solid[] {
  const root = Int32Array.from({ length: s.points.length / 3 }, (_, i) => i);
  const find = (i: number): number => {
    while (root[i] !== i) i = root[i] = root[root[i]];
    return i;
  };
  for (let i = 0; i < s.corners.length; i += 3) {
    const a = find(s.corners[i]);
    root[find(s.corners[i + 1])] = a;
    root[find(s.corners[i + 2])] = a;
  }
  const parts = new Map<number, { solid: Solid; moved: Map<number, number> }>();
  for (let i = 0; i < s.corners.length; i++) {
    const p = s.corners[i], r = find(p);
    let part = parts.get(r);
    if (!part) parts.set(r, (part = { solid: emptySolid(), moved: new Map() }));
    const { solid, moved } = part;
    let q = moved.get(p);
    if (q === undefined) {
      moved.set(p, (q = solid.points.length / 3));
      solid.points.push(s.points[p * 3], s.points[p * 3 + 1], s.points[p * 3 + 2]);
    }
    solid.corners.push(q);
    solid.normals.push(s.normals[i * 3], s.normals[i * 3 + 1], s.normals[i * 3 + 2]);
    solid.uvs.push(s.uvs[i * 2], s.uvs[i * 2 + 1]);
    if (i % 3 === 0) solid.inside.push(s.inside[i / 3]);
  }
  return [...parts.values()].map((p) => p.solid);
}
