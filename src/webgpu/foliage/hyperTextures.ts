/**
 * Procedural high-resolution botanical PBR texture library for hyper-realistic trees & foliage.
 *
 * Generates seamless tileable bark maps (oak, birch, spruce, maple), serrated/lobed alpha-cutout
 * multi-leaf sprig & needle spray atlases with thickness maps for backlit subsurface scattering (SSS),
 * a forest fern frond atlas, and a mossy fallen-leaf-litter forest floor texture set.
 *
 * Zero network downloads. Every alpha-cutout atlas runs morphological edge-bleed dilation into
 * transparent pixels so mipmaps and bilinear filtering never produce dark fringes or black halos.
 */
import * as THREE from 'three/webgpu';
import { hash2, tileFbm } from '../core/tex';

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
  foliage: Record<HyperSpecies, FoliageAtlasSet>;
  fern: FoliageAtlasSet;
  floor: BarkTextureSet;
  allTextures: THREE.Texture[];
  dispose(): void;
}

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

/** Convert a scalar heightfield (0..1) into a seamless tangent-space normal RGBA8 buffer. */
function heightToNormal(height: Float32Array, size: number, strength: number): Uint8Array {
  const out = new Uint8Array(size * size * 4);
  const at = (x: number, y: number) => height[((y + size) % size) * size + ((x + size) % size)];
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const hL = at(x - 1, y), hR = at(x + 1, y);
      const hD = at(x, y - 1), hU = at(x, y + 1);
      const nx = (hL - hR) * strength;
      const ny = (hD - hU) * strength;
      const nz = 1.0;
      const inv = 1 / Math.hypot(nx, ny, nz);
      const o = (y * size + x) * 4;
      out[o] = Math.round((nx * inv * 0.5 + 0.5) * 255);
      out[o + 1] = Math.round((ny * inv * 0.5 + 0.5) * 255);
      out[o + 2] = Math.round((nz * inv * 0.5 + 0.5) * 255);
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
  const mask = new Uint8Array(size * size);
  for (let i = 0; i < size * size; i++) mask[i] = rgba[i * 4 + 3] > threshold ? 1 : 0;
  const nextMask = new Uint8Array(mask);
  const tmp = new Uint8Array(rgba.length);
  for (let it = 0; it < iterations; it++) {
    tmp.set(rgba);
    let filled = 0;
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const idx = y * size + x;
        if (mask[idx]) continue;
        let r = 0, g = 0, b = 0, n = 0;
        for (let dy = -1; dy <= 1; dy++) {
          const ny = y + dy;
          if (ny < 0 || ny >= size) continue;
          for (let dx = -1; dx <= 1; dx++) {
            const nx = x + dx;
            if (nx < 0 || nx >= size || (dx === 0 && dy === 0)) continue;
            const ni = ny * size + nx;
            if (mask[ni]) {
              r += rgba[ni * 4];
              g += rgba[ni * 4 + 1];
              b += rgba[ni * 4 + 2];
              n++;
            }
          }
        }
        if (n > 0) {
          tmp[idx * 4] = Math.round(r / n);
          tmp[idx * 4 + 1] = Math.round(g / n);
          tmp[idx * 4 + 2] = Math.round(b / n);
          nextMask[idx] = 1;
          filled++;
        }
      }
    }
    rgba.set(tmp);
    mask.set(nextMask);
    if (filled === 0) break;
  }
}

