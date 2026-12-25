/**
 * From a model's file and its setup to the file a game loads (`buildModel`): materials as somebody set them, parts
 * that turn about their pivots, named points, collision shapes, coarser levels, smaller numbers and textures. Each
 * of the slow steps runs for one mesh, shape or picture, and only when that has changed.
 *
 * The result is an ordinary GLB. Any loader reads it; `modelExtras` and `modelLevels` find what is added.
 */
import type { PhysicsShape } from '../../physics/world/types';
import { convexHull } from '../../physics/world/hull';
import { BuildSteps, hashBytes, type BuildCache } from './buildSteps';
import { accessorBytes, apply, materialNames, openGlb, partsOf, readAccessor, reading, viewBytes, type GlbData, type GlbPart } from './glbData';
import type { CollisionShape, ImportJson, ModelSetup, PartPoint, Point } from './modelSetup';

type Obj = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

/** `MeshoptEncoder` of the package `meshoptimizer` (MIT), handed in by the program that builds. */
export interface MeshPacker {
  readonly ready: Promise<void>;
  encodeGltfBuffer(source: Uint8Array, count: number, size: number, mode: string): Uint8Array;
}
/** Writes a picture smaller, such as KTX2 through an encoder of your choice. */
export interface TexturePacker {
  /** Its name and version: another one makes every picture anew. */
  readonly id: string;
  pack(picture: Uint8Array, options: { type: string; format: 'ktx2' | 'webp'; size?: number; /** Colours, or plain numbers such as roughness. */ color: boolean; normal: boolean }): Promise<Uint8Array>;
}
export interface BuildModelOptions {
  cache: BuildCache;
  meshopt?: MeshPacker;
  textures?: TexturePacker;
}
export interface PartCollision {
  part: string;
  name: string;
  /** In the part's own axes from its pivot, at the size it has in the model. */
  shape: PhysicsShape;
}
export interface ModelExtras {
  version: 1;
  /** Game settings of the whole model. */
  data: Record<string, ImportJson>;
  /** By ID: the node's name in the file, and what was set. */
  parts: Record<string, { name: string; damage?: string; data?: Record<string, ImportJson>; points?: Record<string, PartPoint> }>;
  collision: PartCollision[];
}
export interface BuiltModel {
  glb: ArrayBuffer;
  extras: ModelExtras;
  triangles: number[];
  /** What was asked for and could not be done, and why. */
  issues: string[];
  /** Which steps ran and which were still there. */
  made: Record<string, number>;
  kept: Record<string, number>;
  keys: string[];
}

/** Raise a step's number when it gives something else for the same input. The whole model is made anew with any of them. */
const STEPS = { model: 3, collision: 2, lod: 2, texture: 1 };

const FLOAT = 5126, SHORT = 5122, USHORT = 5123, UINT = 5125, BYTE = 5120, UBYTE = 5121;
/** Extensions whose own data this builder knows how to carry over. */
const KNOWN = new Set(['KHR_materials_emissive_strength', 'KHR_materials_clearcoat', 'KHR_materials_transmission', 'KHR_materials_ior', 'KHR_materials_volume', 'KHR_materials_specular', 'KHR_materials_sheen', 'KHR_materials_unlit', 'KHR_materials_iridescence', 'KHR_materials_anisotropy', 'KHR_materials_dispersion', 'KHR_materials_variants', 'KHR_texture_transform', 'KHR_lights_punctual', 'KHR_mesh_quantization', 'EXT_mesh_gpu_instancing', 'EXT_texture_webp', 'EXT_texture_avif', 'KHR_texture_basisu']);

const u8 = (a: ArrayBufferView): Uint8Array => new Uint8Array(a.buffer, a.byteOffset, a.byteLength);
const pad = (n: number): number => (4 - (n % 4)) % 4;

