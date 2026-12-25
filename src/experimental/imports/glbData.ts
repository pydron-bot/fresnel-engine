/**
 * What a GLB holds, as numbers: its parts with their places and shapes, its materials, and the bytes behind them. No
 * renderer and no loader, so it runs in a worker and on a command line.
 */
import { parseGlb } from '../glb';

type Obj = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
export type Matrix = number[];

export interface GlbData {
  doc: Obj;
  bytes: ArrayBuffer;
  bin: Uint8Array;
}
export const COMPONENTS: Record<string, number> = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT2: 4, MAT3: 9, MAT4: 16 };
const TYPES: Record<number, { size: number; read(v: DataView, at: number): number; most: number }> = {
  5120: { size: 1, read: (v, at) => v.getInt8(at), most: 127 },
  5121: { size: 1, read: (v, at) => v.getUint8(at), most: 255 },
  5122: { size: 2, read: (v, at) => v.getInt16(at, true), most: 32767 },
  5123: { size: 2, read: (v, at) => v.getUint16(at, true), most: 65535 },
  5125: { size: 4, read: (v, at) => v.getUint32(at, true), most: 4294967295 },
  5126: { size: 4, read: (v, at) => v.getFloat32(at, true), most: 1 },
};

export function openGlb(bytes: ArrayBuffer): GlbData {
  const { doc, binByteOffset, binByteLength } = parseGlb(bytes);
  return { doc: doc as Obj, bytes, bin: new Uint8Array(bytes, binByteOffset ?? 0, binByteOffset === null ? 0 : binByteLength) };
}

/** The bytes of a buffer view. */
export function viewBytes(g: GlbData, index: number): Uint8Array {
  const v = g.doc.bufferViews[index];
  return g.bin.subarray(v.byteOffset ?? 0, (v.byteOffset ?? 0) + v.byteLength);
}

/** Where an accessor's values lie, after checking that they do. */
function layout(g: GlbData, index: number): { type: (typeof TYPES)[number]; size: number; count: number; stride: number; start: number } | null {
  const a = g.doc.accessors?.[index], type = a && TYPES[a.componentType], size = a && COMPONENTS[a.type];
  if (!type || !size || a.sparse || a.bufferView === undefined) return null;
  const view = g.doc.bufferViews[a.bufferView], each = type.size * size, count = a.count ?? 0, stride = view.byteStride ?? each, offset = a.byteOffset ?? 0;
  if (!Number.isInteger(stride) || stride < each || (count && offset + stride * (count - 1) + each > view.byteLength)) throw Error(`Accessor ${index} reads past the end of its data`);
  return { type, size, count, stride, start: (view.byteOffset ?? 0) + offset };
}

/** An accessor's values, tightly packed; normalised ones as fractions. Null when they are compressed or sparse. */
export function readAccessor(g: GlbData, index: number): { array: Float32Array | Uint32Array; size: number; count: number } | null {
  const a = g.doc.accessors?.[index], view = a && g.doc.bufferViews?.[a.bufferView];
  if (view?.extensions?.EXT_meshopt_compression || view?.extensions?.KHR_meshopt_compression) return null;
  const at = layout(g, index);
  if (!at || at.size > 4) return null;
  const { type, size, count, stride, start } = at, whole = !a.normalized && a.componentType !== 5126, out = whole && size === 1 ? new Uint32Array(count) : new Float32Array(count * size);
  const data = new DataView(g.bin.buffer, g.bin.byteOffset, g.bin.byteLength);
  for (let i = 0; i < count; i++) for (let c = 0; c < size; c++) {
    const v = type.read(data, start + i * stride + c * type.size);
    out[i * size + c] = a.normalized ? Math.max(-1, v / type.most) : v;
  }
  return { array: out, size, count };
}

/** An accessor's own bytes, tightly packed. */
export function accessorBytes(g: GlbData, index: number): Uint8Array {
  const at = layout(g, index);
  if (!at) throw Error(`Accessor ${index} is of a kind glTF doesn’t have`);
  const each = at.type.size * at.size, out = new Uint8Array(each * at.count);
  for (let i = 0; i < at.count; i++) out.set(g.bin.subarray(at.start + i * at.stride, at.start + i * at.stride + each), i * each);
  return out;
}

