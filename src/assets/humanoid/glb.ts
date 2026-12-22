/**
 * Humanoid GLB writer (`src/assets/humanoid/glb.ts`): packs a body (rig, parts per bone with baked shade and joint blends, clips, colour slots)
 * into a binary glTF 2.0 file with no browser APIs (runs in Node: `scripts/build-people.ts`).
 *
 * Layout, as `CharacterBatch` / `CharacterActor` read it: the scene's first node is the armature object (extras:
 * `walkSpeed`, `runSpeed`, `humanoid`), its child the `root` bone; each part is a mesh node parented to its bone,
 * one primitive, material `<body>_<slot>`, extras `variant` (crowd variety tag) and `lod` (0 near, 1 far). The hands
 * carry `gripR` / `gripL` attachment nodes. Clips are LINEAR quaternion tracks for every bone plus the root's
 * translation.
 */
import * as THREE from 'three';
import { HUMANOID_BLEND, type HumanoidPart, type HumanoidSlot } from './body';
import { HUMANOID_BONES, HUMANOID_GRIP_L, HUMANOID_GRIP_R, HUMANOID_PARENT, type HumanoidBone, type HumanoidDims } from './rig';

export interface HumanoidGlbInput {
  /** Body name (material and mesh prefix). */
  readonly name: string;
  /** Name of the armature node (the scene's first node). */
  readonly rigName: string;
  readonly dims: HumanoidDims;
  readonly parts: readonly HumanoidPart[];
  readonly clips: readonly THREE.AnimationClip[];
  /** Default colour per slot, sRGB 0–255. */
  readonly palette: Partial<Record<HumanoidSlot, readonly [number, number, number]>>;
  readonly roughness?: Partial<Record<HumanoidSlot, number>>;
  /** Extras on the armature node. */
  readonly extras?: Record<string, unknown>;
}

const SLOT_ORDER: readonly HumanoidSlot[] = ['skin', 'hair', 'shirt', 'pants', 'shoes', 'badge', 'accent', 'lens'];

function srgbToLinear(c: number): number {
  const v = c / 255;
  const lin = v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  // Rounded to 1e-9 (far below an 8-bit step): `**` differs by an ULP between V8 versions, and the printed factor
  // would then change the GLB's bytes on another machine (the reproducible-assets test).
  return Math.round(lin * 1e9) / 1e9;
}

