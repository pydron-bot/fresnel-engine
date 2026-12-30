/**
 * Procedural botanical PBR texture library for hyper-realistic, game-budget trees & foliage.
 *
 * Key upgrades over v1:
 *  - **Dense volumetric sprig atlases** (55–72% opaque coverage inside rounded organic silhouettes)
 *    with 3 baked depth layers (dark inner cavity leaves -> midtone -> sunlit tip leaves), crisp
 *    midrib/vein height relief, strong tangent normals, and minimal transparent overdraw margin.
 *  - **Authentic deep bark PBR** (dark furrowed oak, warm silvery-grey lenticel birch that never
 *    clips pure white, flaky russet spruce, finely ribbed silver-brown maple) with crevice AO.
 *  - **2×2 shared `foliageAtlas`** packing all 4 species into ONE texture set (cuts binds & compiles
 *    by 4×!) while preserving per-species `bark[sp]` and `foliage[sp]` accessors.
 *  - **2×2 packed `undergrowthAtlas`**: woodland fern frond, dense broadleaf shrub/boxwood cluster,
 *    wildflower blossom sprig, and creeping clover/ivy groundcover mat.
 *  - Compact VRAM footprint (tracked via `vramBytes`, including mipmap ×1.33 estimate).
 */
import * as THREE from 'three/webgpu';
import { allAtOnce, type Steps } from '../../core/steps';
import { hash2, tileFbmGrid } from '../core/tex';

export type HyperSpecies = 'oak' | 'birch' | 'spruce' | 'maple';

export interface BarkTextureSet {
  albedo: THREE.DataTexture;
  normal: THREE.DataTexture;
  roughness: THREE.DataTexture;
}

export interface FoliageAtlasSet {
  albedo: THREE.DataTexture;
  normal: THREE.DataTexture;
  /** RGB: R = leaf thickness / SSS transmission (1 = thin glowing blade), G = roughness, B = vein/AO cavity. */
  data: THREE.DataTexture;
}

export interface HyperTextureLibrary {
  bark: Record<HyperSpecies, BarkTextureSet>;
  /**
   * Per-species standalone foliage textures (`[0..1]` UV).
   * **NOTE:** `buildHyperSpeciesGeometry` remaps leaf-card UVs into quadrants of `foliageAtlas` —
   * ALWAYS bind `foliageAtlas` (or use `createHyperTreeMaterial`) with `buildHyperSpeciesGeometry`!
   */
  foliage: Record<HyperSpecies, FoliageAtlasSet>;
  /** Single 2×2 packed atlas of all 4 species' foliage sprigs: (0,0)=oak, (1,0)=birch, (0,1)=spruce, (1,1)=maple. */
  foliageAtlas: FoliageAtlasSet;
  /** Single 2×2 packed atlas of undergrowth: (0,0)=fern, (1,0)=shrub, (0,1)=flowers, (1,1)=groundcover. */
  undergrowthAtlas: FoliageAtlasSet;
  /** Standalone fern alias retained for compatibility. */
  fern: FoliageAtlasSet;
  /** Woodland humus + moss + fine litter ground texture set. */
  floor: BarkTextureSet;
  /** Estimated total GPU texture memory in bytes (including mipmaps × 4/3). */
  vramBytes: number;
  allTextures: THREE.Texture[];
  dispose(): void;
}

/** Quadrant UV offsets inside `foliageAtlas` (2×2 grid, safe inner inset avoids bleeding across seams). */
export const SPECIES_ATLAS_QUAD: Record<HyperSpecies, [number, number]> = {
  oak: [0, 0],
  birch: [1, 0],
  spruce: [0, 1],
  maple: [1, 1],
};

/** Quadrant UV offsets inside `undergrowthAtlas` (2×2 grid). */
export const UNDERGROWTH_ATLAS_QUAD = {
  fern: [0, 0] as const,
  shrub: [1, 0] as const,
  flowers: [0, 1] as const,
  groundcover: [1, 1] as const,
};

function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function smoothstep(e0: number, e1: number, x: number): number {
  const t = clamp01((x - e0) / Math.max(1e-6, e1 - e0));
  return t * t * (3 - 2 * t);
}

/** Deterministic seeded PRNG (mulberry32). */
function makeRng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function makeDataTex(
  data: Uint8Array,
  size: number,
  name: string,
  opts: { srgb?: boolean; repeat?: boolean; mipmaps?: boolean; aniso?: number } = {},
): THREE.DataTexture {
  const tex = new THREE.DataTexture(data, size, size, THREE.RGBAFormat, THREE.UnsignedByteType);
  tex.name = name;
  const rep = opts.repeat ?? true;
  tex.wrapS = rep ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping;
  tex.wrapT = rep ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping;
  tex.generateMipmaps = opts.mipmaps ?? true;
  tex.minFilter = tex.generateMipmaps ? THREE.LinearMipmapLinearFilter : THREE.LinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.anisotropy = opts.aniso ?? 4;
  tex.colorSpace = opts.srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  tex.needsUpdate = true;
  return tex;
}

/** Convert a scalar heightfield (0..1) into a tangent-space normal RGBA8 buffer, seamless with `tile`. */
function heightToNormal(height: Float32Array, size: number, strength: number, tile = true): Uint8Array {
  const out = new Uint8Array(size * size * 4);
  const last = size - 1;
  for (let y = 0; y < size; y++) {
    const row = y * size;
    const down = (y > 0 ? y - 1 : tile ? last : 0) * size, up = (y < last ? y + 1 : tile ? 0 : last) * size;
    for (let x = 0; x < size; x++) {
      const left = x > 0 ? x - 1 : tile ? last : 0, right = x < last ? x + 1 : tile ? 0 : last;
      const nx = (height[row + left] - height[row + right]) * strength;
      const ny = (height[down + x] - height[up + x]) * strength;
      const inv = 1 / Math.sqrt(nx * nx + ny * ny + 1);
      const o = (row + x) * 4;
      out[o] = Math.round((nx * inv * 0.5 + 0.5) * 255);
      out[o + 1] = Math.round((ny * inv * 0.5 + 0.5) * 255);
      out[o + 2] = Math.round((inv * 0.5 + 0.5) * 255);
      out[o + 3] = 255;
    }
  }
  return out;
}

/**
 * Dilate RGB values from opaque pixels (alpha > threshold) into surrounding transparent pixels
 * over `iterations` 8-neighbour passes. Leaves alpha intact! Prevents dark fringes at all mip levels.
 */