/** Collects buffer views and writes the file. */
class Writer {
  readonly views: { data: Uint8Array; view: Obj; pack?: { count: number; size: number; mode: string } }[] = [];
  readonly accessors: Obj[] = [];
  add(data: Uint8Array, view: Obj = {}, pack?: { count: number; size: number; mode: string }): number {
    return this.views.push({ data, view, pack }) - 1;
  }
  accessor(a: Obj, data: Uint8Array, target?: number, stride?: number): number {
    const bufferView = this.add(data, { ...(target && { target }), ...(stride && { byteStride: stride }) }, target === 34963 ? { count: a.count, size: a.componentType === UINT ? 4 : 2, mode: 'TRIANGLES' } : target === 34962 && stride && stride % 4 === 0 ? { count: a.count, size: stride, mode: 'ATTRIBUTES' } : undefined);
    return this.accessors.push({ ...a, bufferView }) - 1;
  }
  write(doc: Obj, packer?: MeshPacker): ArrayBuffer {
    const chunks: Uint8Array[] = [], views: Obj[] = [];
    let at = 0, plain = 0, packed = false;
    for (const { data, view, pack } of this.views) {
      const small = packer && pack && pack.count > 0 ? packer.encodeGltfBuffer(data, pack.count, pack.size, pack.mode) : null, use = small && small.byteLength < data.byteLength ? small : data;
      if (use === small) {
        packed = true;
        views.push({ ...view, buffer: 1, byteOffset: plain, byteLength: data.byteLength, extensions: { EXT_meshopt_compression: { buffer: 0, byteOffset: at, byteLength: use.byteLength, byteStride: pack!.size, count: pack!.count, mode: pack!.mode } } });
        plain += data.byteLength + pad(data.byteLength);
      } else views.push({ ...view, buffer: 0, byteOffset: at, byteLength: data.byteLength });
      chunks.push(use, new Uint8Array(pad(use.byteLength)));
      at += use.byteLength + pad(use.byteLength);
    }
    doc.bufferViews = views;
    doc.accessors = this.accessors;
    doc.buffers = [{ byteLength: at }, ...(packed ? [{ byteLength: plain, extensions: { EXT_meshopt_compression: { fallback: true } } }] : [])];
    if (packed) need(doc, 'EXT_meshopt_compression');
    if (!views.length) delete doc.bufferViews;
    if (!this.accessors.length) delete doc.accessors;
    if (!at) delete doc.buffers;
    return pack(doc, chunks);
  }
}
function pack(doc: Obj, bin: readonly Uint8Array[]): ArrayBuffer {
  const json = new TextEncoder().encode(JSON.stringify(doc)), jsonLength = json.byteLength + pad(json.byteLength), binLength = bin.reduce((n, c) => n + c.byteLength, 0);
  const out = new Uint8Array(20 + jsonLength + (binLength ? 8 + binLength : 0)), v = new DataView(out.buffer);
  [0x46546c67, 2, out.byteLength, jsonLength, 0x4e4f534a].forEach((n, i) => v.setUint32(i * 4, n, true));
  out.fill(0x20, 20, 20 + jsonLength);
  out.set(json, 20);
  if (binLength) {
    v.setUint32(20 + jsonLength, binLength, true);
    v.setUint32(24 + jsonLength, 0x004e4942, true);
    let at = 28 + jsonLength;
    for (const c of bin) {
      out.set(c, at);
      at += c.byteLength;
    }
  }
  return out.buffer;
}
function need(doc: Obj, extension: string): void {
  for (const k of ['extensionsUsed', 'extensionsRequired']) if (!(doc[k] ??= []).includes(extension)) doc[k].push(extension);
}

/** Something in the file refers to its buffers in a way this builder can't follow. */
function foreign(g: GlbData): string | null {
  const used: string[] = [...new Set([...(g.doc.extensionsUsed ?? []), ...(g.doc.extensionsRequired ?? [])])];
  if (used.some((e) => e === 'KHR_draco_mesh_compression' || e.endsWith('meshopt_compression'))) return 'its surfaces are already compressed';
  let found: string | null = null;
  const walk = (v: unknown, inside: string | null): void => {
    if (Array.isArray(v)) v.forEach((x) => walk(x, inside));
    else if (v && typeof v === 'object') for (const [k, x] of Object.entries(v)) {
      if (k === 'extras') continue;
      if (inside && !KNOWN.has(inside) && /^(bufferView|accessor|attributes|indices)$/.test(k)) found ??= inside;
      if (k === 'extensions' && x && typeof x === 'object') for (const [e, y] of Object.entries(x)) walk(y, e);
      else walk(x, inside);
    }
  };
  const { bufferViews: _, accessors: __, ...rest } = g.doc;
  walk(rest, null);
  return found && `the extension ${found} is not known here`;
}

/** As three.js takes a matrix apart: a mirrored part has its x the other way round. */
const scaleOf = ({ at: m }: GlbPart): Point => {
  const det = m[0] * (m[5] * m[10] - m[6] * m[9]) - m[4] * (m[1] * m[10] - m[2] * m[9]) + m[8] * (m[1] * m[6] - m[2] * m[5]);
  return [0, 1, 2].map((c) => Math.hypot(m[c * 4], m[c * 4 + 1], m[c * 4 + 2]) * (det < 0 && !c ? -1 : 1)) as Point;
};

/** How often an extension draws a part, or null for an ordinary one. */
const copies = (g: GlbData, p: GlbPart): number | null => {
  const at = g.doc.nodes[p.node].extensions?.EXT_mesh_gpu_instancing?.attributes as Record<string, number> | undefined;
  return at ? g.doc.accessors?.[Object.values(at)[0]]?.count ?? 1 : null;
};

/** All corners of a mesh and its triangles as one list. Null when some of it can't be read. */
function surfaceOf(g: GlbData, mesh: number): { points: Float32Array; indices: Uint32Array } | null {
  const points: Float32Array[] = [], indices: Uint32Array[] = [];
  let from = 0;
  for (const p of g.doc.meshes[mesh].primitives as Obj[]) {
    if ((p.mode ?? 4) !== 4 || p.attributes?.POSITION === undefined) continue;
    const pos = readAccessor(g, p.attributes.POSITION), index = p.indices === undefined ? null : readAccessor(g, p.indices);
    if (!pos || pos.size !== 3 || (p.indices !== undefined && !index)) return null;
    points.push(Float32Array.from(pos.array));
    indices.push(Uint32Array.from({ length: index ? index.count : pos.count }, (_, i) => (index ? index.array[i] : i) + from));
    from += pos.count;
  }
  if (!from) return null;
  const all = new Float32Array(from * 3), list = new Uint32Array(indices.reduce((n, i) => n + i.length, 0));
  let a = 0, b = 0;
  points.forEach((p) => { all.set(p, a); a += p.length; });
  indices.forEach((p) => { list.set(p, b); b += p.length; });
  return { points: all, indices: list };
}

