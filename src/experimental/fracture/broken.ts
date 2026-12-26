/**
 * A game's mesh broken into pieces, as the arrays that are drawn, kept with the model or sent from a worker. A mesh that
 * isn't closed can't be broken as it is, and most game models aren't: its hull is broken instead, or a box, and `how`
 * and `why` say so. After three-pinata (`solid.ts` has the notice).
 */
import { ConvexHull } from 'three/examples/jsm/math/ConvexHull.js';
import { Vector3 } from 'three';
import type { Steps } from '../../core/steps';
import { boxCell, cutCell, inCell } from './cell';
import { breakSolid, type BreakOptions } from './pieces';
import { behind, holds, openSides, sizeOf, solidOf, volumeOf, mend, partsOf, shells, type MeshArrays, type Solid } from './solid';

export interface BrokenPiece {
  /** Its first triangle in the arrays, and how many. */
  first: number;
  count: number;
  /** The middle of its box, in the model's space: its points are relative to this. */
  center: [number, number, number];
  /** How its box is turned (x, y, z, w): along the piece, which is seldom along the model's axes. */
  turn: [number, number, number, number];
  /** Its box's sides. */
  size: [number, number, number];
  volume: number;
}

/** What was broken: the mesh, or for an open one what stands in for it. */
export type BrokenHow = 'mesh' | 'hull' | 'box';

/** Plain data: a structured clone or {@link packBroken} takes it anywhere. */
export interface BrokenModel {
  how: BrokenHow;
  /** Why it isn't the mesh; empty where it is. */
  why: string;
  pieces: BrokenPiece[];
  /** Three corners to a triangle, no index. */
  position: Float32Array;
  normal: Int8Array;
  uv: Float32Array;
  /** For each triangle: 1 on a face made by breaking. */
  inside: Uint8Array;
  /** Red, green, blue (0 to 255) of each triangle, where the mesh has colours. */
  color: Uint8Array | null;
}

export interface BreakModelOptions extends BreakOptions {
  /**
   * Most triangles of all pieces together: broken into fewer pieces until they fit (at least two). Give it what
   * {@link BrokenPieces} has room for, or it leaves the smallest pieces out. A mesh that has more than that itself can't
   * be made to fit, and `why` says so.
   */
  triangles?: number;
  /** What to break where the mesh isn't closed (default its hull). */
  open?: 'hull' | 'box';
}

/** Some room is left when guessing how many pieces fit: they are not all alike. */
const GUESS = 0.95;

/** Breaks a mesh into pieces. Never throws for what the mesh is like: a mesh with nothing in it gives no pieces. */
export function* breakModel(mesh: MeshArrays, options: BreakModelOptions): Steps<BrokenModel> {
  const { solid, how, why } = yield* closed(mesh, options.open ?? 'hull');
  let solids = solid ? yield* breakSolid(solid, options) : [];
  const most = options.triangles ?? Infinity, own = solid ? solid.from.length : 0;
  let got = count(solids);
  for (let pieces = options.pieces; got > most && pieces > 2; ) {
    // The mesh's own triangles stay; what comes on top goes by the pieces.
    pieces = Math.max(2, Math.min(pieces - 1, Math.floor((pieces * GUESS * (most - own)) / Math.max(1, got - own))));
    solids = yield* breakSolid(solid!, { ...options, pieces });
    got = count(solids);
  }
  return yield* gather(mesh, solids, how, got > most ? `${why && `${why}; `}more than ${most} triangles, however few pieces: ${got}` : why);
}
const count = (solids: readonly Solid[]): number => solids.reduce((n, s) => n + s.from.length, 0);