export function dilateAlphaBleed(rgba: Uint8Array, size: number, iterations = 12, threshold = 16): void {
  const EMPTY = 0, FULL = 1, ASKED = 2;
  const state = new Uint8Array(size * size);
  for (let i = 0; i < state.length; i++) state[i] = rgba[i * 4 + 3] > threshold ? FULL : EMPTY;
  // Each pass fills the empty pixels beside full ones, so the next need only look beside those.
  let ring: number[] = [], next: number[] = [];
  const ask = (i: number, into: number[]) => {
    const x = i % size, y = (i - x) / size;
    for (let ny = Math.max(0, y - 1); ny <= Math.min(size - 1, y + 1); ny++) {
      for (let nx = Math.max(0, x - 1); nx <= Math.min(size - 1, x + 1); nx++) {
        const n = ny * size + nx;
        if (state[n] === EMPTY) { state[n] = ASKED; into.push(n); }
      }
    }
  };
  for (let i = 0; i < state.length; i++) if (state[i] === FULL) ask(i, ring);
  for (let it = 0; it < iterations && ring.length; it++) {
    for (const i of ring) {
      const x = i % size, y = (i - x) / size;
      let r = 0, g = 0, b = 0, n = 0;
      for (let ny = Math.max(0, y - 1); ny <= Math.min(size - 1, y + 1); ny++) {
        for (let nx = Math.max(0, x - 1); nx <= Math.min(size - 1, x + 1); nx++) {
          const ni = ny * size + nx;
          if (state[ni] !== FULL) continue;
          r += rgba[ni * 4];
          g += rgba[ni * 4 + 1];
          b += rgba[ni * 4 + 2];
          n++;
        }
      }
      rgba[i * 4] = Math.round(r / n);
      rgba[i * 4 + 1] = Math.round(g / n);
      rgba[i * 4 + 2] = Math.round(b / n);
    }
    for (const i of ring) state[i] = FULL;
    next.length = 0;
    for (const i of ring) ask(i, next);
    [ring, next] = [next, ring];
  }
}

/** Bake a seamless procedural bark texture set with rich crevice AO and tactile micro-grain. */
function* bakeBark(species: HyperSpecies, size: number): Steps<BarkTextureSet> {
  const albedo = new Uint8Array(size * size * 4);
  const rough = new Uint8Array(size * size * 4);
  const height = new Float32Array(size * size);

  if (species === 'oak') {
    const gWarp = tileFbmGrid(size, 3, 3, 11);
    yield 'bark';
    const gR1 = tileFbmGrid(size, 6, 3, 23);
    yield 'bark';
    const gR2 = tileFbmGrid(size, 9, 2, 37);
    yield 'bark';
    const gGrain = tileFbmGrid(size, 12, 3, 41, 3, 0.5, true, true);
    yield 'bark';
    const gMicro = tileFbmGrid(size, 20, 2, 43);
    yield 'bark';
    const gLichen = tileFbmGrid(size, 7, 3, 59);
    yield 'bark';
    for (let y = 0; y < size; y++) {
      if (y % 8 === 7) yield 'bark';
      const row = y * size;
      for (let x = 0; x < size; x++) {
        const u = x / size;
        const i = row + x, o = i * 4;
        const warp = gWarp[i] * 0.14;
        const r1 = Math.abs(Math.sin((u + warp) * Math.PI * 14 + gR1[i] * 2.6));
        const r2 = Math.abs(Math.sin((u - warp * 0.7) * Math.PI * 26 + gR2[i] * 1.8));
        const crack = Math.pow(r1, 0.72) * 0.62 + Math.pow(r2, 0.85) * 0.38;
        const grain = gGrain[i];
        const micro = gMicro[i];
        const h = clamp01(crack * 0.76 + grain * 0.16 + micro * 0.08);
        const cavity = smoothstep(0.16, 0.72, h);
        const lichen = smoothstep(0.66, 0.84, gLichen[i]) * smoothstep(0.45, 0.82, h);
        const r = lerp(58, 134, cavity) * (0.86 + grain * 0.24) + lichen * 24;
        const g = lerp(45, 110, cavity) * (0.86 + grain * 0.24) + lichen * 40;
        const b = lerp(33, 84, cavity) * (0.86 + grain * 0.24) + lichen * 18;
        albedo[o] = clamp01(r / 255) * 255;
        albedo[o + 1] = clamp01(g / 255) * 255;
        albedo[o + 2] = clamp01(b / 255) * 255;
        albedo[o + 3] = 255;
        height[i] = h;
        const rv = Math.round(clamp01(lerp(0.98, 0.78, cavity) + lichen * 0.08) * 255);
        rough[o] = rough[o + 1] = rough[o + 2] = rv;
        rough[o + 3] = 255;
      }
    }
  } else if (species === 'birch') {
    const gPaper = tileFbmGrid(size, 6, 4, 101);
    yield 'bark';
    const gWarm = tileFbmGrid(size, 6, 3, 107, 0.5, 5, true, true);
    yield 'bark';
    const gFine = tileFbmGrid(size, 14, 2, 109, 1, 8, false, true);
    yield 'bark';
    const gLent = tileFbmGrid(size, 12, 2, 113, 1, 8, false, true);
    yield 'bark';
    const gScar = tileFbmGrid(size, 5, 3, 127);
    yield 'bark';
    for (let y = 0; y < size; y++) {
      if (y % 8 === 7) yield 'bark';
      const v = y / size, row = y * size;
      for (let x = 0; x < size; x++) {
        const u = x / size;
        const i = row + x, o = i * 4;
        const paper = gPaper[i];
        const warmBand = gWarm[i];
        const fineGrain = gFine[i];
        const lent = smoothstep(0.61, 0.71, gLent[i])
          * (0.35 + 0.65 * smoothstep(0.28, 0.72, Math.sin(v * Math.PI * 40 + paper * 4.5) * 0.5 + 0.5));
        const scar = smoothstep(0.72, 0.81, gScar[i])
          * smoothstep(0.32, 0.62, Math.abs(Math.sin(u * Math.PI * 6 + v * 3.2)));
        const dark = clamp01(lent * 0.86 + scar * 0.98);
        const warm = smoothstep(0.45, 0.88, warmBand) * (1 - dark);
        const r = lerp(176 - warm * 24, 30, dark) * (0.86 + fineGrain * 0.22);
        const g = lerp(170 - warm * 30, 26, dark) * (0.86 + fineGrain * 0.22);
        const b = lerp(158 - warm * 36, 24, dark) * (0.86 + fineGrain * 0.22);
        albedo[o] = clamp01(r / 255) * 255;
        albedo[o + 1] = clamp01(g / 255) * 255;
        albedo[o + 2] = clamp01(b / 255) * 255;
        albedo[o + 3] = 255;
        height[i] = clamp01(0.72 + paper * 0.14 - dark * 0.58);
        const rv = Math.round(clamp01(lerp(0.72, 0.94, dark)) * 255);
        rough[o] = rough[o + 1] = rough[o + 2] = rv;
        rough[o + 3] = 255;
      }
    }
  } else if (species === 'spruce') {
    const gNoise = tileFbmGrid(size, 8, 4, 211);
    yield 'bark';
    const gDetail = tileFbmGrid(size, 16, 2, 223);
    yield 'bark';
    for (let y = 0; y < size; y++) {
      if (y % 8 === 7) yield 'bark';
      const v = y / size, row = y * size;
      const sy = (v * 14) % 1;
      const vOff = Math.floor(v * 14) * 0.5;
      const edgeY = smoothstep(0.0, 0.22, sy);
      for (let x = 0; x < size; x++) {
        const u = x / size;
        const i = row + x, o = i * 4;
        const sx = (u * 9 + vOff) % 1;
        const edge = smoothstep(0.0, 0.18, sx) * smoothstep(1.0, 0.82, sx) * edgeY;
        const noise = gNoise[i];
        const plate = clamp01(edge * (0.58 + noise * 0.42));
        const h = clamp01(plate * 0.72 + gDetail[i] * 0.28);
        const r = lerp(62, 138, plate) * (0.86 + noise * 0.24);
        const g = lerp(42, 92, plate) * (0.86 + noise * 0.24);
        const b = lerp(30, 64, plate) * (0.86 + noise * 0.24);
        albedo[o] = clamp01(r / 255) * 255;
        albedo[o + 1] = clamp01(g / 255) * 255;
        albedo[o + 2] = clamp01(b / 255) * 255;
        albedo[o + 3] = 255;
        height[i] = h;
        const rv = Math.round(clamp01(lerp(0.96, 0.78, plate)) * 255);
        rough[o] = rough[o + 1] = rough[o + 2] = rv;
        rough[o + 3] = 255;
      }
    }
  } else {
    const gRib = tileFbmGrid(size, 12, 3, 307);
    yield 'bark';
    const gMoss = tileFbmGrid(size, 5, 3, 313);
    yield 'bark';
    for (let y = 0; y < size; y++) {
      if (y % 8 === 7) yield 'bark';
      const row = y * size;
      for (let x = 0; x < size; x++) {
        const u = x / size;
        const i = row + x, o = i * 4;
        const rib = gRib[i];
        const seam = Math.abs(Math.sin((u + rib * 0.05) * Math.PI * 20));
        const h = clamp01(Math.pow(seam, 0.55) * 0.58 + rib * 0.42);
        const moss = smoothstep(0.62, 0.82, gMoss[i]);
        const r = lerp(68, 138, h) * 0.96 - moss * 8;
        const g = lerp(60, 126, h) * 0.96 + moss * 22;
        const b = lerp(52, 110, h) * 0.96 - moss * 6;
        albedo[o] = clamp01(r / 255) * 255;
        albedo[o + 1] = clamp01(g / 255) * 255;
        albedo[o + 2] = clamp01(b / 255) * 255;
        albedo[o + 3] = 255;
        height[i] = h;
        const rv = Math.round(clamp01(lerp(0.94, 0.76, h) + moss * 0.08) * 255);
        rough[o] = rough[o + 1] = rough[o + 2] = rv;
        rough[o + 3] = 255;
      }
    }
  }

  const nrmStrength = species === 'oak' ? 7.0 : species === 'spruce' ? 6.0 : species === 'birch' ? 3.4 : 4.6;
  const normal = heightToNormal(height, size, nrmStrength, true);
  return {
    albedo: makeDataTex(albedo, size, `hyper:bark-albedo-${species}`, { srgb: true }),
    normal: makeDataTex(normal, size, `hyper:bark-normal-${species}`, { srgb: false }),
    roughness: makeDataTex(rough, size, `hyper:bark-rough-${species}`, { srgb: false }),
  };
}