const near = (v: number): number => Math.round(v * 1e5) / 1e5 + 0;
/** A shape round some points. Null when they are too flat for it. */
export function collisionShape(kind: CollisionShape, points: Float32Array, indices: Uint32Array): PhysicsShape | null {
  if (kind === 'none' || !points.length) return null;
  const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < points.length; i++) {
    min[i % 3] = Math.min(min[i % 3], points[i]);
    max[i % 3] = Math.max(max[i % 3], points[i]);
  }
  const mid = min.map((v, i) => near((v + max[i]) / 2)) as Point, size = max.map((v, i) => near(Math.max(0.01, v - min[i]))) as Point;
  if (kind === 'box') return { kind, size, offset: mid };
  if (kind === 'sphere') {
    let r = 0;
    for (let i = 0; i < points.length; i += 3) r = Math.max(r, Math.hypot(points[i] - mid[0], points[i + 1] - mid[1], points[i + 2] - mid[2]));
    return { kind, radius: near(Math.max(0.005, r)), offset: mid };
  }
  if (kind === 'capsule') {
    const long = size.indexOf(Math.max(...size)), across = [0, 1, 2].filter((i) => i !== long);
    let r = 0;
    for (let i = 0; i < points.length; i += 3) r = Math.max(r, Math.hypot(points[i + across[0]] - mid[across[0]], points[i + across[1]] - mid[across[1]]));
    r = near(Math.max(0.005, r));
    const h = Math.SQRT1_2, turn: [number, number, number, number] = long === 0 ? [0, 0, h, h] : long === 2 ? [h, 0, 0, h] : [0, 0, 0, 1];
    return { kind, radius: r, height: near(Math.max(size[long], 2 * r)), offset: mid, ...(long !== 1 && { rotation: turn }) };
  }
  if (kind === 'mesh') return { kind, vertices: Array.from(points, near), indices: Array.from(indices) };
  try {
    return { kind: 'convex', points: Array.from(convexHull(points).verts, near) };
  } catch {
    // A pane or a sign: as thick as a finger is better than nothing.
    return { kind: 'box', size, offset: mid };
  }
}

interface Simplifier {
  ready: Promise<void>;
  getScale(points: Float32Array, stride: number): number;
  simplify(indices: Uint32Array, points: Float32Array, stride: number, count: number, error: number): [Uint32Array, number];
}
/** Three.js brings meshoptimizer's simplifier (MIT). It is fetched only when a mesh has to be simplified. */
async function simplifier(): Promise<Simplifier> {
  // @ts-expect-error @types/three has no declaration for it.
  const { MeshoptSimplifier } = (await import('three/addons/libs/meshopt_simplifier.module.js')) as { MeshoptSimplifier: Simplifier };
  await MeshoptSimplifier.ready;
  return MeshoptSimplifier;
}
/** Fewer than this many triangles are not worth another draw. */
const LEAST = 48;

/** The build. Reads nothing but its arguments, and gives the same bytes for the same ones. */
export async function buildModel(bytes: ArrayBuffer, setup: ModelSetup, options: BuildModelOptions): Promise<BuiltModel> {
  const steps = new BuildSteps(options.cache), { meshopt, textures } = options, sourceHash = await hashBytes(new Uint8Array(bytes));
  const { file: _, source: __, ...matters } = setup;
  const whole = await steps.run('model', STEPS.model, { steps: STEPS, source: sourceHash, setup: matters, meshopt: !!(setup.build.meshopt && meshopt), textures: (setup.build.textures?.format && textures?.id) ?? null }, () => reading(() => assemble(bytes, setup, steps, options)));
  const at = new DataView(whole).getUint32(0, true), told = JSON.parse(new TextDecoder().decode(new Uint8Array(whole, 4, at))) as Pick<BuiltModel, 'extras' | 'triangles' | 'issues'>;
  return { glb: whole.slice(4 + at), ...told, made: steps.made, kept: steps.kept, keys: [...steps.keys] };
}