// ---- Matrices, column by column as glTF has them.
export const IDENTITY: Matrix = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
export function multiply(a: Matrix, b: Matrix): Matrix {
  const o = new Array<number>(16);
  for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) o[c * 4 + r] = a[r] * b[c * 4] + a[4 + r] * b[c * 4 + 1] + a[8 + r] * b[c * 4 + 2] + a[12 + r] * b[c * 4 + 3];
  return o;
}
export const apply = (m: Matrix, [x, y, z]: readonly number[]): [number, number, number] => [m[0] * x + m[4] * y + m[8] * z + m[12], m[1] * x + m[5] * y + m[9] * z + m[13], m[2] * x + m[6] * y + m[10] * z + m[14]];
/** The way back, or null for a part squashed flat. */
export function invert(m: Matrix): Matrix | null {
  const [a, b, c, , d, e, f, , g, h, i] = m, A = e * i - f * h, B = f * g - d * i, C = d * h - e * g, det = a * A + b * B + c * C;
  if (!(Math.abs(det) > 1e-18)) return null;
  const o = [A, c * h - b * i, b * f - c * e, 0, B, a * i - c * g, c * d - a * f, 0, C, b * g - a * h, a * e - b * d, 0, 0, 0, 0, 1].map((v, k) => (k < 15 ? v / det : v));
  o[15] = 1;
  const t = apply(o, [m[12], m[13], m[14]]);
  o[12] = -t[0];
  o[13] = -t[1];
  o[14] = -t[2];
  return o;
}
export function nodeMatrix(n: Obj): Matrix {
  if (n.matrix) return [...n.matrix];
  const [x, y, z, w] = n.rotation ?? [0, 0, 0, 1], [sx, sy, sz] = n.scale ?? [1, 1, 1], [tx, ty, tz] = n.translation ?? [0, 0, 0];
  return [
    (1 - 2 * (y * y + z * z)) * sx, 2 * (x * y + z * w) * sx, 2 * (x * z - y * w) * sx, 0,
    2 * (x * y - z * w) * sy, (1 - 2 * (x * x + z * z)) * sy, 2 * (y * z + x * w) * sy, 0,
    2 * (x * z + y * w) * sz, 2 * (y * z - x * w) * sz, (1 - 2 * (x * x + y * y)) * sz, 0,
    tx, ty, tz, 1,
  ];
}

/**
 * A surface told by its measures: how big it is, where its middle is and how it spreads. They don't depend on the
 * order of vertices or on where an exporter splits them, so the same surface has the same measures after any export.
 */
export interface Measure {
  min: [number, number, number];
  max: [number, number, number];
  area: number;
  /** Centre of the surface. */
  center: [number, number, number];
  /** Mean of xx, yy, zz, xy, xz, yz about the centre. */
  spread: [number, number, number, number, number, number];
}

const PAIRS = [[0, 0], [1, 1], [2, 2], [0, 1], [0, 2], [1, 2]] as const;

