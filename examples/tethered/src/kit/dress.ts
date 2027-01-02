// Map dressing with the Blender kit: skins every sim box with baked surface
// sets (albedo + normal + ORM, tiled in metres) and instances trim pieces along
// exposed edges. Visual only; the sim never sees any of it. Works for any map,
// including ones drawn in the map designer, because it reads only box kinds,
// teams and geometry.
//
// Wired into render.ts via loadArt() / mapKit(); `?kit=0` falls back to
// procedural box textures.

declare const __VERSION__: string;

import * as THREE from 'three/webgpu';
import { materialColor, materialRoughness, mix, normalWorldGeometry, positionWorld, texture, vec3 } from 'three/tsl';
import { addClusteredLighting, type ClusteredLightManager } from '../../../../src/webgpu/lighting/clusteredLights.ts';
import { specularAaRoughness } from '../../../../src/webgpu/materials/surfaceFx.ts';
import { TETHER_ASSETS } from '../assetBase.ts';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { BoxKind, GameMap, MapBox } from '../sim/map.ts';

export interface SurfaceInfo {
  tile: number;
  tint: boolean;
}
export interface PieceInfo {
  length: number;
  stretch: 'x' | 'y' | null;
  note: string;
}
export interface Kit {
  surfaces: Record<string, { info: SurfaceInfo; albedo: THREE.Texture; normal: THREE.Texture; orm: THREE.Texture }>;
  pieces: Record<string, { geometry: THREE.BufferGeometry; material: THREE.Material | THREE.Material[]; info: PieceInfo }>;
}

export interface LoadOptions {
  /** Half-resolution surface textures (tex/half/: ~0.8 MB instead of ~2.2 MB), for phones / slow GPUs. */
  half?: boolean;
  base?: string;
}

/** Load surfaces.json + textures and kit.glb (+ kit.json) from public/assets/. */
export async function loadKit(opts: LoadOptions = {}): Promise<Kit> {
  const base = opts.base ?? TETHER_ASSETS;
  const texDir = opts.half ? 'tex/half/' : 'tex/';
  const v = typeof __VERSION__ === 'string' ? `?v=${__VERSION__}` : '';
  const [surfMeta, pieceMeta, gltf] = await Promise.all([
    fetch(`${base}tex/surfaces.json${v}`).then((r) => r.json() as Promise<Record<string, SurfaceInfo>>),
    fetch(`${base}kit.json${v}`).then((r) => r.json() as Promise<Record<string, PieceInfo>>),
    new GLTFLoader().loadAsync(`${base}kit.glb${v}`),
  ]);
  const loader = new THREE.TextureLoader();
  const tex = async (name: string, srgb: boolean, tile: number) => {
    const t = await loader.loadAsync(`${base}${texDir}${name}.jpg${v}`);
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.repeat.set(1 / tile, 1 / tile);
    t.anisotropy = opts.half ? 2 : 4;
    if (srgb) t.colorSpace = THREE.SRGBColorSpace;
    return t;
  };
  const surfaces: Kit['surfaces'] = {};
  await Promise.all(
    Object.entries(surfMeta).map(async ([name, info]) => {
      const [albedo, normal, orm] = await Promise.all([
        tex(`${name}_albedo`, true, info.tile),
        tex(`${name}_normal`, false, info.tile),
        tex(`${name}_orm`, false, info.tile),
      ]);
      surfaces[name] = { info, albedo, normal, orm };
    }),
  );
  const pieces: Kit['pieces'] = {};
  gltf.scene.traverse((o) => {
    const m = o as THREE.Mesh;
    if (m.isMesh && pieceMeta[m.name]) {
      // glTF splits multi-material meshes into a group of primitives: keep the first-level mesh.
      pieces[m.name] = { geometry: m.geometry, material: m.material, info: pieceMeta[m.name] };
    } else if (o.type === 'Group' && pieceMeta[o.name]) {
      const parts = o.children.filter((c) => (c as THREE.Mesh).isMesh) as THREE.Mesh[];
      const geo = mergeGeometries(parts.map((p) => p.geometry.clone().applyMatrix4(p.matrix)), true);
      if (geo) pieces[o.name] = { geometry: geo, material: parts.map((p) => p.material as THREE.Material), info: pieceMeta[o.name] };
    }
  });
  return { surfaces, pieces };
}

// ------------------------------------------------------------------ surfaces

type Face = 'top' | 'side' | 'bottom';
interface Look {
  surface: string;
  tint?: number;
}

