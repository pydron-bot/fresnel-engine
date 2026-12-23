/**
 * RDR2-grade biome botanical suite (Mountain + Tropical + Palms + Dead Snags + Mossy Boulders):
 *
 * Designed from real photographic references and tight Curbside-class budgets:
 *  - **Ponderosa / Lodgepole Mountain Pine (`pine`)**: tall straight dark-plated trunk (42% bare
 *    lower bole), dead stub twigs, asymmetric open horizontal bough tiers with sky-gaps between
 *    crisp blue-sage needle pads (`~950 / ~340 / ~105 tris`).
 *  - **Weathered Dead Snag (`snag`)**: sculptural crooked leafless tree skeleton, zero alpha overdraw!
 *  - **Coconut / Queen Palm (`palm`)**: gracefully curved ring-scarred fibrous trunk, dead hanging
 *    skirt fronds, and 14 sweeping arched pinnate feather fronds with golden backlit translucency.
 *  - **Fan / Sabal Palm (`fanPalm`)**: rugged trunk + hanging thatch + starburst pleated fan fronds.
 *  - **Mountain Sagebrush (`sagebrush`)**: crooked woody twigs + sparse dusty silver-sage leaf puffs.
 *  - **Giant Tropical Monstera / Elephant-Ear (`tropical`)**: arching stalks + giant split heart leaves.
 *  - **Agave / Yucca Rosette (`agave`)**: sculptural spiral of curved dusty teal-sage sword blades.
 *  - **Mossy Granite Boulders (`boulder`)**: faceted displaced rock with world-space mossy top shader.
 *
 * All foliage uses fast matte `MeshLambertNodeMaterial` (zero white Fresnel glare!), directional
 * backlit SSS, unified wind, snow dusting, rain wetness, and compact 2×2 shared atlases.
 */
import * as THREE from 'three/webgpu';
import {
  abs, attribute, cameraPosition, cameraViewMatrix, clamp, cross, Discard, dot, float, Fn,
  max, mix, normalWorldGeometry, normalize, positionGeometry, positionWorld, pow, select, sin,
  smoothstep, texture, uniform, uv, vec2, vec3, vec4,
} from 'three/tsl';
import { mergeGeometries, mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { tileFbm } from '../core/tex';
import { fx } from '../core/shaderfx';
import type { WindField } from './wind';
import type { Season } from './trees';
import { dilateAlphaBleed, type BarkTextureSet, type FoliageAtlasSet } from './hyperTextures';

type N = any; // eslint-disable-line @typescript-eslint/no-explicit-any

export type BiomeTreeSpecies = 'pine' | 'snag' | 'palm' | 'fanPalm';
export const BIOME_TREE_SPECIES: readonly BiomeTreeSpecies[] = ['pine', 'snag', 'palm', 'fanPalm'] as const;

export interface BiomeTextureLibrary {
  palmBark: BarkTextureSet;
  pineBark: BarkTextureSet;
  snagBark: BarkTextureSet;
  /** 2×2: (0,0)=pinnate palm, (1,0)=fan palm, (0,1)=ponderosa pine, (1,1)=monstera/elephant-ear. */
  leafAtlas: FoliageAtlasSet;
  /** 2×2: (0,0)=sagebrush, (1,0)=dead palm skirt, (0,1)=pinpoint flowers, (1,1)=agave sword. */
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
}

export interface BiomeStats {
  trees: number;
  sagebrush: number;
  tropical: number;
  agave: number;
  boulders: number;
  drawCalls: number;
  triangles: number;
  vramBytes: number;
  speciesTris: Record<BiomeTreeSpecies, [number, number, number]>;
}

export interface BiomeSystem {
  group: THREE.Group;
  stats(): BiomeStats;
  update(camera: THREE.Camera, opts: BiomeOptions): void;
  dispose(): void;
}

const LEAF_QUADS: Record<'palm' | 'fanPalm' | 'pine' | 'tropical', [number, number]> = {
  palm: [0, 0],
  fanPalm: [1, 0],
  pine: [0, 1],
  tropical: [1, 1],
};
const UNDER_QUADS: Record<'sagebrush' | 'palmSkirt' | 'pinFlowers' | 'agave', [number, number]> = {
  sagebrush: [0, 0],
  palmSkirt: [1, 0],
  pinFlowers: [0, 1],
  agave: [1, 1],
};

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

function heightToNormal(height: Float32Array, size: number, strength: number, tile: boolean): Uint8Array {
  const out = new Uint8Array(size * size * 4);
  const at = (x: number, y: number) => {
    const wx = tile ? ((x + size) % size) : Math.max(0, Math.min(size - 1, x));
    const wy = tile ? ((y + size) % size) : Math.max(0, Math.min(size - 1, y));
    return height[wy * size + wx];
  };
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const nx = (at(x - 1, y) - at(x + 1, y)) * strength;
      const ny = (at(x, y - 1) - at(x, y + 1)) * strength;
      const inv = 1 / Math.hypot(nx, ny, 1);
      const o = (y * size + x) * 4;
      out[o] = Math.round((nx * inv * 0.5 + 0.5) * 255);
      out[o + 1] = Math.round((ny * inv * 0.5 + 0.5) * 255);
      out[o + 2] = Math.round((inv * 0.5 + 0.5) * 255);
      out[o + 3] = 255;
    }
  }
  return out;
}