async function assemble(bytes: ArrayBuffer, setup: ModelSetup, steps: BuildSteps, options: BuildModelOptions): Promise<ArrayBuffer> {
  const g = openGlb(bytes), parts = partsOf(g), issues: string[] = [], { build, set } = setup;
  const byPath = new Map(Object.entries(setup.parts).filter(([, p]) => !p.gone).map(([id, p]) => [p.path, id]));
  const idOf = (p: GlbPart): string => {
    const id = byPath.get(p.path);
    if (id === undefined) throw Error(`The setup doesn’t know the part “${p.path}”. Import the file again first.`);
    return id;
  };
  if (parts.length !== byPath.size) throw Error('The setup is of another version of the file. Import the file again first.');
  const doc = structuredClone(g.doc) as Obj, raw = foreign(g), writer = new Writer();
  if (raw && (build.quantize || build.lods?.length || build.textures || build.meshopt)) issues.push(`Surfaces and pictures stay as they are: ${raw}.`);

  // ---- Materials: the file's, with what was set.
  const named = new Map(Object.entries(setup.materials).filter(([, m]) => !m.gone).map(([id, m]) => [m.name, id]));
  const names = materialNames(g);
  (doc.materials ?? []).forEach((m: Obj, i: number) => {
    const id = named.get(names[i]), look = id && set.materials[id];
    if (!look) return;
    const p = (m.pbrMetallicRoughness ??= {}), old = p.baseColorFactor ?? [1, 1, 1, 1];
    if (look.color || look.opacity !== undefined) p.baseColorFactor = [...(look.color ?? old.slice(0, 3)), look.opacity ?? old[3]];
    if (look.opacity !== undefined && look.opacity < 1 && (m.alphaMode ?? 'OPAQUE') === 'OPAQUE') m.alphaMode = 'BLEND';
    if (look.roughness !== undefined) p.roughnessFactor = look.roughness;
    if (look.metalness !== undefined) p.metallicFactor = look.metalness;
    if (look.emissive) m.emissiveFactor = look.emissive;
    if (look.emissiveStrength !== undefined) {
      (m.extensions ??= {}).KHR_materials_emissive_strength = { emissiveStrength: look.emissiveStrength };
      if (!(doc.extensionsUsed ??= []).includes('KHR_materials_emissive_strength')) doc.extensionsUsed.push('KHR_materials_emissive_strength');
    }
    if (look.doubleSided !== undefined) m.doubleSided = look.doubleSided;
  });

  // ---- What moves by itself: a pivot can't be put under a part whose place is animated.
  const slides = new Set<number>((g.doc.animations ?? []).flatMap((a: Obj) => a.channels.filter((c: Obj) => c.target?.path === 'translation').map((c: Obj) => c.target.node)));
  const pivots = new Map<number, Point>();
  for (const p of parts) {
    const pivot = set.parts[idOf(p)]?.pivot;
    if (!pivot || pivot.every((v) => v === 0)) continue;
    const n = g.doc.nodes[p.node];
    if (n.skin !== undefined || n.extensions?.EXT_mesh_gpu_instancing) issues.push(`“${p.name}” is bent by bones or drawn many times, so its pivot stays where it is.`);
    else if (slides.has(p.node) || (n.children ?? []).some((c: number) => slides.has(c))) issues.push(`“${p.name}” or something on it slides in an animation, so its pivot stays where it is.`);
    else if (n.camera !== undefined || n.extensions?.KHR_lights_punctual) issues.push(`“${p.name}” is also a lamp or a camera, so its pivot stays where it is.`);
    else pivots.set(p.node, pivot);
  }

  // ---- Collision, per part.
  const collision: PartCollision[] = [];
  for (const p of parts) {
    if (p.mesh === undefined) continue;
    const id = idOf(p), kind = set.parts[id]?.collision ?? (g.doc.nodes[p.node].skin === undefined ? build.collision : 'none') ?? 'none';
    if (kind === 'none') continue;
    const surface = raw === 'its surfaces are already compressed' ? null : surfaceOf(g, p.mesh);
    if (!surface) {
      issues.push(`“${p.name}” gets no collision shape: its surface can’t be read.`);
      continue;
    }
    const scale = scaleOf(p), pivot = pivots.get(p.node) ?? [0, 0, 0], hash = await hashBytes(u8(surface.points)), order = kind === 'mesh' ? await hashBytes(u8(surface.indices)) : '';
    const made = await steps.run('collision', STEPS.collision, { kind, hash, order, scale: scale.map(near), pivot }, async () => {
      const at = surface.points.map((v, i) => (v - pivot[i % 3]) * scale[i % 3]);
      // Turned inside out by a mirror, triangles have to be wound the other way.
      const faces = scale[0] < 0 ? surface.indices.map((_, i, all) => all[i - (i % 3) + 2 - (i % 3)]) : surface.indices;
      return new TextEncoder().encode(JSON.stringify(collisionShape(kind, at, faces))).buffer as ArrayBuffer;
    });
    const shape = JSON.parse(new TextDecoder().decode(made)) as PhysicsShape | null;
    if (shape) collision.push({ part: id, name: p.name, shape });
    if (shape && copies(g, p) !== null) issues.push(`“${p.name}” is drawn many times. Its collision shape is that of one, where the part is.`);
  }

  // ---- Surfaces.
  const triangles = [0, ...(raw ? [] : (build.lods ?? []))].map(() => 0);
  const frames = new Map<number, { center: Point; scale: number }>(), levels = new Map<number, number[]>();
  if (!raw) {
    const carried = new Map<number, number>();
    const copy = (index: number, target?: number): number => {
      const have = carried.get(index);
      if (have !== undefined) return have;
      const a = structuredClone(g.doc.accessors[index]) as Obj;
      let made: number;
      if (a.sparse || a.bufferView === undefined) {
        if (a.bufferView !== undefined) a.bufferView = writer.add(viewBytes(g, a.bufferView).slice(), { ...(g.doc.bufferViews[a.bufferView].byteStride && { byteStride: g.doc.bufferViews[a.bufferView].byteStride }) });
        for (const k of ['indices', 'values']) if (a.sparse) a.sparse[k].bufferView = writer.add(viewBytes(g, a.sparse[k].bufferView).slice());
        made = writer.accessors.push(a) - 1;
      } else {
        const tight = accessorBytes(g, index), each = tight.byteLength / Math.max(1, a.count);
        delete a.byteOffset;
        delete a.bufferView;
        // Corners must begin at multiples of four bytes.
        const stride = target === 34962 ? each + pad(each) : 0;
        let data = tight;
        if (stride > each) {
          data = new Uint8Array(stride * a.count);
          for (let i = 0; i < a.count; i++) data.set(tight.subarray(i * each, (i + 1) * each), i * stride);
        }
        made = writer.accessor(a, data, target, stride || undefined);
      }
      carried.set(index, made);
      return made;
    };
    const bent = new Set<number>(), many = new Set<number>(), full = new Set<number>(), size = new Map<number, number>();
    for (const p of parts) {
      if (p.mesh === undefined) continue;
      const n = g.doc.nodes[p.node];
      if (n.skin !== undefined) bent.add(p.mesh);
      if (n.extensions?.EXT_mesh_gpu_instancing) many.add(p.mesh);
      if (set.parts[idOf(p)]?.lod === false) full.add(p.mesh);
      size.set(p.mesh, Math.max(size.get(p.mesh) ?? 0, ...scaleOf(p).map(Math.abs)));
    }
    const meshes: Obj[] = doc.meshes ?? [], count = meshes.length;
    for (let i = 0; i < count; i++) {
      const mesh = meshes[i], prims: Obj[] = mesh.primitives, uses = size.has(i);
      const shrink = !!build.quantize && uses && !bent.has(i) && !many.has(i) && !prims.some((p) => p.targets);
      const read = prims.map((p) => (p.attributes?.POSITION === undefined ? null : readAccessor(g, p.attributes.POSITION)));
      if (shrink && read.every((r) => r && r.size === 3 && r.count)) {
        const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
        for (const r of read) for (let k = 0; k < r!.array.length; k++) {
          min[k % 3] = Math.min(min[k % 3], r!.array[k]);
          max[k % 3] = Math.max(max[k % 3], r!.array[k]);
        }
        frames.set(i, { center: min.map((v, k) => Math.fround((v + max[k]) / 2)) as Point, scale: Math.max(1e-6, ...min.map((v, k) => (max[k] - v) / 2)) });
      }
      const frame = frames.get(i), small = new Map<string, number>();
      for (const p of prims) {
        for (const [name, index] of Object.entries(p.attributes as Record<string, number>)) {
          const key = `${name}:${index}`;
          if (!small.has(key)) small.set(key, (build.quantize && !p.targets ? shrinkAttribute(g, writer, name, index, frame) : null) ?? copy(index, 34962));
          p.attributes[name] = small.get(key);
        }
        for (const t of p.targets ?? []) for (const [name, index] of Object.entries(t as Record<string, number>)) t[name] = copy(index, 34962);
      }
      // ---- Coarser levels share the corners and have triangles of their own.
      const chains = await Promise.all(g.doc.meshes[i].primitives.map((p: Obj, k: number) => (uses && !full.has(i) && build.lods?.length ? coarser(g, p, read[k], size.get(i)!, steps, build.lods) : null)));
      const own: number[] = [];
      prims.forEach((p, k) => {
        const old = g.doc.meshes[i].primitives[k].indices;
        if (old !== undefined) p.indices = writer.accessors.length && carried.has(old) ? carried.get(old) : shortIndices(g, writer, old, read[k]?.count) ?? copy(old, 34963);
        if (old !== undefined && !carried.has(old)) carried.set(old, p.indices);
      });
      if (chains.some((c) => c)) for (let l = 0; l < build.lods!.length; l++) {
        const list = prims.map((p, k) => ({ ...p, ...(chains[k]?.[l] && { indices: addIndices(writer, chains[k]![l], read[k]!.count) }) }));
        own.push(meshes.push({ name: `${mesh.name ?? 'mesh'}_lod${l + 1}`, primitives: list }) - 1);
      }
      if (own.length) levels.set(i, own);
      const per = [i, ...own].map((m) => (meshes[m].primitives as Obj[]).reduce((n, p) => n + ((p.mode ?? 4) === 4 ? Math.floor((p.indices === undefined ? writer.accessors[p.attributes.POSITION]?.count ?? 0 : writer.accessors[p.indices].count) / 3) : 0), 0));
      const times = parts.reduce((n, p) => n + (p.mesh === i ? copies(g, p) ?? 1 : 0), 0);
      triangles.forEach((_, l) => { triangles[l] += times * (per[Math.min(l, per.length - 1)] ?? 0); });
    }
    if (frames.size || build.quantize) need(doc, 'KHR_mesh_quantization');
    for (const s of doc.skins ?? []) if (s.inverseBindMatrices !== undefined) s.inverseBindMatrices = copy(s.inverseBindMatrices);
    for (const a of doc.animations ?? []) for (const s of a.samplers) {
      s.input = copy(s.input);
      s.output = copy(s.output);
    }
    for (const n of doc.nodes ?? []) {
      const extra = n.extensions?.EXT_mesh_gpu_instancing?.attributes;
      for (const k of Object.keys(extra ?? {})) extra[k] = copy(extra[k]);
    }
    await pictures(g, doc, writer, steps, options, build.textures, issues);
  } else for (const p of parts) if (p.mesh !== undefined) for (const q of g.doc.meshes[p.mesh].primitives as Obj[]) triangles[0] += (q.mode ?? 4) === 4 ? Math.floor((g.doc.accessors[q.indices ?? q.attributes.POSITION]?.count ?? 0) / 3) : 0;

  // ---- Parts: pivots, what the numbers were shrunk by, coarser levels, points and settings.
  const nodes: Obj[] = doc.nodes, extras: ModelExtras = { version: 1, data: set.data, parts: {}, collision };
  for (const p of parts) {
    const n = nodes[p.node], id = idOf(p), mine = set.parts[id], pivot = pivots.get(p.node), frame = p.mesh === undefined ? undefined : frames.get(p.mesh);
    if (pivot) {
      const [x, y, z] = shifted(n, pivot);
      if (n.matrix) n.matrix.splice(12, 3, x, y, z);
      else n.translation = [x, y, z];
      for (const c of n.children ?? []) {
        const k = nodes[c];
        if (k.matrix) for (let i = 0; i < 3; i++) k.matrix[12 + i] -= pivot[i];
        else k.translation = (k.translation ?? [0, 0, 0]).map((v: number, i: number) => v - pivot[i]);
      }
    }
    let shown = p.node;
    if (p.mesh !== undefined && (pivot || frame)) {
      const at = [0, 1, 2].map((i) => (frame?.center[i] ?? 0) - (pivot?.[i] ?? 0));
      shown = nodes.push({ name: `${n.name ?? p.name}_body`, mesh: n.mesh, translation: at, ...(frame && { scale: [frame.scale, frame.scale, frame.scale] }), ...(n.weights && { weights: n.weights }) }) - 1;
      delete n.mesh;
      delete n.weights;
      n.children = [...(n.children ?? []), shown];
      // What bends the surface follows it.
      for (const a of doc.animations ?? []) for (const c of a.channels) if (c.target?.node === p.node && c.target.path === 'weights') c.target.node = shown;
    }
    const far = p.mesh === undefined ? undefined : levels.get(p.mesh);
    if (far) {
      const { children: _, extensions: __, extras: ___, ...like } = nodes[shown];
      const ids = far.map((mesh, l) => nodes.push({ ...like, name: `${like.name ?? p.name}_lod${l + 1}`, mesh }) - 1);
      (nodes[shown].extensions ??= {}).MSFT_lod = { ids };
      if (!(doc.extensionsUsed ??= []).includes('MSFT_lod')) doc.extensionsUsed.push('MSFT_lod');
    }
    if (!mine) continue;
    const points: Record<string, PartPoint> = {};
    for (const [name, point] of Object.entries(mine.points ?? {})) {
      const at = point.at.map((v, i) => v - (pivot?.[i] ?? 0)) as Point;
      points[name] = { ...point, at };
      (n.children ??= []).push(nodes.push({ name, translation: at, ...(point.turn && { rotation: point.turn }), extras: { fresnel_point: { part: id, name } } }) - 1);
    }
    const told = { ...(mine.damage && { damage: mine.damage }), ...(mine.data && { data: mine.data }), ...(mine.points && { points }) };
    extras.parts[id] = { name: p.name, ...told };
    n.extras = { ...n.extras, fresnel: { part: id, ...told } };
  }
  doc.extras = { ...doc.extras, fresnel: extras };
  if (options.meshopt && build.meshopt && !raw) await options.meshopt.ready;
  else if (build.meshopt && !raw) issues.push('Buffers are not packed with meshopt: this program has no encoder for it.');
  const glb = raw ? pack(doc, g.bin.byteLength ? [g.bin] : []) : writer.write(doc, build.meshopt ? options.meshopt : undefined);
  const told = new TextEncoder().encode(JSON.stringify({ extras, triangles, issues })), out = new Uint8Array(4 + told.byteLength + glb.byteLength);
  new DataView(out.buffer).setUint32(0, told.byteLength, true);
  out.set(told, 4);
  out.set(new Uint8Array(glb), 4 + told.byteLength);
  return out.buffer;
}