/** Cuts a mesh in two along a plane n·p = d in its own space: what lies behind it, then what lies in front. Each can be several pieces. */
export function* sliceModel(mesh: MeshArrays, normal: readonly [number, number, number], d: number, options: { open?: 'hull' | 'box'; uvScale?: number } = {}): Steps<BrokenModel> {
  const { solid, how, why } = yield* closed(mesh, options.open ?? 'hull'), l = Math.hypot(...normal);
  if (!(l > 0) || !Number.isFinite(l + d)) throw RangeError('slice: not a plane');
  const pieces: Solid[] = [];
  if (solid) {
    const [x, y, z] = normal.map((v) => v / l), near = sizeOf(solid.points) * 1e-6, dust = volumeOf(solid) * 1e-7;
    const lo = [0, 1, 2].map((k) => solid.points.reduce((m, v, i) => (i % 3 === k && v < m ? v : m), Infinity)), hi = lo.map((_, k) => solid.points.reduce((m, v, i) => (i % 3 === k && v > m ? v : m), -Infinity));
    for (const s of [1, -1]) {
      const planes = [x * s, y * s, z * s, (d / l) * s], cell = cutCell(boxCell(lo, hi), planes, 0);
      yield 'a side';
      if (!cell) continue;
      const side = (yield* inCell(solid, cell, planes, options.uvScale)) ?? behind(solid, x * s, y * s, z * s, (d / l) * s, near, options.uvScale);
      yield 'a side';
      for (const part of partsOf(side)) if (volumeOf(part) > dust) pieces.push(part);
      yield 'a side';
    }
  }
  return yield* gather(mesh, pieces, how, why);
}

/** One piece as a mesh, to break it again: relative to its centre, as it is drawn. */
export function pieceMesh(model: BrokenModel, piece: number): MeshArrays {
  const { first, count } = model.pieces[piece], { color } = model, normal = Float32Array.from(model.normal.subarray(first * 9, (first + count) * 9), (v) => v / 127);
  return { position: model.position.subarray(first * 9, (first + count) * 9), normal, uv: model.uv.subarray(first * 6, (first + count) * 6), inside: model.inside.subarray(first, first + count), color: color && Float32Array.from({ length: count * 9 }, (_, i) => color[(first + Math.floor(i / 9)) * 3 + (i % 3)] / 255) };
}

function* closed(mesh: MeshArrays, open: 'hull' | 'box'): Steps<{ solid: Solid | null; how: BrokenHow; why: string }> {
  const { position } = mesh;
  let why = '';
  if (position.length < 9 || !everyFinite(position)) return { solid: null, how: 'mesh', why: position.length < 9 ? 'nothing in it' : 'points that are not numbers' };
  const solid = yield* solidOf(mesh);
  yield 'the mesh';
  let gaps = yield* openSides(solid);
  const size = sizeOf(position), was = gaps, triangles = solid.corners.length;
  if (gaps && gaps < solid.corners.length / 2) {
    yield 'its sides';
    yield* mend(solid);
    yield 'its holes';
    gaps = yield* openSides(solid);
  }
  yield 'its sides';
  if (!gaps) turnParts(solid);
  const volume = volumeOf(solid);
  if (gaps) why = `not closed: ${was} sides of its triangles have no neighbour`;
  else if (Math.abs(volume) <= size ** 3 * 1e-9) why = was ? 'open, and flat: nothing inside' : 'flat: nothing inside';
  else {
    return { solid, how: 'mesh', why: was ? `had holes, now filled: ${was} sides of its triangles had no neighbour` : '' };
  }
  for (const a of [solid.corners, solid.normals]) a.length = triangles * (a === solid.corners ? 1 : 3);
  solid.uvs.length = triangles * 2;
  solid.from.length = triangles / 3;
  if (open === 'hull') {
    const hull = yield* hullOf(solid);
    if (hull) return { solid: hull, how: 'hull', why };
  }
  const box = boxOf(solid.points.length ? solid.points : position);
  return { solid: box, how: 'box', why };
}

const everyFinite = (a: ArrayLike<number>): boolean => {
  for (let i = 0; i < a.length; i++) if (!Number.isFinite(a[i])) return false;
  return true;
};

/** What is inside out is turned round, except a hollow: a surface inside out within another. */
function turnParts(s: Solid): void {
  const parts = shells(s), wrong = parts.filter((p) => p.volume < 0);
  for (const { triangles, volume } of wrong) {
    const p = s.corners[triangles[0] * 3] * 3, at = [0, 1, 2].map((k) => s.points[p + k]);
    if (parts.some((o) => o.volume > -volume && holds(s, at[0], at[1], at[2], o.triangles))) continue;
    for (const t of triangles) {
      const i = t * 3;
      [s.corners[i], s.corners[i + 1]] = [s.corners[i + 1], s.corners[i]];
      for (let k = 0; k < 3; k++) [s.normals[i * 3 + k], s.normals[i * 3 + 3 + k]] = [s.normals[i * 3 + 3 + k], s.normals[i * 3 + k]];
      for (let k = 0; k < 2; k++) [s.uvs[i * 2 + k], s.uvs[i * 2 + 2 + k]] = [s.uvs[i * 2 + 2 + k], s.uvs[i * 2 + k]];
      for (let k = 0; k < 9; k++) s.normals[i * 3 + k] *= -1;
    }
  }
}

