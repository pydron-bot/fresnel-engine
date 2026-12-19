const GLB_MAGIC = 0x46546c67;
const GLB_VERSION = 2;
const CHUNK_JSON = 0x4e4f534a;
const CHUNK_BIN = 0x004e4942;

const ARRAY_KEYS = [
  'buffers',
  'bufferViews',
  'accessors',
  'images',
  'textures',
  'samplers',
  'meshes',
  'materials',
  'animations',
  'nodes',
  'scenes',
  'skins',
  'cameras',
] as const;

const COMPONENT_COUNTS: Record<string, number> = {
  SCALAR: 1,
  VEC2: 2,
  VEC3: 3,
  VEC4: 4,
  MAT2: 4,
  MAT3: 9,
  MAT4: 16,
};

export interface GlbInfo {
  bytes: number;
  meshes: number;
  materials: number;
  clips: number;
}

export interface GlbSourceManifest extends GlbInfo {
  revision: string;
}

export interface ParsedGlb {
  doc: Record<string, unknown>;
  info: GlbInfo;
  binByteOffset: number | null;
  binByteLength: number;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function isNonNegativeInt(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0;
}

function isIndexIn(value: unknown, length: number): value is number {
  return isNonNegativeInt(value) && value < length;
}

function isFiniteTuple(value: unknown, length: number): value is number[] {
  return Array.isArray(value) && value.length === length && value.every(Number.isFinite);
}

function validateNodeHierarchy(nodes: unknown[]) {
  const parents = new Map<number, number>();
  for (let i = 0; i < nodes.length; i++) {
    const node = nodes[i];
    if (!isPlainObject(node)) throw Error(`Invalid node at index ${i}`);
    if (node.matrix !== undefined && !isFiniteTuple(node.matrix, 16))
      throw Error(`Invalid matrix on node ${i}`);
    if (node.translation !== undefined && !isFiniteTuple(node.translation, 3))
      throw Error(`Invalid translation on node ${i}`);
    if (node.rotation !== undefined && !isFiniteTuple(node.rotation, 4))
      throw Error(`Invalid rotation on node ${i}`);
    if (node.scale !== undefined && !isFiniteTuple(node.scale, 3))
      throw Error(`Invalid scale on node ${i}`);
    if (node.children !== undefined) {
      if (!Array.isArray(node.children)) throw Error(`Invalid children on node ${i}`);
      const seenChildren = new Set<number>();
      for (const child of node.children) {
        if (!isIndexIn(child, nodes.length)) throw Error(`Invalid child index on node ${i}`);
        if (child === i) throw Error(`Self-referencing node ${i}`);
        if (seenChildren.has(child)) throw Error(`Duplicate child ${child} on node ${i}`);
        if (parents.has(child)) throw Error(`Node ${child} has multiple parents`);
        seenChildren.add(child);
        parents.set(child, i);
      }
    }
  }

  const visited = new Set<number>();
  for (let i = 0; i < nodes.length; i++) {
    const path = new Set<number>();
    let current: number | undefined = i;
    while (current !== undefined && !visited.has(current)) {
      if (path.has(current)) throw Error(`Cycle detected in GLB node hierarchy at node ${current}`);
      path.add(current);
      current = parents.get(current);
    }
    for (const id of path) visited.add(id);
  }
}

/** Parse and validate a self-contained GLB 2.0 binary container and its JSON references. */
export function parseGlb(bytes: ArrayBuffer): ParsedGlb {
  if (!(bytes instanceof ArrayBuffer)) throw Error('Expected GLB ArrayBuffer');
  const v = new DataView(bytes);
  if (
    bytes.byteLength < 20 ||
    v.getUint32(0, true) !== GLB_MAGIC ||
    v.getUint32(4, true) !== GLB_VERSION ||
    v.getUint32(8, true) !== bytes.byteLength ||
    v.getUint32(16, true) !== CHUNK_JSON
  )
    throw Error('Invalid GLB header');

  const jsonLength = v.getUint32(12, true);
  if (jsonLength === 0 || jsonLength % 4 !== 0 || jsonLength + 20 > bytes.byteLength)
    throw Error('Invalid JSON chunk');

  let binByteOffset: number | null = null;
  let binByteLength = 0;
  let offset = 20 + jsonLength;
  let chunkIndex = 1;
  while (offset < bytes.byteLength) {
    if (offset + 8 > bytes.byteLength) throw Error('Truncated GLB chunk header');
    const chunkLength = v.getUint32(offset, true);
    const chunkType = v.getUint32(offset + 4, true);
    if (chunkLength % 4 !== 0 || offset + 8 + chunkLength > bytes.byteLength)
      throw Error('Invalid GLB chunk length');
    if (chunkType === CHUNK_BIN) {
      if (binByteOffset !== null) throw Error('Duplicate BIN chunk');
      if (chunkIndex !== 1) throw Error('BIN chunk must follow JSON chunk');
      binByteOffset = offset + 8;
      binByteLength = chunkLength;
    } else if (chunkType === CHUNK_JSON) {
      throw Error('Duplicate JSON chunk');
    }
    offset += 8 + chunkLength;
    chunkIndex++;
  }

  let parsed: unknown;
  try {
    const text = new TextDecoder('utf-8', { fatal: true }).decode(new Uint8Array(bytes, 20, jsonLength));
    parsed = JSON.parse(text);
  } catch {
    throw Error('Invalid GLB JSON payload');
  }
  if (!isPlainObject(parsed)) throw Error('Invalid glTF root object');
  if (!isPlainObject(parsed.asset) || parsed.asset.version !== '2.0') throw Error('Unsupported glTF');

  for (const key of ARRAY_KEYS) {
    if (parsed[key] !== undefined && !Array.isArray(parsed[key])) throw Error('Invalid ' + key);
  }

  const buffers = (parsed.buffers as unknown[] | undefined) ?? [];
  const bufferViews = (parsed.bufferViews as unknown[] | undefined) ?? [];
  const accessors = (parsed.accessors as unknown[] | undefined) ?? [];
  const images = (parsed.images as unknown[] | undefined) ?? [];
  const textures = (parsed.textures as unknown[] | undefined) ?? [];
  const samplers = (parsed.samplers as unknown[] | undefined) ?? [];
  const meshes = (parsed.meshes as unknown[] | undefined) ?? [];
  const materials = (parsed.materials as unknown[] | undefined) ?? [];
  const animations = (parsed.animations as unknown[] | undefined) ?? [];
  const nodes = (parsed.nodes as unknown[] | undefined) ?? [];
  const scenes = (parsed.scenes as unknown[] | undefined) ?? [];
  const skins = (parsed.skins as unknown[] | undefined) ?? [];
  const cameras = (parsed.cameras as unknown[] | undefined) ?? [];

  if (buffers.length > 1) throw Error('Embedded binary assets only');
  for (let i = 0; i < buffers.length; i++) {
    const buf = buffers[i];
    if (!isPlainObject(buf)) throw Error(`Invalid buffer at index ${i}`);
    if (buf.uri !== undefined) throw Error('Embedded binary assets only');
    if (!isNonNegativeInt(buf.byteLength)) throw Error(`Invalid buffer byteLength at index ${i}`);
    if (buf.byteLength > 0 && binByteOffset === null) throw Error('Missing BIN chunk');
    if (buf.byteLength > binByteLength) throw Error(`Buffer ${i} exceeds BIN chunk length`);
  }

  for (let i = 0; i < images.length; i++) {
    const img = images[i];
    if (!isPlainObject(img)) throw Error(`Invalid image at index ${i}`);
    if (img.uri !== undefined) throw Error('Embedded binary assets only');
    if (img.bufferView !== undefined && !isIndexIn(img.bufferView, bufferViews.length))
      throw Error(`Invalid bufferView index on image ${i}`);
    if (img.mimeType !== undefined && (typeof img.mimeType !== 'string' || !img.mimeType.trim()))
      throw Error(`Invalid mimeType on image ${i}`);
  }

  for (let i = 0; i < bufferViews.length; i++) {
    const bv = bufferViews[i];
    if (!isPlainObject(bv)) throw Error(`Invalid bufferView at index ${i}`);
    if (!isIndexIn(bv.buffer, buffers.length)) throw Error(`Invalid buffer index on bufferView ${i}`);
    if (!isNonNegativeInt(bv.byteLength)) throw Error(`Invalid byteLength on bufferView ${i}`);
    const byteOffset = bv.byteOffset ?? 0;
    if (!isNonNegativeInt(byteOffset)) throw Error(`Invalid byteOffset on bufferView ${i}`);
    const bufferLen = (buffers[bv.buffer] as Record<string, unknown>).byteLength as number;
    if (byteOffset + bv.byteLength > bufferLen) throw Error(`bufferView ${i} exceeds buffer bounds`);
  }

  for (let i = 0; i < accessors.length; i++) {
    const acc = accessors[i];
    if (!isPlainObject(acc)) throw Error(`Invalid accessor at index ${i}`);
    if (acc.bufferView !== undefined && !isIndexIn(acc.bufferView, bufferViews.length))
      throw Error(`Invalid bufferView index on accessor ${i}`);
    if (acc.count !== undefined && !isNonNegativeInt(acc.count))
      throw Error(`Invalid count on accessor ${i}`);
    if (acc.byteOffset !== undefined && !isNonNegativeInt(acc.byteOffset))
      throw Error(`Invalid byteOffset on accessor ${i}`);
    const expectedComponents = typeof acc.type === 'string' ? COMPONENT_COUNTS[acc.type] : undefined;
    for (const boundKey of ['min', 'max'] as const) {
      const bound = acc[boundKey];
      if (bound !== undefined) {
        if (!Array.isArray(bound) || !bound.every(Number.isFinite))
          throw Error(`Invalid ${boundKey} on accessor ${i}`);
        if (expectedComponents !== undefined && bound.length !== expectedComponents)
          throw Error(`Invalid ${boundKey} length on accessor ${i}`);
      }
    }
  }

  for (let i = 0; i < textures.length; i++) {
    const tex = textures[i];
    if (!isPlainObject(tex)) throw Error(`Invalid texture at index ${i}`);
    if (tex.source !== undefined && !isIndexIn(tex.source, images.length))
      throw Error(`Invalid source index on texture ${i}`);
    if (tex.sampler !== undefined && !isIndexIn(tex.sampler, samplers.length))
      throw Error(`Invalid sampler index on texture ${i}`);
  }

  for (let i = 0; i < materials.length; i++) {
    if (!isPlainObject(materials[i])) throw Error(`Invalid material at index ${i}`);
  }

  for (let i = 0; i < meshes.length; i++) {
    const mesh = meshes[i];
    if (!isPlainObject(mesh)) throw Error(`Invalid mesh at index ${i}`);
    if (mesh.primitives !== undefined) {
      if (!Array.isArray(mesh.primitives)) throw Error(`Invalid primitives on mesh ${i}`);
      for (let p = 0; p < mesh.primitives.length; p++) {
        const prim = mesh.primitives[p];
        if (!isPlainObject(prim)) throw Error(`Invalid primitive ${p} on mesh ${i}`);
        if (prim.material !== undefined && !isIndexIn(prim.material, materials.length))
          throw Error(`Invalid material index on mesh ${i} primitive ${p}`);
        if (prim.indices !== undefined && !isIndexIn(prim.indices, accessors.length))
          throw Error(`Invalid indices accessor on mesh ${i} primitive ${p}`);
        if (prim.attributes !== undefined) {
          if (!isPlainObject(prim.attributes))
            throw Error(`Invalid attributes on mesh ${i} primitive ${p}`);
          for (const [attr, accIdx] of Object.entries(prim.attributes)) {
            if (!isIndexIn(accIdx, accessors.length))
              throw Error(`Invalid attribute ${attr} accessor on mesh ${i} primitive ${p}`);
          }
        }
      }
    }
  }

  for (let i = 0; i < animations.length; i++) {
    const anim = animations[i];
    if (!isPlainObject(anim)) throw Error(`Invalid animation at index ${i}`);
    const animSamplers = anim.samplers;
    if (animSamplers !== undefined) {
      if (!Array.isArray(animSamplers)) throw Error(`Invalid samplers on animation ${i}`);
      for (let s = 0; s < animSamplers.length; s++) {
        const sampler = animSamplers[s];
        if (!isPlainObject(sampler)) throw Error(`Invalid sampler ${s} on animation ${i}`);
        if (sampler.input !== undefined && !isIndexIn(sampler.input, accessors.length))
          throw Error(`Invalid input accessor on animation ${i} sampler ${s}`);
        if (sampler.output !== undefined && !isIndexIn(sampler.output, accessors.length))
          throw Error(`Invalid output accessor on animation ${i} sampler ${s}`);
      }
    }
    if (anim.channels !== undefined) {
      if (!Array.isArray(anim.channels)) throw Error(`Invalid channels on animation ${i}`);
      const samplerCount = Array.isArray(animSamplers) ? animSamplers.length : 0;
      for (let c = 0; c < anim.channels.length; c++) {
        const channel = anim.channels[c];
        if (!isPlainObject(channel)) throw Error(`Invalid channel ${c} on animation ${i}`);
        if (channel.sampler !== undefined && !isIndexIn(channel.sampler, samplerCount))
          throw Error(`Invalid sampler index on animation ${i} channel ${c}`);
      }
    }
  }

  validateNodeHierarchy(nodes);
  for (let i = 0; i < nodes.length; i++) {
    const node = nodes[i] as Record<string, unknown>;
    if (node.mesh !== undefined && !isIndexIn(node.mesh, meshes.length))
      throw Error(`Invalid mesh index on node ${i}`);
    if (node.skin !== undefined && !isIndexIn(node.skin, skins.length))
      throw Error(`Invalid skin index on node ${i}`);
    if (node.camera !== undefined && !isIndexIn(node.camera, cameras.length))
      throw Error(`Invalid camera index on node ${i}`);
  }

  if (parsed.scene !== undefined && !isIndexIn(parsed.scene, scenes.length))
    throw Error('Invalid default scene index');
  for (let i = 0; i < scenes.length; i++) {
    const scene = scenes[i];
    if (!isPlainObject(scene)) throw Error(`Invalid scene at index ${i}`);
    if (scene.nodes !== undefined) {
      if (!Array.isArray(scene.nodes)) throw Error(`Invalid nodes on scene ${i}`);
      for (const rootIdx of scene.nodes) {
        if (!isIndexIn(rootIdx, nodes.length)) throw Error(`Invalid root node index on scene ${i}`);
      }
    }
  }

  const info: GlbInfo = {
    bytes: bytes.byteLength,
    meshes: meshes.length,
    materials: materials.length,
    clips: animations.length,
  };
  return { doc: parsed, info, binByteOffset, binByteLength };
}

/** Inspect GLB 2 metadata before handing bytes to the engine loader. */
export function inspectGlb(bytes: ArrayBuffer): GlbInfo {
  return parseGlb(bytes).info;
}

/** Non-cryptographic change marker for local source revisions. */
export function sourceManifest(data: ArrayBuffer): GlbSourceManifest {
  const info = inspectGlb(data);
  let hash = 2166136261;
  for (const byte of new Uint8Array(data)) hash = Math.imul(hash ^ byte, 16777619);
  return { ...info, revision: (hash >>> 0).toString(16).padStart(8, '0') };
}