/** Where a point in a node's axes is in its parent's. */
function shifted(n: Obj, p: Point): Point {
  if (n.matrix) return apply(n.matrix, p);
  const [x, y, z, w] = n.rotation ?? [0, 0, 0, 1], [a, b, c] = p.map((v, i) => v * (n.scale?.[i] ?? 1)), t = [2 * (y * c - z * b), 2 * (z * a - x * c), 2 * (x * b - y * a)], [tx, ty, tz] = n.translation ?? [0, 0, 0];
  return [tx + a + w * t[0] + y * t[2] - z * t[1], ty + b + w * t[1] + z * t[0] - x * t[2], tz + c + w * t[2] + x * t[1] - y * t[0]];
}

/** One attribute in fewer bytes, or null when it has to stay. */
function shrinkAttribute(g: GlbData, writer: Writer, name: string, index: number, frame?: { center: Point; scale: number }): number | null {
  const a = g.doc.accessors[index];
  if (a.componentType !== FLOAT || a.sparse || !a.count) return null;
  const from = readAccessor(g, index);
  if (!from) return null;
  const { array, size, count } = from, base = { count, type: a.type, normalized: true };
  if (name === 'POSITION') {
    if (!frame) return null;
    const out = new Int16Array(count * 4), min = [1, 1, 1], max = [-1, -1, -1];
    for (let i = 0; i < count; i++) for (let k = 0; k < 3; k++) {
      const v = Math.max(-32767, Math.min(32767, Math.round(((array[i * 3 + k] - frame.center[k]) / frame.scale) * 32767)));
      out[i * 4 + k] = v;
      min[k] = Math.min(min[k], v);
      max[k] = Math.max(max[k], v);
    }
    return writer.accessor({ ...base, componentType: SHORT, min, max }, u8(out), 34962, 8);
  }
  if (name === 'NORMAL' || name === 'TANGENT') {
    const out = new Int8Array(count * 4);
    for (let i = 0; i < count; i++) for (let k = 0; k < size; k++) out[i * 4 + k] = Math.max(-127, Math.min(127, Math.round(array[i * size + k] * 127)));
    return writer.accessor({ ...base, componentType: BYTE }, u8(out), 34962, 4);
  }
  if (name.startsWith('TEXCOORD_')) {
    // Pictures that repeat need places beyond 0 … 1.
    for (let i = 0; i < array.length; i++) if (!(array[i] >= 0 && array[i] <= 1)) return null;
    return writer.accessor({ ...base, componentType: USHORT }, u8(Uint16Array.from(array, (v) => Math.round(v * 65535))), 34962, 4);
  }
  if (name.startsWith('COLOR_')) {
    const out = new Uint8Array(count * 4).fill(255);
    for (let i = 0; i < count; i++) for (let k = 0; k < size; k++) out[i * 4 + k] = Math.max(0, Math.min(255, Math.round(array[i * size + k] * 255)));
    return writer.accessor({ ...base, componentType: UBYTE }, u8(out), 34962, 4);
  }
  if (name.startsWith('WEIGHTS_') && size === 4) {
    const out = new Uint8Array(count * 4);
    for (let i = 0; i < count; i++) {
      const w = [0, 1, 2, 3].map((k) => Math.max(0, array[i * 4 + k])), sum = w[0] + w[1] + w[2] + w[3];
      if (!(sum > 0) || Math.abs(sum - 1) > 0.02) return null; // More than four bones: they only add up together.
      const v = w.map((x) => Math.round((x / sum) * 255)), most = w.indexOf(Math.max(...w));
      v[most] += 255 - (v[0] + v[1] + v[2] + v[3]);
      out.set(v, i * 4);
    }
    return writer.accessor({ ...base, componentType: UBYTE }, u8(out), 34962, 4);
  }
  return null;
}