/** Points the hull is made of at most: of a fine mesh, the furthest in as many directions. */
const HULL_POINTS = 90;

/** Its convex hull; the points keep their place in the texture. Null for something flat. */
function* hullOf(s: Solid): Steps<Solid | null> {
  const { points } = s, n = points.length / 3, uv = new Map<string, [number, number]>(), chosen = new Set<number>();
  for (let k = 0; k < Math.max(HULL_POINTS, 6); k++) {
    // Directions spread evenly over a ball.
    const y = 1 - (2 * k + 1) / HULL_POINTS, r = Math.sqrt(Math.max(0, 1 - y * y)), a = k * 2.399963, dx = Math.cos(a) * r, dz = Math.sin(a) * r;
    let best = 0, most = -Infinity;
    for (let i = 0; i < n; i++) {
      const o = points[i * 3] * dx + points[i * 3 + 1] * y + points[i * 3 + 2] * dz;
      if (o > most) most = o, best = i;
    }
    chosen.add(best);
    if (k % 10 === 9) yield 'its hull';
  }
  const at = [...chosen].map((i) => new Vector3().fromArray(points, i * 3));
  if (at.length < 4) return null;
  for (let i = 0; i < s.corners.length; i++) if (chosen.has(s.corners[i])) uv.set(String(s.corners[i]), [s.uvs[i * 2], s.uvs[i * 2 + 1]]);
  const place = new Map<Vector3, [number, number]>([...chosen].map((i, k) => [at[k], uv.get(String(i)) ?? [0, 0]]));
  const position: number[] = [], normal: number[] = [], uvs: number[] = [];
  try {
    for (const face of new ConvexHull().setFromPoints(at).faces) {
      let edge = face.edge;
      do {
        const p = edge.head().point;
        position.push(p.x, p.y, p.z);
        normal.push(face.normal.x, face.normal.y, face.normal.z);
        uvs.push(...(place.get(p) ?? [0, 0]));
        edge = edge.next;
      } while (edge !== face.edge);
    }
  } catch {
    return null;
  }
  yield 'its hull';
  const hull = yield* solidOf({ position, normal, uv: uvs });
  return hull.corners.length && !(yield* openSides(hull)) && volumeOf(hull) > sizeOf(points) ** 3 * 1e-9 ? hull : null;
}

/** The box round some points, at least a hundredth as thick as it is long. */
function boxOf(points: ArrayLike<number>): Solid {
  const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < points.length; i++) {
    lo[i % 3] = Math.min(lo[i % 3], points[i]);
    hi[i % 3] = Math.max(hi[i % 3], points[i]);
  }
  const least = Math.max(...hi.map((h, k) => h - lo[k])) / 100 || 0.01;
  for (let k = 0; k < 3; k++) if (hi[k] - lo[k] < least) (lo[k] -= least / 2), (hi[k] = lo[k] + least);
  const s: Solid = { points: [], corners: [], normals: [], uvs: [], from: [] };
  for (let i = 0; i < 8; i++) for (let k = 0; k < 3; k++) s.points.push((i >> k) & 1 ? hi[k] : lo[k]);
  for (const [a, b, c, d, axis, way] of [[0, 4, 6, 2, 0, -1], [1, 3, 7, 5, 0, 1], [0, 1, 5, 4, 1, -1], [2, 6, 7, 3, 1, 1], [0, 2, 3, 1, 2, -1], [4, 5, 7, 6, 2, 1]]) {
    s.corners.push(a, b, c, a, c, d);
    s.uvs.push(0, 0, 1, 0, 1, 1, 0, 0, 1, 1, 0, 1);
    s.from.push(0, 0);
    for (let i = 0; i < 6; i++) for (let k = 0; k < 3; k++) s.normals.push(k === axis ? way : 0);
  }
  return s;
}