/** Bake a seamless procedural bark texture set for the given species. */
function bakeBark(species: HyperSpecies, size: number): BarkTextureSet {
  const albedo = new Uint8Array(size * size * 4);
  const rough = new Uint8Array(size * size * 4);
  const height = new Float32Array(size * size);

  for (let y = 0; y < size; y++) {
    const v = y / size;
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const i = y * size + x;
      const o = i * 4;

      if (species === 'oak') {
        // Deep vertical interlacing furrows + rugged craggy plates + mossy/lichen patches
        const warp = tileFbm(u, v, 3, 3, 11) * 0.11;
        const ridge1 = Math.abs(Math.sin((u + warp) * Math.PI * 16 + tileFbm(u, v, 5, 3, 23) * 2.2));
        const ridge2 = Math.abs(Math.sin((u - warp * 0.6) * Math.PI * 28 + tileFbm(u, v, 8, 2, 37) * 1.4));
        const furrow = Math.pow(ridge1, 0.55) * 0.65 + Math.pow(ridge2, 0.7) * 0.35;
        const grain = tileFbm(u * 2 % 1, v * 0.5 % 1, 14, 3, 41);
        const h = clamp01(furrow * 0.78 + grain * 0.22);
        const cavity = smoothstep(0.18, 0.65, h);
        const lichen = smoothstep(0.68, 0.86, tileFbm(u, v, 6, 3, 59)) * smoothstep(0.45, 0.8, h);
        const r = lerp(74, 152, cavity) * (0.88 + grain * 0.22) + lichen * 24;
        const g = lerp(58, 128, cavity) * (0.88 + grain * 0.22) + lichen * 42;
        const b = lerp(44, 102, cavity) * (0.88 + grain * 0.22) + lichen * 18;
        albedo[o] = clamp01(r / 255) * 255;
        albedo[o + 1] = clamp01(g / 255) * 255;
        albedo[o + 2] = clamp01(b / 255) * 255;
        albedo[o + 3] = 255;
        height[i] = h;
        const rv = Math.round(clamp01(lerp(0.96, 0.78, cavity) + lichen * 0.08) * 255);
        rough[o] = rough[o + 1] = rough[o + 2] = rv;
        rough[o + 3] = 255;
      } else if (species === 'birch') {
        // Silvery chalk-white papery bark with horizontal dark lenticels & diamond peel scars
        const paper = tileFbm(u, v, 5, 4, 101);
        const band = tileFbm(u * 0.5 % 1, v * 5 % 1, 6, 3, 107);
        const lenticelMask = smoothstep(0.66, 0.74, tileFbm(u, v * 7 % 1, 10, 2, 113))
          * (0.4 + 0.6 * smoothstep(0.3, 0.7, Math.sin(v * Math.PI * 36 + paper * 4.0) * 0.5 + 0.5));
        const scar = smoothstep(0.75, 0.84, tileFbm(u, v, 5, 3, 127)) * smoothstep(0.3, 0.6, Math.abs(Math.sin(u * Math.PI * 6 + v * 3)));
        const dark = clamp01(lenticelMask * 0.82 + scar * 0.95);
        const warm = smoothstep(0.55, 0.9, band) * (1 - dark);
        const r = lerp(226 - warm * 18, 42, dark) * (0.9 + paper * 0.14);
        const g = lerp(220 - warm * 24, 37, dark) * (0.9 + paper * 0.14);
        const b = lerp(208 - warm * 32, 34, dark) * (0.9 + paper * 0.14);
        albedo[o] = clamp01(r / 255) * 255;
        albedo[o + 1] = clamp01(g / 255) * 255;
        albedo[o + 2] = clamp01(b / 255) * 255;
        albedo[o + 3] = 255;
        height[i] = clamp01(0.72 + paper * 0.16 - dark * 0.52);
        const rv = Math.round(clamp01(lerp(0.68, 0.92, dark)) * 255);
        rough[o] = rough[o + 1] = rough[o + 2] = rv;
        rough[o + 3] = 255;
      } else if (species === 'spruce') {
        // Flaky reddish-brown overlapping conifer scales
        const scaleX = (u * 10 + Math.floor(v * 14) * 0.5) % 1;
        const scaleY = (v * 14) % 1;
        const edge = smoothstep(0.0, 0.14, scaleX) * smoothstep(1.0, 0.86, scaleX) * smoothstep(0.0, 0.18, scaleY);
        const noise = tileFbm(u, v, 8, 4, 211);
        const plate = clamp01(edge * (0.65 + noise * 0.35));
        const h = clamp01(plate * 0.72 + tileFbm(u, v, 16, 2, 223) * 0.28);
        const r = lerp(78, 158, plate) * (0.85 + noise * 0.25);
        const g = lerp(52, 104, plate) * (0.85 + noise * 0.25);
        const b = lerp(38, 76, plate) * (0.85 + noise * 0.25);
        albedo[o] = clamp01(r / 255) * 255;
        albedo[o + 1] = clamp01(g / 255) * 255;
        albedo[o + 2] = clamp01(b / 255) * 255;
        albedo[o + 3] = 255;
        height[i] = h;
        const rv = Math.round(clamp01(lerp(0.95, 0.76, plate)) * 255);
        rough[o] = rough[o + 1] = rough[o + 2] = rv;
        rough[o + 3] = 255;
      } else {
        // Maple: finely ribbed warm silver-grey bark with shallow vertical seams & faint olive moss
        const rib = tileFbm(u, v, 12, 3, 307);
        const seam = Math.abs(Math.sin((u + rib * 0.04) * Math.PI * 22));
        const h = clamp01(Math.pow(seam, 0.45) * 0.55 + rib * 0.45);
        const moss = smoothstep(0.66, 0.85, tileFbm(u, v, 5, 3, 313));
        const r = lerp(88, 168, h) * 0.96 - moss * 8;
        const g = lerp(78, 152, h) * 0.96 + moss * 16;
        const b = lerp(68, 134, h) * 0.96 - moss * 6;
        albedo[o] = clamp01(r / 255) * 255;
        albedo[o + 1] = clamp01(g / 255) * 255;
        albedo[o + 2] = clamp01(b / 255) * 255;
        albedo[o + 3] = 255;
        height[i] = h;
        const rv = Math.round(clamp01(lerp(0.9, 0.72, h) + moss * 0.08) * 255);
        rough[o] = rough[o + 1] = rough[o + 2] = rv;
        rough[o + 3] = 255;
      }
    }
  }

  const nrmStrength = species === 'oak' ? 5.2 : species === 'spruce' ? 4.4 : species === 'birch' ? 2.6 : 3.2;
  const normal = heightToNormal(height, size, nrmStrength);
  return {
    albedo: makeDataTex(albedo, size, `hyper:bark-albedo-${species}`, { srgb: true }),
    normal: makeDataTex(normal, size, `hyper:bark-normal-${species}`, { srgb: false }),
    roughness: makeDataTex(rough, size, `hyper:bark-rough-${species}`, { srgb: false }),
  };
}