/** Encode a humanoid body as a GLB (binary glTF). */
export function encodeHumanoidGlb(input: HumanoidGlbInput): Uint8Array {
  const chunks: Uint8Array[] = [];
  let byteLength = 0;
  const bufferViews: Record<string, unknown>[] = [];
  const accessors: Record<string, unknown>[] = [];

  const addView = (bytes: Uint8Array, target?: number): number => {
    const pad = (4 - (byteLength % 4)) % 4;
    if (pad) {
      chunks.push(new Uint8Array(pad));
      byteLength += pad;
    }
    chunks.push(bytes);
    const view: Record<string, unknown> = { buffer: 0, byteOffset: byteLength, byteLength: bytes.byteLength };
    if (target) view.target = target;
    byteLength += bytes.byteLength;
    return bufferViews.push(view) - 1;
  };
  const floatAccessor = (data: Float32Array, type: 'SCALAR' | 'VEC2' | 'VEC3' | 'VEC4', minMax: boolean, target?: number): number => {
    const comps = type === 'SCALAR' ? 1 : type === 'VEC2' ? 2 : type === 'VEC3' ? 3 : 4;
    const acc: Record<string, unknown> = {
      bufferView: addView(new Uint8Array(data.buffer, data.byteOffset, data.byteLength), target),
      componentType: 5126,
      count: data.length / comps,
      type,
    };
    if (minMax) {
      const min = new Array(comps).fill(Infinity);
      const max = new Array(comps).fill(-Infinity);
      for (let i = 0; i < data.length; i++) {
        const c = i % comps;
        if (data[i] < min[c]) min[c] = data[i];
        if (data[i] > max[c]) max[c] = data[i];
      }
      acc.min = min;
      acc.max = max;
    }
    return accessors.push(acc) - 1;
  };
  /** Baked shade as `COLOR_0`: RGBA bytes. */
  const shadeAccessor = (color: THREE.BufferAttribute | THREE.InterleavedBufferAttribute): number => {
    const bytes = new Uint8Array(color.count * 4).fill(255);
    for (let i = 0; i < color.count; i++) for (let c = 0; c < 3; c++) bytes[i * 4 + c] = Math.round(Math.min(1, color.getComponent(i, c)) * 255);
    return accessors.push({ bufferView: addView(bytes, 34962), componentType: 5121, normalized: true, count: color.count, type: 'VEC4' }) - 1;
  };
  const indexAccessor = (data: ArrayLike<number>, vertexCount: number): number => {
    const big = vertexCount > 65535;
    const arr = big ? Uint32Array.from(data) : Uint16Array.from(data);
    const acc = {
      bufferView: addView(new Uint8Array(arr.buffer, arr.byteOffset, arr.byteLength), 34963),
      componentType: big ? 5125 : 5123,
      count: arr.length,
      type: 'SCALAR',
    };
    return accessors.push(acc) - 1;
  };

  // Materials: one per slot used.
  const usedSlots = SLOT_ORDER.filter((s) => input.parts.some((p) => p.slot === s));
  const materials = usedSlots.map((slot) => {
    const rgb = input.palette[slot] ?? [128, 128, 128];
    return {
      name: `${input.name}_${slot}`,
      pbrMetallicRoughness: {
        baseColorFactor: [srgbToLinear(rgb[0]), srgbToLinear(rgb[1]), srgbToLinear(rgb[2]), 1],
        metallicFactor: 0,
        roughnessFactor: input.roughness?.[slot] ?? 0.8,
      },
    };
  });

  // Nodes: armature, bones (in HUMANOID_BONES order), grips, then part meshes.
  const nodes: Record<string, unknown>[] = [];
  const children = new Map<number, number[]>();
  const addNode = (node: Record<string, unknown>, parent: number | null): number => {
    const i = nodes.push(node) - 1;
    if (parent !== null) {
      if (!children.has(parent)) children.set(parent, []);
      children.get(parent)!.push(i);
    }
    return i;
  };
  const armature = addNode({ name: input.rigName, extras: { name: input.rigName, ...(input.extras ?? {}) } }, null);
  const boneNode = {} as Record<HumanoidBone, number>;
  for (const b of HUMANOID_BONES) {
    const parent = HUMANOID_PARENT[b];
    const o = input.dims.offsets[b];
    boneNode[b] = addNode({ name: b, translation: [o.x, o.y, o.z] }, parent ? boneNode[parent] : armature);
  }
  const g = input.dims.grip;
  const gq = g.quaternion;
  addNode({ name: HUMANOID_GRIP_R, translation: g.position.toArray(), rotation: [gq.x, gq.y, gq.z, gq.w] }, boneNode.handR);
  addNode({ name: HUMANOID_GRIP_L, translation: [-g.position.x, g.position.y, g.position.z], rotation: [gq.x, gq.y, gq.z, gq.w] }, boneNode.handL);

  const meshes: Record<string, unknown>[] = [];
  for (const part of input.parts) {
    const geo = part.geometry;
    const pos = geo.getAttribute('position');
    const nor = geo.getAttribute('normal');
    const index = geo.index ? Array.from(geo.index.array) : Array.from({ length: pos.count }, (_, i) => i);
    const color = geo.getAttribute('color');
    const blend = geo.getAttribute(HUMANOID_BLEND);
    const prim = {
      attributes: {
        POSITION: floatAccessor(Float32Array.from(pos.array as ArrayLike<number>), 'VEC3', true, 34962),
        NORMAL: floatAccessor(Float32Array.from(nor.array as ArrayLike<number>), 'VEC3', false, 34962),
        ...(color ? { COLOR_0: shadeAccessor(color) } : {}),
        ...(blend ? { [HUMANOID_BLEND.toUpperCase()]: floatAccessor(Float32Array.from(blend.array as ArrayLike<number>), 'VEC2', false, 34962) } : {}),
      },
      indices: indexAccessor(index, pos.count),
      material: usedSlots.indexOf(part.slot),
    };
    const mesh = meshes.push({ name: part.name, primitives: [prim] }) - 1;
    const extras: Record<string, number> = { lod: part.lod };
    if (part.variant !== undefined) extras.variant = part.variant;
    addNode({ name: part.name, mesh, extras }, boneNode[part.bone]);
  }
  for (const [parent, kids] of children) nodes[parent].children = kids;

  // Animations.
  const animations = input.clips.map((clip) => {
    const samplers: Record<string, unknown>[] = [];
    const channels: Record<string, unknown>[] = [];
    const inputs = new Map<string, number>();
    for (const track of clip.tracks) {
      const dot = track.name.lastIndexOf('.');
      const nodeName = track.name.slice(0, dot) as HumanoidBone;
      const prop = track.name.slice(dot + 1);
      const node = boneNode[nodeName];
      if (node === undefined) continue;
      const tKey = Array.from(track.times).join(',');
      let inputAcc = inputs.get(tKey);
      if (inputAcc === undefined) {
        inputAcc = floatAccessor(Float32Array.from(track.times), 'SCALAR', true);
        inputs.set(tKey, inputAcc);
      }
      const isRot = prop === 'quaternion';
      const output = floatAccessor(Float32Array.from(track.values), isRot ? 'VEC4' : 'VEC3', false);
      const sampler = samplers.push({ input: inputAcc, output, interpolation: 'LINEAR' }) - 1;
      channels.push({ sampler, target: { node, path: isRot ? 'rotation' : prop === 'position' ? 'translation' : 'scale' } });
    }
    return { name: clip.name, samplers, channels };
  });

  const json = {
    asset: { version: '2.0', generator: 'Fresnel Engine humanoid GLB writer' },
    scene: 0,
    scenes: [{ name: 'Scene', nodes: [armature] }],
    nodes,
    meshes,
    materials,
    accessors,
    bufferViews,
    buffers: [{ byteLength: 0 }],
    animations,
  };
  const tail = (4 - (byteLength % 4)) % 4;
  if (tail) {
    chunks.push(new Uint8Array(tail));
    byteLength += tail;
  }
  json.buffers[0].byteLength = byteLength;
  let jsonBytes = new TextEncoder().encode(JSON.stringify(json));
  const jsonPad = (4 - (jsonBytes.byteLength % 4)) % 4;
  if (jsonPad) {
    const padded = new Uint8Array(jsonBytes.byteLength + jsonPad).fill(0x20);
    padded.set(jsonBytes);
    jsonBytes = padded;
  }
  const total = 12 + 8 + jsonBytes.byteLength + 8 + byteLength;
  const out = new Uint8Array(total);
  const dv = new DataView(out.buffer);
  dv.setUint32(0, 0x46546c67, true); // 'glTF'
  dv.setUint32(4, 2, true);
  dv.setUint32(8, total, true);
  dv.setUint32(12, jsonBytes.byteLength, true);
  dv.setUint32(16, 0x4e4f534a, true); // 'JSON'
  out.set(jsonBytes, 20);
  let o = 20 + jsonBytes.byteLength;
  dv.setUint32(o, byteLength, true);
  dv.setUint32(o + 4, 0x004e4942, true); // 'BIN\0'
  o += 8;
  for (const c of chunks) {
    out.set(c, o);
    o += c.byteLength;
  }
  return out;
}