function bakeBiomeBark(kind: 'palm' | 'pine' | 'snag', size: number): BarkTextureSet {
  const albedo = new Uint8Array(size * size * 4);
  const rough = new Uint8Array(size * size * 4);
  const height = new Float32Array(size * size);
  for (let y = 0; y < size; y++) {
    const v = y / size;
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const i = y * size + x, o = i * 4;
      if (kind === 'palm') {
        // Horizontal leaf-scar growth rings + fibrous vertical bark strands
        const warp = tileFbm(u, v, 4, 2, 701) * 0.04;
        const ring = Math.pow(Math.abs(Math.sin((v + warp) * Math.PI * 18)), 0.45);
        const fiber = tileFbm((u * 3) % 1, v, 14, 3, 709);
        const h = clamp01(ring * 0.68 + fiber * 0.32);
        const cav = smoothstepCpu(0.18, 0.78, h);
        albedo[o] = lerp(68, 138, cav) * (0.88 + fiber * 0.22);
        albedo[o + 1] = lerp(58, 120, cav) * (0.88 + fiber * 0.22);
        albedo[o + 2] = lerp(46, 98, cav) * (0.88 + fiber * 0.22);
        height[i] = h;
      } else if (kind === 'pine') {
        // RDR2 ponderosa cinnamon-brown jigsaw bark plates separated by deep charcoal fissures
        const warp = tileFbm(u, v, 4, 3, 809) * 0.14;
        const f1 = Math.abs(Math.sin((u + warp) * Math.PI * 9));
        const f2 = Math.abs(Math.sin((v + warp * 0.6) * Math.PI * 7 + tileFbm(u, v, 5, 2, 811) * 2.1));
        const plate = smoothstepCpu(0.12, 0.42, f1 * f2);
        const micro = tileFbm(u, v, 16, 2, 821);
        const h = clamp01(plate * 0.78 + micro * 0.22);
        albedo[o] = lerp(34, 118, plate) * (0.84 + micro * 0.28);
        albedo[o + 1] = lerp(24, 74, plate) * (0.84 + micro * 0.28);
        albedo[o + 2] = lerp(18, 48, plate) * (0.84 + micro * 0.28);
        height[i] = h;
      } else {
        // Bleached weathered silver-charcoal dead snag wood (RDR2 Image 6!)
        const grain = tileFbm((u * 2) % 1, (v * 0.5) % 1, 14, 3, 907);
        const split = Math.pow(Math.abs(Math.sin(u * Math.PI * 16 + grain * 2.4)), 0.4);
        const h = clamp01(split * 0.7 + grain * 0.3);
        const char = smoothstepCpu(0.0, 0.35, v) * 0.28; // slightly darker charred lower bole
        const base = lerp(48, 122, h) * (1 - char);
        albedo[o] = base * 1.02;
        albedo[o + 1] = base * 0.96;
        albedo[o + 2] = base * 0.89;
        height[i] = h;
      }
      albedo[o + 3] = 255;
      rough[o] = rough[o + 1] = rough[o + 2] = 228;
      rough[o + 3] = 255;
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
        const d = Math.hypot(dx, dy);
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
        dat[o + 1] = 195;
        dat[o + 2] = 200;
        dat[o + 3] = 255;
      }
    }
  }
}