/** Bake a mossy damp forest floor with humus, twigs, and scattered fallen autumn/brown leaves. */
function bakeForestFloor(size: number): BarkTextureSet {
  const albedo = new Uint8Array(size * size * 4);
  const rough = new Uint8Array(size * size * 4);
  const height = new Float32Array(size * size);
  const rng = makeRng(90210);

  // Base humus + mossy variation
  for (let y = 0; y < size; y++) {
    const v = y / size;
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const i = y * size + x;
      const o = i * 4;
      const n1 = tileFbm(u, v, 4, 4, 401);
      const n2 = tileFbm(u, v, 12, 3, 409);
      const moss = smoothstep(0.46, 0.72, n1);
      const r = lerp(68, 92, n2) * (1 - moss * 0.22) + moss * 16;
      const g = lerp(52, 74, n2) + moss * 58;
      const b = lerp(34, 46, n2) + moss * 8;
      albedo[o] = clamp01(r / 255) * 255;
      albedo[o + 1] = clamp01(g / 255) * 255;
      albedo[o + 2] = clamp01(b / 255) * 255;
      albedo[o + 3] = 255;
      height[i] = clamp01(n1 * 0.55 + n2 * 0.45);
      const rv = Math.round(clamp01(lerp(0.95, 0.8, moss)) * 255);
      rough[o] = rough[o + 1] = rough[o + 2] = rv;
      rough[o + 3] = 255;
    }
  }

  // Scatter ~220 fallen leaves seamlessly wrapped across borders
  const leafPalette: [number, number, number][] = [
    [118, 72, 34], [142, 88, 36], [96, 62, 30], [162, 108, 42], [108, 46, 26], [84, 78, 38],
  ];
  for (let k = 0; k < 220; k++) {
    const cx = rng() * size;
    const cy = rng() * size;
    const ang = rng() * Math.PI * 2;
    const len = size * (0.018 + rng() * 0.022);
    const wid = len * (0.48 + rng() * 0.25);
    const col = leafPalette[Math.floor(rng() * leafPalette.length)];
    const shade = 0.78 + rng() * 0.36;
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
        const vein = Math.abs(ly) < 0.7 ? 0.85 : 1.0;
        const edgeFade = smoothstep(halfW, halfW * 0.6, Math.abs(ly));
        albedo[o] = clamp01((lerp(albedo[o], col[0] * shade * vein, edgeFade * 0.92)) / 255) * 255;
        albedo[o + 1] = clamp01((lerp(albedo[o + 1], col[1] * shade * vein, edgeFade * 0.92)) / 255) * 255;
        albedo[o + 2] = clamp01((lerp(albedo[o + 2], col[2] * shade * vein, edgeFade * 0.92)) / 255) * 255;
        height[idx] = clamp01(height[idx] + 0.16 * edgeFade);
        const rv = Math.round(clamp01(lerp(rough[o] / 255, 0.58, edgeFade * 0.8)) * 255);
        rough[o] = rough[o + 1] = rough[o + 2] = rv;
      }
    }
  }

  return {
    albedo: makeDataTex(albedo, size, 'hyper:floor-albedo', { srgb: true }),
    normal: makeDataTex(heightToNormal(height, size, 3.8), size, 'hyper:floor-normal', { srgb: false }),
    roughness: makeDataTex(rough, size, 'hyper:floor-rough', { srgb: false }),
  };
}