/** Bake a seamless woodland floor texture: olive moss, dark humus soil, twigs, and crisp fine leaf litter. */
function bakeForestFloor(size: number): BarkTextureSet {
  const albedo = new Uint8Array(size * size * 4);
  const rough = new Uint8Array(size * size * 4);
  const height = new Float32Array(size * size);
  const rng = makeRng(90210);

  const gN1 = tileFbmGrid(size, 5, 4, 401);
  const gN2 = tileFbmGrid(size, 16, 3, 409);
  const gBlades = tileFbmGrid(size, 24, 2, 419, 2, 2, true, true);
  for (let y = 0; y < size; y++) {
    const row = y * size;
    for (let x = 0; x < size; x++) {
      const i = row + x, o = i * 4;
      const n1 = gN1[i];
      const n2 = gN2[i];
      const blades = gBlades[i];
      const moss = smoothstep(0.32, 0.68, n1);
      const r = lerp(58, 78, n2) * (1 - moss * 0.25) + moss * lerp(48, 72, blades) * 0.45;
      const g = lerp(46, 62, n2) + moss * lerp(68, 98, blades) * 0.62;
      const b = lerp(30, 38, n2) + moss * lerp(24, 38, blades) * 0.30;
      albedo[o] = clamp01(r / 255) * 255;
      albedo[o + 1] = clamp01(g / 255) * 255;
      albedo[o + 2] = clamp01(b / 255) * 255;
      albedo[o + 3] = 255;
      height[i] = clamp01(n1 * 0.42 + n2 * 0.34 + blades * 0.24);
      const rv = Math.round(clamp01(lerp(0.96, 0.82, moss)) * 255);
      rough[o] = rough[o + 1] = rough[o + 2] = rv;
      rough[o + 3] = 255;
    }
  }

  // Scatter ~340 crisp small fallen leaves & bark chips (avoids giant blurry brown blotches)
  const leafPalette: [number, number, number][] = [
    [98, 64, 30], [116, 76, 32], [78, 52, 26], [134, 88, 36], [88, 42, 24], [64, 72, 34], [52, 66, 30],
  ];
  for (let k = 0; k < 340; k++) {
    const cx = rng() * size;
    const cy = rng() * size;
    const ang = rng() * Math.PI * 2;
    const len = size * (0.011 + rng() * 0.014);
    const wid = len * (0.45 + rng() * 0.28);
    const col = leafPalette[Math.floor(rng() * leafPalette.length)];
    const shade = 0.72 + rng() * 0.38;
    const ca = Math.cos(ang), sa = Math.sin(ang);
    const rad = Math.ceil(len * 1.2);
    for (let dy = -rad; dy <= rad; dy++) {
      for (let dx = -rad; dx <= rad; dx++) {
        const lx = dx * ca + dy * sa;
        const ly = -dx * sa + dy * ca;
        const u = lx / len;
        if (Math.abs(u) > 1) continue;
        const halfW = wid * Math.sin((u * 0.5 + 0.5) * Math.PI) * (0.85 + 0.15 * Math.sin(u * 9));
        if (Math.abs(ly) > halfW) continue;
        const px = ((Math.round(cx + dx) % size) + size) % size;
        const py = ((Math.round(cy + dy) % size) + size) % size;
        const idx = py * size + px;
        const o = idx * 4;
        const vein = Math.abs(ly) < 0.7 ? 0.80 : 1.0;
        const edgeFade = smoothstep(halfW, halfW * 0.55, Math.abs(ly));
        albedo[o] = clamp01((lerp(albedo[o], col[0] * shade * vein, edgeFade * 0.88)) / 255) * 255;
        albedo[o + 1] = clamp01((lerp(albedo[o + 1], col[1] * shade * vein, edgeFade * 0.88)) / 255) * 255;
        albedo[o + 2] = clamp01((lerp(albedo[o + 2], col[2] * shade * vein, edgeFade * 0.88)) / 255) * 255;
        height[idx] = clamp01(height[idx] + 0.14 * edgeFade);
        const rv = Math.round(clamp01(lerp(rough[o] / 255, 0.64, edgeFade * 0.72)) * 255);
        rough[o] = rough[o + 1] = rough[o + 2] = rv;
      }
    }
  }

  return {
    albedo: makeDataTex(albedo, size, 'hyper:floor-albedo', { srgb: true }),
    normal: makeDataTex(heightToNormal(height, size, 4.8, true), size, 'hyper:floor-normal', { srgb: false }),
    roughness: makeDataTex(rough, size, 'hyper:floor-rough', { srgb: false }),
  };
}

