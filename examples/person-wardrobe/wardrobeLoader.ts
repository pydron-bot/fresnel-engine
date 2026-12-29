/**
 * Loads baked outfit binary assets (`assets/manifest.json`, `assets/<id>.bin`,
 * `assets/<id>-detail.png`) and binds them cleanly onto the exact humanoid skeleton
 * of `examples/studio-person/` (zero cloth solver on device!).
 */
import * as T from 'three/webgpu';
import { createWardrobeClothMaterial, type WardrobeClothUniforms } from './fabricShader';

export type OutfitId = 'denim-jacket' | 'knit-cardigan' | 'wool-coat';

interface SliceRef {
  offset: number;
  length: number;
  byteLength: number;
}
interface ClothDesc {
  vertCount: number;
  triCount: number;
  pos: SliceRef;
  nrm: SliceRef;
  col: SliceRef;
  altCol: SliceRef;
  uvCm: SliceRef;
  meta: SliceRef;
  edge: SliceRef;
  swing: SliceRef;
  skinIdx: SliceRef;
  skinWt: SliceRef;
  idx: SliceRef;
}
interface StaticDesc {
  vertCount: number;
  triCount: number;
  pos: SliceRef;
  nrm: SliceRef;
  uv: SliceRef;
  col: SliceRef;
  skinIdx: SliceRef;
  skinWt: SliceRef;
  idx: SliceRef;
}
interface OutfitManifestEntry {
  id: OutfitId;
  label: string;
  hasBareLegs: boolean;
  detailWidth: number;
  detailHeight: number;
  detailFile: string;
  binFile: string;
  high: { cloth: ClothDesc; hardware: StaticDesc; skin: StaticDesc; shoes: StaticDesc };
  phone: { cloth: ClothDesc; hardware: StaticDesc; skin: StaticDesc; shoes: StaticDesc };
  lod15: StaticDesc;
  lod40: StaticDesc;
}
export interface WardrobeManifest {
  outfits: Record<OutfitId, OutfitManifestEntry>;
}

export interface LoadedOutfitTier {
  readonly group: T.Group;
  readonly clothUniforms: WardrobeClothUniforms;
  readonly clothTriCount: number;
  readonly totalBodyTris: number;
  readonly dispose: () => void;
}

export interface LoadedOutfitData {
  readonly entry: OutfitManifestEntry;
  readonly buffer: ArrayBuffer;
  readonly detailTex: T.Texture;
}

const f32 = (buf: ArrayBuffer, s: SliceRef) => new Float32Array(buf, s.offset, s.length);
const u16 = (buf: ArrayBuffer, s: SliceRef) => new Uint16Array(buf, s.offset, s.length);
const u32 = (buf: ArrayBuffer, s: SliceRef) => new Uint32Array(buf, s.offset, s.length);