/** Measures the surface of a mesh, moved by `m`. Null without triangles that can be read. */
export function measure(g: GlbData, mesh: number, m: Matrix = IDENTITY): Measure | null {
  const min: [number, number, number] = [Infinity, Infinity, Infinity], max: [number, number, number] = [-Infinity, -Infinity, -Infinity];
  let area = 0;
  const first = [0, 0, 0], second = [0, 0, 0, 0, 0, 0], sum = [0, 0, 0];
  for (const p of g.doc.meshes[mesh].primitives ?? []) {
    if ((p.mode ?? 4) !== 4 || p.attributes?.POSITION === undefined || p.extensions?.KHR_draco_mesh_compression) continue;
    const pos = readAccessor(g, p.attributes.POSITION), index = p.indices === undefined ? null : readAccessor(g, p.indices);
    if (!pos || pos.size !== 3 || (p.indices !== undefined && !index)) continue;
    const at = new Float64Array(pos.count * 3), from = pos.array;
    for (let i = 0; i < at.length; i += 3) for (let k = 0; k < 3; k++) {
      const v = m[k] * from[i] + m[4 + k] * from[i + 1] + m[8 + k] * from[i + 2] + m[12 + k];
      if (!Number.isFinite(v)) throw Error(`“${g.doc.meshes[mesh].name ?? 'A mesh'}” has a corner that is not a number`);
      at[i + k] = v;
    }
    const n = index ? index.count : pos.count;
    for (let t = 0; t + 2 < n; t += 3) {
      const a = (index ? index.array[t] : t) * 3, b = (index ? index.array[t + 1] : t + 1) * 3, c = (index ? index.array[t + 2] : t + 2) * 3;
      if (Math.max(a, b, c) >= at.length) throw Error(`“${g.doc.meshes[mesh].name ?? 'A mesh'}” has a triangle with a corner that isn’t there`);
      const ux = at[b] - at[a], uy = at[b + 1] - at[a + 1], uz = at[b + 2] - at[a + 2], vx = at[c] - at[a], vy = at[c + 1] - at[a + 1], vz = at[c + 2] - at[a + 2];
      const s = Math.hypot(uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx) / 2;
      if (!(s > 0)) continue;
      area += s;
      for (let k = 0; k < 3; k++) {
        const p = at[a + k], q = at[b + k], r = at[c + k];
        sum[k] = p + q + r;
        first[k] += (s * sum[k]) / 3;
        min[k] = Math.min(min[k], p, q, r);
        max[k] = Math.max(max[k], p, q, r);
      }
      // The mean of a product over a triangle, from its corners and their sum.
      for (let k = 0; k < 6; k++) {
        const i = PAIRS[k][0], j = PAIRS[k][1];
        second[k] += (s * (sum[i] * sum[j] + at[a + i] * at[a + j] + at[b + i] * at[b + j] + at[c + i] * at[c + j])) / 12;
      }
    }
  }
  if (!(area > 0)) return null;
  const center = first.map((v) => v / area) as [number, number, number];
  const spread = PAIRS.map(([i, j], k) => second[k] / area - center[i] * center[j]) as Measure['spread'];
  return { min, max, area, center, spread };
}

const size = (m: Measure): number => Math.hypot(m.max[0] - m.min[0], m.max[1] - m.min[1], m.max[2] - m.min[2]);
/** Whether two surfaces are one, in the same place. */
export function sameSurface(a: Measure, b: Measure, tolerance = 2e-3): boolean {
  const s = size(a), near = (x: readonly number[], y: readonly number[], by: number): boolean => x.every((v, i) => Math.abs(v - y[i]) <= by * tolerance);
  return Math.abs(a.area - b.area) <= a.area * tolerance && near(a.center, b.center, s) && near(a.min, b.min, s) && near(a.max, b.max, s) && near(a.spread, b.spread, s * s);
}
/** How much bigger `b` is when it is `a` moved and scaled evenly, else 0. */
export function sameShape(a: Measure, b: Measure, tolerance = 2e-3): number {
  const k = Math.sqrt(b.area / a.area);
  const at = (m: Measure, by: number): Measure => ({ ...m, area: m.area * by * by, center: [0, 0, 0], spread: m.spread.map((v) => v * by * by) as Measure['spread'], min: m.min.map((v, i) => (v - m.center[i]) * by) as Measure['min'], max: m.max.map((v, i) => (v - m.center[i]) * by) as Measure['max'] });
  return sameSurface(at(a, k), at(b, 1), tolerance) ? k : 0;
}

export interface GlbPart {
  node: number;
  name: string;
  /** Its name and those above it. */
  path: string;
  parent: number | null;
  /** Its place in the whole model. */
  at: Matrix;
  mesh?: number;
  /** In its own axes, and in the model's. */
  own?: Measure;
  world?: Measure;
  materials: number[];
  /** An ID somebody gave it in the file: a custom property `fresnel_id`. */
  key?: string;
}

/** Parts in one model. */
export const MODEL_PARTS_LIMIT = 5000;
/** Triangles in one model, each as often as it is drawn. */
export const MODEL_TRIANGLES_LIMIT = 20_000_000;
/** Letters in a part's path. */
export const MODEL_PATH_LIMIT = 20_000;