interface LeafDrawParams {
  cx: number; cy: number;
  angle: number;
  length: number;
  width: number;
  shape: HyperSpecies | 'fern' | 'shrub' | 'clover' | 'petal';
  baseRgb: [number, number, number];
  tipRgb: [number, number, number];
  veinRgb: [number, number, number];
  aoMul: number;
}

/** Rasterize a single detailed botanical leaf/petal into RGBA + height + data buffers. */
function drawLeaf(
  albedo: Uint8Array,
  height: Float32Array,
  data: Uint8Array,
  size: number,
  p: LeafDrawParams,
): void {
  const ca = Math.cos(p.angle), sa = Math.sin(p.angle);
  const invLen = 1 / p.length, invWid = 1 / p.width;
  const shape = p.shape;
  const aoMul = p.aoMul;
  const baseR = p.baseRgb[0], baseG = p.baseRgb[1], baseB = p.baseRgb[2];
  const tipR = p.tipRgb[0], tipG = p.tipRgb[1], tipB = p.tipRgb[2];
  const veinR = p.veinRgb[0], veinG = p.veinRgb[1], veinB = p.veinRgb[2];
  const rghBase = shape === 'shrub' ? 0.66 : 0.72;
  const rad = Math.ceil(Math.max(p.length, p.width) * 1.18);
  // No shape is wider than this, in half widths.
  const wide = 1.25 * p.width;
  const maxAbsLy = shape === 'maple' ? 1.25 : 1.05;
  for (let dy = -rad; dy <= rad; dy++) {
    const py = Math.round(p.cy + dy);
    if (py < 1 || py >= size - 1) continue;
    const rowOff = py * size;
    const dySa = dy * sa, dyCa = dy * ca;
    // The part of the row between the leaf's two ends and its two sides (a pixel to spare).
    let from = -rad, to = rad;
    if (Math.abs(ca) > 1e-6) {
      const a = (-0.1 * p.length - dySa) / ca, b = (1.05 * p.length - dySa) / ca;
      from = Math.max(from, Math.floor(Math.min(a, b)) - 1);
      to = Math.min(to, Math.ceil(Math.max(a, b)) + 1);
    }
    if (Math.abs(sa) > 1e-6) {
      const a = (dyCa - wide) / sa, b = (dyCa + wide) / sa;
      from = Math.max(from, Math.floor(Math.min(a, b)) - 1);
      to = Math.min(to, Math.ceil(Math.max(a, b)) + 1);
    }
    let px = Math.round(p.cx + from);
    for (let dx = from; dx <= to; dx++, px++) {
      if (px < 1 || px >= size - 1) continue;
      const lx = (dx * ca + dySa) * invLen;
      if (lx < -0.10 || lx > 1.05) continue;
      const ly = (-dx * sa + dyCa) * invWid;
      const absLy = ly < 0 ? -ly : ly;
      if (absLy > maxAbsLy) continue;

      let inside = -1;
      let veinDist = 1;
      let radialT = lx < 0 ? 0 : lx > 1 ? 1 : lx;

      if (shape === 'oak') {
        const env = Math.sin(radialT * Math.PI);
        if (absLy > env * 1.1 + 0.03) continue;
        const lobe = 0.68 + 0.32 * Math.cos(lx * Math.PI * 7.2 - 1.2);
        const halfW = env * lobe * (0.72 + 0.36 * smoothstep(0.15, 0.72, lx));
        inside = halfW - absLy;
        if (inside <= -0.025) continue;
        const secVein = Math.abs(Math.sin((lx - absLy * 0.48) * Math.PI * 8.0));
        veinDist = Math.min(absLy * 6.5, secVein * 2.1 + smoothstep(0.0, 0.4, absLy));
      } else if (shape === 'birch') {
        const env = lx < 0.36 ? smoothstep(0, 0.36, lx) : Math.pow(clamp01((1 - lx) / 0.64), 0.92);
        if (absLy > env * 0.78 + 0.03) continue;
        const serrate = 0.91 + 0.09 * Math.sin(lx * Math.PI * 22);
        const halfW = env * serrate * 0.76;
        inside = halfW - absLy;
        if (inside <= -0.025) continue;
        const secVein = Math.abs(Math.sin((lx - absLy * 0.55) * Math.PI * 12));
        veinDist = Math.min(absLy * 7.0, secVein * 2.4 + 0.14);
      } else if (shape === 'shrub' || shape === 'petal') {
        const env = Math.sin(radialT * Math.PI);
        const halfW = env * (shape === 'petal' ? 0.56 : 0.72);
        inside = halfW - absLy;
        if (inside <= -0.025) continue;
        veinDist = absLy * 6.0;
      } else if (shape === 'clover') {
        // Heart-lobed clover leaflet
        const env = Math.sin(radialT * Math.PI);
        const notch = lx > 0.78 ? (lx - 0.78) * 1.45 : 0;
        const halfW = Math.max(0, env * (0.72 + 0.25 * smoothstep(0.3, 0.75, lx)) - notch);
        inside = halfW - absLy;
        if (inside <= -0.025) continue;
        veinDist = absLy * 6.5;
      } else {
        // Maple: iconic 5-lobed palmate star leaf
        const ax = lx - 0.18;
        const ay = ly * 0.85;
        const r = Math.hypot(ax, ay) * 1.18;
        if (r > 1.07) continue;
        const th = Math.atan2(ay, ax);
        const a0 = th < 0 ? -th : th;
        const u0 = a0 / 0.44, u1 = (a0 - 0.92) / 0.40, u2 = (a0 - 1.72) / 0.36;
        const lobe0 = Math.exp(-u0 * u0) * 1.02;
        const lobe1 = Math.exp(-u1 * u1) * 0.86;
        const lobe2 = Math.exp(-u2 * u2) * 0.48;
        const tooth = 0.94 + 0.06 * Math.cos(th * 24);
        const reach = Math.max(lobe0, lobe1, lobe2) * tooth;
        inside = (reach - r) * 0.64;
        if (inside <= -0.025) continue;
        radialT = clamp01(r / Math.max(0.1, reach));
        const v0 = Math.abs(Math.sin(a0)) * 5.0;
        const v1 = Math.abs(a0 - 0.92) * 5.5;
        const v2 = Math.abs(a0 - 1.72) * 5.5;
        veinDist = Math.min(v0, v1, v2) + r * 0.25;
      }

      const alpha = smoothstep(-0.025, 0.032, inside);
      const idx = rowOff + px;
      const o = idx * 4;
      const prevA = albedo[o + 3] / 255;
      const outA = alpha + prevA * (1 - alpha);
      const w = alpha / Math.max(1e-4, outA);

      // Strong organic cupping & inner-to-tip shading prevents flat "paper cutout" look
      const isVein = clamp01(1 - smoothstep(0.0, 0.17, veinDist));
      const cup = lerp(0.76, 1.10, smoothstep(0.0, 0.42, inside));
      const edgeRim = 1.0 - smoothstep(0.0, 0.08, inside) * 0.08;
      const leafShade = cup * edgeRim * aoMul;
      const micro = 0.92 + 0.16 * hash2(px, py);
      const vMix = isVein * 0.48;
      const sm = leafShade * micro;
      const cr = (baseR + (tipR - baseR) * radialT) * (1 - vMix) * sm + veinR * vMix * sm;
      const cg = (baseG + (tipG - baseG) * radialT) * (1 - vMix) * sm + veinG * vMix * sm;
      const cb = (baseB + (tipB - baseB) * radialT) * (1 - vMix) * sm + veinB * vMix * sm;

      albedo[o] = Math.round(clamp01(lerp(albedo[o] / 255, cr, w)) * 255);
      albedo[o + 1] = Math.round(clamp01(lerp(albedo[o + 1] / 255, cg, w)) * 255);
      albedo[o + 2] = Math.round(clamp01(lerp(albedo[o + 2] / 255, cb, w)) * 255);
      albedo[o + 3] = Math.round(clamp01(Math.max(prevA, alpha)) * 255);

      // Prominent midrib crease + subtle cup curvature for rich grazing sunlight
      const hVal = clamp01(0.32 + absLy * 0.34 + isVein * 0.24 + (aoMul - 0.5) * 0.36);
      height[idx] = lerp(height[idx], hVal, alpha);

      const thick = clamp01(lerp(0.92, 0.34, isVein) * lerp(0.55, 1.0, aoMul));
      const rgh = clamp01(lerp(rghBase, 0.88, isVein) + (1 - micro) * 0.08);
      const cav = clamp01(lerp(0.45, 1.0, aoMul) - isVein * 0.10);
      data[o] = Math.round(lerp(data[o] / 255, thick, w) * 255);
      data[o + 1] = Math.round(lerp(data[o + 1] / 255, rgh, w) * 255);
      data[o + 2] = Math.round(lerp(data[o + 2] / 255, cav, w) * 255);
      data[o + 3] = 255;
    }
  }
}