function buildClothGeometry(buf: ArrayBuffer, d: ClothDesc): T.BufferGeometry {
  const g = new T.BufferGeometry();
  const n = d.vertCount;
  const col = f32(buf, d.col);
  const alt = f32(buf, d.altCol);
  const uvCm = f32(buf, d.uvCm);
  const meta = f32(buf, d.meta);
  const edge = f32(buf, d.edge);
  const swing = f32(buf, d.swing);

  // Interleave all 6 cloth attributes into ONE vertex buffer so total WebGPU vertex buffers = 5 (<= 8 limit!).
  const stride = 20; // 5 x vec4
  const packed = new Float32Array(n * stride);
  for (let i = 0; i < n; i++) {
    const o = i * stride;
    // aCloth0: col.rgb, patType
    packed[o] = col[i * 3];
    packed[o + 1] = col[i * 3 + 1];
    packed[o + 2] = col[i * 3 + 2];
    packed[o + 3] = meta[i * 4 + 2];
    // aCloth1: altCol.rgb, ao
    packed[o + 4] = alt[i * 3];
    packed[o + 5] = alt[i * 3 + 1];
    packed[o + 6] = alt[i * 3 + 2];
    packed[o + 7] = meta[i * 4 + 3];
    // aCloth2: uCm, vCm, detailU, detailV
    packed[o + 8] = uvCm[i * 4];
    packed[o + 9] = uvCm[i * 4 + 1];
    packed[o + 10] = uvCm[i * 4 + 2];
    packed[o + 11] = uvCm[i * 4 + 3];
    // aCloth3: seamCm, hemCm, waistCm, squeeze
    packed[o + 12] = edge[i * 4];
    packed[o + 13] = edge[i * 4 + 1];
    packed[o + 14] = edge[i * 4 + 2];
    packed[o + 15] = edge[i * 4 + 3];
    // aCloth4: fabricId, partTag, swing, 0
    packed[o + 16] = meta[i * 4];
    packed[o + 17] = meta[i * 4 + 1];
    packed[o + 18] = swing[i];
    packed[o + 19] = 0;
  }
  const ib = new T.InterleavedBuffer(packed, stride);
  g.setAttribute('position', new T.BufferAttribute(f32(buf, d.pos).slice(), 3));
  g.setAttribute('normal', new T.BufferAttribute(f32(buf, d.nrm).slice(), 3));
  g.setAttribute('aCloth0', new T.InterleavedBufferAttribute(ib, 4, 0));
  g.setAttribute('aCloth1', new T.InterleavedBufferAttribute(ib, 4, 4));
  g.setAttribute('aCloth2', new T.InterleavedBufferAttribute(ib, 4, 8));
  g.setAttribute('aCloth3', new T.InterleavedBufferAttribute(ib, 4, 12));
  g.setAttribute('aCloth4', new T.InterleavedBufferAttribute(ib, 4, 16));
  g.setAttribute('skinIndex', new T.Uint16BufferAttribute(u16(buf, d.skinIdx).slice(), 4));
  g.setAttribute('skinWeight', new T.Float32BufferAttribute(f32(buf, d.skinWt).slice(), 4));
  g.setIndex(new T.BufferAttribute(u32(buf, d.idx).slice(), 1));
  return g;
}

function buildMergedStaticGeometry(buf: ArrayBuffer, list: readonly StaticDesc[]): T.BufferGeometry {
  let vc = 0;
  let ic = 0;
  for (const d of list) {
    vc += d.vertCount;
    ic += d.idx.length;
  }
  const pos = new Float32Array(vc * 3);
  const nrm = new Float32Array(vc * 3);
  const uv = new Float32Array(vc * 2);
  const col = new Float32Array(vc * 3);
  const skinIdx = new Uint16Array(vc * 4);
  const skinWt = new Float32Array(vc * 4);
  const idx = new Uint32Array(ic);
  let vo = 0;
  let io = 0;
  for (const d of list) {
    pos.set(f32(buf, d.pos), vo * 3);
    nrm.set(f32(buf, d.nrm), vo * 3);
    uv.set(f32(buf, d.uv), vo * 2);
    col.set(f32(buf, d.col), vo * 3);
    skinIdx.set(u16(buf, d.skinIdx), vo * 4);
    skinWt.set(f32(buf, d.skinWt), vo * 4);
    const di = u32(buf, d.idx);
    for (let k = 0; k < di.length; k++) idx[io + k] = di[k] + vo;
    vo += d.vertCount;
    io += di.length;
  }
  const g = new T.BufferGeometry();
  g.setAttribute('position', new T.BufferAttribute(pos, 3));
  g.setAttribute('normal', new T.BufferAttribute(nrm, 3));
  g.setAttribute('uv', new T.BufferAttribute(uv, 2));
  g.setAttribute('color', new T.BufferAttribute(col, 3));
  g.setAttribute('skinIndex', new T.Uint16BufferAttribute(skinIdx, 4));
  g.setAttribute('skinWeight', new T.Float32BufferAttribute(skinWt, 4));
  g.setIndex(new T.BufferAttribute(idx, 1));
  return g;
}

function buildStaticGeometry(buf: ArrayBuffer, d: StaticDesc): T.BufferGeometry {
  return buildMergedStaticGeometry(buf, [d]);
}

// Shared materials so all outfits reuse the same compiled WebGPU/WebGL 2 pipelines (zero mid-session stalls!).
let sharedHardwareMat: T.MeshStandardMaterial | null = null;
let sharedSkinMat: T.MeshStandardMaterial | null = null;
let sharedLodMat: T.MeshStandardMaterial | null = null;