/** Every node of the file's scene, parents first, with a path no other has. Refuses a file that is too much of anything. */
export function partsOf(g: GlbData): GlbPart[] {
  const nodes: Obj[] = g.doc.nodes ?? [], meshes: Obj[] = g.doc.meshes ?? [], out: GlbPart[] = [], paths = new Set<string>(), next = new Map<string, number>();
  const child = new Set(nodes.flatMap((n) => n.children ?? []));
  const roots: number[] = g.doc.scenes?.length ? g.doc.scenes[g.doc.scene ?? 0].nodes ?? [] : nodes.map((_, i) => i).filter((i) => !child.has(i));
  const todo: [number, GlbPart | null][] = roots.map((r): [number, null] => [r, null]).reverse();
  let corners = 0;
  while (todo.length) {
    if (out.length === MODEL_PARTS_LIMIT) throw Error(`The file has more than ${MODEL_PARTS_LIMIT} parts`);
    const [index, parent] = todo.pop()!, n = nodes[index], name = String(n.name ?? '').trim() || (n.mesh !== undefined && meshes[n.mesh].name) || `Part ${index + 1}`;
    const plain = (parent ? parent.path + '/' : '') + name.replaceAll('/', '∕');
    if (plain.length > MODEL_PATH_LIMIT) throw Error(`“${name.slice(0, 40)}” hangs under too many others, or its name is too long`);
    let path = plain, i = next.get(plain) ?? 2;
    for (; paths.has(path); i++) path = `${plain} (${i})`;
    next.set(plain, i);
    paths.add(path);
    const at = parent ? multiply(parent.at, nodeMatrix(n)) : nodeMatrix(n), key = n.extras?.fresnel_id;
    const part: GlbPart = { node: index, name, path, parent: parent?.node ?? null, at, materials: [], ...(typeof key === 'string' && key && { key }) };
    if (n.mesh !== undefined) {
      const prims: Obj[] = meshes[n.mesh].primitives;
      if (!Array.isArray(prims) || prims.some((p) => !p.attributes)) throw Error(`“${name.slice(0, 40)}” has a surface without corners`);
      part.mesh = n.mesh;
      part.materials = [...new Set(prims.flatMap((p) => (p.material === undefined ? [] : [p.material as number])))];
      for (const p of prims) corners += g.doc.accessors?.[p.indices ?? p.attributes.POSITION]?.count ?? 0;
    }
    out.push(part);
    for (const c of [...(n.children ?? [])].reverse()) todo.push([c, part]);
  }
  if (corners > MODEL_TRIANGLES_LIMIT * 3) throw Error(`The model has ${Math.round(corners / 3e6)} million triangles. The most is ${MODEL_TRIANGLES_LIMIT / 1e6} million.`);
  const measured = new Map<number, Measure | null>();
  for (const p of out) {
    if (p.mesh === undefined) continue;
    if (!measured.has(p.mesh)) measured.set(p.mesh, measure(g, p.mesh));
    const own = measured.get(p.mesh);
    if (!own) continue;
    p.own = own;
    p.world = measure(g, p.mesh, p.at) ?? own;
  }
  return out;
}

/** What each material is called, with a number behind a name that was there before. */
export function materialNames(g: GlbData): string[] {
  const taken = new Set<string>(), next = new Map<string, number>();
  return ((g.doc.materials ?? []) as Obj[]).map((m, index) => {
    const plain = String(m.name ?? '').trim().slice(0, 1000) || `Material ${index + 1}`;
    let name = plain, i = next.get(plain) ?? 2;
    for (; taken.has(name); i++) name = `${plain} (${i})`;
    next.set(plain, i);
    taken.add(name);
    return name;
  });
}

/** Runs `read` over a file somebody brought. Where the file's own structure trips it, says that and not what tripped. */
export function reading<T>(read: () => T): T {
  const say = (e: unknown): never => {
    throw e instanceof TypeError || e instanceof RangeError ? Error('The file is damaged: something in it is not what glTF says it is', { cause: e }) : e;
  };
  try {
    const out = read();
    return out instanceof Promise ? (out.catch(say) as T) : out;
  } catch (e) {
    return say(e);
  }
}