/** Kind -> surface per face. `team` boxes tint their sides with the team colour. */
const LOOKS: Record<BoxKind, Partial<Record<Face, Look>> & { side: Look }> = {
  floor: { side: { surface: 'concrete' } },
  wall: { side: { surface: 'cladding', tint: 0x8d9094 } },
  deck: { top: { surface: 'tread' }, side: { surface: 'plate', tint: 0x7d8288 } },
  step: { top: { surface: 'tread' }, side: { surface: 'plate', tint: 0x7d8288 } },
  tower: { top: { surface: 'concrete' }, side: { surface: 'plate', tint: 0x9a9890 } },
  catwalk: { top: { surface: 'grating' }, bottom: { surface: 'grating' }, side: { surface: 'plate', tint: 0x7d8288 } },
  crate: { side: { surface: 'corrugated', tint: 0x9c4a24 } },
  pillar: { side: { surface: 'plate', tint: 0x6a6e74 } },
  cover: { side: { surface: 'concrete', tint: 0xb8b4aa } },
  hauler: { top: { surface: 'concrete', tint: 0x5a4c40 }, side: { surface: 'corrugated', tint: 0x7a4e26 } },
  tank: { top: { surface: 'plate', tint: 0x8a8e92 }, side: { surface: 'tank', tint: 0x8a8e92 } },
  roof: { top: { surface: 'tread' }, side: { surface: 'cladding', tint: 0x8d9094 } },
  door: { side: { surface: 'plate', tint: 0x3a3d42 } },
  // Attack/defend: rock shelves and berms, the shield generator housing, the control console.
  rock: { top: { surface: 'concrete', tint: 0x7a6a5a }, side: { surface: 'concrete', tint: 0x5e5046 } },
  generator: { top: { surface: 'plate', tint: 0x4a5058 }, side: { surface: 'tank', tint: 0x5a6068 } },
  console: { top: { surface: 'plate', tint: 0x2e3136 }, side: { surface: 'plate', tint: 0x3a3d42 } },
  tube: { top: { surface: 'plate', tint: 0x4a5058 }, side: { surface: 'tank', tint: 0x6a7078 } },
  turret: { top: { surface: 'plate', tint: 0x3a3d42 }, side: { surface: 'plate', tint: 0x4a5058 } },
  relay: { top: { surface: 'plate', tint: 0x3a3d42 }, side: { surface: 'plate', tint: 0x50565e } },
  // Drawn by the renderer as a glowing pool (render.ts buildSlag); dressMap skips it.
  slag: { side: { surface: 'concrete', tint: 0x302018 } },
};
const CRATE_TINTS = [0x9c4a24, 0x2f6b6b, 0xa8861e, 0x5b6b2a, 0x8a8d90];
/** Team plate tints (Local 9 blue, Cassius Ore white): a bit darker than the frames' plates. */
const TEAM_TINT = [0x5a80c4, 0xd0cdc4];

const WHITE = new THREE.Color(1, 1, 1);
type SurfaceMaterial = THREE.MeshStandardMaterial | THREE.MeshStandardNodeMaterial;
function surfaceMaterial(
  kit: Kit,
  surface: Look['surface'],
  cache: Map<string, SurfaceMaterial>,
  detailed: boolean,
  clustered?: ClusteredLightManager | null,
  phone = false,
): SurfaceMaterial {
  const key = surface;
  let m = cache.get(key);
  if (!m) {
    const s = kit.surfaces[surface];
    const options = {
      name: key,
      vertexColors: true,
      map: s.albedo,
      normalMap: s.normal,
      aoMap: s.orm,
      aoMapIntensity: 0.8,
      roughnessMap: s.orm,
      metalnessMap: s.orm,
      // The ORM channels carry the actual values; these scale them.
      roughness: 0.89,
      metalness: 0.62,
      // Per-box/per-face tints are multiplied into the vertex colour attribute so every box
      // sharing a surface batches into a single draw call.
      color: 0xffffff,
    };
    m = detailed || clustered ? new THREE.MeshStandardNodeMaterial(options) : new THREE.MeshStandardMaterial(options);
    if (m instanceof THREE.MeshStandardNodeMaterial) {
      if (detailed) addMacroVariation(m);
      else {
        m.roughnessNode = specularAaRoughness(materialRoughness, normalWorldGeometry);
        // Phone skips sun shadows, GTAO, and macro variation's cool lift (1.13, 1.15, 1.18), so
        // unshadowed warm sunlight + twilight rose grading shifts bare concrete pinkish; balance it slightly cool.
        if (phone && surface === 'concrete') m.colorNode = materialColor.rgb.mul(vec3(0.76, 0.89, 1.0));
      }
      if (clustered) addClusteredLighting(m, clustered);
    }
    cache.set(key, m);
  }
  return m;
}

let kitNoiseTex: THREE.DataTexture | null = null;
let kitSmoothNoiseTex: THREE.DataTexture | null = null;

/** Job 490 switch (`?dirt=new`), strictly OFF by default. */
export const dirtNewOn = (search = typeof location === 'undefined' ? '' : location.search): boolean =>
  new URLSearchParams(search).get('dirt') === 'new';

/** Optional strength override (`?dirtStrength=0.6|1.0|1.4`) when comparing `?dirt=new` levels. */
export const dirtStrengthOf = (search = typeof location === 'undefined' ? '' : location.search): number => {
  const raw = new URLSearchParams(search).get('dirtStrength');
  if (raw === null) return 1.0;
  const v = Number(raw);
  return Number.isFinite(v) ? Math.max(0, Math.min(2, v)) : 1.0;
};