function addIndices(writer: Writer, list: Uint32Array, corners: number): number {
  const small = corners < 65535;
  return writer.accessor({ componentType: small ? USHORT : UINT, count: list.length, type: 'SCALAR' }, u8(small ? Uint16Array.from(list) : list), 34963);
}
function shortIndices(g: GlbData, writer: Writer, index: number, corners?: number): number | null {
  const a = readAccessor(g, index);
  return a && corners !== undefined ? addIndices(writer, Uint32Array.from(a.array), corners) : null;
}

/**
 * Simplify a surface whose corners are split along hard edges, as Blender writes them. The simplifier keeps such edges
 * whole, and a box or a bevelled part is nothing else. So it gets the joined surface, and each corner of the result
 * then takes the one of the original corners there that faces the way its triangle does.
 */
function simplifyJoined(s: Simplifier, indices: Uint32Array, points: Float32Array, normals: Float32Array | null, target: number, error: number): Uint32Array {
  // Corners a millionth of the size apart are one.
  const grain = Math.max(1e-12, s.getScale(points, 3) * 1e-6);
  // The simplifier looks at every corner in the list, used or not, so the joined ones need a list of their own.
  const known = new Map<string, number>(), join = new Uint32Array(points.length / 3), at: number[][] = [], places: number[] = [];
  for (let i = 0; i < join.length; i++) {
    const spot = [points[i * 3], points[i * 3 + 1], points[i * 3 + 2]], key = spot.map((v) => Math.round(v / grain) + 0).join();
    let one = known.get(key);
    if (one === undefined) {
      known.set(key, (one = at.length));
      at.push([]);
      places.push(...spot);
    }
    join[i] = one;
    at[one].push(i);
  }
  const whole: number[] = [];
  for (let i = 0; i < indices.length; i += 3) {
    const [a, b, c] = [join[indices[i]], join[indices[i + 1]], join[indices[i + 2]]];
    if (a !== b && b !== c && c !== a) whole.push(a, b, c);
  }
  const p = Float32Array.from(places), [out] = s.simplify(Uint32Array.from(whole), p, 3, target, error);
  return Uint32Array.from(out, (corner, i) => {
    if (!normals) return at[corner][0];
    const [a, b, c] = [0, 1, 2].map((k) => out[i - (i % 3) + k] * 3), u = [0, 1, 2].map((k) => p[b + k] - p[a + k]), v = [0, 1, 2].map((k) => p[c + k] - p[a + k]);
    const n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
    let best = at[corner][0], most = -Infinity;
    for (const j of at[corner]) {
      const d = normals[j * 3] * n[0] + normals[j * 3 + 1] * n[1] + normals[j * 3 + 2] * n[2];
      if (d > most) {
        most = d;
        best = j;
      }
    }
    return best;
  });
}