function* gather(mesh: MeshArrays, solids: Solid[], how: BrokenHow, why: string): Steps<BrokenModel> {
  const triangles = count(solids);
  const model: BrokenModel = { how, why, pieces: [], position: new Float32Array(triangles * 9), normal: new Int8Array(triangles * 9), uv: new Float32Array(triangles * 6), inside: new Uint8Array(triangles), color: mesh.color ? new Uint8Array(triangles * 3) : null };
  let first = 0, some = 0;
  for (const s of solids) {
    const box = boxAlong(s), [x, y, z] = box.center;
    model.pieces.push({ first, count: s.from.length, ...box, volume: volumeOf(s) });
    for (let i = 0, at = first * 9; i < s.corners.length; i++, at += 3) {
      const p = s.corners[i] * 3;
      model.position[at] = s.points[p] - x;
      model.position[at + 1] = s.points[p + 1] - y;
      model.position[at + 2] = s.points[p + 2] - z;
      for (let k = 0; k < 3; k++) model.normal[at + k] = Math.round(s.normals[i * 3 + k] * 127);
    }
    model.uv.set(s.uvs, first * 6);
    paint(mesh, s, model, first, how === 'mesh');
    first += s.from.length;
    if ((some += s.from.length) > LOOK_AT) {
      some = 0;
      yield 'a piece';
    }
  }
  return model;
}
const LOOK_AT = 400;

/** Which triangles are inside, and their colours: a new face has the piece's own, as the material goes through. */
function paint(mesh: MeshArrays, s: Solid, { inside, color }: BrokenModel, first: number, own: boolean): void {
  const n = s.from.length, sum = [0, 0, 0], of = (t: number): number => (mesh.index ? mesh.index[t * 3] : t * 3) * 3;
  let some = 0;
  for (let i = 0; i < n; i++) {
    // (A hull's or a box's triangles aren't the mesh's.)
    const t = own ? s.from[i] : -1;
    inside[first + i] = s.from[i] < 0 || (own && mesh.inside?.[t]) ? 1 : 0;
    if (!color || !mesh.color || t < 0) continue;
    some++;
    for (let k = 0; k < 3; k++) sum[k] += color[(first + i) * 3 + k] = Math.round(Math.min(1, mesh.color[of(t) + k]) * 255);
  }
  if (!color || !mesh.color) return;
  if (!some) {
    for (let i = 0; i < mesh.color.length; i++) sum[i % 3] += Math.min(1, mesh.color[i]) * 255;
    some = mesh.color.length / 3;
  }
  for (let i = 0; i < n; i++) if (!own || s.from[i] < 0) for (let k = 0; k < 3; k++) color[(first + i) * 3 + k] = Math.round(sum[k] / some);
}

/** So many of its largest flat faces are tried for the sides of its box. */
const SIDES = 4;

/** The directions its largest flat faces look in, one of each two opposite ones. */
function sidesOf({ points: p, corners }: Solid): number[][] {
  const faces = new Map<number, number[]>();
  for (let i = 0; i < corners.length; i += 3) {
    const a = corners[i] * 3, b = corners[i + 1] * 3, c = corners[i + 2] * 3;
    const ux = p[b] - p[a], uy = p[b + 1] - p[a + 1], uz = p[b + 2] - p[a + 2], vx = p[c] - p[a], vy = p[c + 1] - p[a + 1], vz = p[c + 2] - p[a + 2];
    const x = uy * vz - uz * vy, y = uz * vx - ux * vz, z = ux * vy - uy * vx, l = Math.sqrt(x * x + y * y + z * z);
    if (!(l > 0)) continue;
    const key = (Math.round((x / l) * 60 + 60) * 128 + Math.round((y / l) * 60 + 60)) * 128 + Math.round((z / l) * 60 + 60), on = faces.get(key);
    if (on) (on[0] += x), (on[1] += y), (on[2] += z);
    else faces.set(key, [x, y, z]);
  }
  const all = [...faces.values()].map(([x, y, z]) => { const l = Math.sqrt(x * x + y * y + z * z); return [x / l, y / l, z / l, l]; }).sort((a, b) => b[3] - a[3]), sides: number[][] = [];
  for (const s of all) {
    if (sides.length === SIDES) break;
    if (sides.every((o) => Math.abs(o[0] * s[0] + o[1] * s[1] + o[2] * s[2]) < 0.99)) sides.push(s);
  }
  return sides;
}

/**
 * A box round a piece, along the piece: the smallest of those that lie on one of its large flat faces, so that it comes to
 * rest on one. Where another is a good deal smaller: along how its inside is spread.
 */
