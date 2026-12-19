import { parseGlb, sourceManifest, type GlbSourceManifest, type ParsedGlb } from './glb';

export type Vec3Tuple = [number, number, number];
export type Vec4Tuple = [number, number, number, number];

export interface GlbBounds {
  min: Vec3Tuple;
  max: Vec3Tuple;
  size: Vec3Tuple;
  center: Vec3Tuple;
  radius: number;
  empty: boolean;
}

export interface GlbMaterialMetadata {
  index: number;
  name: string;
  alphaMode: 'OPAQUE' | 'MASK' | 'BLEND';
  doubleSided: boolean;
  baseColorFactor: Vec4Tuple;
  metallicFactor: number;
  roughnessFactor: number;
  emissiveFactor: Vec3Tuple;
  textureIndices: number[];
  unlit: boolean;
}

export interface GlbAnimationMetadata {
  index: number;
  name: string;
  duration: number;
  channels: number;
  samplers: number;
  targets: string[];
  interpolations: string[];
}

export interface GlbDependencyMetadata {
  buffers: number;
  bufferViews: number;
  images: number;
  textures: number;
  samplers: number;
  skins: number;
  cameras: number;
  extensionsUsed: string[];
  extensionsRequired: string[];
  externalUris: string[];
  imageMimeTypes: string[];
}

export interface GlbAssetMetadata {
  source: GlbSourceManifest;
  sceneIndex: number | null;
  sceneName: string | null;
  nodes: number;
  primitives: number;
  triangles: number;
  vertices: number;
  bounds: GlbBounds;
  materials: GlbMaterialMetadata[];
  animations: GlbAnimationMetadata[];
  dependencies: GlbDependencyMetadata;
  warnings: string[];
}

export interface AssetCatalogEntry {
  id: string;
  name: string;
  path?: string;
  provenance?: string;
  metadata: GlbAssetMetadata;
}

type Mat4 = readonly [
  number, number, number, number,
  number, number, number, number,
  number, number, number, number,
  number, number, number, number,
];

const IDENTITY_MAT4: Mat4 = [
  1, 0, 0, 0,
  0, 1, 0, 0,
  0, 0, 1, 0,
  0, 0, 0, 1,
];

const FLOAT_COMPONENT_TYPE = 5126;

function normalizeZero(n: number): number {
  return n === 0 ? 0 : n;
}

function asObject(value: unknown): Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