interface LeafDrawParams {
  cx: number; cy: number;
  angle: number;
  length: number;
  width: number;
  species: HyperSpecies | 'fern';
  baseRgb: [number, number, number];
  tipRgb: [number, number, number];
  veinRgb: [number, number, number];
  aoMul: number;
}

/** Rasterize a single detailed botanical leaf (oak lobed, birch serrated, maple 5-lobed) into RGBA + height + data buffers. */
function drawLeaf(
  albedo: Uint8Array,
  height: Float32Array,
  data: Uint8Array,
  size: number,
  p: LeafDrawParams,
): void {
  const ca = Math.cos(p.angle), sa = Math.sin(p.angle);
  const rad = Math.ceil(Math.max(p.length, p.width) * 1.18);
  for (let dy = -rad; dy <= rad; dy++) {
    const py = Math.round(p.cy + dy);
    if (py < 1 || py >= size - 1) continue;
    for (let dx = -rad; dx <= rad; dx++) {
      const px = Math.round(p.cx + dx);
      if (px < 1 || px >= size - 1) continue;
      // Rotate into leaf-local frame: lx ∈ [0..length] from petiole base to tip, ly lateral
      const lx = (dx * ca + dy * sa) / p.length;
      const ly = (-dx * sa + dy * ca) / p.width;
      if (lx < -0.08 || lx > 1.04) continue;

      let inside = -1; // > 0 inside leaf
      let veinDist = 1;
      let radialT = clamp01(lx);

      if (p.species === 'oak') {
        // Pinnately lobed white oak silhouette (4 rounded sinuses per side)
        const env = Math.sin(clamp01(lx) * Math.PI);
        const lobe = 0.66 + 0.34 * Math.cos(lx * Math.PI * 7.5 - 1.2);
        const halfW = env * lobe * (0.68 + 0.38 * smoothstep(0.15, 0.72, lx));
        inside = halfW - Math.abs(ly);
        const secVein = Math.abs(Math.sin((lx - Math.abs(ly) * 0.48) * Math.PI * 8.0));
        veinDist = Math.min(Math.abs(ly) * 6.5, secVein * 2.2 + smoothstep(0.0, 0.4, Math.abs(ly)));
      } else if (p.species === 'birch') {
        // Delicate diamond-ovate doubly serrated birch leaf
        const env = lx < 0.36 ? smoothstep(0, 0.36, lx) : Math.pow(clamp01((1 - lx) / 0.64), 0.92);
        const serrate = 0.91 + 0.09 * Math.sin(lx * Math.PI * 22);
        const halfW = env * serrate * 0.74;
        inside = halfW - Math.abs(ly);
        const secVein = Math.abs(Math.sin((lx - Math.abs(ly) * 0.55) * Math.PI * 12));
        veinDist = Math.min(Math.abs(ly) * 7.0, secVein * 2.6 + 0.15);
      } else {
        // Maple: iconic 5-lobed palmate star leaf radiating from base
        const ax = lx - 0.18;
        const ay = ly * 0.85;
        const r = Math.hypot(ax, ay) * 1.18;
        const th = Math.atan2(ay, ax);
        // 5 sharp primary lobes + slight basal shoulder, serrated edges
        const a0 = Math.abs(th);
        const lobe0 = Math.exp(-Math.pow(a0 / 0.42, 2)) * 1.02;
        const lobe1 = Math.exp(-Math.pow((a0 - 0.92) / 0.38, 2)) * 0.84;
        const lobe2 = Math.exp(-Math.pow((a0 - 1.72) / 0.34, 2)) * 0.46;
        const tooth = 0.94 + 0.06 * Math.cos(th * 24);
        const reach = Math.max(lobe0, lobe1, lobe2) * tooth;
        inside = (reach - r) * 0.62;
        radialT = clamp01(r / Math.max(0.1, reach));
        const v0 = Math.abs(Math.sin(a0 * 1.0)) * 5.0;
        const v1 = Math.abs(a0 - 0.92) * 5.5;
        const v2 = Math.abs(a0 - 1.72) * 5.5;
        veinDist = Math.min(v0, v1, v2) + r * 0.25;
      }

      if (inside <= -0.025) continue;
      const alpha = smoothstep(-0.025, 0.035, inside);
      const idx = py * size + px;
      const o = idx * 4;
      const prevA = albedo[o + 3] / 255;
      const outA = alpha + prevA * (1 - alpha);
      const w = alpha / Math.max(1e-4, outA);

      // Midrib + secondary veins are slightly brighter, stiffer, and less translucent
      const isVein = clamp01(1 - smoothstep(0.0, 0.16, veinDist));
      const leafShade = lerp(0.84, 1.12, smoothstep(0.0, 0.35, inside)) * p.aoMul;
      const micro = 0.93 + 0.14 * hash2(px, py);
      const cr = lerp(lerp(p.baseRgb[0], p.tipRgb[0], radialT), p.veinRgb[0], isVein * 0.55) * leafShade * micro;
      const cg = lerp(lerp(p.baseRgb[1], p.tipRgb[1], radialT), p.veinRgb[1], isVein * 0.55) * leafShade * micro;
      const cb = lerp(lerp(p.baseRgb[2], p.tipRgb[2], radialT), p.veinRgb[2], isVein * 0.55) * leafShade * micro;

      albedo[o] = Math.round(clamp01(lerp(albedo[o] / 255, cr, w)) * 255);
      albedo[o + 1] = Math.round(clamp01(lerp(albedo[o + 1] / 255, cg, w)) * 255);
      albedo[o + 2] = Math.round(clamp01(lerp(albedo[o + 2] / 255, cb, w)) * 255);
      albedo[o + 3] = Math.round(clamp01(Math.max(prevA, alpha)) * 255);

      // Height ridge along center fold + vein bump for realistic specular breakup
      const hVal = clamp01(0.55 + Math.abs(ly) * 0.18 + isVein * 0.18 + (p.aoMul - 0.7) * 0.45);
      height[idx] = lerp(height[idx], hVal, alpha);

      // Data map: R = SSS thickness/translucency (high in thin blade, lower on veins), G = roughness, B = cavity AO
      const thick = clamp01(lerp(0.95, 0.42, isVein) * lerp(0.7, 1.0, p.aoMul));
      const rgh = clamp01(lerp(0.36, 0.56, isVein) + (1 - micro) * 0.08);
      const cav = clamp01(lerp(0.72, 1.0, p.aoMul) - isVein * 0.08);
      data[o] = Math.round(lerp(data[o] / 255, thick, w) * 255);
      data[o + 1] = Math.round(lerp(data[o + 1] / 255, rgh, w) * 255);
      data[o + 2] = Math.round(lerp(data[o + 2] / 255, cav, w) * 255);
      data[o + 3] = 255;
    }
  }
}