/** Draw a curved woody twig segment into the foliage buffers. */
function drawTwig(
  albedo: Uint8Array,
  height: Float32Array,
  data: Uint8Array,
  size: number,
  x0: number, y0: number, x1: number, y1: number,
  r0: number, r1: number,
  rgb: [number, number, number],
): void {
  const steps = Math.max(8, Math.ceil(Math.hypot(x1 - x0, y1 - y0) * 1.4));
  for (let s = 0; s <= steps; s++) {
    const t = s / steps;
    const cx = lerp(x0, x1, t);
    const cy = lerp(y0, y1, t);
    const r = lerp(r0, r1, t);
    const ri = Math.ceil(r + 1);
    for (let dy = -ri; dy <= ri; dy++) {
      const py = Math.round(cy + dy);
      if (py < 0 || py >= size) continue;
      for (let dx = -ri; dx <= ri; dx++) {
        const px = Math.round(cx + dx);
        if (px < 0 || px >= size) continue;
        const d = Math.sqrt(dx * dx + dy * dy);
        if (d > r + 0.8) continue;
        const a = smoothstep(r + 0.8, Math.max(0, r - 0.5), d);
        const idx = py * size + px;
        const o = idx * 4;
        const crown = Math.sqrt(Math.max(0, 1 - Math.min(1, d / Math.max(0.5, r)) ** 2));
        albedo[o] = Math.round(lerp(albedo[o], rgb[0] * (0.64 + crown * 0.40), a));
        albedo[o + 1] = Math.round(lerp(albedo[o + 1], rgb[1] * (0.64 + crown * 0.40), a));
        albedo[o + 2] = Math.round(lerp(albedo[o + 2], rgb[2] * (0.64 + crown * 0.40), a));
        albedo[o + 3] = Math.round(Math.max(albedo[o + 3], a * 255));
        height[idx] = Math.max(height[idx], 0.25 + crown * 0.42);
        data[o] = Math.round(lerp(data[o], 10, a));
        data[o + 1] = Math.round(lerp(data[o + 1], 220, a));
        data[o + 2] = Math.round(lerp(data[o + 2], 120, a));
        data[o + 3] = 255;
      }
    }
  }
}

interface RawAtlasTile {
  albedo: Uint8Array;
  normal: Uint8Array;
  data: Uint8Array;
  size: number;
}