/** The triangles of each coarser level of one surface; a level that wouldn't save enough is the one before. */
async function coarser(g: GlbData, prim: Obj, pos: ReturnType<typeof readAccessor>, scale: number, steps: BuildSteps, lods: readonly { share: number; error: number }[]): Promise<Uint32Array[] | null> {
  if ((prim.mode ?? 4) !== 4 || !pos || pos.size !== 3) return null;
  const from = prim.indices === undefined ? null : readAccessor(g, prim.indices);
  if (prim.indices !== undefined && !from) return null;
  const indices = Uint32Array.from({ length: from ? from.count : pos.count }, (_, i) => (from ? from.array[i] : i)), points = Float32Array.from(pos.array);
  if (indices.length < LEAST * 3) return null;
  const facing = prim.attributes.NORMAL === undefined ? null : readAccessor(g, prim.attributes.NORMAL), normals = facing?.size === 3 && facing.count === pos.count ? Float32Array.from(facing.array) : null;
  const input = { points: await hashBytes(u8(points)), indices: await hashBytes(u8(indices)), normals: normals && (await hashBytes(u8(normals))) }, out: Uint32Array[] = [];
  let last = indices;
  for (const l of lods) {
    const data = await steps.run('lod', STEPS.lod, { ...input, share: l.share, error: near(l.error / Math.max(1e-9, scale)) }, async () => {
      const s = await simplifier(), size = s.getScale(points, 3), target = Math.max(LEAST, Math.floor((indices.length / 3) * l.share)) * 3;
      const off = size > 0 ? l.error / Math.max(1e-9, scale) / size : 0, [plain] = s.simplify(indices, points, 3, target, off);
      const joined = plain.length > target * 1.2 ? simplifyJoined(s, indices, points, normals, target, off) : plain, made = joined.length < plain.length * 0.9 ? joined : plain;
      return made.slice().buffer as ArrayBuffer;
    });
    const list = new Uint32Array(data);
    // Not worth a level of its own.
    last = list.length && list.length < last.length * 0.85 ? list : last;
    out.push(last);
  }
  return out.some((o) => o !== indices) ? out : null;
}