/** Draw a curved woody twig segment into the foliage atlas. */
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
        const d = Math.hypot(dx, dy);
        if (d > r + 0.8) continue;
        const a = smoothstep(r + 0.8, Math.max(0, r - 0.5), d);
        const idx = py * size + px;
        const o = idx * 4;
        const crown = Math.sqrt(Math.max(0, 1 - Math.min(1, d / Math.max(0.5, r)) ** 2));
        albedo[o] = Math.round(lerp(albedo[o], rgb[0] * (0.72 + crown * 0.35), a));
        albedo[o + 1] = Math.round(lerp(albedo[o + 1], rgb[1] * (0.72 + crown * 0.35), a));
        albedo[o + 2] = Math.round(lerp(albedo[o + 2], rgb[2] * (0.72 + crown * 0.35), a));
        albedo[o + 3] = Math.round(Math.max(albedo[o + 3], a * 255));
        height[idx] = Math.max(height[idx], 0.3 + crown * 0.35);
        data[o] = Math.round(lerp(data[o], 15, a)); // wood is opaque to SSS
        data[o + 1] = Math.round(lerp(data[o + 1], 215, a)); // rough bark twig
        data[o + 2] = Math.round(lerp(data[o + 2], 145, a));
        data[o + 3] = 255;
      }
    }
  }
}