function boxAlong(s: Solid): Pick<BrokenPiece, 'center' | 'turn' | 'size'> {
  const { points: p, corners } = s;
  // Sums over the tetrahedra from its first point to each triangle: volume, middle, spread.
  const ox = p[0], oy = p[1], oz = p[2], spread = [0, 0, 0, 0, 0, 0];
  let six = 0, mx = 0, my = 0, mz = 0;
  for (let i = 0; i < corners.length; i += 3) {
    const a = corners[i] * 3, b = corners[i + 1] * 3, c = corners[i + 2] * 3;
    const ax = p[a] - ox, ay = p[a + 1] - oy, az = p[a + 2] - oz, bx = p[b] - ox, by = p[b + 1] - oy, bz = p[b + 2] - oz, cx = p[c] - ox, cy = p[c + 1] - oy, cz = p[c + 2] - oz;
    const v = ax * (by * cz - bz * cy) + ay * (bz * cx - bx * cz) + az * (bx * cy - by * cx), x = ax + bx + cx, y = ay + by + cy, z = az + bz + cz;
    six += v;
    mx += v * x, my += v * y, mz += v * z;
    spread[0] += v * (ax * ax + bx * bx + cx * cx + x * x);
    spread[1] += v * (ay * ay + by * by + cy * cy + y * y);
    spread[2] += v * (az * az + bz * bz + cz * cz + z * z);
    spread[3] += v * (ax * ay + bx * by + cx * cy + x * y);
    spread[4] += v * (ay * az + by * bz + cy * cz + y * z);
    spread[5] += v * (ax * az + bx * bz + cx * cz + x * z);
  }
  mx /= 4 * six, my /= 4 * six, mz /= 4 * six;
  const around = spread.map((v) => v / (20 * six)), main = axesOf([around[0] - mx * mx, around[1] - my * my, around[2] - mz * mz, around[3] - mx * my, around[4] - my * mz, around[5] - mx * mz]);
  let best = Infinity, axes = main, lo = [0, 0, 0], hi = [0, 0, 0];
  const fit = (to: number[][], less: number): void => {
    const from = [Infinity, Infinity, Infinity], till = [-Infinity, -Infinity, -Infinity];
    for (let k = 0; k < 3; k++) {
      const [x, y, z] = to[k];
      for (let i = 0; i < p.length; i += 3) {
        const o = p[i] * x + p[i + 1] * y + p[i + 2] * z;
        if (o < from[k]) from[k] = o;
        if (o > till[k]) till[k] = o;
      }
    }
    const size = (till[0] - from[0]) * (till[1] - from[1]) * (till[2] - from[2]);
    if (size < best * less) (best = size), (axes = to), (lo = from), (hi = till);
  };
  const sides = sidesOf(s);
  for (const n of sides) {
    // The face, and the direction across it of another one, or of the piece.
    for (const m of [...sides, ...main]) {
      const along = m[0] * n[0] + m[1] * n[1] + m[2] * n[2], u = [m[0] - along * n[0], m[1] - along * n[1], m[2] - along * n[2]], l = Math.hypot(u[0], u[1], u[2]);
      if (l < 0.2) continue;
      const [x, y, z] = u.map((v) => v / l);
      fit([n, [x, y, z], [n[1] * z - n[2] * y, n[2] * x - n[0] * z, n[0] * y - n[1] * x]], 0.999);
    }
  }
  fit(main, 0.95);
  const center = [0, 1, 2].map((j) => axes.reduce((sum, a, k) => sum + (a[j] * (lo[k] + hi[k])) / 2, 0));
  return { center: center as [number, number, number], turn: turnOf(axes), size: hi.map((h, k) => h - lo[k]) as [number, number, number] };
}

/** The three axes of a symmetric matrix (xx, yy, zz, xy, yz, xz), right-handed: Jacobi's method. */
function axesOf([xx, yy, zz, xy, yz, xz]: number[]): number[][] {
  const m = [[xx, xy, xz], [xy, yy, yz], [xz, yz, zz]], v = [[1, 0, 0], [0, 1, 0], [0, 0, 1]];
  const small = 1e-9 * (Math.abs(xx) + Math.abs(yy) + Math.abs(zz));
  for (let round = 0; round < 12; round++) {
    let done = true;
    for (const [a, b] of [[0, 1], [0, 2], [1, 2]]) {
      if (!(Math.abs(m[a][b]) > small)) continue;
      done = false;
      const h = (m[b][b] - m[a][a]) / (2 * m[a][b]), t = (h < 0 ? -1 : 1) / (Math.abs(h) + Math.sqrt(h * h + 1)), c = 1 / Math.sqrt(t * t + 1), s = t * c;
      for (let k = 0; k < 3; k++) [m[k][a], m[k][b]] = [c * m[k][a] - s * m[k][b], s * m[k][a] + c * m[k][b]];
      for (let k = 0; k < 3; k++) [m[a][k], m[b][k]] = [c * m[a][k] - s * m[b][k], s * m[a][k] + c * m[b][k]];
      for (let k = 0; k < 3; k++) [v[a][k], v[b][k]] = [c * v[a][k] - s * v[b][k], s * v[a][k] + c * v[b][k]];
    }
    if (done) break;
  }
  const [a, b] = v;
  return [a, b, [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]];
}