/** Bake a dense multi-depth volumetric sprig or needle spray tile (55–72% fill, rich internal AO). */
function bakeFoliageTileRaw(species: HyperSpecies, size: number): RawAtlasTile {
  const albedo = new Uint8Array(size * size * 4);
  const data = new Uint8Array(size * size * 4);
  const height = new Float32Array(size * size);
  for (let i = 0; i < size * size; i++) {
    data[i * 4] = 185;
    data[i * 4 + 1] = 132;
    data[i * 4 + 2] = 195;
    data[i * 4 + 3] = 255;
  }
  const rng = makeRng(
    species === 'oak' ? 1101 : species === 'birch' ? 2203 : species === 'spruce' ? 3307 : 4409,
  );

  if (species === 'spruce') {
    const cx = size * 0.5;
    drawTwig(albedo, height, data, size, cx, size * 0.04, cx, size * 0.90, size * 0.020, size * 0.006, [58, 38, 24]);
    const subPairs = 8;
    for (let p = 0; p < subPairs; p++) {
      const t = 0.07 + (p / (subPairs - 1)) * 0.76;
      const sy = t * size;
      const reach = size * (0.43 * Math.sin(clamp01(t * 0.88 + 0.14) * Math.PI) * (1.0 - t * 0.20) + 0.13);
      for (const side of [-1, 1]) {
        const ang = side * (0.76 - t * 0.20) + (rng() - 0.5) * 0.12;
        const ex = cx + Math.sin(ang) * reach;
        const ey = sy + Math.cos(ang) * reach * 0.62;
        drawTwig(albedo, height, data, size, cx, sy, ex, ey, size * 0.011 * (1 - t * 0.35), size * 0.004, [52, 34, 22]);
        const needleCount = Math.round(32 * (1 - t * 0.22) + 14);
        for (let ni = 0; ni < needleCount; ni++) {
          const nt = ni / needleCount;
          const bx = lerp(cx, ex, nt);
          const by = lerp(sy, ey, nt);
          const baseAng = Math.atan2(ey - sy, ex - cx);
          for (const ns of [-1, 1]) {
            const na = baseAng + ns * (0.56 + rng() * 0.42);
            const nLen = size * (0.052 + rng() * 0.042) * (1 - nt * 0.24);
            const nx = bx + Math.cos(na) * nLen;
            const ny = by + Math.sin(na) * nLen;
            const steps = Math.max(5, Math.ceil(nLen * 0.85));
            const gVar = 0.74 + rng() * 0.42;
            const aoDepth = 0.46 + nt * 0.54;
            for (let s = 0; s <= steps; s++) {
              const st = s / steps;
              const px = Math.round(lerp(bx, nx, st));
              const py = Math.round(lerp(by, ny, st));
              if (px < 1 || px >= size - 1 || py < 1 || py >= size - 1) continue;
              const rad = lerp(2.7, 1.0, st) * (size / 512);
              const ri = Math.ceil(rad);
              for (let dy = -ri; dy <= ri; dy++) {
                for (let dx = -ri; dx <= ri; dx++) {
                  if (Math.hypot(dx, dy) > rad) continue;
                  const fx = px + dx, fy = py + dy;
                  if (fx < 0 || fx >= size || fy < 0 || fy >= size) continue;
                  const idx = fy * size + fx;
                  const o = idx * 4;
                  const nr = lerp(16, 46, st * aoDepth) * gVar;
                  const ng = lerp(38, 92, st * aoDepth) * gVar;
                  const nb = lerp(20, 38, st * aoDepth) * gVar;
                  albedo[o] = Math.round(clamp01(nr / 255) * 255);
                  albedo[o + 1] = Math.round(clamp01(ng / 255) * 255);
                  albedo[o + 2] = Math.round(clamp01(nb / 255) * 255);
                  albedo[o + 3] = 255;
                  height[idx] = Math.max(height[idx], 0.35 + (1 - Math.abs(dy) / (ri + 1)) * 0.45);
                  data[o] = Math.round(clamp01(lerp(0.24, 0.72, st)) * 255);
                  data[o + 1] = Math.round(clamp01(0.76) * 255);
                  data[o + 2] = Math.round(clamp01(0.42 + nt * 0.56) * 255);
                }
              }
            }
          }
        }
      }
    }
    for (let i = 0; i < 52; i++) {
      const t = 0.66 + rng() * 0.25;
      const by = t * size;
      const na = (rng() < 0.5 ? -1 : 1) * (0.42 + rng() * 0.45) - Math.PI * 0.5;
      const nLen = size * (0.045 + rng() * 0.04);
      drawTwig(albedo, height, data, size, cx, by, cx + Math.cos(na) * nLen, by - Math.sin(na) * nLen, 2.3 * (size / 512), 0.9 * (size / 512), [32, 72, 28]);
    }
  } else {
    // 3-layer dense volumetric broadleaf bough cluster (deep shadow core -> mid -> sunlit outer tips!)
    const cx = size * 0.5;
    const cy = size * 0.48;
    drawTwig(albedo, height, data, size, cx, size * 0.05, cx, size * 0.78, size * 0.014, size * 0.005, species === 'birch' ? [74, 60, 46] : [58, 42, 28]);

    const layerCounts = species === 'oak'
      ? [20, 18, 12] // 50 overlapping lobed oak leaves!
      : species === 'maple'
        ? [16, 16, 10] // 42 dense palmate maple leaves!
        : [26, 22, 14]; // 62 delicate birch leaves!

    const basePalette: [number, number, number] = species === 'oak'
      ? [0.11, 0.26, 0.07]
      : species === 'birch'
        ? [0.18, 0.36, 0.09]
        : [0.15, 0.32, 0.08];
    const tipPalette: [number, number, number] = species === 'oak'
      ? [0.22, 0.44, 0.10]
      : species === 'birch'
        ? [0.34, 0.54, 0.14]
        : [0.28, 0.48, 0.11];
    const veinPalette: [number, number, number] = [0.36, 0.54, 0.18];

    for (let layer = 0; layer < 3; layer++) {
      const count = layerCounts[layer];
      const radSpread = layer === 0 ? 0.24 : layer === 1 ? 0.31 : 0.34;
      const aoBase = layer === 0 ? 0.44 : layer === 1 ? 0.74 : 0.96;
      const sizeMul = layer === 0 ? 1.12 : layer === 1 ? 0.96 : 0.84;

      for (let k = 0; k < count; k++) {
        const a = (k / count) * Math.PI * 2 + layer * 0.95 + (rng() - 0.5) * 0.55;
        const dist = (0.14 + Math.sqrt(rng()) * 0.86) * radSpread * size;
        const px = cx + Math.cos(a) * dist;
        const py = cy + Math.sin(a) * dist * 1.05;
        const ang = a + (rng() - 0.5) * 1.1;
        if (layer === 1 && k % 3 === 0) {
          drawTwig(albedo, height, data, size, cx, cy, px, py, size * 0.005, size * 0.0025, [62, 46, 30]);
        }
        const scale = (species === 'maple' ? 0.19 : species === 'oak' ? 0.19 : 0.13) * sizeMul * (0.8 + rng() * 0.34);
        const shade = aoBase + (rng() - 0.45) * 0.16;
        drawLeaf(albedo, height, data, size, {
          cx: px, cy: py,
          angle: ang,
          length: size * scale,
          width: size * scale * (species === 'maple' ? 1.02 : species === 'oak' ? 0.62 : 0.72),
          shape: species,
          baseRgb: basePalette,
          tipRgb: tipPalette,
          veinRgb: veinPalette,
          aoMul: clamp01(shade),
        });
      }
    }
  }

  dilateAlphaBleed(albedo, size, 16, 20);
  const normal = heightToNormal(height, size, 4.6, false);
  return { albedo, normal, data, size };
}