/** Deterministic integer hash in [0, 1) for periodic noise grids. */
function gridHash(x: number, y: number, seed: number): number {
  let h = (Math.imul(x, 374761393) + Math.imul(y, 668265263) + Math.imul(seed, 1442695041)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

/** Smooth periodic (seam-free) value noise octave with `freq` cells across `[0, N)`. */
function periodicOctave(x: number, y: number, N: number, freq: number, seed: number): number {
  const u = (x / N) * freq;
  const v = (y / N) * freq;
  const x0 = Math.floor(u) % freq;
  const y0 = Math.floor(v) % freq;
  const x1 = (x0 + 1) % freq;
  const y1 = (y0 + 1) % freq;
  const fx = u - Math.floor(u);
  const fy = v - Math.floor(v);
  const sx = fx * fx * (3 - 2 * fx);
  const sy = fy * fy * (3 - 2 * fy);
  const n00 = gridHash(x0, y0, seed);
  const n10 = gridHash(x1, y0, seed);
  const n01 = gridHash(x0, y1, seed);
  const n11 = gridHash(x1, y1, seed);
  return (n00 + (n10 - n00) * sx) * (1 - sy) + (n01 + (n11 - n01) * sx) * sy;
}

/** Build the legacy 64×64 white-noise RGBA tile bytes (kept verbatim for default off). */
export function buildLegacyDirtData(N = 64): Uint8Array {
  const r = new Uint8Array(N * N);
  let seed = 0x9e3779b9;
  for (let i = 0; i < N * N; i++) {
    seed = Math.imul(seed ^ (seed >>> 15), 2246822519);
    seed = Math.imul(seed ^ (seed >>> 13), 3266489917);
    r[i] = ((seed ^ (seed >>> 16)) >>> 24) & 255;
  }
  const data = new Uint8Array(N * N * 4);
  const mask = N - 1;
  for (let y = 0; y < N; y++) {
    for (let x = 0; x < N; x++) {
      const i = (y * N + x) * 4;
      data[i] = r[y * N + x];
      data[i + 1] = r[((y + 37) & mask) * N + ((x + 17) & mask)];
      data[i + 2] = 0;
      data[i + 3] = 255;
    }
  }
  return data;
}

/**
 * Build smooth tiling multi-octave RGBA noise (`4`, `8`, `16` cells per tile) whose broad
 * stains span multiple metres on both the 9 m and 31 m reads, re-centered to match the legacy
 * tile's average brightness (G is R shifted by (17, 37) for the same 1-fetch 2-channel layout).
 */
export function buildSmoothDirtData(N = 64): Uint8Array {
  const raw = new Float32Array(N * N);
  let sum = 0;
  for (let y = 0; y < N; y++) {
    for (let x = 0; x < N; x++) {
      const val =
        periodicOctave(x, y, N, 4, 101) * 0.60 +
        periodicOctave(x, y, N, 8, 211) * 0.28 +
        periodicOctave(x, y, N, 16, 307) * 0.12;
      raw[y * N + x] = val;
      sum += val;
    }
  }
  const mean = sum / (N * N);
  let varSum = 0;
  for (let i = 0; i < N * N; i++) {
    const d = raw[i] - mean;
    varSum += d * d;
  }
  const std = Math.max(1e-5, Math.sqrt(varSum / (N * N)));
  // Target mean ~127.5 (within 2% of legacy white noise) and std ~64 so broad dirt keeps the same mood.
  const targetMean = 127.5;
  const targetStd = 64;
  const r = new Uint8Array(N * N);
  for (let i = 0; i < N * N; i++) {
    const v = targetMean + ((raw[i] - mean) / std) * targetStd;
    r[i] = Math.max(0, Math.min(255, Math.round(v)));
  }
  const data = new Uint8Array(N * N * 4);
  const mask = N - 1;
  for (let y = 0; y < N; y++) {
    for (let x = 0; x < N; x++) {
      const i = (y * N + x) * 4;
      data[i] = r[y * N + x];
      data[i + 1] = r[((y + 37) & mask) * N + ((x + 17) & mask)];
      data[i + 2] = 0;
      data[i + 3] = 255;
    }
  }
  return data;
}

/** Tileable 64×64 RG8 noise texture (G is R shifted by (17, 37) for 1-fetch 3D smooth value noise). */
export function getKitNoiseTexture(smooth = dirtNewOn()): THREE.DataTexture {
  if (smooth && kitSmoothNoiseTex) return kitSmoothNoiseTex;
  if (!smooth && kitNoiseTex) return kitNoiseTex;
  const N = 64;
  const data = smooth ? buildSmoothDirtData(N) : buildLegacyDirtData(N);
  const t = new THREE.DataTexture(data, N, N, THREE.RGBAFormat);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.magFilter = THREE.LinearFilter;
  t.minFilter = smooth ? THREE.LinearMipmapLinearFilter : THREE.LinearFilter;
  t.generateMipmaps = smooth;
  t.needsUpdate = true;
  if (smooth) kitSmoothNoiseTex = t;
  else kitNoiseTex = t;
  return t;
}

/**
 * Large-scale variation so tiled surfaces don't repeat visibly: slow world-space
 * noise backed by a 64×64 tileable noise texture (two octaves, ~9 m and ~31 m)
 * darkens and warms the albedo by up to ~20% and roughens grimy patches.
 * Note: `?next=1` (`nextEngine.ts` `overrideForKit`) replaces all kit surfaces and has no macro dirt at all.
 */
function addMacroVariation(m: THREE.MeshStandardNodeMaterial, smooth = dirtNewOn(), strength = dirtStrengthOf()): void {
  // Project along a diagonal so vertical walls and horizontal decking share the same dirt field.
  const plane = positionWorld.xz.add(positionWorld.y.mul(0.61));
  const noiseTex = getKitNoiseTexture(smooth);
  const broad = texture(noiseTex, plane.div(31)).r;
  const grit = texture(noiseTex, plane.div(9)).g;
  const baseDirt = broad.mul(0.62).add(grit.mul(0.38));
  const dirt = smooth && strength !== 1.0 ? baseDirt.sub(0.5).mul(strength).add(0.5).clamp(0, 1) : baseDirt;
  m.colorNode = materialColor.rgb.mul(mix(vec3(1.13,1.15,1.18),vec3(0.76,0.68,0.59),dirt));
  m.roughnessNode = specularAaRoughness(materialRoughness.mul(dirt.mul(0.44).add(0.77)).clamp(0.16, 1), normalWorldGeometry);
}

/** Box geometry with world-metre UVs, the same mapping as render.ts boxGeometry(). */
function boxGeo(b: MapBox, yard?: GameMap): THREE.BufferGeometry {
  const sx = b.max.x - b.min.x;
  const sy = b.max.y - b.min.y;
  const sz = b.max.z - b.min.z;
  const floor = yard && b.kind === 'floor';
  const g = floor ? new THREE.BoxGeometry(sx,sy,sz,84,1,68) : new THREE.BoxGeometry(sx, sy, sz);
  // Static ambient contact shading, including on devices without a shadow map.
  const solids = floor ? yard.boxes.filter(q=>q.kind!=='floor'&&q.min.y<0.1) : [];
  g.translate((b.min.x + b.max.x) / 2, (b.min.y + b.max.y) / 2, (b.min.z + b.max.z) / 2);
  const pos = g.getAttribute('position');
  const nor = g.getAttribute('normal');
  const uv = g.getAttribute('uv');
  const color = new Float32Array(pos.count*3);
  for (let i = 0; i < pos.count; i++) {
    // Lower hems collect grime. The inexpensive vertex ramp also runs on phone.
    const bottom = pos.getY(i) < b.min.y+0.001;
    const vertical = Math.abs(nor.getY(i)) < 0.5;
    const level = vertical ? (bottom ? 0.52 : 1.12) : bottom ? 0.71 : 1;
    if (floor && !bottom && !vertical) {
      let shadow = 0;
      const x=pos.getX(i), z=pos.getZ(i);
      for (const q of solids) {
        const dx = Math.max(0, q.min.x-x,x-q.max.x);
        const dz = Math.max(0, q.min.z-z,z-q.max.z);
        const spread = Math.min(3, .65 + .65*q.max.y);
        shadow = Math.max(shadow,1-(dx*dx+dz*dz)/(spread*spread));
      }
      color.set([1-.67*shadow,1-.58*shadow,1-.42*shadow],i*3);
    } else {
    color[i*3]=level*(bottom ? 0.82 : 1);
    color[i*3+1]=level;
    color[i*3+2]=level*(bottom ? 1.14 : 1);
    }
    const nx = Math.abs(nor.getX(i));
    const ny = Math.abs(nor.getY(i));
    if (nx > 0.5) uv.setXY(i, pos.getZ(i), pos.getY(i));
    else if (ny > 0.5) uv.setXY(i, pos.getX(i), pos.getZ(i));
    else uv.setXY(i, pos.getX(i), pos.getY(i));
  }
  g.setAttribute('color',new THREE.BufferAttribute(color,3));
  return g;
}

// ------------------------------------------------------------------ trims

const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);

class Placer {
  mats = new Map<string, THREE.Matrix4[]>();
  constructor(private boxes: MapBox[]) {}

  /** Inside any box (tiny tolerance so touching faces count as covered). */
  solid(p: THREE.Vector3, ignore?: MapBox): boolean {
    const e = 0.02;
    for (const b of this.boxes) {
      if (b === ignore) continue;
      if (p.x > b.min.x - e && p.x < b.max.x + e && p.y > b.min.y - e && p.y < b.max.y + e && p.z > b.min.z - e && p.z < b.max.z + e) return true;
    }
    return false;
  }

  /** Piece frame: local +X along d, +Z outward n, +Y = n x d; scale (sx, sy) before. */
  put(name: string, origin: THREE.Vector3, d: THREE.Vector3, n: THREE.Vector3, sx = 1, sy = 1): void {
    const y = new THREE.Vector3().crossVectors(n, d);
    const m = new THREE.Matrix4().makeBasis(d, y, n).setPosition(origin);
    if (sx !== 1 || sy !== 1) m.multiply(new THREE.Matrix4().makeScale(sx, sy, 1));
    let list = this.mats.get(name);
    if (!list) this.mats.set(name, (list = []));
    list.push(m);
  }

  /**
   * Repeat a piece of module length `len` along a segment a->b on a face with
   * outward normal n; each module is kept only if `ok(midpoint)`. The last
   * module is scaled to fit (pieces are designed to tolerate that).
   */
  run(name: string, len: number, a: THREE.Vector3, b: THREE.Vector3, n: THREE.Vector3, ok: (p: THREE.Vector3) => boolean): void {
    const total = a.distanceTo(b);
    if (total < 0.3) return;
    const d = b.clone().sub(a).normalize();
    const count = Math.max(1, Math.round(total / len));
    const step = total / count;
    for (let i = 0; i < count; i++) {
      const o = a.clone().addScaledVector(d, i * step);
      if (ok(o.clone().addScaledVector(d, step / 2))) this.put(name, o, d, n, step / len);
    }
  }
}

/** The four horizontal edges of a box at height y, each with its outward normal. */
function rimEdges(b: MapBox, y: number): { a: THREE.Vector3; b: THREE.Vector3; n: THREE.Vector3; len: number }[] {
  const { min, max } = b;
  return [
    { a: V(min.x, y, max.z), b: V(max.x, y, max.z), n: V(0, 0, 1), len: max.x - min.x },
    { a: V(max.x, y, min.z), b: V(min.x, y, min.z), n: V(0, 0, -1), len: max.x - min.x },
    { a: V(max.x, y, max.z), b: V(max.x, y, min.z), n: V(1, 0, 0), len: max.z - min.z },
    { a: V(min.x, y, min.z), b: V(min.x, y, max.z), n: V(-1, 0, 0), len: max.z - min.z },
  ];
}

export interface DressOptions {
  /** Skip trims (surfaces only). */
  trims?: boolean;
  /** Two world-space grime samples for the High and Ultra material path. */
  detailed?: boolean;
  /** Boxes to leave out entirely (e.g. haulers drawn as ore-cart props). They still block trims. */
  skip?: (b: MapBox) => boolean;
  /** Which side's colours a team-owned box wears (attack/defend: the role, so it flips with the side swap). */
  teamOf?: (team: number) => number;
  /** Merge shadow-casting and non-casting boxes into one bucket per material (for shadowless tiers such as phone). */
  mergeCast?: boolean;
  /** Optional clustered light manager to wire real local lights onto dressed surfaces. */
  clustered?: ClusteredLightManager | null;
  /** Optional material override hook (used by `?next=1` for worn-metal & layered arena materials). */
  overrideMaterial?: (kit: Kit, surface: string) => THREE.Material | null;
}

/**
 * Replace only block-shaped trim islands (>= 20 tris whose signed volume fills >= 88% of their AABB,
 * or thin bars/rungs thinner than 6.5 cm across in two directions) with tight 12-triangle boxes.
 * Round, tubular, and slanted islands (vent blades/grate, wall pipes/collars, valve wheel/stem,
 * round lamps, roof-hatch hinges) are kept as modelled.
 */
export function simplifyTrimForPhone(src: THREE.BufferGeometry): THREE.BufferGeometry {
  const posAttr = src.getAttribute('position') as THREE.BufferAttribute;
  const nrmAttr = src.getAttribute('normal') as THREE.BufferAttribute;
  const uvAttr = src.getAttribute('uv') as THREE.BufferAttribute;
  const nv = posAttr.count;
  const nt = Math.floor(nv / 3);
  if (nt < 20) return src;
  const pos = posAttr.array as Float32Array;
  const nrm = nrmAttr.array as Float32Array;
  const uv = uvAttr.array as Float32Array;

  const par = new Int32Array(nv);
  for (let i = 0; i < nv; i++) par[i] = i;
  const find = (a: number): number => {
    while (par[a] !== a) {
      par[a] = par[par[a]];
      a = par[a];
    }
    return a;
  };
  const union = (a: number, b: number) => {
    a = find(a);
    b = find(b);
    if (a !== b) par[b] = a;
  };
  const weld = new Map<string, number>();
  for (let i = 0; i < nv; i++) {
    const k = `${Math.round(pos[i * 3] * 1e4)},${Math.round(pos[i * 3 + 1] * 1e4)},${Math.round(pos[i * 3 + 2] * 1e4)}`;
    const prev = weld.get(k);
    if (prev !== undefined) union(i, prev);
    else weld.set(k, i);
  }
  for (let t = 0; t < nt; t++) {
    const i = t * 3;
    union(i, i + 1);
    union(i, i + 2);
  }
  const islands = new Map<number, number[]>();
  for (let t = 0; t < nt; t++) {
    const r = find(t * 3);
    let list = islands.get(r);
    if (!list) islands.set(r, (list = []));
    list.push(t);
  }

  const outPos: number[] = [];
  const outNrm: number[] = [];
  const outUv: number[] = [];
  const pushOriginal = (tris: number[]) => {
    for (const t of tris) {
      for (let k = 0; k < 3; k++) {
        const i = t * 3 + k;
        outPos.push(pos[i * 3], pos[i * 3 + 1], pos[i * 3 + 2]);
        outNrm.push(nrm[i * 3], nrm[i * 3 + 1], nrm[i * 3 + 2]);
        outUv.push(uv[i * 2], uv[i * 2 + 1]);
      }
    }
  };
  const pushBox = (
    x0: number, y0: number, z0: number,
    x1: number, y1: number, z1: number,
    u0: number, v0: number, u1: number, v1: number,
  ) => {
    const faces: [number[], [number, number, number][]][] = [
      [[1, 0, 0], [[x1, y0, z1], [x1, y0, z0], [x1, y1, z0], [x1, y1, z1]]],
      [[-1, 0, 0], [[x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0]]],
      [[0, 1, 0], [[x0, y1, z1], [x1, y1, z1], [x1, y1, z0], [x0, y1, z0]]],
      [[0, -1, 0], [[x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1]]],
      [[0, 0, 1], [[x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1]]],
      [[0, 0, -1], [[x1, y0, z0], [x0, y0, z0], [x0, y1, z0], [x1, y1, z0]]],
    ];
    const qUv = [[u0, v0], [u1, v0], [u1, v1], [u0, v1]];
    for (const [fn, c] of faces) {
      for (const idx of [0, 1, 2, 0, 2, 3]) {
        outPos.push(c[idx][0], c[idx][1], c[idx][2]);
        outNrm.push(fn[0], fn[1], fn[2]);
        outUv.push(qUv[idx][0], qUv[idx][1]);
      }
    }
  };

  for (const tris of islands.values()) {
    if (tris.length < 20) {
      pushOriginal(tris);
      continue;
    }
    let x0 = Infinity, y0 = Infinity, z0 = Infinity;
    let x1 = -Infinity, y1 = -Infinity, z1 = -Infinity;
    let u0 = Infinity, v0 = Infinity, u1 = -Infinity, v1 = -Infinity;
    for (const t of tris) {
      for (let k = 0; k < 3; k++) {
        const i = t * 3 + k;
        const x = pos[i * 3], y = pos[i * 3 + 1], z = pos[i * 3 + 2];
        const u = uv[i * 2], v = uv[i * 2 + 1];
        if (x < x0) x0 = x;
        if (x > x1) x1 = x;
        if (y < y0) y0 = y;
        if (y > y1) y1 = y;
        if (z < z0) z0 = z;
        if (z > z1) z1 = z;
        if (u < u0) u0 = u;
        if (u > u1) u1 = u;
        if (v < v0) v0 = v;
        if (v > v1) v1 = v;
      }
    }
    const cx = (x0 + x1) * 0.5, cy = (y0 + y1) * 0.5, cz = (z0 + z1) * 0.5;
    let vol = 0;
    for (const t of tris) {
      const a = t * 9, b = a + 3, c = a + 6;
      const ax = pos[a] - cx, ay = pos[a + 1] - cy, az = pos[a + 2] - cz;
      const bx = pos[b] - cx, by = pos[b + 1] - cy, bz = pos[b + 2] - cz;
      const ex = pos[c] - cx, ey = pos[c + 1] - cy, ez = pos[c + 2] - cz;
      vol += ax * (by * ez - bz * ey) + ay * (bz * ex - bx * ez) + az * (bx * ey - by * ex);
    }
    const sx = x1 - x0, sy = y1 - y0, sz = z1 - z0;
    const bvol = sx * sy * sz;
    const fill = bvol > 1e-8 ? Math.abs(vol) / (6 * bvol) : 0;
    const midExt = [sx, sy, sz].sort((a, b) => a - b)[1];
    if (fill < 0.88 && midExt >= 0.065) {
      pushOriginal(tris);
      continue;
    }
    pushBox(x0, y0, z0, x1, y1, z1, u0, v0, u1, v1);
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.Float32BufferAttribute(outPos, 3));
  out.setAttribute('normal', new THREE.Float32BufferAttribute(outNrm, 3));
  out.setAttribute('uv', new THREE.Float32BufferAttribute(outUv, 2));
  src.dispose();
  return out;
}

/** Build the dressed map: merged surface meshes + instanced trims. */
export function dressMap(map: GameMap, kit: Kit, opts: DressOptions = {}): THREE.Group {
  const group = new THREE.Group();
  group.name = 'dressing';
  const cache = new Map<string, SurfaceMaterial>();
  const buckets = new Map<string, { mat: THREE.Material; cast: boolean; parts: THREE.BufferGeometry[] }>();
  let crateI = 0;
  const array = map.look?.dressing === 'array';
  // The shading under things needs a fine grid on the floor: for a few floors, not for a few hundred.
  const shaded = array && map.boxes.filter((b) => b.kind === 'floor').length <= 4;

  for (const b of map.boxes) {
    if (opts.skip?.(b) || b.kind === 'slag') continue;
    const L = LOOKS[b.kind];
    let side = L.side;
    if (array && b.kind === 'wall' && b.max.y < 10) {
      side = {surface:'plate', tint: b.team === 0 ? 0x548aca : b.team === 1 ? 0xd4754a : 0xadbcca};
    }
    if (b.kind === 'crate') side = { surface: 'corrugated', tint: CRATE_TINTS[crateI++ % CRATE_TINTS.length] };
    if (b.team >= 0 && (b.kind === 'deck' || b.kind === 'step' || b.kind === 'catwalk')) side = { surface: 'plate', tint: TEAM_TINT[opts.teamOf ? opts.teamOf(b.team) : b.team] };
    // BoxGeometry face order: +x, -x, +y, -y, +z, -z.
    const faceLooks: Look[] = [side, side, L.top ?? side, L.bottom ?? side, side, side];
    const raw = boxGeo(b, shaded ? map : undefined);
    const g = raw.toNonIndexed();
    raw.dispose();
    const cast = b.kind !== 'floor' && (b.kind !== 'wall' || (array && b.max.y < 10));
    for (const grp of g.groups) {
      if (array && b.kind === 'floor' && grp.materialIndex === 3) continue;
      const look = faceLooks[grp.materialIndex ?? 0];
      const mat = opts.overrideMaterial?.(kit, look.surface) ?? surfaceMaterial(kit, look.surface, cache, !!opts.detailed, opts.clustered, !!opts.mergeCast);
      const part = new THREE.BufferGeometry();
      for (const name of ['position', 'normal', 'uv', 'color'] as const) {
        const src = g.getAttribute(name);
        part.setAttribute(name, new THREE.BufferAttribute((src.array as Float32Array).slice(grp.start * src.itemSize, (grp.start + grp.count) * src.itemSize), src.itemSize));
      }
      if (look.tint !== undefined) {
        const tint = new THREE.Color(look.tint);
        if (!kit.surfaces[look.surface].info.tint) tint.lerp(WHITE, 0.4);
        const cArr = part.getAttribute('color').array as Float32Array;
        for (let k = 0; k < cArr.length; k += 3) {
          cArr[k] *= tint.r;
          cArr[k + 1] *= tint.g;
          cArr[k + 2] *= tint.b;
        }
      }
      const bkKey = opts.mergeCast ? mat.name : `${mat.name}:${cast}`;
      let bk = buckets.get(bkKey);
      if (!bk) buckets.set(bkKey, (bk = { mat, cast, parts: [] }));
      bk.parts.push(part);
    }
    g.dispose();
  }
  for (const bk of buckets.values()) {
    const geo = mergeGeometries(bk.parts);
    for (const p of bk.parts) p.dispose();
    if (!geo) continue;
    const mesh = new THREE.Mesh(geo, bk.mat);
    mesh.castShadow = bk.cast;
    mesh.receiveShadow = true;
    group.add(mesh);
  }
  if (opts.trims === false) return group;

  const P = new Placer(map.boxes);
  const open = (p: THREE.Vector3, n: THREE.Vector3, dist = 0.3) => !P.solid(p.clone().addScaledVector(n, dist));

  const up = V(0, 1, 0);
  const ex = V(1, 0, 0);
  for (const b of map.boxes) {
    if (opts.skip?.(b)) continue;
    const top = b.max.y;
    const sx = b.max.x - b.min.x;
    const sz = b.max.z - b.min.z;
    /** Free headroom above a point on this box's top. */
    const clearAbove = (x: number, z: number, h = 1.2) => !P.solid(V(x, top + 0.1, z)) && !P.solid(V(x, top + h, z));
    switch (b.kind) {
      case 'deck':
      case 'tower':
      case 'catwalk':
      case 'roof':
      case 'cover':
        // Edge caps on exposed top edges (not where the edge butts into a wall or another deck).
        for (const e of rimEdges(b, top)) {
          P.run('edge_cap', 2, e.a, e.b, e.n, (m) => open(m.clone().setY(top - 0.1), e.n) && !P.solid(m.clone().setY(top + 0.05), b));
        }
        break;
      case 'step':
        for (const e of rimEdges(b, top)) {
          P.run('stair_nosing', 1, e.a, e.b, e.n, (m) => open(m.clone().setY(top - 0.05), e.n, 0.1) && !P.solid(m.clone().setY(top + 0.05), b));
        }
        break;
      case 'wall': {
        // Inner faces only: the point in front of the face must be open and over the floor.
        for (const e of rimEdges(b, b.min.y)) {
          const inner = (m: THREE.Vector3) => open(m.clone().setY(b.min.y + 1), e.n, 0.6) && P.solid(m.clone().addScaledVector(e.n, 0.6).setY(b.min.y - 0.1));
          const faceA = e.a.clone().addScaledVector(e.n, 0);
          P.run('wall_base', 4, faceA, e.b, e.n, inner);
          const h = b.max.y - b.min.y;
          const cols = Math.floor(e.len / 8);
          const d = e.b.clone().sub(e.a).normalize();
          for (let i = 1; i <= cols; i++) {
            const o = e.a.clone().addScaledVector(d, (i * e.len) / (cols + 1));
            if (!inner(o)) continue;
            P.put('wall_column', o, d, e.n, 1, h);
            P.put('column_base', o, d, e.n);
            if (i % 2 === 0) P.put('wall_light', o.clone().setY(b.min.y + Math.min(4, h - 1)).addScaledVector(e.n, 0.33), d, e.n);
            if (h >= 7 && i < cols) P.put('wall_pipes', o.clone().setY(b.min.y + h * 0.62).addScaledVector(d, 0.2), d, e.n, ((e.len / (cols + 1)) - 0.4) / 4);
          }
          if (h >= 4 && e.len >= 2 && kit.pieces.railing) {
            const count = Math.max(1, Math.round(e.len / 2));
            const step = e.len / count;
            let placed = false;
            for (let i = 0; i < count; i++) {
              const o = e.a.clone().addScaledVector(d, i * step).setY(top);
              const mid = o.clone().addScaledVector(d, step / 2);
              if (open(mid.clone().setY(top - 0.5), e.n, 0.6) && !P.solid(mid.clone().setY(top + 0.15), b)) {
                P.put('railing', o, d, e.n, step / 2);
                placed = true;
              } else if (placed && kit.pieces.railing_post) {
                P.put('railing_post', o, d, e.n);
                placed = false;
              }
            }
            if (placed && kit.pieces.railing_post) P.put('railing_post', e.b.clone().setY(top), d, e.n);
          }
        }
        break;
      }
      case 'door': {
        // Jambs either side of the doorway (from the floor up to the lintel), both faces; a light bar under the lintel.
        const h = b.min.y;
        for (const zf of [b.max.z, b.min.z]) {
          const n = V(0, 0, zf === b.max.z ? 1 : -1);
          const along = V(n.z, 0, -n.x);
          const x0 = n.z > 0 ? b.min.x : b.max.x;
          const x1 = n.z > 0 ? b.max.x : b.min.x;
          P.put('door_jamb', V(x0, 0, zf), along, n, 1, h);
          P.put('door_jamb', V(x1, 0, zf), along, n, 1, h);
          P.put('door_header', V(x0, h, zf), along, n, Math.abs(x1 - x0));
        }
        break;
      }
      case 'crate': {
        // Container frame: top rails, vertical corner rails, corner castings.
        for (const e of rimEdges(b, top)) {
          P.put('crate_rail', e.a, e.b.clone().sub(e.a).normalize(), e.n, e.len);
          P.put('crate_corner', e.a, e.b.clone().sub(e.a).normalize(), e.n);
          const diag = e.n.clone().add(V(e.n.z, 0, -e.n.x).negate()).normalize();
          P.put('crate_rail', V(e.a.x, b.min.y, e.a.z), V(0, 1, 0), diag, b.max.y - b.min.y);
        }
        break;
      }
      case 'tank': {
        // Hatch in the middle of the top, a valve stub towards one corner, a ladder up an open side.
        const cx = (b.min.x + b.max.x) / 2;
        const cz = (b.min.z + b.max.z) / 2;
        if (sx >= 2 && sz >= 2 && clearAbove(cx, cz)) P.put('roof_hatch', V(cx - 0.6, top, cz + 0.6), ex, up);
        if (sx >= 3 && sz >= 3 && clearAbove(b.max.x - 0.9, b.min.z + 0.9)) P.put('tank_valve', V(b.max.x - 1.3, top, b.min.z + 1.3), ex, up);
        for (const e of rimEdges(b, b.min.y)) {
          const mid = e.a.clone().lerp(e.b, 0.5).setY(b.min.y + 1);
          if (open(mid, e.n, 0.8) && P.solid(mid.clone().addScaledVector(e.n, 0.8).setY(b.min.y - 0.1))) {
            P.put('ladder', mid.setY(b.min.y), e.b.clone().sub(e.a).normalize(), e.n, 1, b.max.y - b.min.y);
            break;
          }
        }
        break;
      }
    }
    if (b.kind === 'roof' && sx >= 4 && sz >= 4) {
      // Vents on a ~9 m grid (kept off the edges and anything standing on the roof), one hatch.
      const nx = Math.max(1, Math.floor(sx / 9));
      const nz = Math.max(1, Math.floor(sz / 9));
      let hatch = false;
      for (let i = 0; i < nx; i++) {
        for (let j = 0; j < nz; j++) {
          const x = b.min.x + ((i + 0.5) * sx) / nx;
          const z = b.min.z + ((j + 0.5) * sz) / nz;
          if (!clearAbove(x, z) || !clearAbove(x + 0.8, z + 0.8)) continue;
          if (!hatch && (i + j) % 2 === 1) {
            P.put('roof_hatch', V(x - 0.6, top, z + 0.6), ex, up);
            hatch = true;
          } else P.put('vent', V(x - 0.6, top, z + 0.6), ex, up);
        }
      }
    }
  }

  if (opts.mergeCast) {
    // Shadowless tiers (phone): bake all trim instances into one static mesh per material (~6 draws vs ~31).
    const trimBuckets = new Map<string, { mat: THREE.Material; geos: THREE.BufferGeometry[] }>();
    for (const [name, list] of P.mats) {
      const pc = kit.pieces[name];
      if (!pc) continue;
      const raw = pc.geometry.index ? pc.geometry.toNonIndexed() : pc.geometry.clone();
      const mats = Array.isArray(pc.material) ? pc.material : [pc.material];
      const groups = raw.groups.length
        ? raw.groups
        : [{ start: 0, count: raw.getAttribute('position').count, materialIndex: 0 }];
      for (const grp of groups) {
        const mat = mats[grp.materialIndex ?? 0];
        if (!mat) continue;
        const base = new THREE.BufferGeometry();
        for (const attrName of ['position', 'normal', 'uv'] as const) {
          const src = raw.getAttribute(attrName);
          if (!src) continue;
          const arr = src.array as Float32Array;
          base.setAttribute(attrName, new THREE.BufferAttribute(arr.slice(grp.start * src.itemSize, (grp.start + grp.count) * src.itemSize), src.itemSize));
        }
        if (!base.getAttribute('normal')) base.computeVertexNormals();
        if (!base.getAttribute('uv')) base.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(base.getAttribute('position').count * 2), 2));
        const simplified = simplifyTrimForPhone(base);
        let bk = trimBuckets.get(mat.uuid);
        if (!bk) trimBuckets.set(mat.uuid, (bk = { mat, geos: [] }));
        for (const m of list) {
          const g = simplified.clone();
          g.applyMatrix4(m);
          bk.geos.push(g);
        }
        simplified.dispose();
      }
      raw.dispose();
    }
    for (const bk of trimBuckets.values()) {
      const geo = mergeGeometries(bk.geos);
      for (const g of bk.geos) g.dispose();
      if (!geo) continue;
      const mesh = new THREE.Mesh(geo, bk.mat);
      mesh.castShadow = false;
      mesh.receiveShadow = true;
      mesh.userData.sharedMaterial = true;
      group.add(mesh);
    }
    return group;
  }

  for (const [name, list] of P.mats) {
    const pc = kit.pieces[name];
    if (!pc) continue;
    const inst = new THREE.InstancedMesh(pc.geometry, pc.material, list.length);
    list.forEach((m, i) => inst.setMatrixAt(i, m));
    inst.instanceMatrix.needsUpdate = true;
    inst.computeBoundingSphere();
    inst.castShadow = name !== 'stair_nosing' && name !== 'edge_cap';
    inst.receiveShadow = true;
    inst.name = name;
    group.add(inst);
  }
  return group;
}