function asArray(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

function sortedUniqueStrings(values: Iterable<unknown>): string[] {
  const out = new Set<string>();
  for (const v of values) {
    if (typeof v === 'string' && v.length > 0) out.add(v);
  }
  return Array.from(out).sort();
}

function multiplyMat4(a: Mat4, b: Mat4): Mat4 {
  const out = new Array<number>(16);
  for (let col = 0; col < 4; col++) {
    const c = col * 4;
    const b0 = b[c];
    const b1 = b[c + 1];
    const b2 = b[c + 2];
    const b3 = b[c + 3];
    out[c] = a[0] * b0 + a[4] * b1 + a[8] * b2 + a[12] * b3;
    out[c + 1] = a[1] * b0 + a[5] * b1 + a[9] * b2 + a[13] * b3;
    out[c + 2] = a[2] * b0 + a[6] * b1 + a[10] * b2 + a[14] * b3;
    out[c + 3] = a[3] * b0 + a[7] * b1 + a[11] * b2 + a[15] * b3;
  }
  return out as unknown as Mat4;
}

function composeNodeMatrix(node: Record<string, unknown>): Mat4 {
  if (Array.isArray(node.matrix) && node.matrix.length === 16) {
    return node.matrix as unknown as Mat4;
  }
  const t = Array.isArray(node.translation) ? (node.translation as Vec3Tuple) : ([0, 0, 0] as Vec3Tuple);
  const r = Array.isArray(node.rotation) ? (node.rotation as Vec4Tuple) : ([0, 0, 0, 1] as Vec4Tuple);
  const s = Array.isArray(node.scale) ? (node.scale as Vec3Tuple) : ([1, 1, 1] as Vec3Tuple);

  const [x, y, z, w] = r;
  const x2 = x + x;
  const y2 = y + y;
  const z2 = z + z;
  const xx = x * x2;
  const xy = x * y2;
  const xz = x * z2;
  const yy = y * y2;
  const yz = y * z2;
  const zz = z * z2;
  const wx = w * x2;
  const wy = w * y2;
  const wz = w * z2;

  const [sx, sy, sz] = s;
  return [
    (1 - (yy + zz)) * sx, (xy + wz) * sx, (xz - wy) * sx, 0,
    (xy - wz) * sy, (1 - (xx + zz)) * sy, (yz + wx) * sy, 0,
    (xz + wy) * sz, (yz - wx) * sz, (1 - (xx + yy)) * sz, 0,
    t[0], t[1], t[2], 1,
  ];
}

function transformPoint(m: Mat4, x: number, y: number, z: number): Vec3Tuple {
  return [
    m[0] * x + m[4] * y + m[8] * z + m[12],
    m[1] * x + m[5] * y + m[9] * z + m[13],
    m[2] * x + m[6] * y + m[10] * z + m[14],
  ];
}

function readAccessorBoundsFromBin(
  parsed: ParsedGlb,
  bytes: ArrayBuffer,
  accessor: Record<string, unknown>,
  components: number,
): { min: number[]; max: number[] } | null {
  if (parsed.binByteOffset === null) return null;
  if (accessor.componentType !== FLOAT_COMPONENT_TYPE) return null;
  const count = typeof accessor.count === 'number' ? accessor.count : 0;
  if (count <= 0) return null;
  const bvIndex = accessor.bufferView;
  if (typeof bvIndex !== 'number') return null;

  const bufferViews = asArray(parsed.doc.bufferViews);
  const bv = asObject(bufferViews[bvIndex]);
  const bvOffset = typeof bv.byteOffset === 'number' ? bv.byteOffset : 0;
  const bvLength = typeof bv.byteLength === 'number' ? bv.byteLength : 0;
  const accOffset = typeof accessor.byteOffset === 'number' ? accessor.byteOffset : 0;
  const elementSize = components * 4;
  const stride = typeof bv.byteStride === 'number' && bv.byteStride > 0 ? bv.byteStride : elementSize;
  const needed = accOffset + (count - 1) * stride + elementSize;
  if (stride < elementSize || needed > bvLength) return null;

  const view = new DataView(bytes, parsed.binByteOffset + bvOffset, bvLength);
  const min = new Array<number>(components).fill(Infinity);
  const max = new Array<number>(components).fill(-Infinity);
  for (let i = 0; i < count; i++) {
    const base = accOffset + i * stride;
    for (let c = 0; c < components; c++) {
      const value = view.getFloat32(base + c * 4, true);
      if (!Number.isFinite(value)) return null;
      if (value < min[c]) min[c] = value;
      if (value > max[c]) max[c] = value;
    }
  }
  return { min, max };
}

function expandBoundsWithBox(
  worldMin: Vec3Tuple,
  worldMax: Vec3Tuple,
  matrix: Mat4,
  localMin: Vec3Tuple,
  localMax: Vec3Tuple,
): boolean {
  let updated = false;
  for (let ix = 0; ix < 2; ix++) {
    const x = ix === 0 ? localMin[0] : localMax[0];
    for (let iy = 0; iy < 2; iy++) {
      const y = iy === 0 ? localMin[1] : localMax[1];
      for (let iz = 0; iz < 2; iz++) {
        const z = iz === 0 ? localMin[2] : localMax[2];
        const [wx, wy, wz] = transformPoint(matrix, x, y, z);
        if (!Number.isFinite(wx) || !Number.isFinite(wy) || !Number.isFinite(wz)) continue;
        if (wx < worldMin[0]) worldMin[0] = wx;
        if (wy < worldMin[1]) worldMin[1] = wy;
        if (wz < worldMin[2]) worldMin[2] = wz;
        if (wx > worldMax[0]) worldMax[0] = wx;
        if (wy > worldMax[1]) worldMax[1] = wy;
        if (wz > worldMax[2]) worldMax[2] = wz;
        updated = true;
      }
    }
  }
  return updated;
}

function collectTextureIndices(material: Record<string, unknown>): number[] {
  const out = new Set<number>();
  const addRef = (ref: unknown) => {
    const obj = asObject(ref);
    if (typeof obj.index === 'number' && Number.isInteger(obj.index) && obj.index >= 0) {
      out.add(obj.index);
    }
  };
  const pbr = asObject(material.pbrMetallicRoughness);
  addRef(pbr.baseColorTexture);
  addRef(pbr.metallicRoughnessTexture);
  addRef(material.normalTexture);
  addRef(material.occlusionTexture);
  addRef(material.emissiveTexture);

  const extensions = asObject(material.extensions);
  for (const ext of Object.values(extensions)) {
    const extObj = asObject(ext);
    for (const val of Object.values(extObj)) addRef(val);
  }
  return Array.from(out).sort((a, b) => a - b);
}

function extractMaterials(doc: Record<string, unknown>): GlbMaterialMetadata[] {
  const materials = asArray(doc.materials);
  return materials.map((raw, index) => {
    const mat = asObject(raw);
    const pbr = asObject(mat.pbrMetallicRoughness);
    const rawAlpha = mat.alphaMode;
    const alphaMode: 'OPAQUE' | 'MASK' | 'BLEND' =
      rawAlpha === 'MASK' || rawAlpha === 'BLEND' ? rawAlpha : 'OPAQUE';
    const baseColor: Vec4Tuple =
      Array.isArray(pbr.baseColorFactor) && pbr.baseColorFactor.length === 4
        ? [
            normalizeZero(Number(pbr.baseColorFactor[0])),
            normalizeZero(Number(pbr.baseColorFactor[1])),
            normalizeZero(Number(pbr.baseColorFactor[2])),
            normalizeZero(Number(pbr.baseColorFactor[3])),
          ]
        : [1, 1, 1, 1];
    const emissive: Vec3Tuple =
      Array.isArray(mat.emissiveFactor) && mat.emissiveFactor.length === 3
        ? [
            normalizeZero(Number(mat.emissiveFactor[0])),
            normalizeZero(Number(mat.emissiveFactor[1])),
            normalizeZero(Number(mat.emissiveFactor[2])),
          ]
        : [0, 0, 0];
    const extensions = asObject(mat.extensions);
    return {
      index,
      name: typeof mat.name === 'string' && mat.name.trim() ? mat.name : `Material ${index}`,
      alphaMode,
      doubleSided: mat.doubleSided === true,
      baseColorFactor: baseColor,
      metallicFactor: normalizeZero(typeof pbr.metallicFactor === 'number' ? pbr.metallicFactor : 1),
      roughnessFactor: normalizeZero(typeof pbr.roughnessFactor === 'number' ? pbr.roughnessFactor : 1),
      emissiveFactor: emissive,
      textureIndices: collectTextureIndices(mat),
      unlit: 'KHR_materials_unlit' in extensions,
    };
  });
}

function extractAnimations(
  parsed: ParsedGlb,
  bytes: ArrayBuffer,
  warnings: Set<string>,
): GlbAnimationMetadata[] {
  const animations = asArray(parsed.doc.animations);
  const accessors = asArray(parsed.doc.accessors);
  return animations.map((raw, index) => {
    const anim = asObject(raw);
    const channels = asArray(anim.channels);
    const samplers = asArray(anim.samplers);
    let duration = 0;
    const targets = new Set<string>();
    const interpolations = new Set<string>();

    for (const rawChannel of channels) {
      const target = asObject(asObject(rawChannel).target);
      if (typeof target.path === 'string' && target.path.length > 0) targets.add(target.path);
    }

    for (let s = 0; s < samplers.length; s++) {
      const sampler = asObject(samplers[s]);
      interpolations.add(typeof sampler.interpolation === 'string' ? sampler.interpolation : 'LINEAR');
      if (typeof sampler.input !== 'number') continue;
      const inputAcc = asObject(accessors[sampler.input]);
      if (Array.isArray(inputAcc.max) && inputAcc.max.length >= 1 && Number.isFinite(inputAcc.max[0])) {
        if (inputAcc.max[0] > duration) duration = inputAcc.max[0];
      } else {
        const computed = readAccessorBoundsFromBin(parsed, bytes, inputAcc, 1);
        if (computed && Number.isFinite(computed.max[0]) && computed.max[0] > duration) {
          duration = computed.max[0];
        } else {
          warnings.add(`Animation ${index} sampler ${s} missing input max duration`);
        }
      }
    }

    return {
      index,
      name: typeof anim.name === 'string' && anim.name.trim() ? anim.name : `Clip ${index}`,
      duration: normalizeZero(Math.max(0, duration)),
      channels: channels.length,
      samplers: samplers.length,
      targets: Array.from(targets).sort(),
      interpolations: Array.from(interpolations).sort(),
    };
  });
}

function triangleCount(mode: unknown, count: number): number {
  const primMode = typeof mode === 'number' ? mode : 4;
  if (primMode === 4) return Math.floor(count / 3); // TRIANGLES
  if (primMode === 5 || primMode === 6) return Math.max(0, count - 2); // TRIANGLE_STRIP / TRIANGLE_FAN
  return 0;
}

/**
 * Extract deterministic scene world bounds, material, animation, dependency,
 * and warning metadata from a self-contained GLB 2.0 binary buffer.
 */
export function extractGlbMetadata(bytes: ArrayBuffer): GlbAssetMetadata {
  const parsed = parseGlb(bytes);
  const source = sourceManifest(bytes);
  const { doc } = parsed;
  const warnings = new Set<string>();

  const nodes = asArray(doc.nodes);
  const meshes = asArray(doc.meshes);
  const accessors = asArray(doc.accessors);
  const scenes = asArray(doc.scenes);
  const images = asArray(doc.images);

  for (let i = 0; i < images.length; i++) {
    const img = asObject(images[i]);
    if (img.bufferView !== undefined && (typeof img.mimeType !== 'string' || !img.mimeType.trim())) {
      warnings.add(`Image ${i} uses bufferView without mimeType`);
    }
  }

  const extensionsUsed = sortedUniqueStrings(asArray(doc.extensionsUsed));
  const extensionsRequired = sortedUniqueStrings(asArray(doc.extensionsRequired));
  if (extensionsRequired.length > 0) {
    warnings.add(`Requires glTF extensions: ${extensionsRequired.join(', ')}`);
  }

  let sceneIndex: number | null = null;
  let sceneName: string | null = null;
  let roots: number[] = [];

  if (scenes.length > 0) {
    sceneIndex = typeof doc.scene === 'number' ? doc.scene : 0;
    const activeScene = asObject(scenes[sceneIndex]);
    sceneName = typeof activeScene.name === 'string' && activeScene.name.trim() ? activeScene.name : null;
    roots = asArray(activeScene.nodes).filter((n): n is number => typeof n === 'number');
  } else if (nodes.length > 0) {
    warnings.add('GLB has nodes without a scenes array; computing bounds from root nodes');
    const children = new Set<number>();
    for (const raw of nodes) {
      for (const c of asArray(asObject(raw).children)) {
        if (typeof c === 'number') children.add(c);
      }
    }
    for (let i = 0; i < nodes.length; i++) {
      if (!children.has(i)) roots.push(i);
    }
  }

  const worldMin: Vec3Tuple = [Infinity, Infinity, Infinity];
  const worldMax: Vec3Tuple = [-Infinity, -Infinity, -Infinity];
  let hasBounds = false;
  let primitives = 0;
  let triangles = 0;
  let vertices = 0;

  const visit = (nodeIndex: number, parentWorld: Mat4) => {
    const node = asObject(nodes[nodeIndex]);
    const world = multiplyMat4(parentWorld, composeNodeMatrix(node));

    if (typeof node.mesh === 'number') {
      const mesh = asObject(meshes[node.mesh]);
      const prims = asArray(mesh.primitives);
      for (let p = 0; p < prims.length; p++) {
        const prim = asObject(prims[p]);
        primitives++;
        const attrs = asObject(prim.attributes);
        const posIdx = attrs.POSITION;
        if (typeof posIdx !== 'number') {
          warnings.add(`Mesh ${node.mesh} primitive ${p} has no POSITION attribute`);
          continue;
        }
        const posAcc = asObject(accessors[posIdx]);
        const posCount = typeof posAcc.count === 'number' ? posAcc.count : 0;
        vertices += posCount;

        if (typeof prim.indices === 'number') {
          const idxAcc = asObject(accessors[prim.indices]);
          const idxCount = typeof idxAcc.count === 'number' ? idxAcc.count : 0;
          triangles += triangleCount(prim.mode, idxCount);
        } else {
          triangles += triangleCount(prim.mode, posCount);
        }

        if (
          Array.isArray(posAcc.min) &&
          posAcc.min.length === 3 &&
          Array.isArray(posAcc.max) &&
          posAcc.max.length === 3
        ) {
          if (expandBoundsWithBox(worldMin, worldMax, world, posAcc.min as Vec3Tuple, posAcc.max as Vec3Tuple)) {
            hasBounds = true;
          }
        } else {
          const computed = readAccessorBoundsFromBin(parsed, bytes, posAcc, 3);
          if (computed) {
            warnings.add(`Mesh ${node.mesh} primitive ${p} POSITION accessor missing min/max bounds`);
            if (
              expandBoundsWithBox(
                worldMin,
                worldMax,
                world,
                computed.min as Vec3Tuple,
                computed.max as Vec3Tuple,
              )
            ) {
              hasBounds = true;
            }
          } else {
            warnings.add(`Mesh ${node.mesh} primitive ${p} POSITION bounds unavailable`);
          }
        }
      }
    }

    for (const child of asArray(node.children)) {
      if (typeof child === 'number') visit(child, world);
    }
  };

  for (const rootIdx of roots) visit(rootIdx, IDENTITY_MAT4);

  const bounds: GlbBounds = hasBounds
    ? (() => {
        const min: Vec3Tuple = [
          normalizeZero(worldMin[0]),
          normalizeZero(worldMin[1]),
          normalizeZero(worldMin[2]),
        ];
        const max: Vec3Tuple = [
          normalizeZero(worldMax[0]),
          normalizeZero(worldMax[1]),
          normalizeZero(worldMax[2]),
        ];
        const size: Vec3Tuple = [
          normalizeZero(max[0] - min[0]),
          normalizeZero(max[1] - min[1]),
          normalizeZero(max[2] - min[2]),
        ];
        const center: Vec3Tuple = [
          normalizeZero((min[0] + max[0]) * 0.5),
          normalizeZero((min[1] + max[1]) * 0.5),
          normalizeZero((min[2] + max[2]) * 0.5),
        ];
        const radius = normalizeZero(0.5 * Math.hypot(size[0], size[1], size[2]));
        return { min, max, size, center, radius, empty: false };
      })()
    : {
        min: [0, 0, 0],
        max: [0, 0, 0],
        size: [0, 0, 0],
        center: [0, 0, 0],
        radius: 0,
        empty: true,
      };

  if (bounds.empty) warnings.add('Model contains no measurable geometry bounds');

  const materials = extractMaterials(doc);
  const animations = extractAnimations(parsed, bytes, warnings);

  const dependencies: GlbDependencyMetadata = {
    buffers: asArray(doc.buffers).length,
    bufferViews: asArray(doc.bufferViews).length,
    images: images.length,
    textures: asArray(doc.textures).length,
    samplers: asArray(doc.samplers).length,
    skins: asArray(doc.skins).length,
    cameras: asArray(doc.cameras).length,
    extensionsUsed,
    extensionsRequired,
    externalUris: [],
    imageMimeTypes: sortedUniqueStrings(images.map((img) => asObject(img).mimeType)),
  };

  return {
    source,
    sceneIndex,
    sceneName,
    nodes: nodes.length,
    primitives,
    triangles,
    vertices,
    bounds,
    materials,
    animations,
    dependencies,
    warnings: Array.from(warnings).sort(),
  };
}

/** Build a deterministic catalog entry record for a validated self-contained GLB. */
export function createAssetCatalogEntry(
  id: string,
  name: string,
  bytes: ArrayBuffer,
  options?: { path?: string; provenance?: string },
): AssetCatalogEntry {
  if (typeof id !== 'string' || !id.trim()) throw Error('Invalid asset ID');
  if (typeof name !== 'string' || !name.trim()) throw Error('Invalid asset name');
  const entry: AssetCatalogEntry = {
    id,
    name,
    metadata: extractGlbMetadata(bytes),
  };
  if (options?.path !== undefined) entry.path = options.path;
  if (options?.provenance !== undefined) entry.provenance = options.provenance;
  return entry;
}