/** The rotation that takes x, y and z to these axes. */
function turnOf([a, b, c]: number[][]): [number, number, number, number] {
  const t = a[0] + b[1] + c[2];
  let q: [number, number, number, number];
  if (t > 0) q = [b[2] - c[1], c[0] - a[2], a[1] - b[0], 1 + t];
  else if (a[0] > b[1] && a[0] > c[2]) q = [1 + a[0] - b[1] - c[2], a[1] + b[0], a[2] + c[0], b[2] - c[1]];
  else if (b[1] > c[2]) q = [a[1] + b[0], 1 + b[1] - a[0] - c[2], b[2] + c[1], c[0] - a[2]];
  else q = [a[2] + c[0], b[2] + c[1], 1 + c[2] - a[0] - b[1], a[1] - b[0]];
  const l = Math.hypot(...q);
  return q.map((v) => v / l) as [number, number, number, number];
}

const MAGIC = 0x4b524246;
const PIECE = 13;

/** All of it in one buffer, to keep beside the model: broken ahead of time, nothing is worked out in the game. */
export function packBroken({ how, why, pieces, position, normal, uv, inside, color }: BrokenModel): ArrayBuffer {
  const text = new TextEncoder().encode(JSON.stringify({ how, why, color: !!color })), head = 16 + Math.ceil(text.length / 4) * 4, n = inside.length;
  const out = new ArrayBuffer(head + pieces.length * PIECE * 4 + n * (color ? 73 : 70)), view = new DataView(out);
  [MAGIC, text.length, pieces.length, n].forEach((v, i) => view.setUint32(i * 4, v, true));
  new Uint8Array(out).set(text, 16);
  let at = head;
  const put = (a: Float32Array | Int8Array | Uint8Array): void => {
    new Uint8Array(out).set(new Uint8Array(a.buffer, a.byteOffset, a.byteLength), at);
    at += a.byteLength;
  };
  put(Float32Array.from(pieces.flatMap((p) => [p.first, p.count, ...p.center, ...p.turn, ...p.size, p.volume])));
  for (const a of [position, uv, normal, inside, ...(color ? [color] : [])]) put(a);
  return out;
}

/** What {@link packBroken} made. Throws where it isn't that. */
export function unpackBroken(data: ArrayBuffer): BrokenModel {
  const view = new DataView(data), [magic, text, count, n] = data.byteLength < 16 ? [0, 0, 0, 0] : [0, 4, 8, 12].map((i) => view.getUint32(i, true)), head = 16 + Math.ceil(text / 4) * 4;
  if (magic !== MAGIC || head > data.byteLength) throw Error('Not a broken model');
  const { how, why, color } = JSON.parse(new TextDecoder().decode(new Uint8Array(data, 16, text))) as Pick<BrokenModel, 'how' | 'why'> & { color: boolean };
  if (data.byteLength !== head + count * PIECE * 4 + n * (color ? 73 : 70)) throw Error('Not a broken model');
  const p = new Float32Array(data, head, count * PIECE), at = head + count * PIECE * 4;
  const pieces = Array.from({ length: count }, (_, i): BrokenPiece => {
    const v = Array.from(p.subarray(i * PIECE, (i + 1) * PIECE));
    if (v[0] + v[1] > n) throw Error('Not a broken model');
    return { first: v[0], count: v[1], center: [v[2], v[3], v[4]], turn: [v[5], v[6], v[7], v[8]], size: [v[9], v[10], v[11]], volume: v[12] };
  });
  return { how, why, pieces, position: new Float32Array(data, at, n * 9), uv: new Float32Array(data, at + n * 36, n * 6), normal: new Int8Array(data, at + n * 60, n * 9), inside: new Uint8Array(data, at + n * 69, n), color: color ? new Uint8Array(data, at + n * 70, n * 3) : null };
}