/** Bake a 2×2 undergrowth tile (fern / shrub / flowers / groundcover). */
function* bakeUndergrowthTileRaw(kind: 'fern' | 'shrub' | 'flowers' | 'groundcover', size: number): Steps<RawAtlasTile> {
  const albedo = new Uint8Array(size * size * 4);
  const data = new Uint8Array(size * size * 4);
  const height = new Float32Array(size * size);
  for (let i = 0; i < size * size; i++) {
    data[i * 4] = 195;
    data[i * 4 + 1] = 128;
    data[i * 4 + 2] = 205;
    data[i * 4 + 3] = 255;
  }
  const rng = makeRng(
    kind === 'fern' ? 5501 : kind === 'shrub' ? 6607 : kind === 'flowers' ? 7717 : 8821,
  );

  if (kind === 'fern') {
    const cx = size * 0.5;
    drawTwig(albedo, height, data, size, cx, size * 0.03, cx, size * 0.94, size * 0.014, size * 0.004, [38, 62, 22]);
    const pinnae = 20;
    for (let p = 0; p < pinnae; p++) {
      yield 'leaves';
      const t = 0.08 + (p / (pinnae - 1)) * 0.85;
      const py = t * size;
      const env = Math.sin(clamp01((t - 0.02) / 0.96) * Math.PI);
      const len = size * (0.42 * Math.pow(env, 0.72) + 0.05);
      for (const side of [-1, 1]) {
        const ang = side > 0 ? 0.16 - t * 0.25 : Math.PI - 0.16 + t * 0.25;
        drawLeaf(albedo, height, data, size, {
          cx: cx + side * size * 0.008,
          cy: py,
          angle: ang,
          length: len,
          width: size * 0.048 * (0.5 + 0.5 * env),
          shape: 'oak',
          baseRgb: [0.09, 0.24, 0.06],
          tipRgb: [0.21, 0.40, 0.10],
          veinRgb: [0.28, 0.46, 0.14],
          aoMul: 0.62 + t * 0.36,
        });
      }
    }
  } else if (kind === 'shrub') {
    // Solid dark mossy core circle inside center prevents holes when hedge boxes wrap the shrub tile!
    const cx = size * 0.5, cy = size * 0.5;
    const coreR = size * 0.30;
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        if (Math.hypot(x - cx, y - cy) < coreR) {
          const o = (y * size + x) * 4;
          albedo[o] = 24; albedo[o + 1] = 48; albedo[o + 2] = 18; albedo[o + 3] = 255;
        }
      }
    }
    for (let layer = 0; layer < 3; layer++) {
      const count = layer === 0 ? 28 : layer === 1 ? 26 : 18;
      const spread = layer === 0 ? 0.28 : layer === 1 ? 0.34 : 0.30;
      const ao = layer === 0 ? 0.38 : layer === 1 ? 0.70 : 0.98;
      for (let k = 0; k < count; k++) {
        if (k % 4 === 3) yield 'leaves';
        const a = (k / count) * Math.PI * 2 + layer * 0.8 + (rng() - 0.5) * 0.5;
        const d = (0.06 + Math.sqrt(rng()) * 0.94) * spread * size;
        const len = size * (0.14 + rng() * 0.07) * (layer === 0 ? 1.15 : 0.94);
        drawLeaf(albedo, height, data, size, {
          cx: cx + Math.cos(a) * d,
          cy: cy + Math.sin(a) * d,
          angle: a + (rng() - 0.5) * 0.9,
          length: len,
          width: len * 0.66,
          shape: 'shrub',
          baseRgb: [0.08, 0.24, 0.07],
          tipRgb: [0.20, 0.42, 0.11],
          veinRgb: [0.28, 0.50, 0.16],
          aoMul: clamp01(ao + (rng() - 0.5) * 0.14),
        });
      }
    }
  } else if (kind === 'flowers') {
    // White-neutral delicate wildflower blossom head (tinted per-instance to buttercup/lavender/daisy/coral!)
    const cx = size * 0.5, cy = size * 0.5;
    const heads = 5;
    for (let h = 0; h < heads; h++) {
      yield 'leaves';
      const ha = (h / heads) * Math.PI * 2 + 0.3;
      const hd = h === 0 ? 0 : size * 0.22;
      const hx = cx + Math.cos(ha) * hd;
      const hy = cy + Math.sin(ha) * hd;
      const petals = h === 0 ? 9 : 7;
      for (let p = 0; p < petals; p++) {
        const pa = (p / petals) * Math.PI * 2 + (rng() - 0.5) * 0.22;
        const len = size * (h === 0 ? 0.18 : 0.14) * (0.88 + rng() * 0.24);
        drawLeaf(albedo, height, data, size, {
          cx: hx + Math.cos(pa) * size * 0.02,
          cy: hy + Math.sin(pa) * size * 0.02,
          angle: pa,
          length: len,
          width: len * 0.56,
          shape: 'petal',
          baseRgb: [0.80, 0.78, 0.72],
          tipRgb: [0.99, 0.98, 0.95],
          veinRgb: [0.92, 0.90, 0.84],
          aoMul: 0.90 + (rng() - 0.5) * 0.12,
        });
      }
      // Golden pollen center disc
      const cr = size * (h === 0 ? 0.058 : 0.045);
      for (let dy = -Math.ceil(cr); dy <= Math.ceil(cr); dy++) {
        for (let dx = -Math.ceil(cr); dx <= Math.ceil(cr); dx++) {
          const dd = Math.hypot(dx, dy);
          if (dd > cr) continue;
          const px = Math.round(hx + dx), py = Math.round(hy + dy);
          if (px < 0 || px >= size || py < 0 || py >= size) continue;
          const idx = py * size + px;
          const o = idx * 4;
          const dome = Math.sqrt(Math.max(0, 1 - (dd / cr) ** 2));
          albedo[o] = Math.round((0.88 + dome * 0.10) * 255);
          albedo[o + 1] = Math.round((0.58 + dome * 0.18) * 255);
          albedo[o + 2] = Math.round((0.08 + dome * 0.06) * 255);
          albedo[o + 3] = 255;
          height[idx] = 0.72 + dome * 0.28;
          data[o] = 110;
          data[o + 1] = 195;
          data[o + 2] = 230;
        }
      }
    }
  } else {
    // Low creeping clover / ivy groundcover patch
    const cx = size * 0.5, cy = size * 0.5;
    for (let k = 0; k < 28; k++) {
      if (k % 2 === 1) yield 'leaves';
      const a = rng() * Math.PI * 2;
      const d = Math.sqrt(rng()) * size * 0.36;
      const px = cx + Math.cos(a) * d;
      const py = cy + Math.sin(a) * d;
      const ao = 0.52 + (k / 28) * 0.48;
      // 3-leaflet clover triad
      const baseA = rng() * Math.PI * 2;
      const lLen = size * (0.095 + rng() * 0.045);
      for (let t = 0; t < 3; t++) {
        drawLeaf(albedo, height, data, size, {
          cx: px, cy: py,
          angle: baseA + (t / 3) * Math.PI * 2,
          length: lLen,
          width: lLen * 0.85,
          shape: 'clover',
          baseRgb: [0.10, 0.28, 0.07],
          tipRgb: [0.22, 0.44, 0.12],
          veinRgb: [0.34, 0.52, 0.22],
          aoMul: clamp01(ao + (rng() - 0.5) * 0.14),
        });
      }
    }
  }

  yield 'leaves';
  dilateAlphaBleed(albedo, size, 12, 20);
  yield 'edges';
  return { albedo, normal: heightToNormal(height, size, 3.6, false), data, size };
}