async function pictures(g: GlbData, doc: Obj, writer: Writer, steps: BuildSteps, options: BuildModelOptions, want: ModelSetup['build']['textures'], issues: string[]): Promise<void> {
  const images: Obj[] = doc.images ?? [];
  if (!images.length) return;
  const packer = want?.format ? options.textures : undefined;
  if (want?.size && !want.format) issues.push('Pictures keep their size: the settings name no format to write them in.');
  if (want?.format && !packer) issues.push(`Pictures are not written as ${want.format}: this program has no encoder for it.`);
  // What each picture is for.
  const color = new Set<number>(), normal = new Set<number>();
  const source = (t: Obj | undefined): number | undefined => {
    const x = t && g.doc.textures?.[t.index];
    return x && (x.extensions?.KHR_texture_basisu?.source ?? x.extensions?.EXT_texture_webp?.source ?? x.extensions?.EXT_texture_avif?.source ?? x.source);
  };
  const mark = (into: Set<number>, t: Obj | undefined): void => {
    const s = source(t);
    if (s !== undefined) into.add(s);
  };
  for (const m of g.doc.materials ?? []) {
    mark(color, m.pbrMetallicRoughness?.baseColorTexture);
    mark(color, m.emissiveTexture);
    mark(color, m.extensions?.KHR_materials_sheen?.sheenColorTexture);
    mark(color, m.extensions?.KHR_materials_specular?.specularColorTexture);
    mark(normal, m.normalTexture);
    mark(normal, m.extensions?.KHR_materials_clearcoat?.clearcoatNormalTexture);
  }
  for (let i = 0; i < images.length; i++) {
    const img = images[i];
    let data = viewBytes(g, img.bufferView).slice();
    const type = String(img.mimeType ?? '');
    if (packer && type !== `image/${want!.format}`) {
      const use = { type, format: want!.format!, ...(want!.size && { size: want!.size }), color: color.has(i), normal: normal.has(i) }, was = data;
      try {
        data = new Uint8Array(await steps.run('texture', STEPS.texture, { picture: await hashBytes(was), by: packer.id, ...use }, async () => (await packer.pack(was, use)).slice().buffer as ArrayBuffer));
        img.mimeType = `image/${want!.format}`;
        const extension = want!.format === 'ktx2' ? 'KHR_texture_basisu' : 'EXT_texture_webp';
        for (const t of doc.textures ?? []) {
          if ((t.extensions?.EXT_texture_webp?.source ?? t.extensions?.EXT_texture_avif?.source ?? t.source) !== i) continue;
          t.extensions = { [extension]: { source: i } };
          delete t.source;
          need(doc, extension);
        }
      } catch (e) {
        issues.push(`The picture “${img.name ?? i + 1}” stays as it is: ${(e as Error).message}`);
        data = was;
      }
    }
    img.bufferView = writer.add(data);
  }
}