/** Bake a high-res alpha-cutout multi-leaf sprig or conifer needle spray atlas. */
function bakeFoliageAtlas(species: HyperSpecies, size: number): FoliageAtlasSet {
  const albedo = new Uint8Array(size * size * 4);
  const data = new Uint8Array(size * size * 4);
  const height = new Float32Array(size * size);
  for (let i = 0; i < size * size; i++) {
    data[i * 4] = 195;
    data[i * 4 + 1] = 128;
    data[i * 4 + 2] = 220;
    data[i * 4 + 3] = 255;
  }
  const rng = makeRng(
    species === 'oak' ? 1101 : species === 'birch' ? 2203 : species === 'spruce' ? 3307 : 4409,
  );

  if (species === 'spruce') {
    // Rich radiating conifer needle spray with central woody shoot + 6 pairs of lateral sub-twigs
    const cx = size * 0.5;
    drawTwig(albedo, height, data, size, cx, size * 0.03, cx, size * 0.90, size * 0.017, size * 0.005, [86, 56, 36]);
    const subPairs = 7;
    for (let p = 0; p < subPairs; p++) {
      const t = 0.08 + (p / (subPairs - 1)) * 0.72;
      const sy = t * size;
      const reach = size * (0.42 * Math.sin(clamp01(t * 0.9 + 0.14) * Math.PI) * (1.0 - t * 0.25) + 0.12);
      for (const side of [-1, 1]) {
        const ang = side * (0.72 - t * 0.22) + (rng() - 0.5) * 0.14;
        const ex = cx + Math.sin(ang) * reach;
        const ey = sy + Math.cos(ang) * reach * 0.65;
        drawTwig(albedo, height, data, size, cx, sy, ex, ey, size * 0.009 * (1 - t * 0.4), size * 0.003, [82, 54, 34]);
        // Draw fine crisp needles radiating off each lateral twig
        const needleCount = Math.round(28 * (1 - t * 0.28) + 10);
        for (let ni = 0; ni < needleCount; ni++) {
          const nt = ni / needleCount;
          const bx = lerp(cx, ex, nt);
          const by = lerp(sy, ey, nt);
          const baseAng = Math.atan2(ey - sy, ex - cx);
          for (const ns of [-1, 1]) {
            const na = baseAng + ns * (0.62 + rng() * 0.35);
            const nLen = size * (0.045 + rng() * 0.038) * (1 - nt * 0.3);
            const nx = bx + Math.cos(na) * nLen;
            const ny = by + Math.sin(na) * nLen;
            const steps = Math.max(5, Math.ceil(nLen * 0.8));
            const gVar = 0.78 + rng() * 0.38;
            const tipBoost = 0.2 + nt * 0.45;
            for (let s = 0; s <= steps; s++) {
              const st = s / steps;
              const px = Math.round(lerp(bx, nx, st));
              const py = Math.round(lerp(by, ny, st));
              if (px < 1 || px >= size - 1 || py < 1 || py >= size - 1) continue;
              const rad = lerp(2.1, 0.9, st) * (size / 512);
              const ri = Math.ceil(rad);
              for (let dy = -ri; dy <= ri; dy++) {
                for (let dx = -ri; dx <= ri; dx++) {
                  if (Math.hypot(dx, dy) > rad) continue;
                  const fx = px + dx, fy = py + dy;
                  if (fx < 0 || fx >= size || fy < 0 || fy >= size) continue;
                  const idx = fy * size + fx;
                  const o = idx * 4;
                  const nr = lerp(24, 58, tipBoost * st) * gVar;
                  const ng = lerp(52, 108, tipBoost * st) * gVar;
                  const nb = lerp(26, 46, tipBoost * st) * gVar;
                  albedo[o] = Math.round(clamp01(nr / 255) * 255);
                  albedo[o + 1] = Math.round(clamp01(ng / 255) * 255);
                  albedo[o + 2] = Math.round(clamp01(nb / 255) * 255);
                  albedo[o + 3] = 255;
                  height[idx] = Math.max(height[idx], 0.45 + (1 - Math.abs(dy) / (ri + 1)) * 0.35);
                  data[o] = Math.round(clamp01(lerp(0.32, 0.72, st)) * 255);
                  data[o + 1] = Math.round(clamp01(0.46) * 255);
                  data[o + 2] = Math.round(clamp01(0.68 + nt * 0.3) * 255);
                }
              }
            }
          }
        }
      }
    }
    // Central apical needles along the main stem tip
    for (let i = 0; i < 42; i++) {
      const t = 0.68 + rng() * 0.24;
      const by = t * size;
      const na = (rng() < 0.5 ? -1 : 1) * (0.45 + rng() * 0.4) - Math.PI * 0.5;
      const nLen = size * (0.04 + rng() * 0.035);
      const ex = cx + Math.cos(na) * nLen;
      const ey = by - Math.sin(na) * nLen;
      drawTwig(albedo, height, data, size, cx, by, ex, ey, 2.0 * (size / 512), 0.7 * (size / 512), [42, 86, 36]);
    }
  } else {
    // Broadleaf multi-leaf sprig with curved woody stem + sub-twigs + 16–22 overlapping leaves
    const cx = size * 0.5;
    drawTwig(albedo, height, data, size, cx, size * 0.04, cx + size * 0.02, size * 0.78, size * 0.011, size * 0.004, species === 'birch' ? [92, 74, 58] : [78, 58, 38]);
    const leaves = species === 'oak' ? 16 : species === 'maple' ? 14 : 24;
    const drawList: LeafDrawParams[] = [];

    for (let k = 0; k < leaves; k++) {
      const t = 0.14 + (k / (leaves - 1)) * 0.72;
      const side = (k % 2 === 0 ? 1 : -1);
      const spread = species === 'maple' ? 0.34 : species === 'oak' ? 0.28 : 0.32;
      const px = cx + side * size * (spread * (0.35 + 0.65 * Math.sin(t * Math.PI)) * (0.55 + rng() * 0.55));
      const py = size * (t * 0.92 + (rng() - 0.5) * 0.08);
      const ang = Math.atan2(py - size * (t * 0.78), px - cx) + (rng() - 0.5) * 0.65;
      // Connect with thin petiole twig to main stem
      drawTwig(albedo, height, data, size, cx, size * Math.max(0.08, t * 0.85), px, py, size * 0.0045, size * 0.0025, [86, 66, 40]);

      const scale = (species === 'maple' ? 0.21 : species === 'oak' ? 0.20 : 0.13) * (0.78 + rng() * 0.36);
      const shade = 0.78 + t * 0.28 + (rng() - 0.5) * 0.12;
      const baseRgb: [number, number, number] = species === 'oak'
        ? [0.16, 0.35, 0.10]
        : species === 'birch'
          ? [0.24, 0.44, 0.13]
          : [0.20, 0.40, 0.11];
      const tipRgb: [number, number, number] = species === 'oak'
        ? [0.28, 0.50, 0.13]
        : species === 'birch'
          ? [0.38, 0.58, 0.17]
          : [0.34, 0.55, 0.14];
      const veinRgb: [number, number, number] = [0.42, 0.60, 0.22];

      drawList.push({
        cx: px, cy: py,
        angle: ang,
        length: size * scale,
        width: size * scale * (species === 'maple' ? 1.05 : species === 'oak' ? 0.56 : 0.68),
        species,
        baseRgb, tipRgb, veinRgb,
        aoMul: shade,
      });
    }
    // Draw lower/inner leaves first, sunlit upper leaves on top
    for (const lp of drawList) drawLeaf(albedo, height, data, size, lp);
  }

  dilateAlphaBleed(albedo, size, 16, 24);
  const normal = heightToNormal(height, size, 2.4);
  return {
    albedo: makeDataTex(albedo, size, `hyper:leaf-albedo-${species}`, { srgb: true, repeat: false, aniso: 8 }),
    normal: makeDataTex(normal, size, `hyper:leaf-normal-${species}`, { srgb: false, repeat: false }),
    data: makeDataTex(data, size, `hyper:leaf-data-${species}`, { srgb: false, repeat: false }),
  };
}

