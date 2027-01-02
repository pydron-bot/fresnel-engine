/**
 * RDR2-grade biome botanical suite (v2 — High-Quality 4-Tier IGN LOD + Full Variability!):
 *
 *  - **Ponderosa / Lodgepole Mountain Pine (`pine`)**: 2 distinct silhouettes (`variant = 0 | 1`:
 *    mature tall flat-crown vs slender young asymmetric alpine spire!), compact 8×8 2-RT impostors!
 *  - **Weathered Dead Snag (`snag`)**: 2 distinct bare leafless skeletons (0 alpha overdraw!).
 *  - **Coconut / Queen Palm (`palm`)**: 2 distinct trunks (sweeping coastal curve vs upright tall!).
 *  - **Fan / Sabal Palm (`fanPalm`)**: 2 distinct crowns + hanging thatch + pleated fans!
 *  - **3 Distinct Granite Boulder Archetypes** (tall slab, wide mossy shelf, rounded river cobble)
 *    with welded smooth normals, **world-space micro-grain rock bump & mineral tint variation**!
 *  - **High-quality cross-faded 4-tier LOD** using **Jimenez Interleaved Gradient Noise (`ignDither`)**,
 *    `selectTreeLod` projected-area hysteresis, live `debugMode = 'lod' | 'normals' | 'ao'`,
 *    and **per-instance posture bow/lean + hue/grove micro-climate tint shift** (0 extra draws!).
 */