/** Stitch 4 equal raw tiles into one 2×2 packed atlas texture set. */
function packQuadAtlas(tiles: [RawAtlasTile, RawAtlasTile, RawAtlasTile, RawAtlasTile], namePrefix: string): FoliageAtlasSet {
  const ts = tiles[0].size;
  const full = ts * 2;
  const albedo = new Uint8Array(full * full * 4);
  const normal = new Uint8Array(full * full * 4);
  const data = new Uint8Array(full * full * 4);

  const offsets: [number, number][] = [[0, 0], [ts, 0], [0, ts], [ts, ts]];
  for (let qi = 0; qi < 4; qi++) {
    const src = tiles[qi];
    const [ox, oy] = offsets[qi];
    for (let y = 0; y < ts; y++) {
      const dstRow = ((oy + y) * full + ox) * 4;
      const srcRow = (y * ts) * 4;
      albedo.set(src.albedo.subarray(srcRow, srcRow + ts * 4), dstRow);
      normal.set(src.normal.subarray(srcRow, srcRow + ts * 4), dstRow);
      data.set(src.data.subarray(srcRow, srcRow + ts * 4), dstRow);
    }
  }

  return {
    albedo: makeDataTex(albedo, full, `${namePrefix}-albedo`, { srgb: true, repeat: false, aniso: 8 }),
    normal: makeDataTex(normal, full, `${namePrefix}-normal`, { srgb: false, repeat: false }),
    data: makeDataTex(data, full, `${namePrefix}-data`, { srgb: false, repeat: false }),
  };
}

function estimateTexBytes(tex: THREE.DataTexture): number {
  const w = tex.image?.width ?? 0;
  const h = tex.image?.height ?? 0;
  return Math.round(w * h * 4 * (tex.generateMipmaps ? 4 / 3 : 1));
}

/** Build the complete procedural botanical texture library for hyper-realistic, game-budget trees & undergrowth. */
export function buildHyperTextureLibrary(barkSize = 256, leafSize = 256): HyperTextureLibrary {
  const bark: Record<HyperSpecies, BarkTextureSet> = {
    oak: allAtOnce(bakeBark('oak', barkSize)),
    birch: allAtOnce(bakeBark('birch', barkSize)),
    spruce: allAtOnce(bakeBark('spruce', barkSize)),
    maple: allAtOnce(bakeBark('maple', barkSize)),
  };

  // Bake raw tiles once, wrap individual per-species views AND pack into ONE shared 2×2 atlas!
  const oakRaw = bakeFoliageTileRaw('oak', leafSize);
  const birchRaw = bakeFoliageTileRaw('birch', leafSize);
  const spruceRaw = bakeFoliageTileRaw('spruce', leafSize);
  const mapleRaw = bakeFoliageTileRaw('maple', leafSize);

  const wrapRaw = (raw: RawAtlasTile, name: string): FoliageAtlasSet => ({
    albedo: makeDataTex(raw.albedo, raw.size, `${name}-albedo`, { srgb: true, repeat: false, aniso: 4 }),
    normal: makeDataTex(raw.normal, raw.size, `${name}-normal`, { srgb: false, repeat: false }),
    data: makeDataTex(raw.data, raw.size, `${name}-data`, { srgb: false, repeat: false }),
  });

  const foliage: Record<HyperSpecies, FoliageAtlasSet> = {
    oak: wrapRaw(oakRaw, 'hyper:leaf-oak'),
    birch: wrapRaw(birchRaw, 'hyper:leaf-birch'),
    spruce: wrapRaw(spruceRaw, 'hyper:leaf-spruce'),
    maple: wrapRaw(mapleRaw, 'hyper:leaf-maple'),
  };
  const foliageAtlas = packQuadAtlas([oakRaw, birchRaw, spruceRaw, mapleRaw], 'hyper:foliage-atlas');

  const uSize = Math.max(128, Math.round(leafSize * 0.75));
  const fernRaw = allAtOnce(bakeUndergrowthTileRaw('fern', uSize));
  const shrubRaw = allAtOnce(bakeUndergrowthTileRaw('shrub', uSize));
  const flowerRaw = allAtOnce(bakeUndergrowthTileRaw('flowers', uSize));
  const cloverRaw = allAtOnce(bakeUndergrowthTileRaw('groundcover', uSize));
  const undergrowthAtlas = packQuadAtlas([fernRaw, shrubRaw, flowerRaw, cloverRaw], 'hyper:undergrowth-atlas');
  const fern = wrapRaw(fernRaw, 'hyper:fern');
  const floor = bakeForestFloor(barkSize);

  const allTextures: THREE.DataTexture[] = [
    ...Object.values(bark).flatMap((b) => [b.albedo, b.normal, b.roughness]),
    foliageAtlas.albedo, foliageAtlas.normal, foliageAtlas.data,
    undergrowthAtlas.albedo, undergrowthAtlas.normal, undergrowthAtlas.data,
    floor.albedo, floor.normal, floor.roughness,
  ];
  const vramBytes = allTextures.reduce((sum, t) => sum + estimateTexBytes(t), 0);

  return {
    bark,
    foliage,
    foliageAtlas,
    undergrowthAtlas,
    fern,
    floor,
    vramBytes,
    allTextures,
    dispose() {
      const seen = new Set<THREE.Texture>();
      for (const t of [
        ...allTextures,
        ...Object.values(foliage).flatMap((f) => [f.albedo, f.normal, f.data]),
        fern.albedo, fern.normal, fern.data,
      ]) {
        if (!seen.has(t)) { seen.add(t); t.dispose(); }
      }
    },
  };
}

/** @internal The painters behind the libraries, for `foliageTiles.ts`. */
export const hyperTexturePainters = { bakeBark, bakeUndergrowthTileRaw, drawTwig, drawLeaf, heightToNormal, makeRng };