/** Bake a crisp forest fern frond atlas for understory foliage around tree roots. */
function bakeFernAtlas(size: number): FoliageAtlasSet {
  const albedo = new Uint8Array(size * size * 4);
  const data = new Uint8Array(size * size * 4);
  const height = new Float32Array(size * size);
  for (let i = 0; i < size * size; i++) {
    data[i * 4] = 215;
    data[i * 4 + 1] = 112;
    data[i * 4 + 2] = 230;
    data[i * 4 + 3] = 255;
  }
  const cx = size * 0.5;
  drawTwig(albedo, height, data, size, cx, size * 0.02, cx, size * 0.94, size * 0.013, size * 0.003, [58, 92, 32]);
  const pinnae = 18;
  for (let p = 0; p < pinnae; p++) {
    const t = 0.09 + (p / (pinnae - 1)) * 0.85;
    const py = t * size;
    const env = Math.sin(clamp01((t - 0.02) / 0.96) * Math.PI);
    const len = size * (0.43 * Math.pow(env, 0.72) + 0.04);
    for (const side of [-1, 1]) {
      const ang = side > 0 ? 0.16 - t * 0.25 : Math.PI - 0.16 + t * 0.25;
      drawLeaf(albedo, height, data, size, {
        cx: cx + side * size * 0.008,
        cy: py,
        angle: ang,
        length: len,
        width: size * 0.044 * (0.5 + 0.5 * env),
        species: 'oak',
        baseRgb: [0.15, 0.36, 0.09],
        tipRgb: [0.30, 0.54, 0.14],
        veinRgb: [0.36, 0.58, 0.18],
        aoMul: 0.78 + t * 0.26,
      });
    }
  }
  dilateAlphaBleed(albedo, size, 12, 20);
  return {
    albedo: makeDataTex(albedo, size, 'hyper:fern-albedo', { srgb: true, repeat: false, aniso: 4 }),
    normal: makeDataTex(heightToNormal(height, size, 2.0), size, 'hyper:fern-normal', { srgb: false, repeat: false }),
    data: makeDataTex(data, size, 'hyper:fern-data', { srgb: false, repeat: false }),
  };
}