import * as THREE from 'three/webgpu';
import {
  abs, attribute, cameraPosition, cameraViewMatrix, clamp, cos, cross, Discard, dot, float, Fn,
  length, log2, max, mix, normalLocal, normalWorldGeometry, normalize, positionGeometry, positionWorld,
  pow, screenCoordinate, select, sin, smoothstep, texture, uniform, uv, varyingProperty, vec2, vec3, vec4,
} from 'three/tsl';
import { mergeGeometries, mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { NO_DEPTH } from '../core/world';
import { tileFbmGrid } from '../core/tex';
import { fx } from '../core/shaderfx';
import { bayer4, hemiOctDecode } from './impostor';
import type { WindField } from './wind';
import type { Season } from './trees';
import { allAtOnce, type Steps } from '../../core/steps';
import { dilateAlphaBleed, hyperTexturePainters, type BarkTextureSet, type FoliageAtlasSet } from './hyperTextures';
import { ignDither, selectTreeLod, type HyperCrossFadeMode, type HyperDebugMode, type HyperLodThresholds } from './hyperTrees';

type N = any; // eslint-disable-line @typescript-eslint/no-explicit-any

export type BiomeTreeSpecies = 'pine' | 'snag' | 'palm' | 'fanPalm';
export const BIOME_TREE_SPECIES: readonly BiomeTreeSpecies[] = ['pine', 'snag', 'palm', 'fanPalm'] as const;

export interface BiomeTextureLibrary {
  palmBark: BarkTextureSet;
  pineBark: BarkTextureSet;
  snagBark: BarkTextureSet;
  leafAtlas: FoliageAtlasSet;
  underAtlas: FoliageAtlasSet;
  vramBytes: number;
  allTextures: THREE.DataTexture[];
  dispose(): void;
}

export interface BiomeTreeSpot {
  x: number; y: number; z: number;
  rotY: number;
  scaleXZ: number;
  scaleY: number;
  species: BiomeTreeSpecies;
  leanX?: number;
  leanZ?: number;
  seed?: number;
}

export interface BiomePropSpot {
  x: number; y: number; z: number;
  scale: number;
  rotY: number;
  scaleY?: number;
  seed?: number;
}

export interface BiomeLayout {
  trees: BiomeTreeSpot[];
  sagebrush: BiomePropSpot[];
  tropical: BiomePropSpot[];
  agave: BiomePropSpot[];
  boulders: BiomePropSpot[];
}

export interface BiomeOptions {
  season: Season;
  sunDir: THREE.Vector3;
  sunColor: THREE.Color;
  windAnim: boolean;
  snow: number;
  wetness: number;
  sssStrength: number;
  lodBias?: number;
  gameBudget?: boolean;
  forceLod?: number;
  smoothLod?: boolean;
  impostors?: boolean;
  debugMode?: HyperDebugMode;
  crossFadeMode?: HyperCrossFadeMode;
  variability?: boolean;
}

export interface BiomeStats {
  trees: number;
  lod0: number;
  lod1: number;
  lod2: number;
  impostors: number;
  sagebrush: number;
  tropical: number;
  agave: number;
  boulders: number;
  drawCalls: number;
  triangles: number;
  vramBytes: number;
  impostorVramBytes: number;
  speciesTris: Record<BiomeTreeSpecies, [number, number, number]>;
}

export interface BiomeSystem {
  group: THREE.Group;
  stats(): BiomeStats;
  update(camera: THREE.Camera, opts: BiomeOptions): void;
  dispose(): void;
}

const LEAF_QUADS: Record<'palm' | 'fanPalm' | 'pine' | 'tropical', [number, number]> = {
  palm: [0, 0], fanPalm: [1, 0], pine: [0, 1], tropical: [1, 1],
};
const UNDER_QUADS: Record<'sagebrush' | 'palmSkirt' | 'pinFlowers' | 'agave', [number, number]> = {
  sagebrush: [0, 0], palmSkirt: [1, 0], pinFlowers: [0, 1], agave: [1, 1],
};
const LOD_COLORS = [0x22ee66, 0xffd426, 0xff7b1f, 0xee2244] as const;

const { heightToNormal } = hyperTexturePainters;

function clamp01(v: number): number { return v < 0 ? 0 : v > 1 ? 1 : v; }
function lerp(a: number, b: number, t: number): number { return a + (b - a) * t; }
function smoothstepCpu(e0: number, e1: number, x: number): number {
  const t = clamp01((x - e0) / Math.max(1e-6, e1 - e0));
  return t * t * (3 - 2 * t);
}
function makeRng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function mkTex(data: Uint8Array, size: number, name: string, srgb: boolean, repeat: boolean): THREE.DataTexture {
  const t = new THREE.DataTexture(data, size, size, THREE.RGBAFormat, THREE.UnsignedByteType);
  t.name = name;
  t.wrapS = repeat ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping;
  t.wrapT = repeat ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping;
  t.generateMipmaps = true;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.magFilter = THREE.LinearFilter;
  t.anisotropy = 4;
  t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  t.needsUpdate = true;
  return t;
}

function* bakeBiomeBark(kind: 'palm' | 'pine' | 'snag', size: number): Steps<BarkTextureSet> {
  const albedo = new Uint8Array(size * size * 4);
  const rough = new Uint8Array(size * size * 4);
  const height = new Float32Array(size * size);
  if (kind === 'palm') {
    const gWarp = tileFbmGrid(size, 4, 2, 701);
    yield 'bark';
    const gFiber = tileFbmGrid(size, 14, 3, 709, 3, 1, true, false);
    yield 'bark';
    for (let y = 0; y < size; y++) {
      if (y % 8 === 7) yield 'bark';
      const v = y / size, row = y * size;
      for (let x = 0; x < size; x++) {
        const i = row + x, o = i * 4;
        const ring = Math.pow(Math.abs(Math.sin((v + gWarp[i] * 0.04) * Math.PI * 18)), 0.45);
        const fiber = gFiber[i];
        const h = clamp01(ring * 0.68 + fiber * 0.32);
        const cav = smoothstepCpu(0.18, 0.78, h);
        albedo[o] = lerp(68, 138, cav) * (0.88 + fiber * 0.22);
        albedo[o + 1] = lerp(58, 120, cav) * (0.88 + fiber * 0.22);
        albedo[o + 2] = lerp(46, 98, cav) * (0.88 + fiber * 0.22);
        height[i] = h;
        albedo[o + 3] = 255;
        rough[o] = rough[o + 1] = rough[o + 2] = 228;
        rough[o + 3] = 255;
      }
    }
  } else if (kind === 'pine') {
    const gWarp = tileFbmGrid(size, 4, 3, 809);
    yield 'bark';
    const gF2 = tileFbmGrid(size, 5, 2, 811);
    yield 'bark';
    const gMicro = tileFbmGrid(size, 16, 2, 821);
    yield 'bark';
    for (let y = 0; y < size; y++) {
      if (y % 8 === 7) yield 'bark';
      const v = y / size, row = y * size;
      for (let x = 0; x < size; x++) {
        const u = x / size, i = row + x, o = i * 4;
        const warp = gWarp[i] * 0.14;
        const f1 = Math.abs(Math.sin((u + warp) * Math.PI * 9));
        const f2 = Math.abs(Math.sin((v + warp * 0.6) * Math.PI * 7 + gF2[i] * 2.1));
        const plate = smoothstepCpu(0.12, 0.42, f1 * f2);
        const micro = gMicro[i];
        const h = clamp01(plate * 0.78 + micro * 0.22);
        albedo[o] = lerp(38, 124, plate) * (0.84 + micro * 0.28);
        albedo[o + 1] = lerp(26, 78, plate) * (0.84 + micro * 0.28);
        albedo[o + 2] = lerp(19, 50, plate) * (0.84 + micro * 0.28);
        height[i] = h;
        albedo[o + 3] = 255;
        rough[o] = rough[o + 1] = rough[o + 2] = 228;
        rough[o + 3] = 255;
      }
    }
  } else {
    const gGrain = tileFbmGrid(size, 14, 3, 907, 2, 0.5, true, true);
    yield 'bark';
    for (let y = 0; y < size; y++) {
      if (y % 8 === 7) yield 'bark';
      const v = y / size, row = y * size;
      const char = smoothstepCpu(0.0, 0.35, v) * 0.28;
      for (let x = 0; x < size; x++) {
        const u = x / size, i = row + x, o = i * 4;
        const grain = gGrain[i];
        const split = Math.pow(Math.abs(Math.sin(u * Math.PI * 16 + grain * 2.4)), 0.4);
        const h = clamp01(split * 0.7 + grain * 0.3);
        const base = lerp(52, 128, h) * (1 - char);
        albedo[o] = base * 1.02;
        albedo[o + 1] = base * 0.96;
        albedo[o + 2] = base * 0.89;
        height[i] = h;
        albedo[o + 3] = 255;
        rough[o] = rough[o + 1] = rough[o + 2] = 228;
        rough[o + 3] = 255;
      }
    }
  }
  const str = kind === 'pine' ? 6.8 : kind === 'palm' ? 5.6 : 6.0;
  return {
    albedo: mkTex(albedo, size, `biome:bark-alb-${kind}`, true, true),
    normal: mkTex(heightToNormal(height, size, str, true), size, `biome:bark-nrm-${kind}`, false, true),
    roughness: mkTex(rough, size, `biome:bark-rgh-${kind}`, false, true),
  };
}

interface RawTile { albedo: Uint8Array; normal: Uint8Array; data: Uint8Array; size: number }

function paintLine(
  alb: Uint8Array, hgt: Float32Array, dat: Uint8Array, size: number,
  x0: number, y0: number, x1: number, y1: number, r0: number, r1: number,
  rgb: [number, number, number], sss = 0.05,
): void {
  const steps = Math.max(8, Math.ceil(Math.hypot(x1 - x0, y1 - y0) * 1.6));
  for (let s = 0; s <= steps; s++) {
    const t = s / steps;
    const cx = lerp(x0, x1, t), cy = lerp(y0, y1, t), r = lerp(r0, r1, t);
    const ri = Math.ceil(r + 1);
    for (let dy = -ri; dy <= ri; dy++) {
      const py = Math.round(cy + dy);
      if (py < 0 || py >= size) continue;
      for (let dx = -ri; dx <= ri; dx++) {
        const px = Math.round(cx + dx);
        if (px < 0 || px >= size) continue;
        const d = Math.sqrt(dx * dx + dy * dy);
        if (d > r + 0.6) continue;
        const a = 1 - smoothstepCpu(Math.max(0, r - 0.5), r + 0.6, d);
        const idx = py * size + px, o = idx * 4;
        const dome = Math.sqrt(Math.max(0, 1 - Math.min(1, d / Math.max(0.5, r)) ** 2));
        alb[o] = Math.round(lerp(alb[o], rgb[0] * (0.7 + dome * 0.35), a));
        alb[o + 1] = Math.round(lerp(alb[o + 1], rgb[1] * (0.7 + dome * 0.35), a));
        alb[o + 2] = Math.round(lerp(alb[o + 2], rgb[2] * (0.7 + dome * 0.35), a));
        alb[o + 3] = Math.round(Math.max(alb[o + 3], a * 255));
        hgt[idx] = Math.max(hgt[idx], 0.35 + dome * 0.45);
        dat[o] = Math.round(lerp(dat[o], sss * 255, a));
        dat[o + 1] = 195; dat[o + 2] = 200; dat[o + 3] = 255;
      }
    }
  }
}

function* bakeBiomeTile(
  kind: 'palm' | 'fanPalm' | 'pine' | 'tropical' | 'sagebrush' | 'palmSkirt' | 'pinFlowers' | 'agave',
  size: number,
): Steps<RawTile> {
  const alb = new Uint8Array(size * size * 4);
  const dat = new Uint8Array(size * size * 4);
  const hgt = new Float32Array(size * size);
  for (let i = 0; i < size * size; i++) { dat[i * 4] = 185; dat[i * 4 + 1] = 195; dat[i * 4 + 2] = 200; dat[i * 4 + 3] = 255; }
  const rng = makeRng(kind.charCodeAt(0) * 997 + kind.charCodeAt(1) * 31 + 17);

  if (kind === 'palm' || kind === 'palmSkirt') {
    const dry = kind === 'palmSkirt';
    const cx = size * 0.5;
    paintLine(alb, hgt, dat, size, cx, size * 0.02, cx, size * 0.94, size * 0.022, size * 0.005, dry ? [96, 72, 42] : [92, 108, 48], 0.15);
    const pairs = dry ? 20 : 28;
    for (let i = 0; i < pairs; i++) {
      yield 'leaves';
      const t = 0.06 + (i / (pairs - 1)) * 0.88;
      const sy = t * size;
      const env = Math.sin(clamp01(t * 0.92 + 0.08) * Math.PI);
      const len = size * (0.44 * Math.pow(env, 0.58) + 0.06);
      for (const side of [-1, 1]) {
        const ang = side * (1.28 - t * 0.52) + (rng() - 0.5) * 0.08;
        const ex = cx + Math.sin(ang) * len;
        const ey = sy + Math.cos(ang) * len * 0.52 + size * 0.03;
        const gVar = 0.82 + rng() * 0.30;
        const rgb: [number, number, number] = dry
          ? [122 * gVar, 94 * gVar, 54 * gVar]
          : [lerp(48, 92, t) * gVar, lerp(78, 122, t) * gVar, lerp(30, 44, t) * gVar];
        paintLine(alb, hgt, dat, size, cx, sy, ex, ey, size * 0.015 * (0.65 + 0.35 * env), size * 0.004, rgb, dry ? 0.25 : 0.78);
      }
    }
  } else if (kind === 'fanPalm') {
    const cx = size * 0.5, cy = size * 0.22;
    const rays = 19;
    for (let i = 0; i < rays; i++) {
      yield 'leaves';
      const f = i / (rays - 1);
      const ang = -Math.PI * 0.44 + f * Math.PI * 0.88;
      const len = size * (0.68 - Math.abs(f - 0.5) * 0.28);
      const ex = cx + Math.sin(ang) * len, ey = cy + Math.cos(ang) * len;
      const steps = Math.max(24, Math.ceil(len));
      for (let s = 0; s <= steps; s++) {
        const t = s / steps;
        const w = lerp(size * 0.016, size * 0.036, Math.sin(t * Math.PI * 0.78)) * (t > 0.76 ? (1 - t) / 0.24 : 1);
        const px = lerp(cx, ex, t), py = lerp(cy, ey, t);
        const nx = -Math.cos(ang), ny = Math.sin(ang);
        const ri = Math.ceil(w + 1);
        for (let k = -ri; k <= ri; k++) {
          const fx = Math.round(px + nx * k), fy = Math.round(py + ny * k);
          if (fx < 1 || fx >= size - 1 || fy < 1 || fy >= size - 1) continue;
          const idx = fy * size + fx, o = idx * 4;
          const fold = Math.abs(k) / Math.max(1, w);
          const shade = lerp(0.58, 1.05, fold) * lerp(0.75, 1.08, t);
          alb[o] = Math.round(clamp01((62 * shade) / 255) * 255);
          alb[o + 1] = Math.round(clamp01((92 * shade) / 255) * 255);
          alb[o + 2] = Math.round(clamp01((42 * shade) / 255) * 255);
          alb[o + 3] = 255;
          hgt[idx] = 0.35 + fold * 0.55;
          dat[o] = Math.round(lerp(0.28, 0.74, t) * 255);
        }
      }
    }
    paintLine(alb, hgt, dat, size, cx, size * 0.02, cx, cy + size * 0.04, size * 0.03, size * 0.022, [88, 96, 48], 0.1);
  } else if (kind === 'pine') {
    // A bough from above: the wood up the middle, side shoots off it, and a brush of needles along every one.
    const cx = size * 0.5, k = size / 256;
    const brush = (x0: number, y0: number, ang: number, len: number, count: number, tip: number): void => {
      for (let i = 0; i < count; i++) {
        const t = (i + 0.5) / count, bx = x0 + Math.sin(ang) * len * t, by = y0 + Math.cos(ang) * len * t;
        const na = ang + (i % 2 ? 1 : -1) * (0.3 + rng() * 0.75), nl = size * (0.066 + rng() * 0.05), v = 0.78 + rng() * 0.38, light = lerp(0.2, 1, t * tip);
        paintLine(alb, hgt, dat, size, bx, by, bx + Math.sin(na) * nl, by + Math.cos(na) * nl, 2.7 * k, 1.1 * k, [lerp(40, 82, light) * v, lerp(62, 104, light) * v, lerp(32, 52, light) * v], 0.58);
      }
    };
    paintLine(alb, hgt, dat, size, cx, 0, cx, size * 0.84, size * 0.02, size * 0.008, [58, 42, 30], 0.05);
    const pairs = 7;
    for (let s = 0; s < pairs; s++) {
      yield 'leaves';
      for (const side of [-1, 1]) {
        const t = s / (pairs - 1), y = size * (0.08 + t * 0.62 + side * 0.022);
        const ang = side * lerp(1.12, 0.5, t) + (rng() - 0.5) * 0.16, len = size * (0.2 + 0.2 * Math.sin((0.2 + t * 0.62) * Math.PI)) * (0.88 + rng() * 0.2);
        paintLine(alb, hgt, dat, size, cx, y, cx + Math.sin(ang) * len, y + Math.cos(ang) * len, size * 0.01, size * 0.004, [62, 46, 32], 0.04);
        brush(cx, y, ang, len, 34, 1);
      }
    }
    yield 'leaves';
    brush(cx, size * 0.05, 0, size * 0.83, 74, 0.8);
  } else if (kind === 'tropical') {
    const cx = size * 0.5;
    for (let y = 0; y < size; y++) {
      if (y % 8 === 7) yield 'leaves';
      const ly = y / size;
      for (let x = 0; x < size; x++) {
        const lx = (x / size - 0.5) * 2;
        if (ly < 0.08 || ly > 0.96) continue;
        const t = (ly - 0.08) / 0.88;
        const lobe = Math.sin(Math.pow(t, 0.72) * Math.PI) * 0.88;
        const dist = Math.abs(lx);
        if (dist > lobe) continue;
        const sl = Math.sin((t * 6.5 - dist * 1.4) * Math.PI);
        if (dist > 0.18 && sl > 0.52 && t > 0.18 && t < 0.86) continue;
        const midrib = smoothstepCpu(0.05, 0.0, dist);
        const sec = Math.pow(Math.abs(Math.sin((t * 6.5 - dist * 1.4) * Math.PI)), 8);
        const idx = y * size + x, o = idx * 4;
        const shade = lerp(0.72, 1.08, t) * (1 - dist * 0.22);
        alb[o] = Math.round(clamp01((lerp(36, 72, midrib + sec * 0.35) * shade) / 255) * 255);
        alb[o + 1] = Math.round(clamp01((lerp(82, 126, midrib + sec * 0.35) * shade) / 255) * 255);
        alb[o + 2] = Math.round(clamp01((lerp(32, 54, midrib + sec * 0.35) * shade) / 255) * 255);
        alb[o + 3] = 255;
        hgt[idx] = 0.45 + midrib * 0.45 + sec * 0.12;
        dat[o] = Math.round(lerp(0.65, 0.22, midrib) * 255);
      }
    }
    paintLine(alb, hgt, dat, size, cx, size * 0.01, cx, size * 0.45, size * 0.02, size * 0.012, [46, 86, 36], 0.12);
  } else if (kind === 'sagebrush') {
    const cx = size * 0.5;
    paintLine(alb, hgt, dat, size, cx, size * 0.04, cx + size * 0.03, size * 0.72, size * 0.016, size * 0.005, [76, 68, 56], 0.04);
    for (let b = 0; b < 9; b++) {
      yield 'leaves';
      const t = 0.20 + (b / 8) * 0.62;
      const ang = (b % 2 === 0 ? 1 : -1) * (0.45 + rng() * 0.55);
      const len = size * (0.20 + rng() * 0.22);
      const ex = cx + Math.sin(ang) * len, ey = t * size + Math.cos(ang) * len * 0.55;
      paintLine(alb, hgt, dat, size, cx, t * size, ex, ey, size * 0.008, size * 0.003, [82, 74, 62], 0.04);
      for (let k = 0; k < 10; k++) {
        const kt = 0.3 + rng() * 0.7;
        const lx = lerp(cx, ex, kt) + (rng() - 0.5) * size * 0.09, ly = lerp(t * size, ey, kt) + (rng() - 0.5) * size * 0.09;
        const la = rng() * Math.PI * 2, ll = size * (0.04 + rng() * 0.035), s = 0.8 + rng() * 0.32;
        paintLine(alb, hgt, dat, size, lx, ly, lx + Math.cos(la) * ll, ly + Math.sin(la) * ll, size * 0.014, size * 0.006, [98 * s, 108 * s, 82 * s], 0.42);
      }
    }
  } else if (kind === 'pinFlowers') {
    for (let i = 0; i < 18; i++) {
      const fx = size * (0.14 + rng() * 0.72), fy = size * (0.20 + rng() * 0.68);
      paintLine(alb, hgt, dat, size, fx, fy - size * 0.14, fx, fy, 1.0, 0.8, [72, 92, 42], 0.3);
      const isY = i % 3 === 0, r = size * (0.022 + rng() * 0.014);
      for (let dy = -Math.ceil(r); dy <= Math.ceil(r); dy++) for (let dx = -Math.ceil(r); dx <= Math.ceil(r); dx++) {
        if (Math.hypot(dx, dy) > r) continue;
        const px = Math.round(fx + dx), py = Math.round(fy + dy);
        if (px < 1 || px >= size - 1 || py < 1 || py >= size - 1) continue;
        const o = (py * size + px) * 4;
        alb[o] = isY ? 228 : 238; alb[o + 1] = isY ? 196 : 236; alb[o + 2] = isY ? 98 : 224; alb[o + 3] = 255;
      }
    }
  } else {
    for (let y = 0; y < size; y++) {
      if (y % 8 === 7) yield 'leaves';
      const t = y / size, w = (1 - Math.pow(t, 1.25)) * 0.42;
      for (let x = 0; x < size; x++) {
        const dx = Math.abs(x / size - 0.5);
        if (dx > w) continue;
        const rim = dx > w * 0.82 ? 1 : 0, idx = y * size + x, o = idx * 4, shade = lerp(0.58, 1.08, t);
        alb[o] = Math.round(clamp01(((rim ? 148 : 66) * shade) / 255) * 255);
        alb[o + 1] = Math.round(clamp01(((rim ? 156 : 102) * shade) / 255) * 255);
        alb[o + 2] = Math.round(clamp01(((rim ? 126 : 86) * shade) / 255) * 255);
        alb[o + 3] = 255;
        hgt[idx] = 0.25 + (1 - dx / Math.max(0.01, w)) * 0.55;
        dat[o] = 120;
      }
    }
  }
  yield 'leaves';
  dilateAlphaBleed(alb, size, 12, 20);
  yield 'edges';
  return { albedo: alb, normal: heightToNormal(hgt, size, 4.2, false), data: dat, size };
}

function packQuad(tiles: [RawTile, RawTile, RawTile, RawTile], prefix: string): FoliageAtlasSet {
  const ts = tiles[0].size, full = ts * 2;
  const alb = new Uint8Array(full * full * 4), nrm = new Uint8Array(full * full * 4), dat = new Uint8Array(full * full * 4);
  const offs: [number, number][] = [[0, 0], [ts, 0], [0, ts], [ts, ts]];
  for (let i = 0; i < 4; i++) {
    const [ox, oy] = offs[i], src = tiles[i];
    for (let y = 0; y < ts; y++) {
      const dst = ((oy + y) * full + ox) * 4, sr = y * ts * 4;
      alb.set(src.albedo.subarray(sr, sr + ts * 4), dst);
      nrm.set(src.normal.subarray(sr, sr + ts * 4), dst);
      dat.set(src.data.subarray(sr, sr + ts * 4), dst);
    }
  }
  return { albedo: mkTex(alb, full, `${prefix}-alb`, true, false), normal: mkTex(nrm, full, `${prefix}-nrm`, false, false), data: mkTex(dat, full, `${prefix}-dat`, false, false) };
}

/** Step-by-step version of {@link buildBiomeTextureLibrary} so callers can yield between texture-bake slices. */
export function* buildBiomeTextureLibrarySteps(barkSize = 256, leafSize = 256): Steps<BiomeTextureLibrary> {
  const palmBark = yield* bakeBiomeBark('palm', barkSize);
  const pineBark = yield* bakeBiomeBark('pine', barkSize);
  const snagBark = yield* bakeBiomeBark('snag', barkSize);
  const leafAtlas = packQuad([
    yield* bakeBiomeTile('palm', leafSize),
    yield* bakeBiomeTile('fanPalm', leafSize),
    yield* bakeBiomeTile('pine', leafSize),
    yield* bakeBiomeTile('tropical', leafSize),
  ], 'biome:leaf-atlas');
  const uSize = Math.max(128, Math.round(leafSize * 0.75));
  const underAtlas = packQuad([
    yield* bakeBiomeTile('sagebrush', uSize),
    yield* bakeBiomeTile('palmSkirt', uSize),
    yield* bakeBiomeTile('pinFlowers', uSize),
    yield* bakeBiomeTile('agave', uSize),
  ], 'biome:under-atlas');
  const allTextures = [
    palmBark.albedo, palmBark.normal, palmBark.roughness, pineBark.albedo, pineBark.normal, pineBark.roughness,
    snagBark.albedo, snagBark.normal, snagBark.roughness, leafAtlas.albedo, leafAtlas.normal, leafAtlas.data,
    underAtlas.albedo, underAtlas.normal, underAtlas.data,
  ];
  const vramBytes = allTextures.reduce((sum, t) => sum + Math.round(t.image.width * t.image.height * 4 * (4 / 3)), 0);
  return { palmBark, pineBark, snagBark, leafAtlas, underAtlas, vramBytes, allTextures, dispose() { for (const t of allTextures) t.dispose(); } };
}

export function buildBiomeTextureLibrary(barkSize = 256, leafSize = 256): BiomeTextureLibrary {
  return allAtOnce(buildBiomeTextureLibrarySteps(barkSize, leafSize));
}

function remapQuad(geo: THREE.BufferGeometry, q: readonly [number, number]): void {
  const inset = 0.015, span = 0.5 - inset * 2;
  const ox = q[0] * 0.5 + inset, oy = q[1] * 0.5 + inset;
  const u = geo.attributes.uv as THREE.BufferAttribute;
  for (let i = 0; i < u.count; i++) u.setXY(i, ox + u.getX(i) * span, oy + u.getY(i) * span);
}

function buildTube(pts: THREE.Vector3[], rads: number[], segs: number, uTile = 1.5, vTile = 0.6): THREE.BufferGeometry {
  const n = pts.length;
  const pos: number[] = [], nrm: number[] = [], uvs: number[] = [], idx: number[] = [];
  const tan = new THREE.Vector3(), n0 = new THREE.Vector3(1, 0, 0), bi = new THREE.Vector3(), prev = new THREE.Vector3(0, 1, 0), tmp = new THREE.Vector3(), qq = new THREE.Quaternion();
  const arc = new Float32Array(n);
  for (let i = 1; i < n; i++) arc[i] = arc[i - 1] + pts[i].distanceTo(pts[i - 1]);
  for (let i = 0; i < n; i++) {
    if (i === 0) tan.subVectors(pts[1], pts[0]);
    else if (i === n - 1) tan.subVectors(pts[n - 1], pts[n - 2]);
    else tan.subVectors(pts[i + 1], pts[i - 1]);
    tan.normalize();
    if (i === 0) n0.crossVectors(tan, Math.abs(tan.y) < 0.9 ? new THREE.Vector3(0, 1, 0) : new THREE.Vector3(1, 0, 0)).normalize();
    else { qq.setFromUnitVectors(prev, tan); n0.applyQuaternion(qq).normalize(); }
    prev.copy(tan);
    bi.crossVectors(tan, n0).normalize();
    const r = rads[i];
    for (let s = 0; s <= segs; s++) {
      const u = s / segs, a = u * Math.PI * 2;
      tmp.copy(n0).multiplyScalar(Math.cos(a)).addScaledVector(bi, Math.sin(a));
      pos.push(pts[i].x + tmp.x * r, pts[i].y + tmp.y * r, pts[i].z + tmp.z * r);
      nrm.push(tmp.x, tmp.y, tmp.z);
      uvs.push(u * uTile, arc[i] * vTile);
    }
  }
  const ring = segs + 1;
  for (let i = 0; i < n - 1; i++) for (let s = 0; s < segs; s++) {
    const a = i * ring + s; idx.push(a, a + ring, a + 1, a + 1, a + ring, a + ring + 1);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  g.setIndex(idx);
  return g;
}

function buildFrond(width: number, length: number, droop: number, vFold: number, segL: number): THREE.BufferGeometry {
  const segW = 2;
  const pos: number[] = [], uvs: number[] = [], idx: number[] = [];
  for (let iz = 0; iz <= segL; iz++) {
    const v = iz / segL, z = v * length;
    const yBase = Math.sin(v * Math.PI * 0.65) * (length * 0.24) - droop * v * v;
    for (let ix = 0; ix <= segW; ix++) {
      const u = ix / segW, wing = Math.abs(u - 0.5) * 2;
      pos.push((u - 0.5) * width, yBase - wing * vFold, z);
      uvs.push(u, v);
    }
  }
  for (let iz = 0; iz < segL; iz++) for (let ix = 0; ix < segW; ix++) {
    const a = iz * 3 + ix; idx.push(a, a + 3, a + 1, a + 1, a + 3, a + 4);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

function tagBiome(
  raw: THREE.BufferGeometry,
  leafMask: number,
  maxH: number,
  aoFn: (x: number, y: number, z: number) => number,
  quad?: readonly [number, number],
  /** Middle of the crown: leaves are lit by where they are on it, so flat cards read as one soft mass. */
  roundY?: number,
): THREE.BufferGeometry {
  const g = raw.index ? raw.toNonIndexed() : raw.clone();
  if (quad) remapQuad(g, quad);
  const pos = g.attributes.position as THREE.BufferAttribute, nrm = g.attributes.normal as THREE.BufferAttribute;
  const n = pos.count, col = new Float32Array(n * 3), fol = new Float32Array(n * 4), out = new THREE.Vector3(), own = new THREE.Vector3();
  for (let i = 0; i < n; i++) {
    const px = pos.getX(i), py = pos.getY(i), pz = pos.getZ(i);
    const ao = Math.max(0.26, Math.min(1.0, aoFn(px, py, pz)));
    col[i * 3] = ao; col[i * 3 + 1] = ao; col[i * 3 + 2] = ao;
    if (roundY !== undefined) {
      out.set(px, (py - roundY) * 0.7 + 0.8, pz).normalize().multiplyScalar(0.75).addScaledVector(own.fromBufferAttribute(nrm, i), 0.35).normalize();
      nrm.setXYZ(i, out.x, out.y, out.z);
    }
    fol[i * 4] = leafMask; fol[i * 4 + 1] = clamp01(py / Math.max(1, maxH));
    // How far out on its branch: by place alone, so needles move with the wood they grow on (see the wind in `makeMat`).
    fol[i * 4 + 2] = clamp01(Math.hypot(px, pz) / 4.5); fol[i * 4 + 3] = ao;
  }
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setAttribute('aFoliage', new THREE.Float32BufferAttribute(fol, 4));
  return g;
}

/** A point `t` along a line of points (0 its start, 1 its end), and on past the end the way it was going. */
function along(path: readonly THREE.Vector3[], t: number, out = new THREE.Vector3()): THREE.Vector3 {
  const n = path.length - 1, i = Math.max(0, Math.min(n - 1, Math.floor(t * n)));
  return out.copy(path[i + 1]).sub(path[i]).multiplyScalar(t * n - i).add(path[i]);
}

/**
 * Needles on a branch: a sheet whose middle line is the wood itself, from `from` to `to` along `path`, so there is no
 * place for a gap. `roll` turns it about the branch and `fold` lifts its edges, a share of its width (only with `segW` 2:
 * without a middle row the whole sheet would leave the wood).
 */
function buildSpray(path: readonly THREE.Vector3[], from: number, to: number, width: number, roll: number, fold: number, segL: number, segW: 1 | 2): THREE.BufferGeometry {
  const pos: number[] = [], uvs: number[] = [], idx: number[] = [];
  const dir = path[path.length - 1].clone().sub(path[0]).normalize(), up = new THREE.Vector3(0, 1, 0);
  const side = new THREE.Vector3().crossVectors(Math.abs(dir.y) > 0.9 ? new THREE.Vector3(1, 0, 0) : up, dir).normalize().applyAxisAngle(dir, roll);
  const over = new THREE.Vector3().crossVectors(dir, side), p = new THREE.Vector3();
  for (let iz = 0; iz <= segL; iz++) for (let ix = 0; ix <= segW; ix++) {
    const u = ix / segW, v = iz / segL, w = (u - 0.5) * width;
    along(path, lerp(from, to, v), p).addScaledVector(side, w).addScaledVector(over, Math.abs(w) * fold);
    pos.push(p.x, p.y, p.z);
    uvs.push(u, v);
  }
  const row = segW + 1;
  for (let iz = 0; iz < segL; iz++) for (let ix = 0; ix < segW; ix++) { const a = iz * row + ix; idx.push(a, a + row, a + 1, a + 1, a + row, a + row + 1); }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

/** A branch far off: three sides that run to a point. */
function buildSpike(from: THREE.Vector3, to: THREE.Vector3, r: number): THREE.BufferGeometry {
  const g = buildTube([from, to], [r, 0.001], 3, 1, 0.6);
  g.setIndex([0, 4, 1, 1, 5, 2, 2, 6, 3]);
  return g;
}

/**
 * A pine: one skeleton of boughs climbing round the trunk, whatever the distance. Further off some boughs drop out and
 * the rest carry wider sprays, but every spray lies along a branch that is drawn. `thick` is the thinnest wood, for a
 * picture whose pixels are bigger than a branch.
 */
function buildPine(slim: boolean, lod: 0 | 1 | 2, thick = 0): THREE.BufferGeometry {
  const rng = makeRng(slim ? 7411 : 1949), parts: THREE.BufferGeometry[] = [];
  const H = slim ? 18.2 : 16.5, crownY = slim ? 7.4 : 6.2, top = -0.35 + H * 0.96, middle = lerp(crownY, H, 0.42);
  const add = (g: THREE.BufferGeometry, leaf: 0 | 1, ao: (x: number, y: number, z: number) => number): void => {
    parts.push(leaf ? tagBiome(g, 1, H, ao, LEAF_QUADS.pine, middle) : tagBiome(g, 0, H, ao));
    g.dispose();
  };
  const trunk: THREE.Vector3[] = [], girth: number[] = [], rings = lod === 2 ? 4 : 7;
  for (let i = 0; i <= rings; i++) {
    const t = i / rings;
    trunk.push(new THREE.Vector3(Math.sin(t * (slim ? 3.2 : 2.5)) * (slim ? 0.36 : 0.16), lerp(-0.35, top, t), Math.cos(t * 2.0) * (slim ? 0.22 : 0.12)));
    girth.push(Math.max(thick, (slim ? 0.37 : 0.42) * Math.pow(1 - t * 0.9, 0.85) + (t < 0.12 ? (0.12 - t) * 0.9 : 0)));
  }
  const trunkAt = (y: number): THREE.Vector3 => along(trunk, (y + 0.35) / (top + 0.35));
  add(buildTube(trunk, girth, lod === 0 ? 8 : lod === 1 ? 6 : 4, 1.8, 0.55), 0, (_x, y) => 0.45 + clamp01(y / 2.2) * 0.55);

  // Dead stubs below the crown.
  if (lod === 0) for (let d = 0; d < 5; d++) {
    const a = d * 2.3 + rng() * 0.6, l = 0.75 + rng() * 0.9, from = trunkAt((slim ? 3.2 : 2.6) + d * 0.8);
    add(buildTube([from, new THREE.Vector3(from.x + Math.cos(a) * l, from.y - 0.18, from.z + Math.sin(a) * l)], [Math.max(thick, 0.055), 0.015], 3), 0, () => 0.65);
  }

  const reach = slim ? 2.35 : 3.1, boughs = 30, shade = (x: number, y: number, z: number): number => 0.46 + clamp01(Math.hypot(x, z) / 3.4) * 0.32 + clamp01((y - crownY) / (H - crownY)) * 0.3;
  for (let i = 0; i < boughs; i++) {
    const f = i / (boughs - 1), yaw = i * 2.39996 + (rng() - 0.5) * 0.5, rise = -0.1 + f * f * 0.95 + (rng() - 0.5) * 0.22, size = 0.8 + rng() * 0.4;
    // Two in three, then every other: the golden angle keeps what is left even round the trunk.
    if (lod === 1 ? i % 3 === 1 : lod === 2 && i % 2 === 1) continue;
    const len = (0.75 + reach * (0.66 + 0.34 * Math.sin(Math.min(1, f / 0.34) * Math.PI * 0.5)) * Math.pow(1 - f * 0.94, 0.55)) * size;
    const root = trunkAt(lerp(crownY, top - 0.5, Math.pow(f, 0.92)));
    const tip = root.clone().add(new THREE.Vector3(Math.cos(yaw) * Math.cos(rise), Math.sin(rise), Math.sin(yaw) * Math.cos(rise)).multiplyScalar(len));
    const path = lod === 0 ? [root, root.clone().lerp(tip, 0.5).add(new THREE.Vector3(0, -0.055 * len, 0)), tip] : [root, tip];
    const w = 0.105 - f * 0.05;
    add(lod === 2 ? buildSpike(root, tip, Math.max(thick, w)) : buildTube(path, path.map((_, k) => Math.max(thick * (1 - k * 0.2), w * (1 - (k / (path.length - 1)) * 0.8))), 3), 0, () => 0.56 + f * 0.3);
    const wide = (0.62 + len * 0.6) * (lod === 0 ? 1 : lod === 1 ? 1.36 : 1.6), turn = (rng() - 0.5) * 0.3;
    // Two sheets crossed along the wood: something to see from the side as well as from above.
    add(buildSpray(path, 0.1, 1.16, wide, 0.52 + turn, lod === 2 ? 0 : 0.12, lod === 0 ? 2 : 1, lod === 2 ? 1 : 2), 1, shade);
    add(buildSpray(path, 0.24, 1.22, wide * 0.92, -0.56 + turn, lod === 2 ? 0 : 0.1, lod === 0 ? 2 : 1, lod === 2 ? 1 : 2), 1, shade);
    if (lod === 0) add(buildSpray(path, 0.42, 1.12, wide * 0.6, 1.45 + turn, 0, 1, 2), 1, shade);
  }
  // The leader, on the end of the trunk.
  const lead = [trunkAt(top - 1.7), trunk[rings]], sheets = lod === 0 ? 3 : 2;
  for (let k = 0; k < sheets; k++) add(buildSpray(lead, 0, 1.55, 1.9, (k / sheets) * Math.PI, 0, 1, lod === 2 ? 1 : 2), 1, shade);
  const merged = mergeGeometries(parts, false)!;
  parts.forEach((p) => p.dispose());
  merged.computeBoundingSphere();
  return merged;
}

export interface BiomeSpeciesGeometry {
  species: BiomeTreeSpecies;
  lod: [THREE.BufferGeometry, THREE.BufferGeometry, THREE.BufferGeometry];
  /** What the far-off picture is taken of. A pine's branches are thicker there, or they would fall between its pixels. */
  far: THREE.BufferGeometry;
  tris: [number, number, number];
  height: number;
  radius: number;
  centerY: number;
}

export function buildBiomeSpeciesGeometry(species: BiomeTreeSpecies, variant: 0 | 1 = 0): BiomeSpeciesGeometry {
  const isVar = variant === 1;
  const buildLod = (lodIdx: 0 | 1 | 2): THREE.BufferGeometry => {
    if (species === 'pine') return buildPine(isVar, lodIdx);
    const rng = makeRng(species.charCodeAt(0) * 193 + species.charCodeAt(1) * 71 + 31 + (isVar ? 5471 : 0));
    const parts: THREE.BufferGeometry[] = [];
    const segs = lodIdx === 0 ? 8 : lodIdx === 1 ? 6 : 5;

    if (species === 'snag') {
      const H = isVar ? 10.6 : 12.2;
      const tPts = isVar
        ? [new THREE.Vector3(0, -0.35, 0), new THREE.Vector3(-0.26, 2.2, 0.15), new THREE.Vector3(0.18, 4.8, -0.12), new THREE.Vector3(0.45, 7.6, 0.20), new THREE.Vector3(0.62, 9.5, 0.15)]
        : [new THREE.Vector3(0, -0.35, 0), new THREE.Vector3(0.14, 2.4, -0.1), new THREE.Vector3(-0.18, 5.2, 0.16), new THREE.Vector3(0.12, 8.0, -0.12), new THREE.Vector3(-0.08, 10.6, 0.08)];
      const tr = buildTube(tPts, [0.46, 0.34, 0.24, 0.14, 0.05], segs, 1.5, 0.6);
      parts.push(tagBiome(tr, 0, H, (_x, y) => 0.42 + clamp01(y / 3.0) * 0.56)); tr.dispose();
      const branches = lodIdx === 0 ? 11 : lodIdx === 1 ? 7 : 4;
      for (let i = 0; i < branches; i++) {
        const f = 0.25 + (i / (branches - 1)) * 0.72;
        const org = new THREE.Vector3(isVar ? f * 0.4 : 0, f * H * 0.85, 0);
        const yaw = i * 2.3999 + rng() * 0.5, elev = 0.15 + rng() * 0.65, len = (3.8 - f * 2.2) + rng() * 1.1;
        const dir = new THREE.Vector3(Math.cos(yaw) * Math.cos(elev), Math.sin(elev), Math.sin(yaw) * Math.cos(elev));
        const p1 = org.clone().addScaledVector(dir, len * 0.55).add(new THREE.Vector3(0, 0.25, 0));
        const p2 = org.clone().addScaledVector(dir, len).add(new THREE.Vector3((rng() - 0.5) * 0.6, 0.4, (rng() - 0.5) * 0.6));
        const b = buildTube([org, p1, p2], [0.11 * (1 - f * 0.5), 0.055, 0.015], 3);
        parts.push(tagBiome(b, 0, H, () => 0.52 + f * 0.38)); b.dispose();
        if (lodIdx === 0 && i % 2 === 0) {
          const sb = buildTube([p1, p1.clone().add(new THREE.Vector3(Math.cos(yaw + 0.8) * 1.2, 0.65, Math.sin(yaw + 0.8) * 1.2))], [0.045, 0.012], 3);
          parts.push(tagBiome(sb, 0, H, () => 0.68)); sb.dispose();
        }
      }
    } else if (species === 'palm') {
      const H = isVar ? 12.6 : 11.4;
      const curve = isVar ? 2.15 : 1.35;
      const tPts: THREE.Vector3[] = [], tRad: number[] = [];
      for (let i = 0; i <= 9; i++) {
        const t = i / 9;
        tPts.push(new THREE.Vector3(Math.sin(t * (isVar ? 2.1 : 1.8)) * curve * t, -0.35 + t * H, Math.cos(t * 1.3) * 0.35 * t));
        tRad.push(0.36 * (1 - t * 0.52) + (t < 0.14 ? (0.14 - t) * 1.15 : 0));
      }
      const tr = buildTube(tPts, tRad, segs, 1.5, 0.72);
      parts.push(tagBiome(tr, 0, H, (_x, y) => 0.45 + clamp01(y / 2.2) * 0.55)); tr.dispose();
      const top = tPts[tPts.length - 1];
      const skirtN = lodIdx === 2 ? 0 : 4;
      for (let s = 0; s < skirtN; s++) {
        const g = buildFrond(1.05, 2.35, 2.45, 0.24, 2);
        g.rotateX(0.45); g.rotateY((s / skirtN) * Math.PI * 2 + 0.3); g.translate(top.x, top.y - 0.18, top.z);
        parts.push(tagBiome(g, 2, H, () => 0.56, UNDER_QUADS.palmSkirt)); g.dispose();
      }
      const fCount = lodIdx === 0 ? 14 : lodIdx === 1 ? 10 : 8;
      const segL = lodIdx === 0 ? 4 : lodIdx === 1 ? 3 : 2;
      for (let f = 0; f < fCount; f++) {
        const ring = f < 5 ? 0 : 1, yaw = f * 2.39996 + ring * 0.4;
        const g = buildFrond(ring === 0 ? 1.45 : 1.65, ring === 0 ? 3.6 : 4.5, ring === 0 ? 1.15 : 2.55, 0.26, segL);
        g.rotateX(ring === 0 ? -0.45 : -0.10); g.rotateY(yaw); g.translate(top.x, top.y + (ring === 0 ? 0.18 : 0.0), top.z);
        parts.push(tagBiome(g, 1, H, (_x, py) => 0.62 + clamp01((py - top.y + 1.4) / 2.8) * 0.38, LEAF_QUADS.palm));
        g.dispose();
      }
    } else {
      const H = isVar ? 12.2 : 10.6;
      const tPts: THREE.Vector3[] = [], tRad: number[] = [];
      for (let i = 0; i <= 7; i++) {
        const t = i / 7;
        tPts.push(new THREE.Vector3(Math.sin(t * (isVar ? 2.0 : 1.4)) * (isVar ? 0.95 : 0.55) * t, -0.35 + t * H, 0));
        tRad.push(0.42 * (1 - t * 0.32) + (t > 0.85 ? (t - 0.85) * 0.45 : 0));
      }
      const tr = buildTube(tPts, tRad, segs, 1.8, 0.78);
      parts.push(tagBiome(tr, 0, H, (_x, y) => 0.44 + clamp01(y / 2.0) * 0.56)); tr.dispose();
      const top = tPts[tPts.length - 1];
      const skirtN = lodIdx === 2 ? 0 : 4;
      for (let s = 0; s < skirtN; s++) {
        // Slimmer thatch skirt keeps far fan-palm impostor silhouettes airy instead of dark mushroom caps!
        const gs = buildFrond(0.64, 1.48, 1.9, 0.18, 2);
        gs.rotateX(0.52); gs.rotateY((s / skirtN) * Math.PI * 2 + 0.4); gs.translate(top.x, top.y - 0.18, top.z);
        parts.push(tagBiome(gs, 2, H, () => 0.72, UNDER_QUADS.palmSkirt)); gs.dispose();
      }
      const fCount = lodIdx === 0 ? 14 : lodIdx === 1 ? 10 : 8;
      for (let f = 0; f < fCount; f++) {
        const ring = f < 5 ? 0 : 1, yaw = f * 2.39996 + 0.2;
        const g = buildFrond(2.70, 3.10, ring === 0 ? 0.35 : 1.45, 0.22, lodIdx === 0 ? 2 : 1);
        g.rotateX(ring === 0 ? -0.58 : 0.12); g.rotateY(yaw); g.translate(top.x, top.y + (ring === 0 ? 0.04 : -0.18), top.z);
        parts.push(tagBiome(g, 1, H, (_x, py) => 0.58 + clamp01((py - top.y + 1.2) / 2.6) * 0.42, LEAF_QUADS.fanPalm));
        g.dispose();
      }
    }
    const merged = mergeGeometries(parts, false)!;
    parts.forEach((p) => p.dispose());
    merged.computeBoundingSphere();
    return merged;
  };
  const l0 = buildLod(0), l1 = buildLod(1), l2 = buildLod(2);
  const tc = (g: THREE.BufferGeometry) => (g.index ? g.index.count : g.attributes.position.count) / 3;
  const spec = {
    pine: { height: isVar ? 18.2 : 16.5, radius: 6.4, centerY: 9.2 },
    snag: { height: isVar ? 10.6 : 12.2, radius: 5.0, centerY: 5.5 },
    palm: { height: isVar ? 12.6 : 11.4, radius: 6.2, centerY: 6.6 },
    fanPalm: { height: isVar ? 12.2 : 10.6, radius: 5.2, centerY: 6.0 },
  }[species];
  return { species, lod: [l0, l1, l2], far: species === 'pine' ? buildPine(isVar, 0, 0.13) : l0, tris: [tc(l0), tc(l1), tc(l2)], ...spec };
}

/** Compact 8×8 2-RT hemi-octahedral impostor for distant pine/palm/fanPalm. */
interface BiomeImpostor {
  mesh: THREE.Mesh;
  geometry: THREE.InstancedBufferGeometry;
  poseAttr: THREE.InstancedBufferAttribute;
  metaAttr: THREE.InstancedBufferAttribute;
  vramBytes: number;
  bake(renderer: THREE.WebGPURenderer): void;
  dispose(): void;
}
const BIMP_GRID = 8;

function buildBiomeImpostor(
  sg: BiomeSpeciesGeometry,
  tex: BiomeTextureLibrary,
  bark: BarkTextureSet,
  wind: WindField,
  maxInstances: number,
  cellPx: number,
  shared: { uSunDir: N; uSunCol: N; uWindOn: N; uSnow: N; uSss: N; uDebug: N; uCrossFade: N; uVarOn: N },
): BiomeImpostor {
  const atlasSize = BIMP_GRID * cellPx;
  const mkRt = (name: string) => {
    const rt = new THREE.RenderTarget(atlasSize, atlasSize, { type: THREE.UnsignedByteType, depthBuffer: true });
    rt.texture.minFilter = THREE.LinearFilter; rt.texture.magFilter = THREE.LinearFilter;
    rt.texture.generateMipmaps = false; rt.texture.colorSpace = THREE.NoColorSpace; rt.texture.name = name;
    return rt;
  };
  const albRT = mkRt(`bimp-alb:${sg.species}`);
  const ndRT = mkRt(`bimp-nd:${sg.species}`);
  const lTex = tex.leafAtlas.albedo, uTex = tex.underAtlas.albedo, bTex = bark.albedo;
  const aFol = attribute<'vec4'>('aFoliage', 'vec4'), vCol = attribute<'vec3'>('color', 'vec3');
  // A spray is a dozen or so pixels across in these pictures.
  const mip = Math.max(0, Math.log2((lTex.image as { width: number }).width / 2 / 24));
  const mkBake = (mode: 'alb' | 'nd') => {
    const m = new THREE.MeshBasicNodeMaterial({ side: THREE.DoubleSide });
    m.lights = false;
    m.colorNode = Fn(() => {
      const u0 = uv(), fm = aFol.x;
      const isLeaf = fm.greaterThan(0.5).and(fm.lessThan(1.5)), isUnder = fm.greaterThan(1.5);
      const lS = texture(lTex, u0).level(float(mip)), uS = texture(uTex, u0).level(float(mip)), bS = texture(bTex, u0).level(float(2));
      Discard(isLeaf.and(lS.a.lessThan(0.42)).or(isUnder.and(uS.a.lessThan(0.48))));
      if (mode === 'alb') return vec4(clamp(vCol.mul(select(isUnder, uS.rgb.mul(1.18), select(isLeaf, lS.rgb, bS.rgb.mul(1.22)))), 0.0, 1.0), 1);
      const nrm = normalize(normalLocal), l1 = max(abs(nrm.x).add(abs(nrm.y)).add(abs(nrm.z)), 1e-4);
      return vec4(nrm.x.div(l1).mul(0.5).add(0.5), nrm.z.div(l1).mul(0.5).add(0.5), aFol.w, select(isLeaf.or(isUnder), float(1), float(0)));
    })();
    return m;
  };
  const bMatA = mkBake('alb'), bMatN = mkBake('nd');
  const scA = new THREE.Scene(); scA.add(new THREE.Mesh(sg.far, bMatA));
  const scN = new THREE.Scene(); scN.add(new THREE.Mesh(sg.far, bMatN));
  sg.far.computeBoundingBox();
  const bb = sg.far.boundingBox!;
  const impCenterY = (bb.min.y + bb.max.y) * 0.5;
  const halfY = (bb.max.y - bb.min.y) * 0.5 + 0.35;
  const halfXZ = Math.max(Math.abs(bb.min.x), Math.abs(bb.max.x), Math.abs(bb.min.z), Math.abs(bb.max.z)) + 0.35;
  const impRadius = Math.max(halfXZ, halfY);
  const cam = new THREE.OrthographicCamera(-impRadius, impRadius, impRadius, -impRadius, 0.1, impRadius * 6);
  const dir = new THREE.Vector3(), prevClear = new THREE.Color();
  let baked = false;
  const bake = (renderer: THREE.WebGPURenderer) => {
    if (baked) return; baked = true;
    const prevT = renderer.getRenderTarget(), prevAuto = renderer.autoClear, prevA = renderer.getClearAlpha(), prevS = renderer.getScissorTest();
    renderer.getClearColor(prevClear);
    const run = (rt: THREE.RenderTarget, sc: THREE.Scene, clearHex: number) => {
      rt.viewport.set(0, 0, atlasSize, atlasSize); rt.scissor.set(0, 0, atlasSize, atlasSize); rt.scissorTest = false;
      renderer.setRenderTarget(rt); renderer.setScissorTest(false); renderer.setClearColor(clearHex, 0); renderer.clear(true, true, false);
      renderer.autoClear = false; rt.scissorTest = true; renderer.setScissorTest(true);
      for (let iy = 0; iy < BIMP_GRID; iy++) for (let ix = 0; ix < BIMP_GRID; ix++) {
        hemiOctDecode(ix / (BIMP_GRID - 1), iy / (BIMP_GRID - 1), dir);
        cam.position.set(dir.x * impRadius * 3, impCenterY + dir.y * impRadius * 3, dir.z * impRadius * 3);
        cam.up.set(0, 1, 0); if (dir.y > 0.995) cam.up.set(0, 0, -1);
        cam.lookAt(0, impCenterY, 0); cam.updateMatrixWorld();
        rt.viewport.set(ix * cellPx, iy * cellPx, cellPx, cellPx); rt.scissor.set(ix * cellPx, iy * cellPx, cellPx, cellPx);
        renderer.render(sc, cam);
      }
      rt.scissorTest = false; rt.viewport.set(0, 0, atlasSize, atlasSize); rt.scissor.set(0, 0, atlasSize, atlasSize);
    };
    try { run(albRT, scA, 0x586e44); run(ndRT, scN, 0x808080); }
    finally { renderer.setRenderTarget(prevT); renderer.setScissorTest(prevS); renderer.setClearColor(prevClear, prevA); renderer.autoClear = prevAuto; }
  };

  const baseQuad = new THREE.PlaneGeometry(impRadius * 2, impRadius * 2);
  const quad = new THREE.InstancedBufferGeometry();
  quad.index = baseQuad.index; quad.attributes.position = baseQuad.attributes.position;
  quad.attributes.normal = baseQuad.attributes.normal; quad.attributes.uv = baseQuad.attributes.uv;
  quad.instanceCount = 0;
  const cap = Math.max(1, maxInstances);
  const poseAttr = new THREE.InstancedBufferAttribute(new Float32Array(cap * 4), 4);
  const metaAttr = new THREE.InstancedBufferAttribute(new Float32Array(cap * 4), 4);
  poseAttr.setUsage(THREE.DynamicDrawUsage); metaAttr.setUsage(THREE.DynamicDrawUsage);
  quad.setAttribute('aImpPose', poseAttr); quad.setAttribute('aImpMeta', metaAttr);

  const aPose = attribute<'vec4'>('aImpPose', 'vec4'), aMeta = attribute<'vec4'>('aImpMeta', 'vec4');
  const albN = texture(albRT.texture), ndN = texture(ndRT.texture);
  const vC0 = varyingProperty('vec2', 'vBImpC0'), vC1 = varyingProperty('vec2', 'vBImpC1'), vC2 = varyingProperty('vec2', 'vBImpC2');
  const vW = varyingProperty('vec3', 'vBImpW'), vQUv = varyingProperty('vec2', 'vBImpUv'), vRot = varyingProperty('float', 'vBImpRot');
  const vFade = varyingProperty('float', 'vBImpFade'), vSeed = varyingProperty('float', 'vBImpSeed');

  const mat = new THREE.MeshLambertNodeMaterial({ side: THREE.DoubleSide });
  mat.name = `biome-imp:${sg.species}`;
  mat.positionNode = Fn(() => {
    const center = vec3(aPose.x, aPose.y.add(float(impCenterY).mul(aMeta.w)), aPose.z).toVar();
    const toCam = cameraPosition.sub(center).toVar(), fwd = toCam.div(max(length(toCam), 0.001)).toVar();
    const right = normalize(select(abs(fwd.y).greaterThan(0.98), vec3(1, 0, 0), vec3(fwd.z, float(0), fwd.x.negate()))).toVar();
    const up = normalize(cross(fwd, right)).toVar();
    const cR = cos(aMeta.x), sR = sin(aMeta.x);
    const lf = vec3(fwd.x.mul(cR).sub(fwd.z.mul(sR)), max(fwd.y, 0.0), fwd.x.mul(sR).add(fwd.z.mul(cR))).toVar();
    const l1 = max(abs(lf.x).add(lf.y).add(abs(lf.z)), 1e-4), px = lf.x.div(l1), pz = lf.z.div(l1);
    const gPos = clamp(vec2(px.add(pz).mul(0.5).add(0.5), px.sub(pz).mul(0.5).add(0.5)), 0.001, 0.999).mul(BIMP_GRID - 1).toVar();
    const gb = gPos.floor().toVar(), f = gPos.fract().toVar(), upper = f.x.greaterThan(f.y);
    vC0.assign(gb); vC1.assign(gb.add(select(upper, vec2(1, 0), vec2(0, 1)))); vC2.assign(gb.add(vec2(1, 1)));
    vW.assign(vec3(float(1).sub(select(upper, f.x, f.y)), select(upper, f.x.sub(f.y), f.y.sub(f.x)), select(upper, f.y, f.x)));
    vQUv.assign(vec2(uv().x, float(1).sub(uv().y))); vRot.assign(aMeta.x); vFade.assign(aMeta.y); vSeed.assign(aMeta.z);
    const wv = wind.windAt(vec2(aPose.x, aPose.z)), tm = smoothstep(0.0, 1.0, uv().y);
    const vis = select(abs(aMeta.y).greaterThan(1e-4), float(1), float(0));
    return center.add(right.mul(positionGeometry.x.mul(aPose.w).mul(vis))).add(up.mul(positionGeometry.y.mul(aMeta.w).mul(vis)))
      .add(vec3(wv.x, float(0), wv.y).mul(tm.mul(tm)).mul(0.34).mul(shared.uWindOn).mul(vis));
  })();
  const sTri = (node: N, q: N) => node.sample(vC0.add(clamp(q, 0.02, 0.98)).div(BIMP_GRID)).level(float(0)).mul(vW.x)
    .add(node.sample(vC1.add(clamp(q, 0.02, 0.98)).div(BIMP_GRID)).level(float(0)).mul(vW.y))
    .add(node.sample(vC2.add(clamp(q, 0.02, 0.98)).div(BIMP_GRID)).level(float(0)).mul(vW.z));

  mat.colorNode = Fn(() => {
    const col = sTri(albN, vQUv).toVar(), nd = sTri(ndN, vQUv).toVar();
    const thr = select(shared.uCrossFade.lessThan(0.5), ignDither(screenCoordinate.xy), bayer4(screenCoordinate.xy));
    const fa = abs(vFade);
    Discard(col.a.lessThan(0.46).or(select(vFade.greaterThanEqual(0), fa.lessThanEqual(thr), fa.greaterThan(thr))));
    const ox = nd.x.mul(2).sub(1), oz = nd.y.mul(2).sub(1), oy = max(float(0.05), float(1).sub(abs(ox)).sub(abs(oz)));
    const ln = normalize(vec3(ox, oy, oz)).toVar(), cR = cos(vRot), sR = sin(vRot);
    const wn = normalize(vec3(ln.x.mul(cR).add(ln.z.mul(sR)), ln.y, ln.z.mul(cR).sub(ln.x.mul(sR))));
    const instMul = mix(float(1.0), mix(float(0.84), float(1.16), vSeed), shared.uVarOn);
    const rgb: N = col.rgb.mul(instMul).toVar();
    rgb.assign(mix(rgb, vec3(0.86, 0.90, 0.96), smoothstep(0.32, 0.72, wn.y).mul(shared.uSnow).mul(0.82)));
    const isLod = shared.uDebug.greaterThan(0.5).and(shared.uDebug.lessThan(1.5));
    const isNrm = shared.uDebug.greaterThan(1.5).and(shared.uDebug.lessThan(2.5));
    const isAo = shared.uDebug.greaterThan(2.5);
    rgb.assign(select(isLod, select(fa.lessThan(0.99), vec3(0.12, 0.95, 1.0), vec3(0.95, 0.22, 0.28)), select(isNrm, wn.mul(0.5).add(0.5), select(isAo, vec3(nd.b), rgb))));
    return vec4(rgb, 1);
  })();
  fx(mat).add({
    id: `bimp-sss:${sg.species}`,
    slots: {
      emissive: (prev) => Fn(() => {
        const nd = sTri(ndN, vQUv), V = normalize(cameraPosition.sub(positionWorld));
        const fwd = pow(max(dot(V, shared.uSunDir.negate()), 0.0), 4.6), sunUp = smoothstep(-0.02, 0.22, shared.uSunDir.y);
        return prev.add(clamp(vec3(0.22, 0.34, 0.09).mul(shared.uSunCol).mul(fwd).mul(nd.a).mul(sunUp).mul(shared.uSss).mul(0.26), 0.0, 0.24));
      })(),
    },
  });
  const mesh = new THREE.Mesh(quad, mat);
  mesh.layers.set(NO_DEPTH); mesh.frustumCulled = false; mesh.name = `biome-imp:${sg.species}`;
  return { mesh, geometry: quad, poseAttr, metaAttr, vramBytes: atlasSize * atlasSize * 4 * 2, bake, dispose() { baseQuad.dispose(); quad.dispose(); mat.dispose(); albRT.dispose(); ndRT.dispose(); bMatA.dispose(); bMatN.dispose(); } };
}

function buildSagebrushGeo(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  for (let i = 0; i < 6; i++) {
    const g = buildFrond(0.95, 1.05, 0.12, -0.08, 1);
    g.rotateX(-0.92 + (i % 2) * 0.28); g.rotateY((i / 6) * Math.PI * 2 + 0.3); g.translate(0, 0.06, 0);
    parts.push(tagBiome(g, 2, 1.2, (_x, y) => 0.48 + clamp01(y / 0.8) * 0.52, UNDER_QUADS.sagebrush)); g.dispose();
  }
  const m = mergeGeometries(parts, false)!; parts.forEach((p) => p.dispose()); return m;
}
function buildTropicalGeo(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  for (let i = 0; i < 7; i++) {
    const g = buildFrond(1.15, 1.45 + (i % 2) * 0.45, 0.62, 0.12, 2);
    g.rotateX(-0.68 - (i % 3) * 0.14); g.rotateY((i / 7) * Math.PI * 2 + 0.2); g.translate(0, 0.12, 0);
    parts.push(tagBiome(g, 1, 1.8, (_x, y) => 0.45 + clamp01(y / 1.3) * 0.55, LEAF_QUADS.tropical)); g.dispose();
  }
  const m = mergeGeometries(parts, false)!; parts.forEach((p) => p.dispose()); return m;
}
function buildAgaveGeo(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  for (let i = 0; i < 12; i++) {
    const ring = i < 5 ? 0 : 1;
    const g = buildFrond(0.32, ring === 0 ? 0.92 : 1.12, ring === 0 ? 0.14 : 0.34, -0.05, 2);
    g.rotateX(ring === 0 ? -0.95 : -0.46); g.rotateY((i * 2.3999) + ring * 0.3); g.translate(0, 0.04, 0);
    parts.push(tagBiome(g, 2, 1.2, (_x, y) => 0.52 + clamp01(y / 0.85) * 0.48, UNDER_QUADS.agave)); g.dispose();
  }
  const m = mergeGeometries(parts, false)!; parts.forEach((p) => p.dispose()); return m;
}

/** Build 3 distinct welded-normal granite boulder archetypes: tall slab, wide shelf, rounded cobble. */
export function buildBoulderVariant(variant: 0 | 1 | 2, detail = 2): THREE.BufferGeometry {
  const raw = new THREE.IcosahedronGeometry(1.0, detail);
  raw.deleteAttribute('normal'); raw.deleteAttribute('uv');
  const g = mergeVertices(raw, 1e-4); raw.dispose();
  const p = g.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    const sx = variant === 0 ? 1.05 : variant === 1 ? 1.55 : 1.12;
    const sy = variant === 0 ? 1.18 : variant === 1 ? 0.52 : 0.82;
    const sz = variant === 0 ? 0.88 : variant === 1 ? 1.25 : 1.04;
    const phase = variant * 2.3;
    const n = 0.78 + 0.24 * Math.sin(x * 2.7 + phase) * Math.cos(z * 2.3 - phase * 0.6) + 0.12 * Math.sin(y * 3.8 + x * 1.9 + phase);
    const py = y < 0 ? y * sy * 0.52 * n : y * sy * n;
    p.setXYZ(i, x * sx * n, py, z * sz * n);
  }
  g.computeVertexNormals();
  return g;
}

const DEBUG_CODE: Record<HyperDebugMode, number> = { off: 0, lod: 1, normals: 2, ao: 3 };

export function buildBiomeSystem(
  layout: BiomeLayout,
  wind: WindField,
  tex: BiomeTextureLibrary,
  renderer?: THREE.WebGPURenderer,
): BiomeSystem {
  const group = new THREE.Group();
  group.name = 'hyper-biomes';

  const uSunDir = uniform(new THREE.Vector3(0.4, 0.4, 0.6).normalize());
  const uSunCol = uniform(new THREE.Color(1, 0.9, 0.75));
  const uWindOn = uniform(1);
  const uSnow = uniform(0);
  const uWetness = uniform(0);
  const uSss = uniform(0.75);
  const uDebug = uniform(0);
  const uCrossFade = uniform(0);
  const uVarOn = uniform(1);
  const shared = { uSunDir, uSunCol, uWindOn, uSnow, uSss, uDebug, uCrossFade, uVarOn };

  const leafAlb = texture(tex.leafAtlas.albedo), leafNrm = texture(tex.leafAtlas.normal), leafDat = texture(tex.leafAtlas.data);
  const underAlb = texture(tex.underAtlas.albedo), underNrm = texture(tex.underAtlas.normal), underDat = texture(tex.underAtlas.data);

  const makeMat = (name: string, bark: BarkTextureSet | null, isSnag = false, lodColHex = 0x22ee66, useMeta = true) => {
    const mat = new THREE.MeshLambertNodeMaterial({ vertexColors: true, side: THREE.DoubleSide });
    mat.name = name;
    const aFol = attribute<'vec4'>('aFoliage', 'vec4');
    const aMeta = useMeta ? attribute<'vec4'>('aTreeMeta', 'vec4') : null;
    const bAlb = bark ? texture(bark.albedo) : null, bNrm = bark ? texture(bark.normal) : null;
    const lodCol = new THREE.Color(lodColHex);

    const u = uv(), m = aFol.x;
    const isLeaf = m.greaterThan(0.5).and(m.lessThan(1.5)), isUnder = m.greaterThan(1.5);
    // Far off a needle is thinner than a pixel: a smaller picture keeps the spray whole where the full one falls to dots.
    const mip = clamp(log2(max(length(cameraPosition.sub(positionWorld)).mul(0.045), 1.0)), 0.0, 2.5);
    const lS = leafAlb.sample(u).level(mip), uS = underAlb.sample(u).level(mip);
    const cutAlpha = isLeaf.and(lS.a.lessThan(0.38)).or(isUnder.and(uS.a.lessThan(0.38)));
    let cut = cutAlpha;
    if (aMeta) {
      const thr = select(uCrossFade.lessThan(0.5), ignDither(screenCoordinate.xy), bayer4(screenCoordinate.xy));
      const fa = abs(aMeta.x);
      const drop = select(aMeta.x.greaterThanEqual(0), fa.lessThanEqual(thr), fa.greaterThan(thr));
      cut = cutAlpha.or(drop);
    }
    mat.maskNode = mat.maskShadowNode = cut.not();

    fx(mat).add({
      id: `${name}-wind`,
      slots: {
        position: (p) => Fn(() => {
          if (!aMeta) {
            const wv = wind.windAt(positionWorld.xz).toVar();
            return p.add(vec3(wv.x, float(0), wv.y).mul(aFol.y.mul(aFol.y).mul(0.34).add(select(aFol.x.greaterThan(0.5), aFol.z.mul(0.08), float(0)))).mul(uWindOn));
          }
          // One wind for the whole tree, and a move that depends on place alone, never on what is there: a branch and
          // the needles on it start from the same point, so they end at the same point.
          const wv = wind.windAt(vec2(aMeta.y, aMeta.z)).toVar();
          const h = aFol.y, out = aFol.z, t = wind.uTime, own = aMeta.w.mul(43.7);
          const force = wv.xy.length().toVar(), gust = float(force.mul(wv.z.mul(0.5).add(0.6))).toVar();
          const bow = vec3(sin(aMeta.w.mul(17.3).add(aMeta.y.mul(0.11))), float(0), cos(aMeta.w.mul(23.1).add(aMeta.z.mul(0.13)))).mul(h.mul(0.45).mul(uVarOn));
          // The trunk leans and comes back, slowly; the boughs swing about it, a little out of step with one another.
          const lean = h.mul(h).mul(isSnag ? 0.14 : 0.34).mul(sin(t.mul(1.35).add(own)).mul(0.16).add(1));
          const swing = sin(t.mul(2.1).add(own).add(p.x.mul(0.62)).add(p.z.mul(0.55)).add(p.y.mul(0.5))).toVar();
          const carry = out.mul(out.mul(0.6).add(0.4)).mul(isSnag ? 0.4 : 1).toVar();
          const downwind = lean.add(carry.mul(swing.mul(0.07).add(0.12))), across = carry.mul(gust).mul(sin(t.mul(1.7).add(own.mul(1.7)).add(p.y.mul(0.6)).sub(p.x.mul(0.5)))).mul(0.075);
          const n = wv.xy.div(max(force, 1e-3));
          const dip = carry.mul(gust).mul(swing.mul(0.022).add(0.03));
          return p.add(bow).add(vec3(wv.x.mul(downwind).sub(n.y.mul(across)), dip.negate(), wv.y.mul(downwind).add(n.x.mul(across))).mul(uWindOn));
        })(),
      },
    });

    fx(mat).add({
      id: `${name}-shade`,
      slots: {
        color: (prev) => Fn(() => {
          const bRgb = bAlb ? bAlb.sample(u).rgb.mul(1.22) : vec3(0.4, 0.36, 0.3);
          const raw = select(isUnder, uS.rgb, select(isLeaf, lS.rgb, bRgb));
          const grove = aMeta ? sin(aMeta.y.mul(0.045)).mul(cos(aMeta.z.mul(0.041))).mul(0.5).add(0.5) : float(0.5);
          const instMul = aMeta ? mix(float(1.0), mix(float(0.84), float(1.16), aMeta.w), uVarOn) : float(1.0);
          const tint = mix(vec3(1.0), mix(vec3(0.92, 0.96, 1.05), vec3(1.08, 1.01, 0.88), grove), uVarOn);
          const wet = mix(float(1.0), float(0.68), uWetness);
          const rgb: N = prev.rgb.mul(raw).mul(instMul).mul(tint).mul(wet).toVar();
          const snowAmt = smoothstep(0.30, 0.72, normalWorldGeometry.y).mul(uSnow).mul(select(isLeaf.or(isUnder), float(0.86), float(0.52)));
          rgb.assign(mix(rgb, vec3(0.86, 0.90, 0.96), snowAmt));
          if (aMeta) {
            const fa = abs(aMeta.x);
            const isLod = uDebug.greaterThan(0.5).and(uDebug.lessThan(1.5));
            const isNrm = uDebug.greaterThan(1.5).and(uDebug.lessThan(2.5));
            const isAo = uDebug.greaterThan(2.5);
            rgb.assign(select(isLod, select(fa.lessThan(0.99), vec3(0.12, 0.95, 1.0), vec3(lodCol.r, lodCol.g, lodCol.b)), select(isNrm, normalWorldGeometry.mul(0.5).add(0.5), select(isAo, vec3(aFol.w), rgb))));
          }
          return vec4(rgb, 1.0);
        })(),
        normal: () => Fn(() => {
          const u = uv(), m = aFol.x;
          const isLeaf = m.greaterThan(0.5).and(m.lessThan(1.5)), isUnder = m.greaterThan(1.5);
          const nRaw = select(isUnder, underNrm.sample(u).xy, select(isLeaf, leafNrm.sample(u).xy, bNrm ? bNrm.sample(u).xy : vec2(0.5))).mul(2).sub(1).mul(0.75);
          const Nw = normalWorldGeometry;
          const T = normalize(cross(select(abs(Nw.y).greaterThan(0.92), vec3(1, 0, 0), vec3(0, 1, 0)), Nw));
          const B = cross(Nw, T);
          return normalize(cameraViewMatrix.mul(vec4(normalize(Nw.add(T.mul(nRaw.x)).add(B.mul(nRaw.y))), 0)).xyz);
        })(),
        emissive: (prev) => Fn(() => {
          const u = uv(), m = aFol.x;
          const thick = select(m.greaterThan(1.5), underDat.sample(u).r, select(m.greaterThan(0.5), leafDat.sample(u).r, float(0)));
          const V = normalize(cameraPosition.sub(positionWorld));
          const fwd = pow(max(dot(V, uSunDir.negate()), 0.0), 4.6), sunUp = smoothstep(-0.02, 0.22, uSunDir.y);
          return prev.add(clamp(vec3(0.24, 0.36, 0.10).mul(uSunCol).mul(fwd).mul(thick).mul(sunUp).mul(uSss).mul(0.32), 0.0, 0.28));
        })(),
      },
    });
    return mat;
  };

  const speciesGeos = BIOME_TREE_SPECIES.map((sp) => buildBiomeSpeciesGeometry(sp, 0));
  const speciesVar1 = BIOME_TREE_SPECIES.map((sp) => buildBiomeSpeciesGeometry(sp, 1));
  const speciesTris: Record<BiomeTreeSpecies, [number, number, number]> = {
    pine: speciesGeos[0].tris, snag: speciesGeos[1].tris, palm: speciesGeos[2].tris, fanPalm: speciesGeos[3].tris,
  };
  const disposables: { dispose(): void }[] = [];

  const buckets = speciesGeos.map((sg, si) => {
    const rawList = layout.trees.filter((t) => t.species === sg.species);
    const list = rawList.map((s, idx) => ({
      ...s,
      seed: s.seed ?? ((idx * 0.61803398875) % 1),
      lastTier: 2,
      matrix: new THREE.Matrix4().compose(
        new THREE.Vector3(s.x, s.y - 0.08, s.z),
        new THREE.Quaternion().setFromEuler(new THREE.Euler(s.leanX ?? 0, s.rotY, s.leanZ ?? 0, 'YXZ')),
        new THREE.Vector3(s.scaleXZ, s.scaleY, s.scaleXZ),
      ),
    }));
    const cap = Math.max(1, list.length);
    const bark = sg.species === 'pine' ? tex.pineBark : sg.species === 'snag' ? tex.snagBark : tex.palmBark;
    const tiers = ([0, 1, 2] as const).map((lodIdx) => {
      const geo = sg.lod[lodIdx].clone();
      const metaArr = new Float32Array(cap * 4);
      const metaAttr = new THREE.InstancedBufferAttribute(metaArr, 4);
      metaAttr.setUsage(THREE.DynamicDrawUsage);
      geo.setAttribute('aTreeMeta', metaAttr);
      const mat = makeMat(`biome:${sg.species}:L${lodIdx}`, bark, sg.species === 'snag', LOD_COLORS[lodIdx], true);
      disposables.push(geo, mat);
      const mesh = new THREE.InstancedMesh(geo, mat, cap);
      mesh.castShadow = lodIdx === 0; mesh.receiveShadow = true; mesh.frustumCulled = false; mesh.count = 0;
      mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      mesh.name = `biome:${sg.species}:LOD${lodIdx}`;
      group.add(mesh);
      return { mesh, metaAttr, metaArr };
    });
    // Hero LOD0 variant 1 (shares LOD0 material — 0 extra shader compiles!)
    const v1Geo = speciesVar1[si].lod[0].clone();
    const v1Arr = new Float32Array(cap * 4);
    const v1Attr = new THREE.InstancedBufferAttribute(v1Arr, 4);
    v1Attr.setUsage(THREE.DynamicDrawUsage);
    v1Geo.setAttribute('aTreeMeta', v1Attr);
    disposables.push(v1Geo);
    const v1Mesh = new THREE.InstancedMesh(v1Geo, tiers[0].mesh.material, cap);
    v1Mesh.castShadow = true; v1Mesh.receiveShadow = true; v1Mesh.frustumCulled = false; v1Mesh.count = 0;
    v1Mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    v1Mesh.name = `biome:${sg.species}:LOD0v1`;
    group.add(v1Mesh);

    const imp = (renderer && sg.species !== 'snag' && list.length > 0)
      ? buildBiomeImpostor(sg, tex, bark, wind, cap, 64, shared)
      : null;
    if (imp) group.add(imp.mesh);
    return { sg, list, tiers, v1: { mesh: v1Mesh, metaAttr: v1Attr, metaArr: v1Arr }, imp };
  });

  const impostorVramBytes = buckets.reduce((s, b) => s + (b.imp ? b.imp.vramBytes : 0), 0);

  const makePropMesh = (name: string, geo: THREE.BufferGeometry, spots: BiomePropSpot[], mat: THREE.Material, castShadow = false, varyColor = false) => {
    if (spots.length === 0) { geo.dispose(); return null; }
    const mesh = new THREE.InstancedMesh(geo, mat, spots.length);
    mesh.castShadow = castShadow; mesh.receiveShadow = true; mesh.name = name;
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), p = new THREE.Vector3(), e = new THREE.Euler(), c = new THREE.Color();
    for (let i = 0; i < spots.length; i++) {
      const sp = spots[i], sd = sp.seed ?? ((i * 0.61803398875) % 1);
      p.set(sp.x, sp.y - (name.startsWith('biome:boulder') ? sp.scale * 0.24 : 0.03), sp.z);
      e.set(name.startsWith('biome:boulder') ? (sd - 0.5) * 0.45 : 0, sp.rotY, name.startsWith('biome:boulder') ? ((sd * 3.1) % 1 - 0.5) * 0.35 : 0);
      q.setFromEuler(e);
      s.set(sp.scale * (0.86 + sd * 0.28), sp.scale * (sp.scaleY ?? 1), sp.scale * (1.14 - sd * 0.28));
      m.compose(p, q, s);
      mesh.setMatrixAt(i, m);
      if (varyColor) {
        const k = 0.80 + sd * 0.36;
        c.setRGB(k, k * (0.94 + ((sd * 5) % 1) * 0.12), k * (0.88 + ((sd * 7) % 1) * 0.16));
        mesh.setColorAt(i, c);
      }
    }
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    group.add(mesh); disposables.push(geo);
    return mesh;
  };

  const propMat = makeMat('biome:props', null, false, 0x22ee66, false);
  disposables.push(propMat);
  const sageMesh = makePropMesh('biome:sagebrush', buildSagebrushGeo(), layout.sagebrush, propMat, false, true);
  const tropMesh = makePropMesh('biome:tropical', buildTropicalGeo(), layout.tropical, propMat, true, true);
  const agaveMesh = makePropMesh('biome:agave', buildAgaveGeo(), layout.agave, propMat, false, true);

  // Granite boulder material with world-space micro-grain & moss/snow/mineral tint!
  const rockMat = new THREE.MeshLambertNodeMaterial({ side: THREE.FrontSide });
  rockMat.name = 'biome:boulders';
  fx(rockMat).add({
    id: 'biome-rock',
    slots: {
      color: (prev) => Fn(() => {
        const g1 = sin(positionWorld.x.mul(2.1)).mul(sin(positionWorld.z.mul(1.9))).mul(0.5).add(0.5);
        const grain = sin(positionWorld.x.mul(13.0).add(positionWorld.y.mul(9.0))).mul(cos(positionWorld.z.mul(11.0))).mul(0.08);
        const rock = mix(vec3(0.32, 0.31, 0.28), vec3(0.54, 0.50, 0.45), g1).add(grain);
        const moss = smoothstep(0.58, 0.88, normalWorldGeometry.y).mul(0.68);
        const snowAmt = smoothstep(0.45, 0.82, normalWorldGeometry.y).mul(uSnow).mul(0.88);
        const wet = mix(float(1.0), float(0.66), uWetness);
        return vec4(mix(mix(rock, vec3(0.26, 0.32, 0.16), moss).mul(prev.rgb).mul(wet), vec3(0.86, 0.90, 0.96), snowAmt), 1.0);
      })(),
      normal: () => Fn(() => {
        // Isotropic multi-angle rock grain avoids parallel striping on close-up boulders
        const p = positionWorld;
        const n1 = sin(p.x.mul(11.3).add(p.z.mul(6.7))).mul(cos(p.y.mul(9.1).sub(p.x.mul(4.3))));
        const n2 = cos(p.z.mul(14.9).add(p.y.mul(7.3))).mul(sin(p.x.mul(8.7).add(p.z.mul(5.1))));
        const Nw = normalWorldGeometry;
        return normalize(cameraViewMatrix.mul(vec4(normalize(Nw.add(vec3(n1.mul(0.14), n2.mul(0.08), n2.mul(0.14)))), 0)).xyz);
      })(),
    },
  });
  disposables.push(rockMat);
  const boulderGroups: THREE.InstancedMesh[] = [];
  ([0, 1, 2] as const).forEach((v) => {
    const sub = layout.boulders.filter((_, i) => i % 3 === v);
    const m = makePropMesh(`biome:boulder-v${v}`, buildBoulderVariant(v), sub, rockMat, true, true);
    if (m) boulderGroups.push(m);
  });

  const tc = (g: THREE.BufferGeometry) => (g.index ? g.index.count : g.attributes.position.count) / 3;
  const frustum = new THREE.Frustum(), projScreen = new THREE.Matrix4(), sph = new THREE.Sphere();
  let baked = false;
  let lastStats: BiomeStats = {
    trees: layout.trees.length, lod0: 0, lod1: 0, lod2: 0, impostors: 0,
    sagebrush: layout.sagebrush.length, tropical: layout.tropical.length, agave: layout.agave.length, boulders: layout.boulders.length,
    drawCalls: 0, triangles: 0, vramBytes: tex.vramBytes, impostorVramBytes, speciesTris,
  };

  return {
    group,
    stats: () => ({ ...lastStats }),
    update(camera, opts) {
      if (!baked && renderer) {
        baked = true;
        for (const b of buckets) if (b.imp) b.imp.bake(renderer);
      }
      uSunDir.value.copy(opts.sunDir); uSunCol.value.copy(opts.sunColor); uWindOn.value = opts.windAnim ? 1 : 0;
      uSnow.value = Math.max(0, Math.min(1, opts.snow + (opts.season === 'Winter' ? 0.55 : 0)));
      uWetness.value = Math.max(0, Math.min(1, opts.wetness)); uSss.value = Math.max(0, opts.sssStrength);
      uDebug.value = DEBUG_CODE[opts.debugMode ?? 'off'] ?? 0;
      const cf = opts.crossFadeMode ?? 'ign';
      uCrossFade.value = cf === 'bayer4' ? 1 : 0;
      const varOn = opts.variability ?? true;
      uVarOn.value = varOn ? 1 : 0;

      projScreen.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
      frustum.setFromProjectionMatrix(projScreen);
      const cp = camera.position;
      const persp = camera as THREE.PerspectiveCamera;
      const fovScale = 1 / Math.tan(THREE.MathUtils.degToRad((persp.fov || 52) * 0.5));
      const bias = Math.max(0.25, opts.lodBias ?? 1);
      const thresholds: HyperLodThresholds = opts.gameBudget
        ? { t01: 0.095 / bias, t12: 0.025 / bias, t23: 0.0085 / bias }
        : { t01: 0.052 / bias, t12: 0.014 / bias, t23: 0.0046 / bias };
      const smoothBand = !(opts.smoothLod ?? true) || cf === 'cut' ? 0 : cf === 'ign' ? 0.08 : 0.14;

      let draws = 0, tris = 0, l0 = 0, l1 = 0, l2 = 0, impC = 0;
      for (const b of buckets) {
        const cnt = [0, 0, 0, 0, 0]; // 0,1,2, imp, v1
        for (let i = 0; i < b.list.length; i++) {
          const s = b.list[i];
          sph.center.set(s.x, s.y + b.sg.height * 0.45 * s.scaleY, s.z);
          sph.radius = b.sg.radius * Math.max(s.scaleXZ, s.scaleY) + 1.4;
          if (!frustum.intersectsSphere(sph)) continue;
          const dx = s.x - cp.x, dy = s.y + b.sg.height * 0.45 - cp.y, dz = s.z - cp.z;
          const proj = ((b.sg.radius * b.sg.radius * Math.max(s.scaleXZ, s.scaleY) ** 2) / Math.max(4, dx * dx + dy * dy + dz * dz)) * fovScale;
          const w = selectTreeLod(proj, thresholds, s.lastTier, { forceLod: opts.forceLod ?? -1, smoothBand, impostors: (opts.impostors ?? true) && !!b.imp });
          s.lastTier = w.tier;
          const put = (ti: 0 | 1 | 2, fade: number) => {
            if (ti === 0 && varOn && s.seed >= 0.5) {
              const idx = cnt[4]++; b.v1.mesh.setMatrixAt(idx, s.matrix);
              const o = idx * 4; b.v1.metaArr[o] = fade; b.v1.metaArr[o + 1] = s.x; b.v1.metaArr[o + 2] = s.z; b.v1.metaArr[o + 3] = s.seed;
              return;
            }
            const idx = cnt[ti]++; b.tiers[ti].mesh.setMatrixAt(idx, s.matrix);
            const o = idx * 4; b.tiers[ti].metaArr[o] = fade; b.tiers[ti].metaArr[o + 1] = s.x; b.tiers[ti].metaArr[o + 2] = s.z; b.tiers[ti].metaArr[o + 3] = s.seed;
          };
          if (w.w0 !== 0) put(0, w.w0);
          if (w.w1 !== 0) put(1, w.w1);
          if (w.w2 !== 0) put(2, w.w2);
          if (w.w3 !== 0 && b.imp) {
            const idx = cnt[3]++; const pA = b.imp.poseAttr.array as Float32Array, mA = b.imp.metaAttr.array as Float32Array, o = idx * 4;
            pA[o] = s.x; pA[o + 1] = s.y - 0.08; pA[o + 2] = s.z; pA[o + 3] = s.scaleXZ;
            mA[o] = s.rotY; mA[o + 1] = w.w3; mA[o + 2] = s.seed; mA[o + 3] = s.scaleY;
          }
          if (w.tier === 0) l0++; else if (w.tier === 1) l1++; else if (w.tier === 2) l2++; else impC++;
        }
        for (let t = 0; t < 3; t++) {
          b.tiers[t].mesh.count = cnt[t]; b.tiers[t].mesh.visible = cnt[t] > 0;
          b.tiers[t].mesh.instanceMatrix.needsUpdate = true; b.tiers[t].metaAttr.needsUpdate = true;
          if (cnt[t] > 0) { draws++; tris += b.sg.tris[t] * cnt[t]; }
        }
        b.v1.mesh.count = cnt[4]; b.v1.mesh.visible = cnt[4] > 0;
        b.v1.mesh.instanceMatrix.needsUpdate = true; b.v1.metaAttr.needsUpdate = true;
        if (cnt[4] > 0) { draws++; tris += speciesVar1[BIOME_TREE_SPECIES.indexOf(b.sg.species)].tris[0] * cnt[4]; }
        if (b.imp) {
          b.imp.geometry.instanceCount = cnt[3]; b.imp.mesh.visible = cnt[3] > 0;
          b.imp.poseAttr.needsUpdate = true; b.imp.metaAttr.needsUpdate = true;
          if (cnt[3] > 0) { draws++; tris += 2 * cnt[3]; }
        }
      }
      for (const m of [sageMesh, tropMesh, agaveMesh, ...boulderGroups]) {
        if (m && m.visible && m.count > 0) { draws++; tris += tc(m.geometry) * m.count; }
      }
      lastStats = { trees: layout.trees.length, lod0: l0, lod1: l1, lod2: l2, impostors: impC, sagebrush: layout.sagebrush.length, tropical: layout.tropical.length, agave: layout.agave.length, boulders: layout.boulders.length, drawCalls: draws, triangles: Math.round(tris), vramBytes: tex.vramBytes, impostorVramBytes, speciesTris };
    },
    dispose() {
      group.removeFromParent();
      for (const sg of speciesGeos) { sg.lod.forEach((g) => g.dispose()); sg.far.dispose(); }
      for (const sg of speciesVar1) { sg.lod.forEach((g) => g.dispose()); sg.far.dispose(); }
      for (const b of buckets) if (b.imp) b.imp.dispose();
      for (const d of disposables) d.dispose();
    },
  };
}

/** @internal The builders behind the biomes, for `foliageTiles.ts` and `foliageKinds.ts`. */
export const biomeBuilders = {
  bakeBiomeBark, bakeBiomeTile, buildSagebrushGeo, buildAgaveGeo,
};