function bakeBiomeTile(
  kind: 'palm' | 'fanPalm' | 'pine' | 'tropical' | 'sagebrush' | 'palmSkirt' | 'pinFlowers' | 'agave',
  size: number,
): RawTile {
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
      const f = i / (rays - 1);
      const ang = -Math.PI * 0.44 + f * Math.PI * 0.88;
      const len = size * (0.68 - Math.abs(f - 0.5) * 0.28);
      const ex = cx + Math.sin(ang) * len;
      const ey = cy + Math.cos(ang) * len;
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
    // RDR2 Ponderosa pine needle fan: crooked woody shoots bristling with crisp sage-slate needles!
    const cx = size * 0.5;
    paintLine(alb, hgt, dat, size, cx, size * 0.06, cx, size * 0.62, size * 0.018, size * 0.008, [58, 42, 30], 0.05);
    const shoots = 6;
    for (let s = 0; s < shoots; s++) {
      const f = (s / (shoots - 1)) - 0.5;
      const sx = cx + f * size * 0.22;
      const sy = size * (0.28 + Math.abs(f) * 0.32);
      const ang = f * 1.45 + (rng() - 0.5) * 0.25;
      const len = size * (0.34 + rng() * 0.14);
      const ex = sx + Math.sin(ang) * len;
      const ey = sy + Math.cos(ang) * len * 0.85;
      paintLine(alb, hgt, dat, size, cx, sy * 0.7 + size * 0.06, ex, ey, size * 0.010, size * 0.004, [62, 46, 32], 0.04);
      // Fine radiating pine needles with desaturated RDR2 conifer-sage hue
      const nCount = 54;
      for (let ni = 0; ni < nCount; ni++) {
        const nt = 0.14 + (ni / nCount) * 0.86;
        const bx = lerp(sx, ex, nt), by = lerp(sy, ey, nt);
        const na = ang + (ni % 2 === 0 ? 1 : -1) * (0.34 + rng() * 0.82);
        const nl = size * (0.08 + rng() * 0.065);
        const v = 0.78 + rng() * 0.38;
        const tint: [number, number, number] = [lerp(36, 76, nt) * v, lerp(58, 96, nt) * v, lerp(30, 50, nt) * v];
        paintLine(alb, hgt, dat, size, bx, by, bx + Math.sin(na) * nl, by + Math.cos(na) * nl, 2.7 * (size / 256), 1.0 * (size / 256), tint, 0.58);
      }
    }
  } else if (kind === 'tropical') {
    // Giant fenestrated Monstera / split elephant-ear leaf!
    const cx = size * 0.5;
    for (let y = 0; y < size; y++) {
      const ly = y / size;
      for (let x = 0; x < size; x++) {
        const lx = (x / size - 0.5) * 2;
        if (ly < 0.08 || ly > 0.96) continue;
        // Heart envelope
        const t = (ly - 0.08) / 0.88;
        const lobe = Math.sin(Math.pow(t, 0.72) * Math.PI) * 0.88;
        const dist = Math.abs(lx);
        if (dist > lobe) continue;
        // Iconic diagonal Monstera split fenestrations!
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
    // Sparse dusty silver-sage mountain shrub twig cluster (RDR2 Image 1!)
    const cx = size * 0.5;
    paintLine(alb, hgt, dat, size, cx, size * 0.04, cx + size * 0.03, size * 0.72, size * 0.016, size * 0.005, [76, 68, 56], 0.04);
    for (let b = 0; b < 9; b++) {
      const t = 0.20 + (b / 8) * 0.62;
      const ang = (b % 2 === 0 ? 1 : -1) * (0.45 + rng() * 0.55);
      const len = size * (0.20 + rng() * 0.22);
      const ex = cx + Math.sin(ang) * len;
      const ey = t * size + Math.cos(ang) * len * 0.55;
      paintLine(alb, hgt, dat, size, cx, t * size, ex, ey, size * 0.008, size * 0.003, [82, 74, 62], 0.04);
      for (let k = 0; k < 10; k++) {
        const kt = 0.3 + rng() * 0.7;
        const lx = lerp(cx, ex, kt) + (rng() - 0.5) * size * 0.09;
        const ly = lerp(t * size, ey, kt) + (rng() - 0.5) * size * 0.09;
        const la = rng() * Math.PI * 2;
        const ll = size * (0.04 + rng() * 0.035);
        const s = 0.8 + rng() * 0.32;
        paintLine(alb, hgt, dat, size, lx, ly, lx + Math.cos(la) * ll, ly + Math.sin(la) * ll, size * 0.014, size * 0.006, [98 * s, 108 * s, 82 * s], 0.42);
      }
    }
  } else if (kind === 'pinFlowers') {
    // RDR2 tiny pinpoint meadow wildflowers (white & butter-yellow dots!)
    for (let i = 0; i < 18; i++) {
      const fx = size * (0.14 + rng() * 0.72), fy = size * (0.20 + rng() * 0.68);
      paintLine(alb, hgt, dat, size, fx, fy - size * 0.14, fx, fy, 1.0, 0.8, [72, 92, 42], 0.3);
      const isY = i % 3 === 0;
      const r = size * (0.022 + rng() * 0.014);
      for (let dy = -Math.ceil(r); dy <= Math.ceil(r); dy++) {
        for (let dx = -Math.ceil(r); dx <= Math.ceil(r); dx++) {
          if (Math.hypot(dx, dy) > r) continue;
          const px = Math.round(fx + dx), py = Math.round(fy + dy);
          if (px < 1 || px >= size - 1 || py < 1 || py >= size - 1) continue;
          const o = (py * size + px) * 4;
          alb[o] = isY ? 228 : 238;
          alb[o + 1] = isY ? 196 : 236;
          alb[o + 2] = isY ? 98 : 224;
          alb[o + 3] = 255;
        }
      }
    }
  } else {
    // Agave / yucca teal-sage sword blade (opaque tapered spear with pale margin)
    for (let y = 0; y < size; y++) {
      const t = y / size;
      const w = (1 - Math.pow(t, 1.25)) * 0.42;
      for (let x = 0; x < size; x++) {
        const dx = Math.abs(x / size - 0.5);
        if (dx > w) continue;
        const rim = dx > w * 0.82 ? 1 : 0;
        const idx = y * size + x, o = idx * 4;
        const shade = lerp(0.58, 1.08, t);
        alb[o] = Math.round(clamp01(((rim ? 148 : 66) * shade) / 255) * 255);
        alb[o + 1] = Math.round(clamp01(((rim ? 156 : 102) * shade) / 255) * 255);
        alb[o + 2] = Math.round(clamp01(((rim ? 126 : 86) * shade) / 255) * 255);
        alb[o + 3] = 255;
        hgt[idx] = 0.25 + (1 - dx / Math.max(0.01, w)) * 0.55;
        dat[o] = 120;
      }
    }
  }

  dilateAlphaBleed(alb, size, 12, 20);
  return { albedo: alb, normal: heightToNormal(hgt, size, 4.2, false), data: dat, size };
}

function packQuad(tiles: [RawTile, RawTile, RawTile, RawTile], prefix: string): FoliageAtlasSet {
  const ts = tiles[0].size, full = ts * 2;
  const alb = new Uint8Array(full * full * 4);
  const nrm = new Uint8Array(full * full * 4);
  const dat = new Uint8Array(full * full * 4);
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
  return {
    albedo: mkTex(alb, full, `${prefix}-alb`, true, false),
    normal: mkTex(nrm, full, `${prefix}-nrm`, false, false),
    data: mkTex(dat, full, `${prefix}-dat`, false, false),
  };
}

export function buildBiomeTextureLibrary(barkSize = 256, leafSize = 256): BiomeTextureLibrary {
  const palmBark = bakeBiomeBark('palm', barkSize);
  const pineBark = bakeBiomeBark('pine', barkSize);
  const snagBark = bakeBiomeBark('snag', barkSize);
  const leafAtlas = packQuad([
    bakeBiomeTile('palm', leafSize),
    bakeBiomeTile('fanPalm', leafSize),
    bakeBiomeTile('pine', leafSize),
    bakeBiomeTile('tropical', leafSize),
  ], 'biome:leaf-atlas');
  const uSize = Math.max(128, Math.round(leafSize * 0.75));
  const underAtlas = packQuad([
    bakeBiomeTile('sagebrush', uSize),
    bakeBiomeTile('palmSkirt', uSize),
    bakeBiomeTile('pinFlowers', uSize),
    bakeBiomeTile('agave', uSize),
  ], 'biome:under-atlas');

  const allTextures = [
    palmBark.albedo, palmBark.normal, palmBark.roughness,
    pineBark.albedo, pineBark.normal, pineBark.roughness,
    snagBark.albedo, snagBark.normal, snagBark.roughness,
    leafAtlas.albedo, leafAtlas.normal, leafAtlas.data,
    underAtlas.albedo, underAtlas.normal, underAtlas.data,
  ];
  const vramBytes = allTextures.reduce((sum, t) => sum + Math.round(t.image.width * t.image.height * 4 * (4 / 3)), 0);
  return {
    palmBark, pineBark, snagBark, leafAtlas, underAtlas, vramBytes, allTextures,
    dispose() { for (const t of allTextures) t.dispose(); },
  };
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
  for (let i = 0; i < n - 1; i++) {
    for (let s = 0; s < segs; s++) {
      const a = i * ring + s;
      idx.push(a, a + ring, a + 1, a + 1, a + ring, a + ring + 1);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  g.setIndex(idx);
  return g;
}

/** Build an arched frond card extending along +Z (origin at petiole base). */
function buildFrond(width: number, length: number, droop: number, vFold: number, segL: number): THREE.BufferGeometry {
  const segW = 2;
  const pos: number[] = [], uvs: number[] = [], idx: number[] = [];
  for (let iz = 0; iz <= segL; iz++) {
    const v = iz / segL;
    const z = v * length;
    const yBase = Math.sin(v * Math.PI * 0.65) * (length * 0.24) - droop * v * v;
    for (let ix = 0; ix <= segW; ix++) {
      const u = ix / segW;
      const wing = Math.abs(u - 0.5) * 2;
      pos.push((u - 0.5) * width, yBase - wing * vFold, z);
      uvs.push(u, v);
    }
  }
  for (let iz = 0; iz < segL; iz++) {
    for (let ix = 0; ix < segW; ix++) {
      const a = iz * 3 + ix;
      idx.push(a, a + 3, a + 1, a + 1, a + 3, a + 4);
    }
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
  leafMask: number, // 0 = bark, 1 = leafAtlas, 2 = underAtlas (skirt!)
  maxH: number,
  aoFn: (x: number, y: number, z: number) => number,
  quad?: readonly [number, number],
): THREE.BufferGeometry {
  const g = raw.index ? raw.toNonIndexed() : raw.clone();
  if (quad) remapQuad(g, quad);
  const pos = g.attributes.position as THREE.BufferAttribute;
  const n = pos.count;
  const col = new Float32Array(n * 3);
  const fol = new Float32Array(n * 4);
  for (let i = 0; i < n; i++) {
    const px = pos.getX(i), py = pos.getY(i), pz = pos.getZ(i);
    const ao = Math.max(0.26, Math.min(1.0, aoFn(px, py, pz)));
    col[i * 3] = ao; col[i * 3 + 1] = ao; col[i * 3 + 2] = ao;
    fol[i * 4] = leafMask;
    fol[i * 4 + 1] = clamp01(py / Math.max(1, maxH));
    fol[i * 4 + 2] = clamp01(Math.hypot(px, pz) / 4.5);
    fol[i * 4 + 3] = ao;
  }
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setAttribute('aFoliage', new THREE.Float32BufferAttribute(fol, 4));
  return g;
}

export interface BiomeSpeciesGeometry {
  species: BiomeTreeSpecies;
  lod: [THREE.BufferGeometry, THREE.BufferGeometry, THREE.BufferGeometry];
  tris: [number, number, number];
  height: number;
}

export function buildBiomeSpeciesGeometry(species: BiomeTreeSpecies): BiomeSpeciesGeometry {
  const buildLod = (lodIdx: 0 | 1 | 2): THREE.BufferGeometry => {
    const rng = makeRng(species.charCodeAt(0) * 193 + species.charCodeAt(1) * 71 + 31);
    const parts: THREE.BufferGeometry[] = [];
    const segs = lodIdx === 0 ? 8 : lodIdx === 1 ? 6 : 5;

    if (species === 'pine') {
      // RDR2 Ponderosa Pine: 42% bare lower bole + asymmetric open horizontal bough tiers!
      const H = 16.5;
      const tPts: THREE.Vector3[] = [], tRad: number[] = [];
      for (let i = 0; i <= 7; i++) {
        const t = i / 7;
        tPts.push(new THREE.Vector3(Math.sin(t * 2.5) * 0.16, -0.35 + t * (H * 0.96), Math.cos(t * 2.0) * 0.12));
        tRad.push(0.42 * Math.pow(1 - t * 0.90, 0.85) + (t < 0.12 ? (0.12 - t) * 0.9 : 0));
      }
      const trunk = buildTube(tPts, tRad, segs, 1.8, 0.55);
      parts.push(tagBiome(trunk, 0, H, (_x, y) => 0.45 + clamp01(y / 2.2) * 0.55));
      trunk.dispose();

      // Bare weathered dead lower stub twigs (huge RDR2 detail!)
      if (lodIdx === 0) {
        for (let d = 0; d < 5; d++) {
          const y = 2.8 + d * 0.95;
          const a = d * 2.3 + rng() * 0.5;
          const l = 0.8 + rng() * 0.8;
          const st = buildTube([new THREE.Vector3(0, y, 0), new THREE.Vector3(Math.cos(a) * l, y - 0.18, Math.sin(a) * l)], [0.055, 0.015], 3);
          parts.push(tagBiome(st, 0, H, () => 0.65));
          st.dispose();
        }
      }
      // Asymmetric open horizontal bough tiers (real sky gaps between clusters!)
      const tiers = lodIdx === 0 ? 8 : lodIdx === 1 ? 6 : 4;
      for (let ti = 0; ti < tiers; ti++) {
        const frac = ti / Math.max(1, tiers - 1);
        const y = 6.8 + frac * (H - 7.8) + (rng() - 0.5) * 0.45;
        const maxR = Math.pow(1 - frac * 0.72, 0.8) * 3.8 + 0.95;
        const per = lodIdx === 0 ? Math.max(3, Math.round(5 - frac * 1.8)) : lodIdx === 1 ? 3 : 2;
        for (let k = 0; k < per; k++) {
          const yaw = ti * 1.65 + (k / per) * Math.PI * 2 + (rng() - 0.5) * 0.55;
          const len = maxR * (0.72 + rng() * 0.48);
          const dir = new THREE.Vector3(Math.cos(yaw), -0.06 + frac * 0.28 + (rng() - 0.5) * 0.16, Math.sin(yaw)).normalize();
          const bEnd = new THREE.Vector3(0, y, 0).addScaledVector(dir, len);
          const bMid = new THREE.Vector3(0, y - 0.14, 0).addScaledVector(dir, len * 0.52);
          if (lodIdx < 2) {
            const b = buildTube([new THREE.Vector3(0, y, 0), bMid, bEnd], [0.10 * (1 - frac * 0.4), 0.055, 0.02], 3);
            parts.push(tagBiome(b, 0, H, () => 0.58 + frac * 0.30));
            b.dispose();
          }
          // Airy crisp pine needle pads perched along outer half of bough (NOT giant blob balls!)
          const pads = lodIdx === 0 ? 3 : 2;
          for (let p = 0; p < pads; p++) {
            const wScale = lodIdx === 0 ? 0.80 : 1.05;
            const g = buildFrond(len * wScale, len * (lodIdx === 0 ? 0.84 : 1.02), 0.18, -0.14, lodIdx === 0 ? 2 : 1);
            g.rotateZ((p - 1) * 0.26);
            g.rotateX(-0.08 + (rng() - 0.5) * 0.25);
            g.rotateY(yaw + (p - 1) * 0.35 + Math.PI * 0.5);
            const pt = p === 0 ? bEnd : bMid.clone().lerp(bEnd, 0.65);
            g.translate(pt.x, pt.y + (p === 1 ? 0.18 : 0.0), pt.z);
            parts.push(tagBiome(g, 1, H, (x, py, z) => 0.42 + clamp01(Math.hypot(x, z) / maxR) * 0.36 + frac * 0.26, LEAF_QUADS.pine));
            g.dispose();
          }
        }
      }
      // Crown leader tuft
      const cap = buildFrond(1.9, 2.2, 0.14, 0.15, 1);
      cap.rotateX(-Math.PI * 0.42);
      cap.translate(0, H - 1.3, 0);
      parts.push(tagBiome(cap, 1, H, () => 0.96, LEAF_QUADS.pine));
      cap.dispose();
    } else if (species === 'snag') {
      // RDR2 weathered dead leafless tree skeleton — zero alpha overdraw!
      const H = 12.2;
      const tPts = [
        new THREE.Vector3(0, -0.35, 0), new THREE.Vector3(0.14, 2.4, -0.1),
        new THREE.Vector3(-0.18, 5.2, 0.16), new THREE.Vector3(0.12, 8.0, -0.12),
        new THREE.Vector3(-0.08, 10.6, 0.08),
      ];
      const tr = buildTube(tPts, [0.46, 0.34, 0.24, 0.14, 0.05], segs, 1.5, 0.6);
      parts.push(tagBiome(tr, 0, H, (_x, y) => 0.42 + clamp01(y / 3.0) * 0.56));
      tr.dispose();
      const branches = lodIdx === 0 ? 11 : lodIdx === 1 ? 7 : 4;
      for (let i = 0; i < branches; i++) {
        const f = 0.25 + (i / (branches - 1)) * 0.72;
        const org = new THREE.Vector3(0, f * H * 0.85, 0);
        const yaw = i * 2.3999 + rng() * 0.5;
        const elev = 0.15 + rng() * 0.65;
        const len = (3.8 - f * 2.2) + rng() * 1.1;
        const dir = new THREE.Vector3(Math.cos(yaw) * Math.cos(elev), Math.sin(elev), Math.sin(yaw) * Math.cos(elev));
        const p1 = org.clone().addScaledVector(dir, len * 0.55).add(new THREE.Vector3(0, 0.25, 0));
        const p2 = org.clone().addScaledVector(dir, len).add(new THREE.Vector3((rng() - 0.5) * 0.6, 0.4, (rng() - 0.5) * 0.6));
        const b = buildTube([org, p1, p2], [0.11 * (1 - f * 0.5), 0.055, 0.015], 3);
        parts.push(tagBiome(b, 0, H, () => 0.52 + f * 0.38));
        b.dispose();
        if (lodIdx === 0 && i % 2 === 0) {
          const sEnd = p1.clone().add(new THREE.Vector3(Math.cos(yaw + 0.8) * 1.2, 0.65, Math.sin(yaw + 0.8) * 1.2));
          const sb = buildTube([p1, sEnd], [0.045, 0.012], 3);
          parts.push(tagBiome(sb, 0, H, () => 0.68));
          sb.dispose();
        }
      }
    } else if (species === 'palm') {
      // Gracefully curved coconut / queen palm with dead hanging skirt + 14 sweeping feather fronds!
      const H = 11.4;
      const tPts: THREE.Vector3[] = [], tRad: number[] = [];
      for (let i = 0; i <= 9; i++) {
        const t = i / 9;
        tPts.push(new THREE.Vector3(Math.sin(t * 1.8) * 1.35 * t, -0.35 + t * H, Math.cos(t * 1.3) * 0.35 * t));
        tRad.push(0.36 * (1 - t * 0.52) + (t < 0.14 ? (0.14 - t) * 1.15 : 0));
      }
      const tr = buildTube(tPts, tRad, segs, 1.5, 0.72);
      parts.push(tagBiome(tr, 0, H, (_x, y) => 0.45 + clamp01(y / 2.2) * 0.55));
      tr.dispose();
      const top = tPts[tPts.length - 1];

      // Dead drooping skirt fronds (2 = underAtlas)
      const skirtN = lodIdx === 2 ? 0 : 4;
      for (let s = 0; s < skirtN; s++) {
        const g = buildFrond(1.05, 2.35, 2.45, 0.24, 2);
        g.rotateX(0.45);
        g.rotateY((s / skirtN) * Math.PI * 2 + 0.3);
        g.translate(top.x, top.y - 0.18, top.z);
        parts.push(tagBiome(g, 2, H, () => 0.56, UNDER_QUADS.palmSkirt));
        g.dispose();
      }
      // 14 long sweeping arched pinnate green feather fronds
      const fCount = lodIdx === 0 ? 14 : lodIdx === 1 ? 10 : 6;
      const segL = lodIdx === 0 ? 4 : lodIdx === 1 ? 3 : 2;
      for (let f = 0; f < fCount; f++) {
        const ring = f < 5 ? 0 : 1;
        const yaw = f * 2.39996 + ring * 0.4;
        const len = ring === 0 ? 3.5 : 4.4;
        const g = buildFrond(ring === 0 ? 1.35 : 1.55, len, ring === 0 ? 1.15 : 2.55, 0.26, segL);
        g.rotateX(ring === 0 ? -0.45 : -0.10);
        g.rotateY(yaw);
        g.translate(top.x, top.y + (ring === 0 ? 0.18 : 0.0), top.z);
        parts.push(tagBiome(g, 1, H, (_x, py) => 0.62 + clamp01((py - top.y + 1.4) / 2.8) * 0.38, LEAF_QUADS.palm));
        g.dispose();
      }
    } else {
      // Fan Palm (Sabal / Washingtonia): stout cross-hatched trunk + pleated starburst fans!
      const H = 10.6;
      const tPts: THREE.Vector3[] = [], tRad: number[] = [];
      for (let i = 0; i <= 7; i++) {
        const t = i / 7;
        tPts.push(new THREE.Vector3(Math.sin(t * 1.4) * 0.55 * t, -0.35 + t * H, 0));
        tRad.push(0.42 * (1 - t * 0.32) + (t > 0.85 ? (t - 0.85) * 0.45 : 0));
      }
      const tr = buildTube(tPts, tRad, segs, 1.8, 0.78);
      parts.push(tagBiome(tr, 0, H, (_x, y) => 0.44 + clamp01(y / 2.0) * 0.56));
      tr.dispose();
      const top = tPts[tPts.length - 1];
      // Dead drooping thatch skirt fronds
      const skirtN = lodIdx === 2 ? 0 : 4;
      for (let s = 0; s < skirtN; s++) {
        const gs = buildFrond(1.0, 2.1, 2.0, 0.22, 2);
        gs.rotateX(0.50);
        gs.rotateY((s / skirtN) * Math.PI * 2 + 0.4);
        gs.translate(top.x, top.y - 0.18, top.z);
        parts.push(tagBiome(gs, 2, H, () => 0.56, UNDER_QUADS.palmSkirt));
        gs.dispose();
      }
      const fCount = lodIdx === 0 ? 14 : lodIdx === 1 ? 10 : 6;
      for (let f = 0; f < fCount; f++) {
        const ring = f < 5 ? 0 : 1;
        const yaw = f * 2.39996 + 0.2;
        const g = buildFrond(2.55, 2.95, ring === 0 ? 0.35 : 1.45, 0.22, lodIdx === 0 ? 2 : 1);
        g.rotateX(ring === 0 ? -0.58 : 0.12);
        g.rotateY(yaw);
        g.translate(top.x, top.y + (ring === 0 ? 0.04 : -0.18), top.z);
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
  return { species, lod: [l0, l1, l2], tris: [tc(l0), tc(l1), tc(l2)], height: species === 'pine' ? 16.5 : 11.5 };
}

/** Build a sagebrush shrub (crossed airy twiggy silver-sage cards). */
function buildSagebrushGeo(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  for (let i = 0; i < 6; i++) {
    const g = buildFrond(0.95, 1.05, 0.12, -0.08, 1);
    g.rotateX(-0.92 + (i % 2) * 0.28);
    g.rotateY((i / 6) * Math.PI * 2 + 0.3);
    g.translate(0, 0.06, 0);
    parts.push(tagBiome(g, 2, 1.2, (_x, y) => 0.48 + clamp01(y / 0.8) * 0.52, UNDER_QUADS.sagebrush));
    g.dispose();
  }
  const m = mergeGeometries(parts, false)!;
  parts.forEach((p) => p.dispose());
  return m;
}

/** Build a giant tropical Monstera / elephant-ear clump (7 arching split leaves). */
function buildTropicalGeo(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  for (let i = 0; i < 7; i++) {
    const len = 1.45 + (i % 2) * 0.45;
    const g = buildFrond(1.15, len, 0.62, 0.12, 2);
    g.rotateX(-0.68 - (i % 3) * 0.14);
    g.rotateY((i / 7) * Math.PI * 2 + 0.2);
    g.translate(0, 0.12, 0);
    parts.push(tagBiome(g, 1, 1.8, (_x, y) => 0.45 + clamp01(y / 1.3) * 0.55, LEAF_QUADS.tropical));
    g.dispose();
  }
  const m = mergeGeometries(parts, false)!;
  parts.forEach((p) => p.dispose());
  return m;
}

/** Build a sculptural radiating Agave / Yucca sword rosette (12 curved teal-sage blades). */
function buildAgaveGeo(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  for (let i = 0; i < 12; i++) {
    const ring = i < 5 ? 0 : 1;
    const g = buildFrond(0.32, ring === 0 ? 0.92 : 1.12, ring === 0 ? 0.14 : 0.34, -0.05, 2);
    g.rotateX(ring === 0 ? -0.95 : -0.46);
    g.rotateY((i * 2.3999) + ring * 0.3);
    g.translate(0, 0.04, 0);
    parts.push(tagBiome(g, 2, 1.2, (_x, y) => 0.52 + clamp01(y / 0.85) * 0.48, UNDER_QUADS.agave));
    g.dispose();
  }
  const m = mergeGeometries(parts, false)!;
  parts.forEach((p) => p.dispose());
  return m;
}

/** Build a weathered smooth-shaded granite boulder (welded vertices -> zero low-poly facets!). */
function buildBoulderGeo(): THREE.BufferGeometry {
  const raw = new THREE.IcosahedronGeometry(1.0, 2);
  raw.deleteAttribute('normal');
  raw.deleteAttribute('uv');
  const g = mergeVertices(raw, 1e-4);
  raw.dispose();
  const p = g.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    const n = 0.78 + 0.26 * Math.sin(x * 2.7 + 0.4) * Math.cos(z * 2.3 - 0.6) + 0.12 * Math.sin(y * 3.8 + x * 1.9);
    const py = y < 0 ? y * 0.42 * n : y * 0.76 * n;
    p.setXYZ(i, x * 1.22 * n, py, z * 1.05 * n);
  }
  g.computeVertexNormals();
  return g;
}

export function buildBiomeSystem(
  layout: BiomeLayout,
  wind: WindField,
  tex: BiomeTextureLibrary,
): BiomeSystem {
  const group = new THREE.Group();
  group.name = 'hyper-biomes';

  const uSunDir = uniform(new THREE.Vector3(0.4, 0.4, 0.6).normalize());
  const uSunCol = uniform(new THREE.Color(1, 0.9, 0.75));
  const uWindOn = uniform(1);
  const uSnow = uniform(0);
  const uWetness = uniform(0);
  const uSss = uniform(0.75);

  const leafAlb = texture(tex.leafAtlas.albedo);
  const leafNrm = texture(tex.leafAtlas.normal);
  const leafDat = texture(tex.leafAtlas.data);
  const underAlb = texture(tex.underAtlas.albedo);
  const underNrm = texture(tex.underAtlas.normal);
  const underDat = texture(tex.underAtlas.data);

  const makeMat = (name: string, bark: BarkTextureSet | null, isSnag = false) => {
    const mat = new THREE.MeshLambertNodeMaterial({ vertexColors: true, side: THREE.DoubleSide });
    mat.name = name;
    const aFol = attribute<'vec4'>('aFoliage', 'vec4');
    const bAlb = bark ? texture(bark.albedo) : null;
    const bNrm = bark ? texture(bark.normal) : null;

    fx(mat).add({
      id: `${name}-wind`,
      slots: {
        position: (p) => Fn(() => {
          const wv = wind.windAt(positionWorld.xz).toVar();
          const sw = aFol.y.mul(aFol.y).mul(isSnag ? 0.14 : 0.34).add(select(aFol.x.greaterThan(0.5), aFol.z.mul(0.08), float(0)));
          return p.add(vec3(wv.x.mul(sw), float(0), wv.y.mul(sw)).mul(uWindOn));
        })(),
      },
    });
    fx(mat).add({
      id: `${name}-shade`,
      slots: {
        color: (prev) => Fn(() => {
          const u = uv();
          const m = aFol.x;
          const isLeaf = m.greaterThan(0.5).and(m.lessThan(1.5));
          const isUnder = m.greaterThan(1.5);
          const lS = leafAlb.sample(u).level(float(0));
          const uS = underAlb.sample(u).level(float(0));
          Discard(isLeaf.and(lS.a.lessThan(0.38)).or(isUnder.and(uS.a.lessThan(0.38))));
          const bRgb = bAlb ? bAlb.sample(u).rgb.mul(1.22) : vec3(0.4, 0.36, 0.3);
          const raw = select(isUnder, uS.rgb, select(isLeaf, lS.rgb, bRgb));
          const wet = mix(float(1.0), float(0.68), uWetness);
          const snowAmt = smoothstep(0.30, 0.72, normalWorldGeometry.y).mul(uSnow).mul(select(isLeaf.or(isUnder), float(0.86), float(0.52)));
          return vec4(mix(prev.rgb.mul(raw).mul(wet), vec3(0.86, 0.90, 0.96), snowAmt), 1.0);
        })(),
        normal: () => Fn(() => {
          const u = uv();
          const m = aFol.x;
          const isLeaf = m.greaterThan(0.5).and(m.lessThan(1.5));
          const isUnder = m.greaterThan(1.5);
          const nRaw = select(isUnder, underNrm.sample(u).xy, select(isLeaf, leafNrm.sample(u).xy, bNrm ? bNrm.sample(u).xy : vec2(0.5))).mul(2).sub(1).mul(0.75);
          const Nw = normalWorldGeometry;
          const T = normalize(cross(select(abs(Nw.y).greaterThan(0.92), vec3(1, 0, 0), vec3(0, 1, 0)), Nw));
          const B = cross(Nw, T);
          return normalize(cameraViewMatrix.mul(vec4(normalize(Nw.add(T.mul(nRaw.x)).add(B.mul(nRaw.y))), 0)).xyz);
        })(),
        emissive: (prev) => Fn(() => {
          const u = uv();
          const m = aFol.x;
          const thick = select(m.greaterThan(1.5), underDat.sample(u).r, select(m.greaterThan(0.5), leafDat.sample(u).r, float(0)));
          const V = normalize(cameraPosition.sub(positionWorld));
          const fwd = pow(max(dot(V, uSunDir.negate()), 0.0), 4.6);
          const sunUp = smoothstep(-0.02, 0.22, uSunDir.y);
          return prev.add(clamp(vec3(0.24, 0.36, 0.10).mul(uSunCol).mul(fwd).mul(thick).mul(sunUp).mul(uSss).mul(0.32), 0.0, 0.28));
        })(),
      },
    });
    return mat;
  };

  const speciesGeos = BIOME_TREE_SPECIES.map((sp) => buildBiomeSpeciesGeometry(sp));
  const speciesTris: Record<BiomeTreeSpecies, [number, number, number]> = {
    pine: speciesGeos[0].tris, snag: speciesGeos[1].tris, palm: speciesGeos[2].tris, fanPalm: speciesGeos[3].tris,
  };
  const disposables: { dispose(): void }[] = [];

  const buckets = speciesGeos.map((sg) => {
    const list = layout.trees.filter((t) => t.species === sg.species);
    const cap = Math.max(1, list.length);
    const bark = sg.species === 'pine' ? tex.pineBark : sg.species === 'snag' ? tex.snagBark : tex.palmBark;
    const mat = makeMat(`biome:${sg.species}`, bark, sg.species === 'snag');
    disposables.push(mat);
    const tiers = ([0, 1, 2] as const).map((lodIdx) => {
      const mesh = new THREE.InstancedMesh(sg.lod[lodIdx], mat, cap);
      mesh.castShadow = lodIdx === 0;
      mesh.receiveShadow = true;
      mesh.frustumCulled = false;
      mesh.count = 0;
      mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      mesh.name = `biome:${sg.species}:LOD${lodIdx}`;
      group.add(mesh);
      return mesh;
    });
    const matrices = list.map((s) => {
      const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(s.leanX ?? 0, s.rotY, s.leanZ ?? 0, 'YXZ'));
      return new THREE.Matrix4().compose(new THREE.Vector3(s.x, s.y - 0.08, s.z), q, new THREE.Vector3(s.scaleXZ, s.scaleY, s.scaleXZ));
    });
    return { sg, list, matrices, tiers };
  });

  const makePropMesh = (name: string, geo: THREE.BufferGeometry, spots: BiomePropSpot[], mat: THREE.Material, castShadow = false) => {
    if (spots.length === 0) { geo.dispose(); return null; }
    const mesh = new THREE.InstancedMesh(geo, mat, spots.length);
    mesh.castShadow = castShadow;
    mesh.receiveShadow = true;
    mesh.name = name;
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), p = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0);
    for (let i = 0; i < spots.length; i++) {
      const sp = spots[i];
      p.set(sp.x, sp.y - (name === 'biome:boulders' ? sp.scale * 0.28 : 0.03), sp.z);
      q.setFromAxisAngle(up, sp.rotY);
      s.set(sp.scale, sp.scale * (sp.scaleY ?? 1), sp.scale);
      m.compose(p, q, s);
      mesh.setMatrixAt(i, m);
    }
    mesh.instanceMatrix.needsUpdate = true;
    group.add(mesh);
    disposables.push(geo);
    return mesh;
  };

  const propMat = makeMat('biome:props', null);
  disposables.push(propMat);
  const sageMesh = makePropMesh('biome:sagebrush', buildSagebrushGeo(), layout.sagebrush, propMat, false);
  const tropMesh = makePropMesh('biome:tropical', buildTropicalGeo(), layout.tropical, propMat, true);
  const agaveMesh = makePropMesh('biome:agave', buildAgaveGeo(), layout.agave, propMat, false);

  // Mossy granite boulder shader (RDR2 Images 1, 3, 4, 6 — zero alpha, 1 draw!)
  const rockMat = new THREE.MeshLambertNodeMaterial({ side: THREE.FrontSide });
  rockMat.name = 'biome:boulders';
  fx(rockMat).add({
    id: 'biome-rock',
    slots: {
      color: () => Fn(() => {
        const n1 = sin(positionWorld.x.mul(1.7)).mul(sin(positionWorld.z.mul(1.5))).mul(0.5).add(0.5);
        const rock = mix(vec3(0.32, 0.31, 0.29), vec3(0.50, 0.48, 0.44), n1);
        const moss = smoothstep(0.58, 0.88, normalWorldGeometry.y).mul(0.68);
        const mossCol = vec3(0.26, 0.32, 0.16);
        const snowAmt = smoothstep(0.45, 0.82, normalWorldGeometry.y).mul(uSnow).mul(0.88);
        const wet = mix(float(1.0), float(0.66), uWetness);
        return vec4(mix(mix(rock, mossCol, moss).mul(wet), vec3(0.86, 0.90, 0.96), snowAmt), 1.0);
      })(),
    },
  });
  disposables.push(rockMat);
  const boulderMesh = makePropMesh('biome:boulders', buildBoulderGeo(), layout.boulders, rockMat, true);

  const tc = (g: THREE.BufferGeometry) => (g.index ? g.index.count : g.attributes.position.count) / 3;
  const frustum = new THREE.Frustum(), projScreen = new THREE.Matrix4(), sph = new THREE.Sphere();
  let lastDraws = 0, lastTris = 0;

  return {
    group,
    stats: () => ({
      trees: layout.trees.length,
      sagebrush: layout.sagebrush.length,
      tropical: layout.tropical.length,
      agave: layout.agave.length,
      boulders: layout.boulders.length,
      drawCalls: lastDraws,
      triangles: Math.round(lastTris),
      vramBytes: tex.vramBytes,
      speciesTris,
    }),
    update(camera, opts) {
      uSunDir.value.copy(opts.sunDir);
      uSunCol.value.copy(opts.sunColor);
      uWindOn.value = opts.windAnim ? 1 : 0;
      uSnow.value = Math.max(0, Math.min(1, opts.snow + (opts.season === 'Winter' ? 0.55 : 0)));
      uWetness.value = Math.max(0, Math.min(1, opts.wetness));
      uSss.value = Math.max(0, opts.sssStrength);

      projScreen.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
      frustum.setFromProjectionMatrix(projScreen);
      const cp = camera.position;
      const d01 = (opts.gameBudget ? 26 : 38) * (opts.lodBias ?? 1);
      const d12 = (opts.gameBudget ? 62 : 85) * (opts.lodBias ?? 1);

      let draws = 0, tris = 0;
      for (const b of buckets) {
        const counts = [0, 0, 0];
        for (let i = 0; i < b.list.length; i++) {
          const s = b.list[i];
          sph.center.set(s.x, s.y + b.sg.height * 0.45 * s.scaleY, s.z);
          sph.radius = 6.5 * Math.max(s.scaleXZ, s.scaleY);
          if (!frustum.intersectsSphere(sph)) continue;
          const dist = Math.hypot(s.x - cp.x, s.z - cp.z);
          const tier = dist < d01 ? 0 : dist < d12 ? 1 : 2;
          b.tiers[tier].setMatrixAt(counts[tier]++, b.matrices[i]);
        }
        for (let t = 0; t < 3; t++) {
          b.tiers[t].count = counts[t];
          b.tiers[t].visible = counts[t] > 0;
          b.tiers[t].instanceMatrix.needsUpdate = true;
          if (counts[t] > 0) { draws++; tris += b.sg.tris[t] * counts[t]; }
        }
      }
      for (const m of [sageMesh, tropMesh, agaveMesh, boulderMesh]) {
        if (m && m.visible && m.count > 0) { draws++; tris += tc(m.geometry) * m.count; }
      }
      lastDraws = draws;
      lastTris = tris;
    },
    dispose() {
      group.removeFromParent();
      for (const sg of speciesGeos) sg.lod.forEach((g) => g.dispose());
      for (const d of disposables) d.dispose();
    },
  };
}