/** Build the complete procedural botanical texture library for hyper-realistic trees & undergrowth. */
export function buildHyperTextureLibrary(barkSize = 256, leafSize = 512): HyperTextureLibrary {
  const bark: Record<HyperSpecies, BarkTextureSet> = {
    oak: bakeBark('oak', barkSize),
    birch: bakeBark('birch', barkSize),
    spruce: bakeBark('spruce', barkSize),
    maple: bakeBark('maple', barkSize),
  };
  const foliage: Record<HyperSpecies, FoliageAtlasSet> = {
    oak: bakeFoliageAtlas('oak', leafSize),
    birch: bakeFoliageAtlas('birch', leafSize),
    spruce: bakeFoliageAtlas('spruce', leafSize),
    maple: bakeFoliageAtlas('maple', leafSize),
  };
  const fern = bakeFernAtlas(Math.max(128, Math.round(leafSize * 0.5)));
  const floor = bakeForestFloor(barkSize);

  const allTextures: THREE.Texture[] = [
    ...Object.values(bark).flatMap((b) => [b.albedo, b.normal, b.roughness]),
    ...Object.values(foliage).flatMap((f) => [f.albedo, f.normal, f.data]),
    fern.albedo, fern.normal, fern.data,
    floor.albedo, floor.normal, floor.roughness,
  ];

  return {
    bark,
    foliage,
    fern,
    floor,
    allTextures,
    dispose() {
      for (const t of allTextures) t.dispose();
    },
  };
}