function getSharedMaterials() {
  sharedHardwareMat ??= new T.MeshStandardMaterial({
    vertexColors: true,
    metalness: 0.65,
    roughness: 0.34,
    side: T.DoubleSide,
  });
  sharedSkinMat ??= new T.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.60,
    metalness: 0.0,
    side: T.DoubleSide,
  });
  sharedLodMat ??= new T.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.85,
    metalness: 0.0,
    side: T.DoubleSide,
  });
  return {
    hardware: sharedHardwareMat,
    skin: sharedSkinMat,
    lod: sharedLodMat,
  };
}

export async function loadWardrobeData(): Promise<Record<OutfitId, LoadedOutfitData>> {
  const manifestUrl = new URL('./assets/manifest.json', import.meta.url).href;
  const manifest: WardrobeManifest = await (await fetch(manifestUrl)).json();
  const loader = new T.TextureLoader();
  const ids = Object.keys(manifest.outfits) as OutfitId[];
  const out = {} as Record<OutfitId, LoadedOutfitData>;
  await Promise.all(
    ids.map(async (id) => {
      const entry = manifest.outfits[id];
      const binUrl = new URL(`./assets/${entry.binFile}`, import.meta.url).href;
      const texUrl = new URL(`./assets/${entry.detailFile}`, import.meta.url).href;
      const [res, detailTex] = await Promise.all([fetch(binUrl), loader.loadAsync(texUrl)]);
      const buffer = await res.arrayBuffer();
      detailTex.colorSpace = T.NoColorSpace;
      detailTex.flipY = false;
      detailTex.minFilter = T.LinearFilter;
      detailTex.magFilter = T.LinearFilter;
      detailTex.needsUpdate = true;
      out[id] = { entry, buffer, detailTex };
    }),
  );
  return out;
}

export function instantiateOutfitTier(
  data: LoadedOutfitData,
  skeleton: T.Skeleton,
  tier: 'high' | 'phone',
): LoadedOutfitTier {
  const group = new T.Group();
  const d = data.entry[tier];
  const mats = getSharedMaterials();
  const { material: clothMat, uniforms: clothUniforms } = createWardrobeClothMaterial(data.detailTex, 2.5);

  const attach = (geo: T.BufferGeometry, mat: T.Material, name: string) => {
    const m = new T.SkinnedMesh(geo, mat);
    m.name = name;
    m.frustumCulled = false;
    m.bind(skeleton, new T.Matrix4());
    group.add(m);
    return m;
  };

  attach(buildClothGeometry(data.buffer, d.cloth), clothMat, `${data.entry.id}-cloth`);
  if (d.hardware.triCount > 0) {
    attach(buildStaticGeometry(data.buffer, d.hardware), mats.hardware, `${data.entry.id}-hardware`);
  }
  // Merge skin (hands/bare legs) and shoes into ONE vertex-colored draw to stay <= 12 draws whole on Phone!
  attach(buildMergedStaticGeometry(data.buffer, [d.skin, d.shoes]), mats.skin, `${data.entry.id}-body-shoes`);

  return {
    group,
    clothUniforms,
    clothTriCount: d.cloth.triCount,
    totalBodyTris: d.cloth.triCount + d.hardware.triCount + d.skin.triCount + d.shoes.triCount,
    dispose() {
      group.traverse((o) => {
        if ((o as T.Mesh).isMesh) (o as T.Mesh).geometry.dispose();
      });
      clothMat.dispose();
    },
  };
}

export function instantiateOutfitLod(
  data: LoadedOutfitData,
  skeleton: T.Skeleton,
  level: 15 | 40,
): { group: T.Group; triCount: number; dispose: () => void } {
  const group = new T.Group();
  const d = level === 15 ? data.entry.lod15 : data.entry.lod40;
  const geo = buildStaticGeometry(data.buffer, d);
  const m = new T.SkinnedMesh(geo, getSharedMaterials().lod);
  m.name = `${data.entry.id}-lod${level}`;
  m.frustumCulled = false;
  m.bind(skeleton, new T.Matrix4());
  group.add(m);
  return {
    group,
    triCount: d.triCount,
    dispose() {
      geo.dispose();
    },
  };
}
